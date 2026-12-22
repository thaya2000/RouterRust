//! Router features: parsing, validation and the writes.
//! Parameter names come from the router's own web pages.

use crate::client::{b64, err, text, unb64, Client, Result};
use serde::Serialize;
use serde_json::{json, Value};
use std::thread::sleep;
use std::time::Duration;

const MAX_FILTER: usize = 10;

fn num(v: &Value, key: &str) -> Option<f64> {
    text(v, key).trim().parse().ok()
}

fn invalid(message: &str) -> crate::client::Error {
    err("validation", message)
}

/// Splits "a;b;c" and drops empty parts.
fn list(s: &str) -> Vec<String> {
    s.split(';').map(str::trim).filter(|p| !p.is_empty()).map(String::from).collect()
}

pub fn mac(s: &str) -> Option<String> {
    let m = s.trim().to_ascii_uppercase().replace('-', ":");
    let ok = m.split(':').count() == 6 && m.split(':').all(|p| p.len() == 2 && p.bytes().all(|b| b.is_ascii_hexdigit()));
    ok.then_some(m)
}

fn check_name_password(ssid: &str, password: &str) -> Result<()> {
    if ssid.trim().is_empty() || ssid.len() > 32 {
        return Err(invalid("The network name must be 1 to 32 characters."));
    }
    if !(8..=63).contains(&password.len()) {
        return Err(invalid("The Wi-Fi password must be 8 to 63 characters."));
    }
    Ok(())
}

/// Applying Wi-Fi changes restarts the radio, so poll until the router reports them.
fn wait_until(mut done: impl FnMut() -> bool) -> Result<()> {
    for _ in 0..12 {
        sleep(Duration::from_millis(if cfg!(test) { 1 } else { 2500 }));
        if done() {
            return Ok(());
        }
    }
    Err(err("unconfirmed", "Couldn't confirm the change. If your Wi-Fi dropped, reconnect with the new password and check again."))
}

// ---------------------------------------------------------------- overview

pub fn overview(c: &Client) -> Result<Value> {
    let r = c.authed(
        "msisdn,network_provider,network_type,signalbar,lte_rsrp,lte_rsrq,lte_snr,lte_sinr,lte_band,ppp_status,wan_ipaddr,\
         realtime_time,realtime_rx_thrpt,realtime_tx_thrpt,monthly_rx_bytes,monthly_tx_bytes,sta_count,lan_station_count,\
         sms_unread_num,wa_inner_version,cr_version,hardware_version,SSID1",
    )?;
    let firmware = ["wa_inner_version", "cr_version"].iter().map(|k| text(&r, k)).find(|s| !s.is_empty());
    Ok(json!({
        "operator": text(&r, "network_provider"),
        "networkType": text(&r, "network_type"),
        "bars": num(&r, "signalbar"),
        "rsrp": num(&r, "lte_rsrp"),
        "rsrq": num(&r, "lte_rsrq"),
        "sinr": num(&r, "lte_sinr").or_else(|| num(&r, "lte_snr")),
        "band": text(&r, "lte_band"),
        "online": text(&r, "ppp_status").ends_with("_connected"),
        "ip": text(&r, "wan_ipaddr"),
        // Many SIMs don't store their own number, so this is often empty.
        "number": text(&r, "msisdn"),
        "uptime": num(&r, "realtime_time"),
        "rxRate": num(&r, "realtime_rx_thrpt"),
        "txRate": num(&r, "realtime_tx_thrpt"),
        "monthRx": num(&r, "monthly_rx_bytes"),
        "monthTx": num(&r, "monthly_tx_bytes"),
        "devices": num(&r, "sta_count").unwrap_or(0.0) + num(&r, "lan_station_count").unwrap_or(0.0),
        "unread": num(&r, "sms_unread_num").unwrap_or(0.0),
        "ssid": text(&r, "SSID1"),
        "firmware": firmware,
        "hardware": text(&r, "hardware_version"),
    }))
}

