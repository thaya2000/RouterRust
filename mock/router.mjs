// A fake of the router's goform endpoints, for development and tests.
// Run: node mock/router.mjs [port]   Sign in: admin / "admin-test" (made-up test values).
import { createServer } from "node:http";

const PASSWORD = "admin-test";
const b64 = (s) => Buffer.from(s).toString("base64");
const hex = (s) => [...Array(s.length).keys()].map((i) => s.charCodeAt(i).toString(16).padStart(4, "0").toUpperCase()).join("");

let loggedIn = false;
let tries = 5;
let smsStatus = "3";
let nextId = 4;
let messages = [
  { id: "3", number: "Dialog", content: hex("Your data package renews tomorrow."), date: "26,12,22,09,15,00,+22", tag: "1" },
  { id: "2", number: "+94771234567", content: hex("Are you home? 😊"), date: "26,12,21,18,40,12,+22", tag: "0" },
  { id: "1", number: "+94771234567", content: hex("On my way."), date: "26,12,21,18,42,00,+22", tag: "2" },
];
let forwards = ["192.168.8.105,8080,8080,1,Web server"];
let sites = ["example-ads.com"];
const state = {
  network_provider: "Dialog", network_type: "LTE", modem_main_state: "modem_init_complete", signalbar: "3",
  lte_rsrp: "-102", lte_rsrq: "-9", lte_sinr: "25", lte_band: "40", ppp_status: "ppp_connected", msisdn: "+94770000000", wan_ipaddr: "10.0.0.42",
  realtime_time: "93784", monthly_rx_bytes: String(18.4e9), monthly_tx_bytes: String(2.1e9), sta_count: "2", lan_station_count: "0",
  wa_inner_version: "MOCK_CPE_V1", hardware_version: "1.0", SSID1: "Dialog 4G 468", AuthMode: "WPA2PSK", HideSSID: "0",
  Channel: "0", WirelessMode: "4", CountryCode: "LK", HT_MCS: "0", MAX_Access_num: "8", NoForwarding: "0", WPAPSK1_encode: b64("home-wifi-pass"), wifiEnabled: "1", wifi_cur_state: "1",
  m_ssid_enable: "0", tz_ssid2_enable: "0", SSID2: "Dialog Guest", AuthMode2: "WPA2PSK", HideSSID2: "0", MAX_Access_num2: "4",
  WPAPSK2_encode: b64("guest-pass-123"), ACL_mode: "2", wifi_mac_black_list: "", wifi_mac_white_list: "",
  net_select: "NETWORK_auto", data_volume_limit_switch: "0", data_volume_limit_unit: "data", data_volume_limit_size: "50_1024",
  data_volume_alert_percent: "80", data_remind_sms_switch: "1", data_remind_sms_number: "0771234567", data_remind_sms_content: "Data low", upnpEnabled: "1", DMZEnable: "0", DMZIPAddress: "", PortForwardEnable: "1",
};
state.apn_mode = "auto"; state.profile_name = "Dialog"; state.apn_num_preset = "1";
state.APN_config0 = "Dialog($)ppinternet($)manual($)($)none($)($)($)IP($)auto($)($)auto($)($)";
let children = [];
let allowed = [{ id: "1", name: "School", site: "https://example.edu" }];
let ussdReply = "";
const stations = [
  { mac_addr: "A4:83:E7:11:22:33", hostname: "Thaya-Laptop", ip_addr: "192.168.8.101" },
  { mac_addr: "F0:18:98:44:55:66", hostname: "Pixel-Phone", ip_addr: "192.168.8.102" },
];

function read(q) {
  const cmds = (q.get("cmd") ?? "").split(",");
  const out = {};
  for (const c of cmds) {
    const open = ["network_provider", "network_type", "modem_main_state", "signalbar"].includes(c);
    if (cmds.length > 1 && ["station_list", "lan_station_list", "childGroupList", "site_white_list"].includes(c)) out[c] = "";
    else if (c === "loginfo") out.loginfo = loggedIn ? "ok" : "";
    else if (c === "psw_fail_num_str") out[c] = String(tries);
    else if (c === "login_lock_time") out[c] = "300";
    else if (c === "get_token") out.token = "";
    else if (!loggedIn && !open) out[c] = "";
    else if (c === "station_list") out[c] = stations;
    else if (c === "childGroupList") out.devices = children;
    else if (c === "site_white_list") out.siteList = allowed;
    else if (c === "ussd_write_flag") out[c] = "16";
    else if (c === "ussd_data") out[c] = hex(ussdReply);
    else if (c === "ussd_action") out[c] = ussdReply.startsWith("1.") ? "1" : "0";
    else if (c === "lan_station_list") out[c] = [];
    else if (c === "sms_data_total") out.messages = messages;
    else if (c === "sms_cmd_status_info") out.sms_cmd_status_result = smsStatus;
    else if (c === "sms_unread_num") out[c] = String(messages.filter((m) => m.tag === "1").length);
    else if (c === "websURLFilters") out[c] = sites.join(";");
    else if (c.startsWith("PortForwardRules_")) out[c] = forwards[Number(c.split("_")[1])] ?? "";
    else if (c === "realtime_rx_thrpt") out[c] = String(Math.round(process.env.MOCK_IDLE ? 300 + Math.random() * 900 : 1e6 + Math.random() * 2e6));
    else if (c === "realtime_tx_thrpt") out[c] = String(Math.round(process.env.MOCK_IDLE ? 3000 + Math.random() * 6000 : 1e5 + Math.random() * 3e5));
    else out[c] = state[c] ?? "";
  }
  return out;
}

