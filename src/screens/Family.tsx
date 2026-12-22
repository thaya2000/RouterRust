import { Globe, Laptop, MonitorSmartphone, Smartphone, Trash2 } from "lucide-react";
import { Fragment, useContext, useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "../api";
import { Button, Card, Empty, Field, Page, Row, Shell, Switch, useAction, useLoad } from "../ui";

type Data = { children: { mac: string; name: string }[]; sites: { id: string; name: string; site: string }[]; blocked: number[][] };
type Device = { mac: string; name: string; online: boolean };

// Monday first on screen; the router counts Sunday as day 0.
const DAYS = [["Mon", 1], ["Tue", 2], ["Wed", 3], ["Thu", 4], ["Fri", 5], ["Sat", 6], ["Sun", 0]] as const;
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const clock = (h: number) => `${h % 12 || 12} ${h < 12 || h === 24 ? "am" : "pm"}`;

/** A day's offline hours in words, such as "12 am to 6 am, 10 pm to 12 am". */
const spans = (hours: number[]) => {
  if (!hours.length) return "Always online";
  if (hours.length === 24) return "Offline all day";
  return HOURS.filter((h) => hours.includes(h) && !hours.includes(h - 1))
    .map((from) => {
      let to = from;
      while (hours.includes(to)) to++;
      return `${clock(from)} to ${clock(to)}`;
    })
    .join(", ");
};

// Ready-made timetables, indexed like the router's week (Sunday first).
const NIGHT = [22, 23, 0, 1, 2, 3, 4, 5];
const PRESETS: [string, number[][]][] = [
  ["Every night", Array.from({ length: 7 }, () => NIGHT)],
  ["School nights", Array.from({ length: 7 }, (_, day) => (day < 5 ? NIGHT : []))],
  ["Clear all", Array.from({ length: 7 }, () => [])],
];

export function Family() {
  const { data, error, reload } = useLoad(async () => {
    const [rules, seen] = await Promise.all([api<Data>("parental"), api<{ devices: Device[] }>("devices")]);
    return { ...rules, devices: seen.devices };
  });
  const { busy, run } = useAction();
  const { confirm } = useContext(Shell);
  const [week, setWeek] = useState<number[][]>([]);
  const [site, setSite] = useState({ name: "", site: "https://" });

  useEffect(() => { if (data) setWeek(data.blocked); }, [data]);

  const act = async (key: string, command: string, args: Record<string, unknown>, done: string) => {
    const ok = await run(key, () => api(command, args), done);
    reload();
    return ok;
  };

  const add = async (d: Pick<Device, "mac" | "name">) => {
    if (!(await confirm({ title: `Treat ${d.name || d.mac} as a child's device?`, body: "The offline hours and allowed sites below will apply to it. Don't add this PC by mistake.", action: "Add" }))) return;
    act(d.mac, "set_child", { mac: d.mac, child: true }, "Added");
  };

  // Press and drag to paint: the first hour decides whether the drag switches off or back on.
  const paint = useRef(true);
  const mark = (day: number, hour: number, off: boolean) =>
    setWeek((w) => w.map((hours, d) => (d !== day ? hours : off ? [...new Set([...hours, hour])].sort((a, b) => a - b) : hours.filter((h) => h !== hour))));

  const addSite = async (e: FormEvent) => {
    e.preventDefault();
    if (await act("site", "add_allowed_site", site, "Site added")) setSite({ name: "", site: "https://" });
  };

  const changed = !!data && JSON.stringify(week) !== JSON.stringify(data.blocked);
  const isChild = (mac: string) => !!data?.children.some((c) => c.mac === mac);
  // Children's devices first, so one that is switched off right now can still be removed.
  const people = data ? [...data.children, ...data.devices.filter((d) => d.online && !isChild(d.mac))] : [];
  const hours = week.reduce((sum, day) => sum + day.length, 0);
  const wholeDay = (day: number) => setWeek(week.map((h, d) => (d !== day ? h : h.length === 24 ? [] : HOURS)));

  return (
    <Page title="Family" subtitle="Rules for children's devices" error={error} loading={!data}>
      {data && (
        <>
          <Card title="Children's devices" hint="Switch on the devices these rules apply to" side={<span className="chip">{data.children.length} selected</span>}>
            {!people.length && <Empty icon={<MonitorSmartphone size={28} />}>No devices are connected.</Empty>}
            <div className="people">
              {people.map((d) => {
                const child = isChild(d.mac);
                const Icon = /phone|pixel|iphone|galaxy|redmi|android/i.test(d.name) ? Smartphone : Laptop;
                return (
                  <div key={d.mac} className={`person ${child ? "on" : ""}`}>
                    <span className={`tile big ${child ? "purple" : "grey"}`}><Icon size={18} /></span>
                    <span><strong>{d.name || "Unnamed device"}</strong><small>{d.mac}</small></span>
                    <Switch label={`Child rules for ${d.name || d.mac}`} on={child} busy={busy === d.mac} onChange={(on) => (on ? add(d) : act(d.mac, "set_child", { mac: d.mac, child: false }, "Removed"))} />
                  </div>
                );
              })}
            </div>
          </Card>
          <Card title="Offline hours" hint="Drag across the hours that should have no internet" side={<span className="chip">{hours ? `${hours} h a week off` : "Always online"}</span>}>
            <div className="presets">
              {PRESETS.map(([name, preset]) => <Button key={name} onClick={() => setWeek(preset.map((d) => [...d].sort((x, y) => x - y)))}>{name}</Button>)}
            </div>
            <div className="week" role="group" aria-label="Offline hours">
              <span />
              <div className="scale">{[0, 6, 12, 18].map((h) => <span key={h}>{clock(h)}</span>)}</div>
              <span />
              {DAYS.map(([label, day]) => {
                const off = week[day] ?? [];
                return (
                  <Fragment key={label}>
                    <button type="button" className="day" aria-label={`All of ${label}`} onClick={() => wholeDay(day)}>{label}</button>
                    <div className="track">
                      {HOURS.map((h) => (
                        <button
                          key={h}
                          type="button"
                          title={`${label} ${clock(h)} to ${clock(h + 1)}`}
                          aria-label={`${label} ${clock(h)}`}
                          aria-pressed={off.includes(h)}
                          onPointerDown={(e) => { e.currentTarget.releasePointerCapture(e.pointerId); paint.current = !off.includes(h); mark(day, h, paint.current); }}
                          onPointerEnter={(e) => { if (e.buttons === 1) mark(day, h, paint.current); }}
                          onClick={(e) => { if (e.detail === 0) mark(day, h, !off.includes(h)); }}
                        />
                      ))}
                    </div>
                    <span className="summary">{spans(off)}</span>
                  </Fragment>
                );
              })}
            </div>
            <div className="actions">
              {!data.children.length && week.some((h) => h.length) && <span className="unsaved">No children's device is switched on above, so these hours block nothing</span>}
              {changed && <span className="unsaved">Not saved yet</span>}
              <Button variant="primary" busy={busy === "hours"} disabled={!changed} onClick={() => act("hours", "set_blocked_hours", { week }, "Hours saved")}>Save hours</Button>
            </div>
          </Card>
          <Card title="Allowed websites" hint="The router's safe list for children's devices">
            {data.sites.map((s) => (
              <Row key={s.id} tint="green" icon={<Globe size={18} />} title={s.name} note={s.site}>
                <Button variant="ghost" aria-label={`Remove ${s.name}`} busy={busy === s.id} onClick={() => act(s.id, "remove_allowed_site", { id: s.id }, "Removed")}><Trash2 size={15} /></Button>
              </Row>
            ))}
            <form className="form" onSubmit={addSite}>
              <div className="site-add">
                <Field label="Name" value={site.name} onChange={(e) => setSite({ ...site, name: e.target.value })} required maxLength={30} />
                <Field label="Address" value={site.site} onChange={(e) => setSite({ ...site, site: e.target.value })} required spellCheck={false} />
                <Button type="submit" busy={busy === "site"}>Add site</Button>
              </div>
            </form>
          </Card>
        </>
      )}
    </Page>
  );
}
