//! USSD codes, APN profiles and parental control.

use crate::client::{err, text, Client, Result};
use crate::router::{decode_sms, set_data};
use serde_json::{json, Value};
use std::{thread::sleep, time::Duration};

fn invalid(message: &str) -> crate::client::Error {
    err("validation", message)
}

fn pause(ms: u64) {
    sleep(Duration::from_millis(if cfg!(test) { 1 } else { ms }));
}

// ---------------------------------------------------------------- USSD

/// Sends a code (or, with `reply`, an answer to the last menu) and waits for the network.
pub fn ussd(c: &Client, code: &str, reply: bool) -> Result<Value> {
    let code = code.trim();
    if code.is_empty() || code.len() > 60 || !code.chars().all(|ch| ch.is_ascii_digit() || "*#+".contains(ch)) {
        return Err(invalid("A code uses only digits, * and #, like *123#."));
    }
    c.authed("sms_unread_num")?;
    let field = if reply { "USSD_reply_number" } else { "USSD_send_number" };
    let operator = if reply { "ussd_reply" } else { "ussd_send" };
    c.action("USSD_PROCESS", &[("USSD_operator", operator), (field, code), ("notCallback", "true")])?;
    for _ in 0..30 {
        pause(1000);
        match text(&c.authed("ussd_write_flag")?, "ussd_write_flag").as_str() {
            "15" => continue,
            "16" => {
                let r = c.authed("ussd_data_info,ussd_data,ussd_action,ussd_dcs")?;
                return Ok(json!({ "text": decode_sms(&text(&r, "ussd_data")), "canReply": text(&r, "ussd_action") == "1" }));
            }
            "1" => return Err(err("ussd", "The mobile network isn't available for codes right now.")),
            "99" | "41" => return Err(err("ussd", "Your network or router doesn't support this code.")),
            "10" => return Err(err("ussd", "The network is busy. Try the code again.")),
            _ => return Err(err("ussd", "The network didn't answer the code.")),
        }
    }
    Err(err("ussd", "The network didn't answer in time."))
}

pub fn ussd_cancel(c: &Client) -> Result<()> {
    c.action("USSD_PROCESS", &[("USSD_operator", "ussd_cancel")])
}

// ---------------------------------------------------------------- APN

const SLOTS: usize = 20;

pub fn apn(c: &Client) -> Result<Value> {
    let slots: Vec<String> = (0..SLOTS).map(|i| format!("APN_config{i}")).collect();
    let r = c.authed(&format!("{},apn_mode,profile_name,m_profile_name,apn_num_preset", slots.join(",")))?;
    let current = match text(&r, "m_profile_name") {
        s if s.is_empty() => text(&r, "profile_name"),
        s => s,
    };
    let preset: usize = text(&r, "apn_num_preset").parse().unwrap_or(0);
    let profiles: Vec<Value> = slots
        .iter()
        .enumerate()
        .filter_map(|(index, key)| {
            let raw = text(&r, key);
            let f: Vec<&str> = raw.split("($)").collect();
            let name = *f.first().filter(|n| !n.is_empty())?;
            Some(json!({ "index": index, "name": name, "apn": f.get(1).unwrap_or(&""), "type": f.get(7).unwrap_or(&"IP"), "preset": index < preset }))
        })
        .collect();
    Ok(json!({ "auto": text(&r, "apn_mode") != "manual", "current": current, "profiles": profiles }))
}

/// The router refuses APN changes while connected: disconnect, change, and always reconnect.
fn while_offline(c: &Client, change: impl FnOnce() -> Result<()>) -> Result<()> {
    let online = text(&c.authed("ppp_status")?, "ppp_status") != "ppp_disconnected";
    if online {
        set_data(c, false)?;
        pause(3000);
    }
    let result = change();
    if online {
        set_data(c, true)?;
    }
    result
}

/// `None` hands the choice back to the router.
pub fn use_apn(c: &Client, index: Option<usize>) -> Result<()> {
    let Some(index) = index else {
        return while_offline(c, || c.action("APN_PROC_EX", &[("apn_mode", "auto")]));
    };
    let list = apn(c)?;
    let profile = list["profiles"].as_array().and_then(|p| p.iter().find(|p| p["index"] == index)).ok_or_else(|| invalid("That profile no longer exists."))?;
    let kind = text(profile, "type");
    let index = index.to_string();
    while_offline(c, || c.action("APN_PROC_EX", &[("apn_mode", "manual"), ("apn_action", "set_default"), ("set_default_flag", "1"), ("pdp_type", &kind), ("index", &index)]))
}

pub fn add_apn(c: &Client, name: &str, apn_name: &str, user: &str, password: &str) -> Result<()> {
    let (name, apn_name) = (name.trim(), apn_name.trim());
    // "($)" separates the router's fields, so none of those characters may appear.
    let clean = |s: &str| s.len() <= 30 && !s.chars().any(|ch| "($)&;,\"\\".contains(ch) || ch.is_control());
    if name.is_empty() || apn_name.is_empty() || !clean(name) || !clean(apn_name) || !clean(user) || !clean(password) {
        return Err(invalid("Give a name and an APN, up to 30 characters, without ( ) $ & ; , or quotes."));
    }
    let list = apn(c)?;
    let used = list["profiles"].as_array().cloned().unwrap_or_default();
    if used.iter().any(|p| p["name"] == name) {
        return Err(invalid("A profile with that name already exists."));
    }
    let index = (0..SLOTS).find(|i| !used.iter().any(|p| p["index"] == *i)).ok_or_else(|| invalid("The router's profile list is full."))?.to_string();
    let auth = if user.is_empty() { "none" } else { "chap" };
    while_offline(c, || {
        c.action(
            "APN_PROC_EX",
            &[
                ("apn_action", "save"), ("apn_mode", "manual"), ("profile_name", name), ("wan_dial", "*99#"), ("apn_select", "manual"),
                ("pdp_type", "IP"), ("pdp_select", "auto"), ("pdp_addr", ""), ("index", &index), ("wan_apn", apn_name),
                ("ppp_auth_mode", auth), ("ppp_username", user), ("ppp_passwd", password),
                ("dns_mode", "auto"), ("prefer_dns_manual", ""), ("standby_dns_manual", ""),
            ],
        )
    })
}