function write(q) {
  const id = q.get("goformId");
  const p = Object.fromEntries(q);
  if (id === "LOGIN") {
    if (tries === 0) return { result: "3" };
    if (p.username !== b64("admin") || p.password !== b64(PASSWORD)) return tries--, { result: "3" };
    loggedIn = true;
    tries = 5;
    return { result: "0" };
  }
  if (!loggedIn) return { result: "login_required" };
  const ok = { result: "success" };
  const indexes = (s) => s.split(";").filter(Boolean);
  switch (id) {
    case "LOGOUT": loggedIn = false; return ok;
    case "CONNECT_NETWORK": state.ppp_status = "ppp_connected"; return ok;
    case "DISCONNECT_NETWORK": state.ppp_status = "ppp_disconnected"; return ok;
    case "WIFI_MAC_FILTER":
      state.ACL_mode = p.ACL_mode;
      for (const k of ["wifi_mac_black_list", "wifi_mac_white_list"]) if (k in p) state[k] = p[k];
      return ok;
    case "WIFI_WPS_SET": return ok;
    case "SET_WIFI_SSID1_SETTINGS": state.HideSSID = p.broadcastSsidEnabled; state.SSID1 = p.ssid; state.WPAPSK1_encode = p.passphrase; state.AuthMode = p.security_mode; return ok;
    case "SET_WIFI_SSID4_SETTINGS": state.SSID2 = p.ssid; state.WPAPSK2_encode = p.passphrase; state.AuthMode2 = p.security_mode; return ok;
    case "SET_WIFI_INFO":
      if ("selectedChannel" in p) state.Channel = p.selectedChannel;
      if ("m_ssid_enable" in p) state.m_ssid_enable = p.m_ssid_enable;
      if ("wifiEnabled" in p) state.wifiEnabled = state.wifi_cur_state = p.wifiEnabled;
      return ok;
    case "SET_WIFI_INFO2": state.tz_ssid2_enable = p.wifiEnabled; return ok;
    case "SEND_SMS": messages.unshift({ id: String(nextId++), number: p.Number, content: p.MessageBody, date: p.sms_time.replaceAll(";", ","), tag: "2" }); return ok;
    case "DELETE_SMS": messages = messages.filter((m) => !indexes(p.msg_id).includes(m.id)); return ok;
    case "SET_MSG_READ": for (const m of messages) if (indexes(p.msg_id).includes(m.id)) m.tag = p.tag; return ok;
    case "SET_BEARER_PREFERENCE": state.net_select = p.BearerPreference; return ok;
    case "DATA_LIMIT_SETTING": for (const k of Object.keys(p)) if (k.startsWith("data_")) state[k] = p[k]; return ok;
    case "URL_FILTER_ADD": sites.push(p.addURLFilter); return ok;
    case "URL_FILTER_DELETE": sites.splice(Number(indexes(p.url_filter_delete_id)[0]), 1); return ok;
    case "UPNP_SETTING": state.upnpEnabled = p.upnp_setting_option; return ok;
    case "DMZ_SETTING": state.DMZEnable = p.DMZEnabled; state.DMZIPAddress = p.DMZIPAddress ?? ""; return ok;
    case "VIRTUAL_SERVER": state.PortForwardEnable = p.PortForwardEnable; return ok;
    case "FW_FORWARD_ADD":
      forwards.push([p.ipAddress, p.portStart, p.portEnd, { TCP: "1", UDP: "2", "TCP&UDP": "3" }[p.protocol], p.comment].join(","));
      return ok;
    case "FW_FORWARD_DEL": forwards.splice(Number(indexes(p.delete_id)[0]), 1); return ok;
    case "CHANGE_PASSWORD": return p.oldPassword === b64(PASSWORD) ? ok : { result: "failure" };
    case "USSD_PROCESS": ussdReply = p.USSD_operator === "ussd_reply" ? "Your balance is Rs. 250.00" : "1. Check balance\n2. Data packages"; return ok;
    case "APN_PROC_EX": {
      if (state.ppp_status !== "ppp_disconnected") return { result: "failure" };
      if (p.apn_action === "save") state[`APN_config${p.index}`] = [p.profile_name, p.wan_apn, "manual", "", p.ppp_auth_mode, p.ppp_username, p.ppp_passwd, p.pdp_type].join("($)");
      else if (p.apn_action === "delete") state[`APN_config${p.index}`] = "";
      else {
        state.apn_mode = p.apn_mode;
        if (p.apn_mode === "manual") state.profile_name = state[`APN_config${p.index}`].split("($)")[0];
      }
      return ok;
    }
    case "ADD_DEVICE": children.push({ mac: p.mac, hostname: stations.find((s) => s.mac_addr === p.mac)?.hostname ?? "" }); return ok;
    case "DEL_DEVICE": children = children.filter((d) => d.mac !== p.mac); return ok;
    case "SAVE_TIME_LIMITED": state.time_limited = p.time_limited; return ok;
    case "ADD_WHITE_SITE": allowed.push({ id: String(nextId++), name: p.name, site: p.site }); return ok;
    case "REMOVE_WHITE_SITE": allowed = allowed.filter((s) => !p.ids.split(",").includes(s.id)); return ok;
    case "REBOOT_DEVICE": loggedIn = false; return ok;
    default: return { result: "failure" };
  }
}

const server = createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    const q = new URLSearchParams(body);
    const out = req.url.includes("goform_get") ? read(q) : req.url.includes("goform_set") ? write(q) : null;
    res.writeHead(out ? 200 : 404, { "Content-Type": "application/json" });
    res.end(JSON.stringify(out ?? {}));
  });
});
server.listen(Number(process.argv[2] ?? 8088), "127.0.0.1", () => console.log(`mock router on http://127.0.0.1:${server.address().port}`));
