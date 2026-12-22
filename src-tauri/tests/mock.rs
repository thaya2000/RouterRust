//! Runs the real client against mock/router.mjs (needs Node).

use routerrust_lib::{client::Client, router};
use std::io::{BufRead, BufReader};
use std::process::{Child, Command, Stdio};

struct Mock(Child, String);

impl Drop for Mock {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn mock() -> Mock {
    let script = concat!(env!("CARGO_MANIFEST_DIR"), "/../mock/router.mjs");
    let mut child = Command::new("node").args([script, "0"]).stdout(Stdio::piped()).spawn().expect("node");
    let mut line = String::new();
    BufReader::new(child.stdout.take().unwrap()).read_line(&mut line).unwrap();
    let url = line.trim().rsplit(' ').next().unwrap().to_string();
    Mock(child, url)
}

#[test]
fn only_home_network_addresses() {
    for ok in ["192.168.8.1", "http://10.0.0.1/", "172.16.0.1:80"] {
        assert!(Client::new(ok).is_ok(), "{ok}");
    }
    for bad in ["8.8.8.8", "example.com", "https://192.168.8.1", "192.168.8.1@evil.com", "192.168.8.1/x"] {
        assert!(Client::new(bad).is_err(), "{bad}");
    }
}

#[test]
fn sms_text_round_trips() {
    let s = "Hi 😊 ආයුබෝවන්";
    assert_eq!(router::decode_sms(&router::encode_sms(s)), s);
    assert_eq!(router::sms_date("26,12,22,14,40,08,+22"), "2026-12-22T14:40:08");
}

#[test]
fn whole_journey() {
    let m = mock();
    let c = Client::new(&m.1).unwrap();

    assert_eq!(router::overview(&c).unwrap_err().code, "session");
    let wrong = c.login("admin", "nope").unwrap_err();
    assert!(wrong.message.contains("4."), "{}", wrong.message);
    c.login("admin", "admin-test").unwrap();
    assert_eq!(router::overview(&c).unwrap()["operator"], "Dialog");

    // block, unblock
    let phone = "F0:18:98:44:55:66";
    let blocked = |c: &Client| router::devices(c).unwrap()["devices"][1]["blocked"].as_bool().unwrap();
    router::set_blocked(&c, phone, true).unwrap();
    assert!(blocked(&c));
    router::set_blocked(&c, phone, false).unwrap();
    assert!(!blocked(&c));
    // allow-only mode: everything off the list is blocked
    router::set_allow_mode(&c, true, vec!["A4:83:E7:11:22:33".into()]).unwrap();
    assert!(blocked(&c));
    assert!(router::set_allow_mode(&c, true, vec![]).is_err());
    router::set_allow_mode(&c, false, vec![]).unwrap();
    // the block list survives a round trip through allow-only mode
    router::set_blocked(&c, phone, true).unwrap();
    router::set_allow_mode(&c, true, vec!["A4:83:E7:11:22:33".into()]).unwrap();
    router::set_allow_mode(&c, false, vec![]).unwrap();
    assert!(blocked(&c));

    router::set_wifi(&c, "New name", "new-password").unwrap();
    assert_eq!(router::wifi(&c).unwrap()["password"], "new-password");
    assert!(router::set_wifi(&c, "x", "short").is_err());

    router::set_wifi_security(&c, "WPAPSKWPA2PSK", true).unwrap();
    let w = router::wifi(&c).unwrap();
    assert_eq!((w["security"].as_str(), w["hidden"].as_bool()), (Some("WPAPSKWPA2PSK"), Some(true)));
    assert_eq!(w["ssid"], "New name");
    assert!(router::start_wps(&c).is_err()); // hidden network
    assert!(router::set_wifi_security(&c, "OPEN", false).is_err());
    router::set_wifi_security(&c, "WPA2PSK", false).unwrap();
    router::set_wifi_channel(&c, 6).unwrap();
    assert_eq!(router::wifi(&c).unwrap()["channel"].as_f64(), Some(6.0));
    assert!(router::set_wifi_channel(&c, 14).is_err());
    router::start_wps(&c).unwrap();
    router::set_guest(&c, true, "Visitors", "visit-1234").unwrap();
    assert_eq!(router::guest(&c).unwrap()["enabled"], true);
    router::set_guest(&c, false, "", "").unwrap();
    assert_eq!(router::guest(&c).unwrap()["enabled"], false);

    router::send_sms(&c, "077 123 4567", "Hello", "26;12;22;10;00;00;+5.5").unwrap();
    let list = router::messages(&c).unwrap();
    assert_eq!(list[0]["body"], "Hello");
    router::delete_sms(&c, &[list[0]["id"].as_str().unwrap().into()]).unwrap();
    assert_eq!(router::messages(&c).unwrap().as_array().unwrap().len(), 3);

    router::set_limit(&c, true, 50.0, 80).unwrap();
    assert_eq!(router::internet(&c).unwrap()["limitGb"], 50.0);
    assert_eq!(c.authed("data_remind_sms_switch").unwrap()["data_remind_sms_switch"], "1");
    assert!(router::set_mode(&c, "bogus").is_err());

    router::add_site(&c, "https://youtube.com/watch").unwrap();
    router::add_forward(&c, "192.168.8.101", 22, 22, "TCP", "ssh").unwrap();
    assert!(router::remove_site(&c, 0, "not-that-one.com").is_err());
    assert!(router::remove_forward(&c, 0, "192.168.8.250", "1").is_err());
    let s = router::security(&c).unwrap();
    assert_eq!(s["sites"][1], "youtube.com");
    assert_eq!(s["forwards"][1]["protocol"], "TCP");
    assert!(router::set_dmz(&c, true, "8.8.8.8").is_err());

    assert_eq!(router::change_password(&c, "wrong", "abcd1234").unwrap_err().code, "rejected");
    router::reboot(&c).unwrap();
    assert_eq!(router::devices(&c).unwrap_err().code, "session");
}

#[test]
fn stops_when_the_router_is_locked() {
    let m = mock();
    let c = Client::new(&m.1).unwrap();
    for _ in 0..5 {
        assert!(c.login("someone", "admin-test").is_err());
    }
    assert_eq!(c.login("admin", "admin-test").unwrap_err().code, "locked");
}

#[test]
fn codes_apn_and_parental_control() {
    use routerrust_lib::extra;
    let m = mock();
    let c = Client::new(&m.1).unwrap();
    c.login("admin", "admin-test").unwrap();

    let menu = extra::ussd(&c, "*123#", false).unwrap();
    assert_eq!(menu["canReply"], true);
    assert_eq!(extra::ussd(&c, "1", true).unwrap()["canReply"], false);
    assert_eq!(extra::ussd(&c, "rm -rf", false).unwrap_err().code, "validation");

    extra::add_apn(&c, "Mine", "example.apn", "", "").unwrap();
    assert_eq!(extra::delete_apn(&c, 0).unwrap_err().code, "validation");
    extra::use_apn(&c, Some(1)).unwrap();
    let list = extra::apn(&c).unwrap();
    assert_eq!((list["auto"].clone(), list["current"].clone()), (false.into(), "Mine".into()));
    extra::use_apn(&c, None).unwrap();
    assert_eq!(extra::apn(&c).unwrap()["auto"], true);
    // Data is back on after every APN change.
    assert_eq!(router::overview(&c).unwrap()["online"], true);

    extra::set_child(&c, "F0:18:98:44:55:66", true).unwrap();
    let mut week = vec![Vec::new(); 7];
    week[1] = vec![23, 22];
    extra::set_blocked_hours(&c, &week).unwrap();
    extra::add_allowed_site(&c, "Library", "https://example.org").unwrap();
    let p = extra::parental(&c).unwrap();
    assert_eq!(p["children"][0]["name"], "Pixel-Phone");
    assert_eq!(p["blocked"][1], serde_json::json!([22, 23]));
    assert_eq!(p["sites"].as_array().unwrap().len(), 2);
}