pub fn set_data(c: &Client, on: bool) -> Result<()> {
    if on {
        c.action("CONNECT_NETWORK", &[("notCallback", "true")])
    } else {
        c.action("DISCONNECT_NETWORK", &[("notCallback", "true")])
    }
}

// ---------------------------------------------------------------- devices

#[derive(Serialize, Clone)]
pub struct Device {
    pub mac: String,
    pub name: String,
    pub ip: String,
    pub wired: bool,
    pub online: bool,
    pub blocked: bool,
}

struct Filter {
    /// Only listed devices may join.
    allow: bool,
    on: bool,
    black: Vec<String>,
    white: Vec<String>,
}

impl Filter {
    fn active(&self) -> &[String] {
        match (self.on, self.allow) {
            (false, _) => &[],
            (true, true) => &self.white,
            (true, false) => &self.black,
        }
    }
}

fn filter(c: &Client) -> Result<Filter> {
    let r = c.authed("ACL_mode,wifi_mac_black_list,wifi_mac_white_list")?;
    let macs = |k: &str| list(&text(&r, k)).iter().filter_map(|m| mac(m)).collect();
    let mode = text(&r, "ACL_mode");
    Ok(Filter { allow: mode == "1", on: mode == "1" || mode == "2", black: macs("wifi_mac_black_list"), white: macs("wifi_mac_white_list") })
}

fn write_filter(c: &Client, allow: bool, macs: &[String]) -> Result<()> {
    if macs.len() > MAX_FILTER {
        return Err(invalid("This router's list holds at most 10 devices."));
    }
    let joined = macs.join(";");
    if allow {
        if macs.is_empty() {
            return Err(invalid("The allow list can't be empty."));
        }
        c.action("WIFI_MAC_FILTER", &[("ACL_mode", "1"), ("wifi_mac_white_list", &joined)])
    } else {
        // Mode 2 with an empty list: mode 0 would keep the old entries stored.
        c.action("WIFI_MAC_FILTER", &[("ACL_mode", "2"), ("wifi_mac_black_list", &joined)])
    }
}

fn stations(v: &Value, key: &str) -> Vec<(String, String, String)> {
    let Some(items) = v[key].as_array() else { return Vec::new() };
    items
        .iter()
        .filter_map(|s| {
            let ip = text(s, "ip_addr");
            let ip = if ip.is_empty() { text(s, "ip") } else { ip };
            let name = text(s, "hostname");
            let name = if ["unknown", "--", "-", "*"].contains(&name.to_lowercase().as_str()) { String::new() } else { name };
            Some((mac(&text(s, "mac_addr"))?, name, ip))
        })
        .collect()
}

pub fn devices(c: &Client) -> Result<Value> {
    let wifi = c.authed("station_list")?;
    let lan = c.read("lan_station_list").unwrap_or_default();
    let f = filter(c)?;
    let blocked = |m: &String| f.on && (f.allow != f.active().contains(m));
    let mut out: Vec<Device> = Vec::new();
    for (m, name, ip) in stations(&wifi, "station_list") {
        out.push(Device { blocked: blocked(&m), mac: m, name, ip, wired: false, online: true });
    }
    for (m, name, ip) in stations(&lan, "lan_station_list") {
        if !out.iter().any(|d| d.mac == m) {
            // The router's filter only covers Wi-Fi.
            out.push(Device { mac: m, name, ip, wired: true, online: true, blocked: false });
        }
    }
    for m in f.active() {
        if !out.iter().any(|d| &d.mac == m) {
            out.push(Device { mac: m.clone(), name: String::new(), ip: String::new(), wired: false, online: false, blocked: !f.allow });
        }
    }
    Ok(json!({ "devices": out, "allowMode": f.on && f.allow }))
}

