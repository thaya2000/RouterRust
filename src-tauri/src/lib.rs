pub mod client;
pub mod extra;
pub mod ping;
pub mod router;
pub mod saved;

use client::{err, Client, Result};
use serde_json::Value;
use std::sync::{Mutex, PoisonError};
use tauri::State;

/// One connection; holding the lock while a command runs also keeps requests one at a time.
#[derive(Default)]
struct App(Mutex<Option<Client>>);

fn with<T>(app: &State<App>, f: impl FnOnce(&Client) -> Result<T>) -> Result<T> {
    let guard = app.0.lock().unwrap_or_else(PoisonError::into_inner);
    f(guard.as_ref().ok_or_else(|| err("session", "Not connected."))?)
}

/// Declares commands that just forward to a function in `router`.
macro_rules! commands {
    ($($name:ident($($arg:ident: $ty:ty),*) -> $out:ty = $call:expr;)*) => {
        $(
            #[tauri::command(async)]
            fn $name(app: State<App>, $($arg: $ty),*) -> Result<$out> {
                with(&app, |c| ($call)(c))
            }
        )*
    };
}

commands! {
    overview() -> Value = router::overview;
    set_data(on: bool) -> () = |c| router::set_data(c, on);
    devices() -> Value = router::devices;
    set_blocked(mac: String, blocked: bool) -> () = |c| router::set_blocked(c, &mac, blocked);
    set_allow_mode(allow: bool, macs: Vec<String>) -> () = |c| router::set_allow_mode(c, allow, macs);
    wifi() -> Value = router::wifi;
    set_wifi(ssid: String, password: String) -> () = |c| router::set_wifi(c, &ssid, &password);
    set_wifi_enabled(on: bool) -> () = |c| router::set_wifi_enabled(c, on);
    set_wifi_security(security: String, hidden: bool) -> () = |c| router::set_wifi_security(c, &security, hidden);
    set_wifi_channel(channel: u8) -> () = |c| router::set_wifi_channel(c, channel);
    start_wps() -> () = |c| router::start_wps(c);
    guest() -> Value = router::guest;
    set_guest(on: bool, ssid: String, password: String) -> () = |c| router::set_guest(c, on, &ssid, &password);
    messages() -> Value = router::messages;
    send_sms(number: String, body: String, time: String) -> () = |c| router::send_sms(c, &number, &body, &time);
    delete_sms(ids: Vec<String>) -> () = |c| router::delete_sms(c, &ids);
    read_sms(ids: Vec<String>) -> () = |c| router::read_sms(c, &ids);
    internet() -> Value = router::internet;
    set_mode(mode: String) -> () = |c| router::set_mode(c, &mode);
    set_limit(on: bool, gb: f64, alert: u32) -> () = |c| router::set_limit(c, on, gb, alert);
    security() -> Value = router::security;
    add_site(site: String) -> () = |c| router::add_site(c, &site);
    remove_site(index: u32, site: String) -> () = |c| router::remove_site(c, index, &site);
    set_upnp(on: bool) -> () = |c| router::set_upnp(c, on);
    set_dmz(on: bool, ip: String) -> () = |c| router::set_dmz(c, on, &ip);
    set_forwarding(on: bool) -> () = |c| router::set_forwarding(c, on);
    add_forward(ip: String, start: u16, end: u16, protocol: String, note: String) -> () = |c| router::add_forward(c, &ip, start, end, &protocol, &note);
    remove_forward(index: u32, ip: String, start: String) -> () = |c| router::remove_forward(c, index, &ip, &start);
    reboot() -> () = router::reboot;
    ussd(code: String, reply: bool) -> Value = |c| extra::ussd(c, &code, reply);
    ussd_cancel() -> () = extra::ussd_cancel;
    apn() -> Value = extra::apn;
    use_apn(index: Option<usize>) -> () = |c| extra::use_apn(c, index);
    add_apn(name: String, apn: String, user: String, password: String) -> () = |c| extra::add_apn(c, &name, &apn, &user, &password);
    delete_apn(index: usize) -> () = |c| extra::delete_apn(c, index);
    parental() -> Value = extra::parental;
    set_child(mac: String, child: bool) -> () = |c| extra::set_child(c, &mac, child);
    set_blocked_hours(week: Vec<Vec<u8>>) -> () = |c| extra::set_blocked_hours(c, &week);
    add_allowed_site(name: String, site: String) -> () = |c| extra::add_allowed_site(c, &name, &site);
    remove_allowed_site(id: String) -> () = |c| extra::remove_allowed_site(c, &id);
}

