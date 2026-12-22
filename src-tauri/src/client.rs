//! HTTP to the router's two "goform" endpoints.
//! Ported from RouterDeck's zte-goform.ts (MIT, (c) Pramitha Jayasooriya).

use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Serialize;
use serde_json::Value;
use std::net::Ipv4Addr;
use std::time::Duration;

#[derive(Debug, Serialize)]
pub struct Error {
    pub code: &'static str,
    pub message: String,
}

pub type Result<T> = std::result::Result<T, Error>;

pub fn err(code: &'static str, message: impl Into<String>) -> Error {
    Error { code, message: message.into() }
}

pub fn b64(s: &str) -> String {
    STANDARD.encode(s)
}

pub fn unb64(s: &str) -> String {
    STANDARD.decode(s).ok().and_then(|b| String::from_utf8(b).ok()).unwrap_or_else(|| s.to_string())
}

/// A JSON field as text; missing and null become "".
pub fn text(v: &Value, key: &str) -> String {
    match &v[key] {
        Value::String(s) => s.clone(),
        Value::Null => String::new(),
        other => other.to_string(),
    }
}

/// Only plain private-network IPv4 addresses (loopback too in debug builds, for the mock router).
pub fn base_url(address: &str) -> Result<String> {
    let a = address.trim().trim_start_matches("http://").trim_end_matches('/');
    let (host, port) = match a.split_once(':') {
        Some((h, p)) => (h, Some(p.parse::<u16>().map_err(|_| err("validation", "That port number isn't valid."))?)),
        None => (a, None),
    };
    let ip: Ipv4Addr = host.parse().map_err(|_| err("validation", "Enter the router's address, like 192.168.8.1."))?;
    if !(ip.is_private() || (cfg!(debug_assertions) && ip.is_loopback())) {
        return Err(err("validation", "That isn't a home-network address."));
    }
    Ok(match port {
        Some(p) => format!("http://{ip}:{p}"),
        None => format!("http://{ip}"),
    })
}

pub struct Client {
    pub base: String,
    agent: ureq::Agent,
    /// Who signed in; changing the password has to send it back.
    username: std::sync::Mutex<String>,
}

impl Client {
    pub fn new(address: &str) -> Result<Client> {
        let agent = ureq::Agent::config_builder()
            .timeout_global(Some(Duration::from_secs(20)))
            .max_redirects(0)
            .proxy(None)
            .http_status_as_error(false)
            .build()
            .into();
        Ok(Client { base: base_url(address)?, agent, username: Default::default() })
    }

    fn post(&self, path: &str, params: &[(&str, &str)]) -> Result<Value> {
        let offline = |_| err("offline", "Can't reach the router. Check you're on its Wi-Fi.");
        let mut form = vec![("isTest", "false")];
        form.extend_from_slice(params);
        let mut res = self
            .agent
            .post(format!("{}{path}", self.base))
            .header("X-Requested-With", "XMLHttpRequest")
            .header("Referer", format!("{}/main.html", self.base))
            .send_form(form)
            .map_err(offline)?;
        let status = res.status().as_u16();
        let body = res.body_mut().read_to_string().map_err(offline)?;
        if status >= 400 {
            return Err(err("unsupported", format!("The router answered {status}. This model may not be supported.")));
        }
        serde_json::from_str(&body).map_err(|_| err("parse", "The router sent something unreadable."))
    }

    pub fn read_with(&self, cmds: &str, extra: &[(&str, &str)]) -> Result<Value> {
        let mut p = vec![("cmd", cmds)];
        if cmds.contains(',') {
            p.push(("multi_data", "1"));
        }
        p.extend_from_slice(extra);
        self.post("/goform/goform_get_cmd_process", &p)
    }

    pub fn read(&self, cmds: &str) -> Result<Value> {
        self.read_with(cmds, &[])
    }

    fn session_expired() -> Error {
        err("session", "Your router session expired. Please sign in again.")
    }

    /// A read that needs a signed-in session.
    pub fn authed(&self, cmds: &str) -> Result<Value> {
        // A lone command is asked for on its own, as the router's page does: lists such as
        // station_list come back empty when bundled with anything else.
        let alone = !cmds.contains(',');
        let v = self.read(&if alone { "loginfo".into() } else { format!("{cmds},loginfo") })?;
        if text(&v, "loginfo") != "ok" {
            return Err(Self::session_expired());
        }
        if alone { self.read(cmds) } else { Ok(v) }
    }

    pub fn action(&self, goform: &str, params: &[(&str, &str)]) -> Result<()> {
        // Newer firmware wants a token on writes; older firmware has none.
        let token = self.read("get_token").map(|v| text(&v, "token")).unwrap_or_default();
        let mut p = vec![("goformId", goform)];
        if !token.is_empty() {
            p.push(("CSRFToken", &token));
        }
        p.extend_from_slice(params);
        let result = text(&self.post("/goform/goform_set_cmd_process", &p)?, "result");
        match result.as_str() {
            "success" | "0" => Ok(()), // an empty reply proves nothing
            r if r.to_lowercase().contains("login") => Err(Self::session_expired()),
            _ => Err(err("rejected", "The router rejected that change.")),
        }
    }

    pub fn username(&self) -> String {
        self.username.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone()
    }

    /// Sends exactly one LOGIN request: the router locks after a few wrong tries.
    pub fn login(&self, username: &str, password: &str) -> Result<()> {
        let tries = |v: &Value| text(v, "psw_fail_num_str").parse::<u32>().ok();
        let locked = || err("locked", "Too many wrong passwords. The router is locked for a few minutes.");
        let before = self.read("psw_fail_num_str,login_lock_time")?;
        if tries(&before) == Some(0) {
            return Err(locked());
        }
        let token = self.read("get_token").map(|v| text(&v, "token")).unwrap_or_default();
        // Plain Base64 for both, as the router's own page sends them (config.PASSWORD_ENCODE).
        let pass = b64(password);
        let user = b64(username);
        let mut p = vec![("goformId", "LOGIN"), ("username", user.as_str()), ("password", pass.as_str())];
        if !token.is_empty() {
            p.push(("CSRFToken", &token));
        }
        let code = text(&self.post("/goform/goform_set_cmd_process", &p)?, "result");
        match code.as_str() {
            "0" | "4" => {
                *self.username.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = username.to_string();
                Ok(())
            }
            "2" => Err(err("rejected", "Someone else is signed in to the router. Sign out there, or wait a few minutes.")),
            "3" => match self.read("psw_fail_num_str,login_lock_time").ok().as_ref().and_then(tries) {
                Some(0) => Err(locked()),
                Some(n) => Err(err("auth", format!("Wrong username or password. Tries left before the router locks: {n}."))),
                None => Err(err("auth", "Wrong username or password.")),
            },
            _ => Err(err("auth", "The router didn't accept the sign-in.")),
        }
    }
}
