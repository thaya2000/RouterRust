import { Cable, Laptop, MonitorSmartphone, ShieldCheck, Smartphone } from "lucide-react";
import { useContext } from "react";
import { api, type Device, type Devices as Data } from "../api";
import { Button, Card, Empty, Page, Row, Shell, Switch, useAction, useLoad } from "../ui";

export function Devices() {
  const { data, error, reload } = useLoad(() => api<Data>("devices"), 5000);
  const { busy, run } = useAction();
  const { confirm } = useContext(Shell);
  const name = (d: Device) => d.name || "Unnamed device";

  const block = async (d: Device) => {
    if (!d.blocked && !(await confirm({
      title: `Block ${name(d)}?`,
      body: "It will be removed from your Wi-Fi. If this is the computer you're using now, you'll lose access to the router.",
      action: "Block",
      danger: true,
    }))) return;
    await run(d.mac, () => api("set_blocked", { mac: d.mac, blocked: !d.blocked }), d.blocked ? "Device allowed" : "Device blocked");
    reload();
  };

  const mode = async (allow: boolean) => {
    const macs = allow ? data!.devices.filter((d) => d.online && !d.wired && !d.blocked).map((d) => d.mac) : [];
    if (!(await confirm({
      title: allow ? "Allow only these devices?" : "Let any device join?",
      body: allow
        ? `Only the ${macs.length} Wi-Fi devices online now will be able to join. New devices are refused.`
        : "Anyone with the Wi-Fi password can join again.",
      action: allow ? "Allow only these" : "Allow anyone",
    }))) return;
    await run("mode", () => api("set_allow_mode", { allow, macs }), "Saved");
    reload();
  };

  // Online first, then blocked, then the ones that are away.
  const rank = (d: Device) => (d.blocked ? 1 : d.online ? 0 : 2);
  const state = [["Online", "good"], ["Blocked", "bad"], ["Offline", ""]];

  const row = (d: Device) => {
    const Icon = d.wired ? Cable : /phone|pixel|iphone|galaxy|redmi|android/i.test(d.name) ? Smartphone : Laptop;
    const [label, tone] = state[rank(d)];
    return (
      <tr key={d.mac} className={d.online ? "" : "off"}>
        <td>
          <div className="who">
            <span className={`tile big ${d.blocked ? "red" : d.wired ? "teal" : "blue"}`}><Icon size={18} /></span>
            <span><strong>{name(d)}</strong><small>{d.wired ? "Cable" : "Wi-Fi"}</small></span>
          </div>
        </td>
        <td className="mono">{d.ip || "–"}</td>
        <td className="mono">{d.mac}</td>
        <td><span className={`chip ${tone}`}>{label}</span></td>
        <td className="act">{!d.wired && <Button variant={d.blocked ? "" : "danger"} busy={busy === d.mac} onClick={() => block(d)}>{d.blocked ? "Allow" : "Block"}</Button>}</td>
      </tr>
    );
  };

  return (
    <Page title="Devices" subtitle={data && `${data.devices.filter((d) => d.online).length} online`} error={error} loading={!data}>
      {data && (
        <>
          {!data.devices.length && <Card><Empty icon={<MonitorSmartphone size={32} />}>No devices are connected.</Empty></Card>}
          <Card className="device-table">
            {data.devices.length ? (
              <table>
                <thead><tr><th>Device</th><th>IP address</th><th>MAC address</th><th>Status</th><th><span className="sr">Actions</span></th></tr></thead>
                <tbody>{[...data.devices].sort((a, b) => rank(a) - rank(b)).map(row)}</tbody>
              </table>
            ) : <Empty icon={<MonitorSmartphone size={32} />}>No devices are connected.</Empty>}
          </Card>
          <Card className="list">
            <Row icon={<ShieldCheck size={18} />} tint="green" title="Only allow known devices" note="Refuse every Wi-Fi device that isn't on the list.">
              <Switch label="Only allow known devices" on={data.allowMode} busy={busy === "mode"} onChange={mode} />
            </Row>
          </Card>
        </>
      )}
    </Page>
  );
}