/// A changed password makes the saved one wrong, so it is dropped.
#[tauri::command(async)]
fn change_password(app: State<App>, current: String, next: String) -> Result<()> {
    with(&app, |c| router::change_password(c, &current, &next))?;
    saved::forget(saved::RESOURCE);
    Ok(())
}

#[tauri::command(async)]
fn connect(app: State<App>, address: String) -> Result<String> {
    let c = Client::new(&address)?;
    let probe = c.read("network_provider,modem_main_state")?;
    if probe.get("network_provider").is_none() && probe.get("modem_main_state").is_none() {
        return Err(err("unsupported", "Something answered, but it isn't a supported router."));
    }
    let base = c.base.clone();
    *app.0.lock().unwrap_or_else(PoisonError::into_inner) = Some(c);
    Ok(base)
}

#[tauri::command(async)]
fn login(app: State<App>, address: String, username: String, password: String, remember: bool) -> Result<()> {
    with(&app, |c| c.login(&username, &password))?;
    if remember {
        // Signing in worked; failing to remember it shouldn't undo that.
        let router = saved::router_mac(address.trim());
        let _ = saved::save(saved::RESOURCE, address.trim(), &username, &password, &router);
    }
    Ok(())
}

/// What the sign-in screen may know. The password never goes to the page.
#[tauri::command(async)]
fn hello() -> Value {
    let available = saved::hello_available();
    let entry = saved::get(saved::RESOURCE).map(|s| serde_json::json!({ "address": s.address, "username": s.username }));
    serde_json::json!({ "available": available, "saved": entry })
}

#[tauri::command(async)]
fn login_saved(app: State<App>) -> Result<()> {
    let entry = saved::get(saved::RESOURCE).ok_or_else(|| err("saved", "No sign-in is saved."))?;
    let base = connect(app.clone(), entry.address.clone())?;
    if !entry.router.is_empty() && saved::router_mac(&base) != entry.router {
        return Err(err("saved", "This doesn't look like the router you saved. Sign in by typing your password, and only on your own network."));
    }
    let password = entry.password()?;
    with(&app, |c| c.login(&entry.username, &password)).inspect_err(|e| {
        // A stale password must not use up the router's few tries a second time.
        if e.code == "auth" {
            saved::forget(saved::RESOURCE);
        }
    })
}

#[tauri::command(async)]
fn forget_saved() {
    saved::forget(saved::RESOURCE);
}

#[tauri::command(async)]
fn logout(app: State<App>) -> Result<()> {
    with(&app, |c| c.action("LOGOUT", &[]))
}

#[tauri::command(async)]
fn ping(host: String) -> Result<ping::Reply> {
    ping::once(&host)
}

pub fn run() {
    tauri::Builder::default()
        .manage(App::default())
        .invoke_handler(tauri::generate_handler![
            connect, login, login_saved, hello, forget_saved, logout, overview, set_data, devices, set_blocked, set_allow_mode, wifi, set_wifi, set_wifi_enabled, set_wifi_security, set_wifi_channel, start_wps, guest, set_guest,
            messages, send_sms, delete_sms, read_sms, internet, set_mode, set_limit, security, add_site, remove_site, set_upnp, set_dmz,
            set_forwarding, add_forward, remove_forward, change_password, reboot, ping, ussd, ussd_cancel, apn, use_apn, add_apn, delete_apn, parental, set_child,
            set_blocked_hours, add_allowed_site, remove_allowed_site
        ])
        .build(tauri::generate_context!())
        .expect("failed to start")
        .run(|handle, event| {
            // Free the router's single login slot when the app closes.
            if let tauri::RunEvent::Exit = event {
                use tauri::Manager;
                if let Some(c) = handle.state::<App>().0.try_lock().ok().as_ref().and_then(|g| g.as_ref()) {
                    let _ = c.action("LOGOUT", &[]);
                }
            }
        });
}
