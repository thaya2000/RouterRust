import { ArrowDown, ArrowUp, ChartPie, Signal, Sparkles, Mail, MonitorSmartphone, RadioTower, RotateCw, Router } from "lucide-react";
import { useContext, useState, type ReactNode } from "react";
import { api, bytes, duration, type Overview as Data } from "../api";
import { Button, Card, Page, Shell, Switch, Wave, useAction, useLoad } from "../ui";
import { Ping } from "./Ping";

const SAMPLES = 40;

const quality = (value: number | null, good: number, fair: number) =>
  value == null ? ["Unknown", ""] : value >= good ? ["Good", "good"] : value >= fair ? ["Fair", "fair"] : ["Weak", "weak"];

/** One line with a soft area under it, spanning the whole width however few samples there are. */
function Series({ values, peak, up }: { values: number[]; peak: number; up?: boolean }) {
  if (values.length < 2) return null;
  const x = (i: number) => (i / (values.length - 1)) * 400;
  const y = (v: number) => 108 - (v / peak) * 98;
  const line = values
    .map((v, i) => (i ? `C${(x(i - 1) + x(i)) / 2},${y(values[i - 1])} ${(x(i - 1) + x(i)) / 2},${y(v)} ${x(i)},${y(v)}` : `M0,${y(v)}`))
    .join("");
  return (
    <g className={up ? "up" : ""}>
      <path className="area" fill={`url(#${up ? "fill-up" : "fill-down"})`} d={`${line}L400,112L0,112Z`} />
      <path d={line} />
    </g>
  );
}

// Kept outside the screen, so the graphs don't start over after visiting another page.
let kept: [number, number][] = [];

const SEGMENTS = 16;

/** A reading with its verdict, a segmented level bar (`level` from 0 to 1) and one plain tip. */
function Reading({ title, icon, value, unit, word, tone, level, hint, bars }: { title: string; icon: ReactNode; value: string; unit: string; word: string; tone: string; level: number; hint: string; bars?: number | null }) {
  return (
    <Card className={`reading ${tone}-tint`}>
      <h2>{icon}{title}<span className={`verdict ${tone}`}>{word}</span></h2>
      <div className="big">{value}<em>{unit}</em></div>
      {bars == null ? (
        <div className={`segments ${tone}`} role="img" aria-label={`${title}: ${word}`}>
          {Array.from({ length: SEGMENTS }, (_, i) => <i key={i} className={i < Math.round(level * SEGMENTS) ? "on" : ""} />)}
        </div>
      ) : (
        // The router's own count, out of five like the lights on its page.
        <div className={`signal-bars ${tone}`} role="img" aria-label={`${bars} of 5 signal bars`}>
          {Array.from({ length: 5 }, (_, i) => <i key={i} className={i < bars ? "on" : ""} />)}
          <span>{bars} of 5 bars</span>
        </div>
      )}
      <small>{hint}</small>
    </Card>
  );
}

const between = (value: number | null, low: number, high: number) =>
  value == null ? 0 : Math.min(1, Math.max(0.04, (value - low) / (high - low)));