pub fn delete_apn(c: &Client, index: usize) -> Result<()> {
    let list = apn(c)?;
    let profile = list["profiles"].as_array().and_then(|p| p.iter().find(|p| p["index"] == index)).ok_or_else(|| invalid("That profile no longer exists."))?;
    if profile["preset"] == true || profile["name"] == list["current"] {
        return Err(invalid("Built-in profiles and the one in use can't be deleted."));
    }
    let index = index.to_string();
    while_offline(c, || c.action("APN_PROC_EX", &[("apn_action", "delete"), ("apn_mode", "manual"), ("index", &index)]))
}

// ---------------------------------------------------------------- parental control

/// "day+hour,hour;day+hour" with Sunday as day 0: the hours when children's devices are offline.
fn parse_blocked(s: &str) -> Vec<Vec<u8>> {
    let mut week = vec![Vec::new(); 7];
    for (day, hours) in s.split(';').filter_map(|d| d.split_once('+')) {
        if let Some(slot) = day.parse::<usize>().ok().and_then(|d| week.get_mut(d)) {
            *slot = hours.split(',').filter_map(|h| h.parse().ok()).filter(|h| *h < 24).collect();
        }
    }
    week
}

fn format_blocked(week: &[Vec<u8>]) -> String {
    let days = week.iter().enumerate().filter(|(_, h)| !h.is_empty()).map(|(day, hours)| {
        let mut hours = hours.clone();
        hours.sort_unstable();
        hours.dedup();
        format!("{day}+{}", hours.iter().map(u8::to_string).collect::<Vec<_>>().join(","))
    });
    days.collect::<Vec<_>>().join(";")
}

pub fn parental(c: &Client) -> Result<Value> {
    let kids = c.authed("childGroupList")?;
    let sites = c.authed("site_white_list")?;
    let time = c.authed("time_limited")?;
    let list = |v: &Value, a: &str, b: &str| v[a].as_array().or_else(|| v[b].as_array()).cloned().unwrap_or_default();
    Ok(json!({
        "children": list(&kids, "devices", "childGroupList").iter().map(|d| json!({ "mac": text(d, "mac"), "name": text(d, "hostname") })).collect::<Vec<_>>(),
        "sites": list(&sites, "siteList", "site_white_list").iter().map(|s| json!({ "id": text(s, "id"), "name": text(s, "name"), "site": text(s, "site") })).collect::<Vec<_>>(),
        "blocked": parse_blocked(&text(&time, "time_limited")),
    }))
}

fn valid_mac(mac: &str) -> Result<&str> {
    let ok = mac.split(':').count() == 6 && mac.split(':').all(|p| p.len() == 2 && p.chars().all(|ch| ch.is_ascii_hexdigit()));
    if ok { Ok(mac) } else { Err(invalid("That isn't a device address.")) }
}

pub fn set_child(c: &Client, mac: &str, child: bool) -> Result<()> {
    let mac = valid_mac(mac)?;
    c.authed("sms_unread_num")?;
    c.action(if child { "ADD_DEVICE" } else { "DEL_DEVICE" }, &[("mac", mac)])
}

pub fn set_blocked_hours(c: &Client, week: &[Vec<u8>]) -> Result<()> {
    if week.len() != 7 || week.iter().flatten().any(|h| *h > 23) {
        return Err(invalid("The timetable is incomplete."));
    }
    c.authed("sms_unread_num")?;
    c.action("SAVE_TIME_LIMITED", &[("time_limited", &format_blocked(week))])
}

pub fn add_allowed_site(c: &Client, name: &str, site: &str) -> Result<()> {
    let (name, site) = (name.trim(), site.trim());
    if name.is_empty() || name.len() > 30 || name.chars().any(|ch| "<>[]*$&:,;\"'`/\\|?".contains(ch)) {
        return Err(invalid("Give the site a short name without symbols."));
    }
    if !(site.starts_with("http://") || site.starts_with("https://")) || site.len() > 100 || site.contains(char::is_whitespace) {
        return Err(invalid("The address must start with http:// or https://."));
    }
    c.authed("sms_unread_num")?;
    c.action("ADD_WHITE_SITE", &[("name", name), ("site", site)])
}

pub fn remove_allowed_site(c: &Client, id: &str) -> Result<()> {
    if id.is_empty() || !id.chars().all(|ch| ch.is_ascii_digit()) {
        return Err(invalid("That site no longer exists."));
    }
    c.authed("sms_unread_num")?;
    c.action("REMOVE_WHITE_SITE", &[("ids", id)])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn timetable_round_trips() {
        let week = parse_blocked("0+22,23;6+0,7");
        assert_eq!(week[0], [22, 23]);
        assert_eq!(week[6], [0, 7]);
        assert_eq!(format_blocked(&week), "0+22,23;6+0,7");
        assert_eq!(format_blocked(&parse_blocked("")), "");
    }
}
