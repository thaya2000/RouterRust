import { Copy, Dices, EyeOff, Link2, Radio, ShieldCheck, Users, Wifi as WifiIcon, WifiOff } from "lucide-react";
import { useContext, useEffect, useState, type FormEvent } from "react";
import QRCode from "qrcode";
import { api, type Guest, type Wifi } from "../api";
import { Button, Card, Empty, Field, Page, Shell, Switch, useAction, useLoad } from "../ui";

/** Easy to read aloud: no 0/O or 1/l/I. */
const randomPassword = () => {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  return [...crypto.getRandomValues(new Uint32Array(12))].map((n) => abc[n % abc.length]).join("");
};

function Qr({ ssid, password, open }: { ssid: string; password: string; open?: boolean }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const esc = (s: string) => s.replace(/([\\;,:"])/g, "\\$1");
    QRCode.toDataURL(`WIFI:T:${open ? "nopass" : "WPA"};S:${esc(ssid)};P:${esc(password)};;`, { margin: 1, width: 320 }).then(setUrl);
  }, [ssid, password, open]);
  return url ? (
    <figure className="qr">
      <img src={url} alt={`QR code to join ${ssid}`} />
      <figcaption>Scan with a phone camera to join</figcaption>
    </figure>
  ) : null;
}

function Editor({ name, password, busy, onSave }: { name: string; password: string; busy: boolean; onSave(ssid: string, password: string): void }) {
  const [ssid, setSsid] = useState(name);
  const [pass, setPass] = useState(password);
  useEffect(() => { setSsid(name); setPass(password); }, [name, password]);
  const { toast } = useContext(Shell);
  const changed = ssid !== name || pass !== password;
  const copy = () => navigator.clipboard.writeText(password).then(() => toast("Password copied"), () => toast("Couldn't copy the password", true));
  const submit = (e: FormEvent) => { e.preventDefault(); onSave(ssid, pass); };
  return (
    <form onSubmit={submit} className="form">
      <Field label="Network name" value={ssid} maxLength={32} required onChange={(e) => setSsid(e.target.value)} />
      <Field label="Password" type="password" value={pass} minLength={8} maxLength={63} required onChange={(e) => setPass(e.target.value)} />
      <div className="actions">
        <Button variant="ghost" className="start" onClick={copy} disabled={!password}><Copy size={15} />Copy</Button>
        <Button variant="ghost" onClick={() => setPass(randomPassword())}><Dices size={15} />Generate</Button>
        <Button type="submit" variant="primary" busy={busy} disabled={!changed}>Save</Button>
      </div>
    </form>
  );
}

export function WifiScreen() {
  const { data, error, reload } = useLoad(async () => ({ main: await api<Wifi>("wifi"), guest: await api<Guest>("guest") }));
  const { busy, run } = useAction();
  const { confirm } = useContext(Shell);

  const drops = (title: string) =>
    confirm({ title, body: "The Wi-Fi restarts and devices disconnect for a moment. If you're on Wi-Fi, reconnect and then continue.", action: "Apply" });

  const act = async (key: string, title: string, command: string, args: Record<string, unknown>) => {
    if (!(await drops(title))) return;
    await run(key, () => api(command, args), "Wi-Fi updated");
    reload();
  };

  const toggleMain = async (on: boolean) => {
    if (!on && !(await confirm({ title: "Turn Wi-Fi off?", body: "Wireless devices, maybe including this one, disconnect. You'd need a cable to turn it back on.", action: "Turn off", danger: true }))) return;
    await run("power", () => api("set_wifi_enabled", { on }), on ? "Wi-Fi is on" : "Wi-Fi is off");
    reload();
  };

  // Changes that restart the radio ask first.
  const security = (auth: string, hidden: boolean) => act("security", "Change Wi-Fi security?", "set_wifi_security", { security: auth, hidden });
  const pair = async () => {
    if (!(await confirm({ title: "Start WPS pairing?", body: "For about two minutes, a nearby device can join without the password. Start WPS on that device now.", action: "Start" }))) return;
    await run("wps", () => api("start_wps"), "WPS is pairing for two minutes");
  };

  return (
    <Page title="Wi-Fi" subtitle="Names, passwords and QR codes to share" error={error} loading={!data}>
      {data && (
        <>
          <div className="networks">
            <Card className="network">
              <div className="network-head">
                <span className="tile big teal"><WifiIcon size={18} /></span>
                <div><h2>Home network</h2><p>Your main Wi-Fi</p></div>
                <Switch label="Wi-Fi" on={data.main.enabled} busy={busy === "power"} onChange={toggleMain} />
              </div>
              {data.main.enabled ? (
                <>
                  <Qr ssid={data.main.ssid} password={data.main.password} open={data.main.open} />
                  <Editor name={data.main.ssid} password={data.main.password} busy={busy === "main"} onSave={(ssid, password) => act("main", "Save Wi-Fi settings?", "set_wifi", { ssid, password })} />
                </>
              ) : <Empty icon={<WifiOff size={32} />}>Wi-Fi is off.</Empty>}
            </Card>
            <Card className="network">
              <div className="network-head">
                <span className="tile big purple"><Users size={18} /></span>
                <div><h2>Guest network</h2><p>For visitors</p></div>
                <Switch
                  label="Guest network"
                  on={data.guest.enabled}
                  busy={busy === "guest"}
                  onChange={(on) => act("guest", on ? "Turn on the guest network?" : "Turn off the guest network?", "set_guest", {
                    on,
                    ssid: data.guest.ssid || `${data.main.ssid} Guest`.slice(0, 32),
                    password: data.guest.password || randomPassword(),
                  })}
                />
              </div>
              {data.guest.enabled ? (
                <>
                  <Qr ssid={data.guest.ssid} password={data.guest.password} />
                  <Editor name={data.guest.ssid} password={data.guest.password} busy={busy === "guest"} onSave={(ssid, password) => act("guest", "Save guest settings?", "set_guest", { on: true, ssid, password })} />
                </>
              ) : <Empty icon={<Users size={32} />}>Turn it on to give visitors their own name and password.</Empty>}
            </Card>
          </div>
          {data.main.enabled && (
            <div className="wifi-options">
              <Card>
                <h2><ShieldCheck size={16} />Security</h2>
                <select aria-label="Security type" value={data.main.security} disabled={busy === "security"} onChange={(e) => security(e.target.value, data.main.hidden)}>
                  {!["WPA2PSK", "WPAPSKWPA2PSK"].includes(data.main.security) && <option value={data.main.security}>{data.main.open ? "No password" : data.main.security}</option>}
                  <option value="WPA2PSK">WPA2 (best)</option>
                  <option value="WPAPSKWPA2PSK">WPA and WPA2</option>
                </select>
                <p>How the password protects your Wi-Fi</p>
              </Card>
              <Card>
                <h2><EyeOff size={16} />Hide network</h2>
                <Switch label="Hide network name" on={data.main.hidden} busy={busy === "security"} onChange={(hidden) => security(data.main.open ? "WPA2PSK" : data.main.security, hidden)} />
                <p>Devices must type the name to join</p>
              </Card>
              <Card>
                <h2><Radio size={16} />Channel</h2>
                <select aria-label="Wi-Fi channel" value={data.main.channel} disabled={busy === "channel"} onChange={(e) => act("channel", "Change channel?", "set_wifi_channel", { channel: Number(e.target.value) })}>
                  <option value={0}>Automatic</option>
                  {Array.from({ length: Math.max(11, data.main.channel) }, (_, i) => <option key={i} value={i + 1}>Channel {i + 1}</option>)}
                </select>
                <p>Try another if Wi-Fi is slow</p>
              </Card>
              <Card>
                <h2><Link2 size={16} />WPS</h2>
                <Button busy={busy === "wps"} disabled={data.main.hidden || data.main.open} onClick={pair}>Start pairing</Button>
                <p>Join without typing the password</p>
              </Card>
            </div>
          )}
        </>
      )}
    </Page>
  );
}