export function Overview() {
  const [history, setHistory] = useState(kept);
  const { data, error, reload } = useLoad(async () => {
    const d = await api<Data>("overview");
    kept = [...kept, [d.rxRate ?? 0, d.txRate ?? 0] as [number, number]].slice(-SAMPLES);
    setHistory(kept);
    return d;
  }, 3000);
  const { busy, run } = useAction();
  const { confirm, go, expired } = useContext(Shell);

  const toggle = async (on: boolean) => {
    if (!on && !(await confirm({ title: "Turn off mobile data?", body: "Every device on this router loses internet until you turn it back on.", action: "Turn off", danger: true }))) return;
    await run("data", () => api("set_data", { on }), on ? "Connecting…" : "Mobile data is off");
    reload();
  };

  const restart = async () => {
    if (!(await confirm({ title: "Restart the router?", body: "Internet and Wi-Fi are down for about a minute.", action: "Restart", danger: true }))) return;
    if (await run("reboot", () => api("reboot"), "Restarting. Sign in again in about a minute.")) expired();
  };

  const [signal, tone] = quality(data?.rsrp ?? null, -90, -105);
  const [clarity, clarityTone] = quality(data?.sinr ?? null, 13, 3);
  // A 20 KB/s floor, so idle chatter doesn't look like a busy line.
  const peak = Math.max(20 * 1024, ...history.flat());
  const month = (data?.monthRx ?? 0) + (data?.monthTx ?? 0);
  const down = month ? ((data?.monthRx ?? 0) / month) * 100 : 0;
  const online = data?.online ? "on" : "";

  // One sentence anyone can act on, from the same readings the dials show.
  const health = !data?.online ? ["Offline", "weak"] : tone === "weak" || clarityTone === "weak" ? ["Connection is weak", "weak"] : tone === "good" && clarityTone === "good" ? ["Connection is great", "good"] : ["Connection is okay", "fair"];

  return (
    <Page
      title="Overview"
      subtitle={data?.ssid}
      error={error}
      loading={!data}
      actions={data && (
        <div className="actions">
          <span className={`health ${health[1]}`}>{health[0]}</span>
          {data.unread > 0 && <Button onClick={() => go(4)}><Mail size={15} />{data.unread} new</Button>}
        </div>
      )}
    >
      {data && (
        <>
          <Card className="link">
            <div className="path">
              <div className="node">
                <span className="orb orange"><RadioTower size={22} /></span>
                <strong>{data.operator || "Mobile network"}</strong>
                <small>{data.networkType || "–"}</small>
              </div>
              <div className={`wire ${online}`}>
                <span title={data.online ? "Time connected" : undefined}>{data.online ? duration(data.uptime) : "Offline"}</span>
              </div>
              <div className="node">
                <span className="orb blue"><Router size={22} /></span>
                <strong>Router</strong>
                <small>{data.online ? "Online" : "No internet"}</small>
              </div>
              <div className="wire on"><span>Wi-Fi</span></div>
              <button type="button" className="node" onClick={() => go(2)}>
                <span className="orb purple"><MonitorSmartphone size={22} /></span>
                <strong>{data.devices} device{data.devices === 1 ? "" : "s"}</strong>
                <small>Tap to manage</small>
              </button>
            </div>
          </Card>

          <Card className="hero">
            <div className="speeds">
              <div>
                <div className="speed-label"><ArrowDown size={14} />Download</div>
                <div className="stat">{bytes(data.rxRate)}<em>/s</em></div>
              </div>
              <div>
                <div className="speed-label up"><ArrowUp size={14} />Upload</div>
                <div className="stat">{bytes(data.txRate)}<em>/s</em></div>
              </div>
            </div>
            <svg className="chart" viewBox="0 0 400 112" preserveAspectRatio="none" aria-hidden>
              <defs>
                <linearGradient id="fill-down" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style={{ stopColor: "var(--accent)" }} stopOpacity="0.34" /><stop offset="1" style={{ stopColor: "var(--accent)" }} stopOpacity="0.02" /></linearGradient>
                <linearGradient id="fill-up" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style={{ stopColor: "var(--up)" }} stopOpacity="0.3" /><stop offset="1" style={{ stopColor: "var(--up)" }} stopOpacity="0.02" /></linearGradient>
              </defs>
              <path className="grid-line" d="M0,10H400M0,59H400" />
              <Series values={history.map((h) => h[0])} peak={peak} />
              <Series values={history.map((h) => h[1])} peak={peak} up />
            </svg>
          </Card>

          <div className="grid">
            <Reading bars={data.bars} title="Signal strength" icon={<Signal size={15} />} value={`${data.rsrp ?? "–"}`} unit="dBm" word={signal} tone={tone} level={between(data.rsrp, -125, -70)} hint={tone === "good" ? "Strong signal from the tower" : tone === "weak" ? "Move the router nearer a window" : "A better spot may help"} />
            <Reading title="Signal clarity" icon={<Sparkles size={15} />} value={`${data.sinr ?? "–"}`} unit="dB" word={clarity} tone={clarityTone} level={between(data.sinr, -5, 25)} hint={clarityTone === "good" ? "Very little interference" : clarityTone === "weak" ? "Lots of interference" : "Some interference"} />
            <Card className="reading blue-tint">
              <h2><ChartPie size={15} />Used this month</h2>
              <div className="big">{bytes(month)}</div>
              <div className="meter" role="img" aria-label={`Downloaded ${bytes(data.monthRx)}, uploaded ${bytes(data.monthTx)}`}>
                <i style={{ width: `${down}%` }} />
                <i className="up" style={{ width: `${month ? 100 - down : 0}%` }} />
              </div>
              <small className="month"><span><b>↓ {bytes(data.monthRx)}</b> down</span><span><b className="up">↑ {bytes(data.monthTx)}</b> up</span></small>
            </Card>
          </div>

          <div className="tools">
            <Card className="controls">
              <div className="data-switch">
                <span><strong>Mobile data</strong><small>{data.online ? "On" : "Off"}</small></span>
                <Switch label="Mobile data" on={data.online} busy={busy === "data"} onChange={toggle} />
              </div>
              <button type="button" className="restart" disabled={busy === "reboot"} onClick={restart}>
                <span>{busy === "reboot" ? <Wave /> : <RotateCw size={26} />}</span>
                <span><strong>Restart router</strong></span>
              </button>
            </Card>
            <Ping />
          </div>
        </>
      )}
    </Page>
  );
}