pub fn set_blocked(c: &Client, address: &str, block: bool) -> Result<()> {
    let m = mac(address).ok_or_else(|| invalid("That isn't a valid device address."))?;
    let lan = c.read("lan_station_list").unwrap_or_default();
    if block && stations(&lan, "lan_station_list").iter().any(|s| s.0 == m) {
        return Err(err("unsupported", "This router can only block Wi-Fi devices. This one uses a cable."));
    }
    let f = filter(c)?;
    let allow = f.on && f.allow;
    // The stored block list survives even while the filter is off.
    let mut macs = if allow { f.white } else { f.black };
    macs.retain(|x| x != &m);
    // Block list: listed = blocked. Allow list: listed = allowed.
    if block != allow {
        macs.push(m);
    }
    write_filter(c, allow, &macs)
}

/// Switches between "block these" and "allow only these".
pub fn set_allow_mode(c: &Client, allow: bool, macs: Vec<String>) -> Result<()> {
    let macs: Vec<String> = if allow { macs.iter().filter_map(|m| mac(m)).collect() } else { filter(c)?.black };
    write_filter(c, allow, &macs)
}

// ---------------------------------------------------------------- Wi-Fi

struct Wifi {
    raw: Value,
    enabled: bool,
    ssid: String,
    password: String,
    auth: String,
}

fn read_wifi(c: &Client) -> Result<Wifi> {
    let r = c.authed(
        "wifi_cur_state,wifiEnabled,SSID1,AuthMode,HideSSID,MAX_Access_num,NoForwarding,show_qrcode_flag,m_show_qrcode_flag,WPAPSK1_encode,Channel,WscModeOption",
    )?;
    let state = text(&r, "wifi_cur_state");
    let state = if state.is_empty() { text(&r, "wifiEnabled") } else { state };
    let auth = text(&r, "AuthMode");
    Ok(Wifi {
        enabled: state == "1",
        ssid: text(&r, "SSID1"),
        password: unb64(&text(&r, "WPAPSK1_encode")),
        auth: if auth.is_empty() { "WPA2PSK".into() } else { auth },
        raw: r,
    })
}

pub fn wifi(c: &Client) -> Result<Value> {
    let w = read_wifi(c)?;
    let open = w.auth == "OPEN";
    Ok(json!({
        "enabled": w.enabled,
        "ssid": w.ssid,
        "password": if open { String::new() } else { w.password },
        "open": open,
        "hidden": text(&w.raw, "HideSSID") == "1",
        "security": w.auth,
        "channel": num(&w.raw, "Channel").unwrap_or(0.0),
    }))
}

fn flag(v: &Value, key: &str) -> &'static str {
    if text(v, key) == "1" { "1" } else { "0" }
}

pub fn set_wifi(c: &Client, ssid: &str, password: &str) -> Result<()> {
    let ssid = ssid.trim();
    check_name_password(ssid, password)?;
    let cur = read_wifi(c)?;
    let auth = if cur.auth == "OPEN" || cur.auth == "SHARED" { "WPAPSKWPA2PSK" } else { &cur.auth };
    save_ssid1(c, &cur, ssid, password, auth, flag(&cur.raw, "HideSSID"))?;
    wait_until(|| read_wifi(c).is_ok_and(|w| w.ssid == ssid && w.password == password))
}

/// Saves the main network the way the router's own page does: every field, every time.
fn save_ssid1(c: &Client, cur: &Wifi, ssid: &str, password: &str, auth: &str, hidden: &str) -> Result<()> {
    let cipher = match auth {
        "WPA2PSK" => "1",
        "WPAPSKWPA2PSK" => "2",
        _ => "3",
    };
    let max = text(&cur.raw, "MAX_Access_num");
    let qr = if text(&cur.raw, "show_qrcode_flag") == "1" || text(&cur.raw, "m_show_qrcode_flag") == "1" { "1" } else { "0" };
    let pass = b64(password);
    c.action(
        "SET_WIFI_SSID1_SETTINGS",
        &[
            ("ssid", ssid),
            ("broadcastSsidEnabled", hidden), // 0 = visible
            ("security_mode", auth),
            ("cipher", cipher),
            ("security_shared_mode", cipher),
            ("NoForwarding", flag(&cur.raw, "NoForwarding")),
            ("show_qrcode_flag", qr),
            ("passphrase", &pass),
            ("MAX_Access_num", if max.is_empty() { "8" } else { &max }),
        ],
    )
}

