import { ArrowLeftRight, Ban, Globe, Plug, ShieldAlert, Trash2 } from "lucide-react";
import { useContext, useEffect, useState, type FormEvent } from "react";
import { api, type Security as Data } from "../api";
import { Button, Card, Empty, Field, Page, Row, Shell, Switch, useAction, useLoad } from "../ui";

export function Security() {
  const { data, error, reload } = useLoad(() => api<Data>("security"));
  const { busy, run } = useAction();
  const { confirm } = useContext(Shell);
  const [site, setSite] = useState("");
  const [dmzIp, setDmzIp] = useState("");
  const [rule, setRule] = useState({ ip: "", start: "", end: "", protocol: "TCP", note: "" });
  useEffect(() => setDmzIp(data?.dmzIp ?? ""), [data?.dmzIp]);

  const act = async (key: string, command: string, args: Record<string, unknown>, done = "Saved") => {
    const ok = await run(key, () => api(command, args), done);
    reload();
    return ok;
  };

  const addSite = async (e: FormEvent) => {
    e.preventDefault();
    if (await act("site", "add_site", { site }, "Website blocked")) setSite("");
  };

  const dmz = async (on: boolean) => {
    if (on && !(await confirm({ title: "Expose this device to the internet?", body: `All incoming connections go to ${dmzIp}, with no firewall in between.`, action: "Turn on DMZ", danger: true }))) return;
    await act("dmz", "set_dmz", { on, ip: dmzIp });
  };

  const addForward = async (e: FormEvent) => {
    e.preventDefault();
    const start = Number(rule.start);
    if (await act("forward", "add_forward", { ...rule, start, end: Number(rule.end) || start }, "Port opened")) setRule({ ...rule, start: "", end: "", note: "" });
  };

  const edit = (key: keyof typeof rule) => (e: { target: { value: string } }) => setRule({ ...rule, [key]: e.target.value });

  return (
    <Page title="Security" subtitle="What is blocked and what is open" error={error} loading={!data}>
      {data && (
        <>
          <div className="guard">
            {([
              ["Blocked sites", data.sites.length ? String(data.sites.length) : "None", Ban, data.sites.length > 0],
              ["Open ports", data.forwarding && data.forwards.length ? String(data.forwards.length) : "None", ArrowLeftRight, !data.forwarding || !data.forwards.length],
              ["UPnP", data.upnp ? "On" : "Off", Plug, !data.upnp],
              ["DMZ", data.dmz ? "On" : "Off", ShieldAlert, !data.dmz],
            ] as const).map(([label, value, Icon, calm]) => (
              <Card key={label} className={calm ? "calm" : "open"}>
                <Icon size={18} aria-hidden />
                <span><small>{label}</small><strong>{value}</strong></span>
              </Card>
            ))}
          </div>
          <div className="guard-pair">
          <Card title="Blocked websites" hint="Blocked for every device on your network">
            {data.sites.length === 0 && <Empty icon={<Ban size={28} />}>No websites are blocked.</Empty>}
            {data.sites.map((s, index) => (
              <Row key={s + index} title={s} tint="red" icon={<Globe size={18} />}>
                <Button variant="ghost" className="icon" aria-label={`Unblock ${s}`} busy={busy === `site${index}`} onClick={() => act(`site${index}`, "remove_site", { index, site: s }, "Website unblocked")}><Trash2 size={15} /></Button>
              </Row>
            ))}
            <form className="inline" onSubmit={addSite}>
              <Field label="Website" placeholder="youtube.com" value={site} onChange={(e) => setSite(e.target.value)} required />
              <Button type="submit" busy={busy === "site"}>Block</Button>
            </form>
          </Card>

          <div className="guard-stack">
          <Card className="list">
            <Row icon={<Plug size={18} />} tint="purple" title="UPnP" note="Lets apps and consoles open ports by themselves.">
              <Switch label="UPnP" on={data.upnp} busy={busy === "upnp"} onChange={(on) => act("upnp", "set_upnp", { on })} />
            </Row>
          </Card>

          <Card title="DMZ" hint="Exposes one device completely. Leave off unless you know you need it." side={<Switch label="DMZ" on={data.dmz} busy={busy === "dmz"} onChange={dmz} />}>
            <Field label="Device address" placeholder="192.168.8.105" value={dmzIp} onChange={(e) => setDmzIp(e.target.value)} disabled={data.dmz} />
          </Card>
          </div>
          </div>

          <Card title="Port forwarding" hint="Let the internet reach a device, for games or servers" side={<Switch label="Port forwarding" on={data.forwarding} busy={busy === "forwarding"} onChange={(on) => act("forwarding", "set_forwarding", { on })} />}>
            {data.forwarding && (
              <>
                {data.forwards.map((f) => (
                  <Row key={f.id} tint="blue" icon={<ArrowLeftRight size={18} />} title={f.note || `Port ${f.start}`} note={`${f.ip}, port ${f.start === f.end ? f.start : `${f.start} to ${f.end}`}, ${f.protocol}`}>
                    <Button variant="ghost" className="icon" aria-label="Remove rule" busy={busy === `rule${f.id}`} onClick={() => act(`rule${f.id}`, "remove_forward", { index: f.id, ip: f.ip, start: f.start }, "Rule removed")}><Trash2 size={15} /></Button>
                  </Row>
                ))}
                <form className="inline" onSubmit={addForward}>
                  <Field label="Device address" placeholder="192.168.8.105" value={rule.ip} onChange={edit("ip")} required />
                  <Field label="From port" type="number" min="1" max="65535" value={rule.start} onChange={edit("start")} required />
                  <Field label="To port" type="number" min="1" max="65535" value={rule.end} onChange={edit("end")} placeholder="same" />
                  <label className="field">
                    <span>Type</span>
                    <select value={rule.protocol} onChange={edit("protocol")}>
                      <option>TCP</option>
                      <option>UDP</option>
                      <option value="TCP&UDP">Both</option>
                    </select>
                  </label>
                  <Field label="Note" maxLength={32} value={rule.note} onChange={edit("note")} />
                  <Button type="submit" busy={busy === "forward"}>Add</Button>
                </form>
              </>
            )}
          </Card>
        </>
      )}
    </Page>
  );
}