/// The router's page refuses changes while WPS is pairing, so this does too.
fn not_pairing(w: &Wifi) -> Result<()> {
    if text(&w.raw, "WscModeOption") == "1" {
        return Err(err("unsupported", "WPS is pairing right now. Try again in two minutes."));
    }
    Ok(())
}

/// Security type and hidden name, keeping the current name and password.
pub fn set_wifi_security(c: &Client, security: &str, hidden: bool) -> Result<()> {
    if security != "WPA2PSK" && security != "WPAPSKWPA2PSK" {
        return Err(err("invalid", "Choose WPA2 or WPA and WPA2."));
    }
    let cur = read_wifi(c)?;
    not_pairing(&cur)?;
    check_name_password(&cur.ssid, &cur.password)?;
    let hide = if hidden { "1" } else { "0" };
    save_ssid1(c, &cur, &cur.ssid, &cur.password, security, hide)?;
    wait_until(|| read_wifi(c).is_ok_and(|w| w.auth == security && flag(&w.raw, "HideSSID") == hide))
}

/// 0 is automatic. Country, mode and rate are sent back unchanged.
pub fn set_wifi_channel(c: &Client, channel: u8) -> Result<()> {
    if channel > 13 {
        return Err(err("invalid", "Channel must be between 1 and 13, or automatic."));
    }
    not_pairing(&read_wifi(c)?)?;
    let r = c.authed("WirelessMode,CountryCode,HT_MCS,MAX_Access_num,m_MAX_Access_num")?;
    let (mode, country, rate) = (text(&r, "WirelessMode"), text(&r, "CountryCode"), text(&r, "HT_MCS"));
    // Sending blanks could leave the radio without a country or mode.
    if mode.is_empty() || country.is_empty() {
        return Err(err("unsupported", "The router didn't report its radio settings."));
    }
    let channel = channel.to_string();
    c.action(
        "SET_WIFI_INFO",
        &[
            ("wifiMode", &mode),
            ("countryCode", &country),
            ("MAX_Access_num", &text(&r, "MAX_Access_num")),
            ("m_MAX_Access_num", &text(&r, "m_MAX_Access_num")),
            ("selectedChannel", &channel),
            ("abg_rate", if rate.is_empty() { "0" } else { &rate }),
        ],
    )
}

/// Push-button pairing: a device joins without typing the password.
pub fn start_wps(c: &Client) -> Result<()> {
    let cur = read_wifi(c)?;
    not_pairing(&cur)?;
    if !cur.enabled || text(&cur.raw, "HideSSID") == "1" || cur.auth == "OPEN" || cur.auth == "SHARED" {
        return Err(err("unsupported", "WPS needs Wi-Fi on, visible and password protected."));
    }
    c.action("WIFI_WPS_SET", &[("WPS_SSID", &cur.ssid), ("wps_mode", "PBC"), ("wifi_wps_index", "1")])
}

pub fn set_wifi_enabled(c: &Client, on: bool) -> Result<()> {
    c.action("SET_WIFI_INFO", &[("wifiEnabled", if on { "1" } else { "0" })])
}

// The guest network is the router's second SSID, saved the way its own pages do it
// (SET_WIFI_SSID4_SETTINGS + wifiOrder=1).
fn read_guest(c: &Client) -> Result<(bool, bool, String, String, Value)> {
    let r = c.authed("m_ssid_enable,tz_ssid2_enable,SSID2,AuthMode2,HideSSID2,MAX_Access_num2,NoForwarding,WPAPSK2_encode")?;
    let switch = text(&r, "tz_ssid2_enable") == "1";
    let enabled = switch && text(&r, "m_ssid_enable") == "1";
    Ok((enabled, switch, text(&r, "SSID2"), unb64(&text(&r, "WPAPSK2_encode")), r))
}

pub fn guest(c: &Client) -> Result<Value> {
    let (enabled, _, ssid, password, _) = read_guest(c)?;
    Ok(json!({ "enabled": enabled, "ssid": ssid, "password": password }))
}

pub fn set_guest(c: &Client, on: bool, ssid: &str, password: &str) -> Result<()> {
    let ssid = ssid.trim();
    if on {
        check_name_password(ssid, password)?;
    }
    let (_, switch, cur_ssid, cur_password, r) = read_guest(c)?;
    if !on {
        if !switch {
            return Ok(());
        }
        c.action("SET_WIFI_INFO2", &[("wifiEnabled", "0"), ("wifiOrder", "1")])?;
        return wait_until(|| read_guest(c).is_ok_and(|g| !g.1));
    }
    if cur_ssid != ssid || cur_password != password || text(&r, "AuthMode2") != "WPA2PSK" || text(&r, "HideSSID2") == "1" {
        let max = text(&r, "MAX_Access_num2");
        let max = if max.parse::<u32>().unwrap_or(0) == 0 { "4" } else { &max };
        let pass = b64(password);
        c.action(
            "SET_WIFI_SSID4_SETTINGS",
            &[
                ("ssid", ssid),
                ("broadcastSsidEnabled", "0"), // 0 = visible
                ("MAX_Access_num2", max),
                ("security_mode", "WPA2PSK"),
                ("cipher", "1"),
                ("security_shared_mode", "1"),
                ("NoForwarding", flag(&r, "NoForwarding")),
                ("show_qrcode_flag", "0"),
                ("passphrase", &pass),
            ],
        )?;
    }
    if text(&r, "m_ssid_enable") != "1" {
        c.action("SET_WIFI_INFO", &[("m_ssid_enable", "1"), ("wifiEnabled", "1")])?;
    }
    if !switch {
        c.action("SET_WIFI_INFO2", &[("m_ssid_enable", "1"), ("wifiEnabled", "1"), ("wifiOrder", "1")])?;
    }
    wait_until(|| read_guest(c).is_ok_and(|g| g.0 && g.2 == ssid && g.3 == password))
}

// ---------------------------------------------------------------- messages

/// The router stores message text as UTF-16 code units in hex.
pub fn encode_sms(s: &str) -> String {
    s.encode_utf16().map(|u| format!("{u:04X}")).collect()
}

pub fn decode_sms(hex: &str) -> String {
    let units: Vec<u16> = hex.as_bytes().chunks(4).filter_map(|c| u16::from_str_radix(std::str::from_utf8(c).ok()?, 16).ok()).collect();
    String::from_utf16_lossy(&units)
}

/// "26,12,22,14,40,08,+22" -> "2026-12-22T14:40:08"
pub fn sms_date(s: &str) -> String {
    let p: Vec<&str> = s.split([',', ';']).collect();
    if p.len() < 6 {
        return String::new();
    }
    format!("20{}-{}-{}T{}:{}:{}", p[0], p[1], p[2], p[3], p[4], p[5])
}

pub fn messages(c: &Client) -> Result<Value> {
    c.authed("sms_unread_num")?;
    let r = c.read_with("sms_data_total", &[("page", "0"), ("data_per_page", "500"), ("mem_store", "1"), ("tags", "10"), ("order_by", "order by id desc")])?;
    let empty = Vec::new();
    let out: Vec<Value> = r["messages"]
        .as_array()
        .unwrap_or(&empty)
        .iter()
        .map(|m| {
            let tag = text(m, "tag");
            json!({
                "id": text(m, "id"),
                "number": text(m, "number"),
                "body": decode_sms(&text(m, "content")),
                "date": sms_date(&text(m, "date")),
                "unread": tag == "1",
                // 2 = sent, 3 = failed to send, 4 = draft
                "outgoing": tag == "2" || tag == "3" || tag == "4",
                "failed": tag == "3",
            })
        })
        .collect();
    Ok(Value::Array(out))
}

/// Waits for the router's verdict on an SMS command: 3 = done, 2 = failed.
fn sms_result(c: &Client, command: &str) -> Result<()> {
    for _ in 0..20 {
        sleep(Duration::from_millis(if cfg!(test) { 1 } else { 1000 }));
        let r = c.read_with("sms_cmd_status_info", &[("sms_cmd", command)])?;
        match text(&r, "sms_cmd_status_result").as_str() {
            "3" => return Ok(()),
            "2" => return Err(err("rejected", "The router couldn't do that. Check your signal and balance.")),
            _ => {}
        }
    }
    Err(err("rejected", "The router didn't confirm. Check your messages before trying again."))
}

/// `time` is the router's format: "yy;MM;dd;HH;mm;ss;+tz".
pub fn send_sms(c: &Client, number: &str, body: &str, time: &str) -> Result<()> {
    let number: String = number.chars().filter(|ch| !ch.is_whitespace() && *ch != '-').collect();
    let digits = number.strip_prefix('+').unwrap_or(&number);
    if digits.len() < 3 || digits.len() > 20 || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return Err(invalid("Enter a phone number, digits only."));
    }
    if body.is_empty() || body.encode_utf16().count() > 670 {
        return Err(invalid("The message must be 1 to 670 characters."));
    }
    c.authed("sms_unread_num")?;
    let encoded = encode_sms(body);
    c.action(
        "SEND_SMS",
        &[("notCallback", "true"), ("Number", &number), ("sms_time", time), ("MessageBody", &encoded), ("ID", "-1"), ("encode_type", "UNICODE")],
    )?;
    sms_result(c, "4")
}

fn ids(ids: &[String]) -> Result<String> {
    if ids.is_empty() || !ids.iter().all(|i| !i.is_empty() && i.bytes().all(|b| b.is_ascii_digit())) {
        return Err(invalid("No messages selected."));
    }
    Ok(ids.iter().map(|i| format!("{i};")).collect())
}

pub fn delete_sms(c: &Client, which: &[String]) -> Result<()> {
    let joined = ids(which)?;
    c.authed("sms_unread_num")?;
    c.action("DELETE_SMS", &[("notCallback", "true"), ("msg_id", &joined)])?;
    sms_result(c, "6")
}

pub fn read_sms(c: &Client, which: &[String]) -> Result<()> {
    let joined = ids(which)?;
    c.action("SET_MSG_READ", &[("msg_id", &joined), ("tag", "0")])
}

// ---------------------------------------------------------------- internet

const MODES: [&str; 4] = ["NETWORK_auto", "Only_LTE", "TD_W", "Only_GSM"];

pub fn internet(c: &Client) -> Result<Value> {
    let r = c.authed(
        "net_select,data_volume_limit_switch,data_volume_limit_unit,data_volume_limit_size,data_volume_alert_percent,monthly_rx_bytes,monthly_tx_bytes",
    )?;
    // size is "amount_multiplier", in MB once multiplied: "10_1024" = 10 GB
    let size = text(&r, "data_volume_limit_size");
    let mut parts = size.split('_').map(|p| p.parse::<f64>().unwrap_or(0.0));
    let mb = parts.next().unwrap_or(0.0) * parts.next().unwrap_or(1.0);
    Ok(json!({
        "mode": text(&r, "net_select"),
        "limitOn": text(&r, "data_volume_limit_switch") == "1",
        "limitIsData": text(&r, "data_volume_limit_unit") != "time",
        "limitGb": if text(&r, "data_volume_limit_unit") == "time" { 0.0 } else { mb / 1024.0 },
        "alertPercent": num(&r, "data_volume_alert_percent").unwrap_or(80.0),
        "used": num(&r, "monthly_rx_bytes").unwrap_or(0.0) + num(&r, "monthly_tx_bytes").unwrap_or(0.0),
    }))
}

pub fn set_mode(c: &Client, mode: &str) -> Result<()> {
    if !MODES.contains(&mode) {
        return Err(invalid("Unknown network mode."));
    }
    c.action("SET_BEARER_PREFERENCE", &[("BearerPreference", mode)])
}

pub fn set_limit(c: &Client, on: bool, gb: f64, alert_percent: u32) -> Result<()> {
    if on && !(gb.is_finite() && (0.1..=100_000.0).contains(&gb)) {
        return Err(invalid("Enter a limit between 0.1 and 100000 GB."));
    }
    if !(1..=100).contains(&alert_percent) {
        return Err(invalid("The warning must be between 1 and 100 percent."));
    }
    let sms = c.authed("data_remind_sms_switch,data_remind_sms_number,data_remind_sms_content")?;
    let (number, content) = (text(&sms, "data_remind_sms_number"), text(&sms, "data_remind_sms_content"));
    let size = format!("{}_1", (gb.max(0.0) * 1024.0).round() as u64);
    let percent = alert_percent.to_string();
    let mut p = vec![("notCallback", "true"), ("data_volume_limit_switch", if on { "1" } else { "0" })];
    if on {
        p.extend([
            ("data_volume_limit_unit", "data"),
            ("data_volume_limit_size", size.as_str()),
            ("data_volume_alert_percent", percent.as_str()),
        ]);
    }
    p.push(("data_remind_sms_switch", flag(&sms, "data_remind_sms_switch")));
    if flag(&sms, "data_remind_sms_switch") == "1" {
        p.extend([("data_remind_sms_number", number.as_str()), ("data_remind_sms_content", content.as_str())]);
    }
    c.action("DATA_LIMIT_SETTING", &p)
}

// ---------------------------------------------------------------- security

pub fn security(c: &Client) -> Result<Value> {
    let r = c.authed(
        "websURLFilters,upnpEnabled,DMZEnable,DMZIPAddress,PortForwardEnable,PortForwardRules_0,PortForwardRules_1,PortForwardRules_2,\
         PortForwardRules_3,PortForwardRules_4,PortForwardRules_5,PortForwardRules_6,PortForwardRules_7,PortForwardRules_8,PortForwardRules_9",
    )?;
    let forwards: Vec<Value> = (0..10)
        .filter_map(|i| {
            let rule = text(&r, &format!("PortForwardRules_{i}"));
            let p: Vec<&str> = rule.split(',').collect();
            if p.len() < 4 {
                return None;
            }
            let protocol = match p[3] {
                "1" => "TCP",
                "2" => "UDP",
                "3" => "TCP+UDP",
                _ => "All",
            };
            Some(json!({ "id": i, "ip": p[0], "start": p[1], "end": p[2], "protocol": protocol, "note": p.get(4).unwrap_or(&"") }))
        })
        .collect();
    Ok(json!({
        "sites": list(&text(&r, "websURLFilters")),
        "upnp": text(&r, "upnpEnabled") == "1",
        "dmz": text(&r, "DMZEnable") == "1",
        "dmzIp": text(&r, "DMZIPAddress"),
        "forwarding": text(&r, "PortForwardEnable") == "1",
        "forwards": forwards,
    }))
}

pub fn add_site(c: &Client, site: &str) -> Result<()> {
    let s = site.trim();
    let s = s.strip_prefix("https://").or_else(|| s.strip_prefix("http://")).unwrap_or(s);
    let s = s.split('/').next().unwrap_or("");
    if !s.contains('.') || !s.bytes().all(|b| b.is_ascii_alphanumeric() || b".-".contains(&b)) {
        return Err(invalid("Enter a website, like youtube.com."));
    }
    c.action("URL_FILTER_ADD", &[("addURLFilter", s)])
}

/// Rules are deleted by position, so make sure the position still holds what was clicked.
fn list_changed() -> crate::client::Error {
    invalid("The list changed. Check it and try again.")
}

pub fn remove_site(c: &Client, index: u32, site: &str) -> Result<()> {
    if security(c)?["sites"][index as usize] != site {
        return Err(list_changed());
    }
    c.action("URL_FILTER_DELETE", &[("url_filter_delete_id", &format!("{index};"))])
}

fn lan_ip(s: &str) -> Result<&str> {
    let s = s.trim();
    match s.parse::<std::net::Ipv4Addr>() {
        Ok(ip) if ip.is_private() => Ok(s),
        _ => Err(invalid("Enter a device's home-network address, like 192.168.8.105.")),
    }
}

pub fn set_upnp(c: &Client, on: bool) -> Result<()> {
    c.action("UPNP_SETTING", &[("upnp_setting_option", if on { "1" } else { "0" })])
}

pub fn set_dmz(c: &Client, on: bool, ip: &str) -> Result<()> {
    if !on {
        return c.action("DMZ_SETTING", &[("DMZEnabled", "0")]);
    }
    c.action("DMZ_SETTING", &[("DMZEnabled", "1"), ("DMZIPAddress", lan_ip(ip)?)])
}

pub fn set_forwarding(c: &Client, on: bool) -> Result<()> {
    c.action("VIRTUAL_SERVER", &[("PortForwardEnable", if on { "1" } else { "0" })])
}

pub fn add_forward(c: &Client, ip: &str, start: u16, end: u16, protocol: &str, note: &str) -> Result<()> {
    if start == 0 || end < start {
        return Err(invalid("Ports run from 1 to 65535, and the first can't be above the last."));
    }
    if !["TCP", "UDP", "TCP&UDP"].contains(&protocol) {
        return Err(invalid("Choose TCP, UDP or both."));
    }
    if note.len() > 32 || note.contains([',', ';']) {
        return Err(invalid("Keep the note under 32 characters, without commas or semicolons."));
    }
    c.action(
        "FW_FORWARD_ADD",
        &[("ipAddress", lan_ip(ip)?), ("portStart", &start.to_string()), ("portEnd", &end.to_string()), ("protocol", protocol), ("comment", note)],
    )
}

pub fn remove_forward(c: &Client, index: u32, ip: &str, start: &str) -> Result<()> {
    let now = security(c)?;
    if !now["forwards"].as_array().is_some_and(|f| f.iter().any(|r| r["id"] == index && r["ip"] == ip && r["start"] == start)) {
        return Err(list_changed());
    }
    c.action("FW_FORWARD_DEL", &[("delete_id", &format!("{index};"))])
}

// ---------------------------------------------------------------- system

pub fn change_password(c: &Client, current: &str, next: &str) -> Result<()> {
    if !(4..=32).contains(&next.len()) {
        return Err(invalid("The new password must be 4 to 32 characters."));
    }
    c.authed("sms_unread_num")?;
    c.action("CHANGE_PASSWORD", &[("newUsername", &b64(&c.username())), ("oldPassword", &b64(current)), ("newPassword", &b64(next))])
        .map_err(|e| if e.code == "rejected" { err("rejected", "The router didn't accept that. Check the current password.") } else { e })
}

pub fn reboot(c: &Client) -> Result<()> {
    c.authed("sms_unread_num")?;
    match c.action("REBOOT_DEVICE", &[]) {
        // The router often drops the connection as it restarts.
        Err(e) if e.code != "offline" && e.code != "parse" => Err(e),
        _ => Ok(()),
    }
}
