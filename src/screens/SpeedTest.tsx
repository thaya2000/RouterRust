import { Activity, ArrowDown, ArrowUp, Check, Play, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, Card, Page } from "../ui";

// Cloudflare's public speed-test endpoints. The caps matter: this is mobile data with a quota.
const BASE = "https://speed.cloudflare.com";
const DOWN_BYTES = 25_000_000;
const UP_BYTES = 5_000_000;
const LIMIT_MS = 8000;

type Tick = (average: number, bytes: number) => void;

/** Runs four streams until `total` bytes are claimed or time is up, and returns megabits per second. `tick` gets the running average and the bytes so far. */
async function measure(total: number, chunk: number, one: (bytes: number, count: (n: number) => void, signal: AbortSignal) => Promise<void>, stop: AbortSignal, tick: Tick) {
  const signal = AbortSignal.any([stop, AbortSignal.timeout(LIMIT_MS)]);
  const start = performance.now();
  let claimed = 0;
  let done = 0;
  const mbps = () => (done * 8) / ((performance.now() - start) / 1000) / 1e6;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (claimed < total && !signal.aborted) {
        claimed += chunk;
        await one(chunk, (n) => { done += n; tick(mbps(), done); }, signal).catch((e) => {
          if (!signal.aborted) throw e;
        });
      }
    }),
  );
  stop.throwIfAborted();
  if (!done) throw new Error("Nothing got through");
  return mbps();
}

async function request(path: string, init: RequestInit) {
  const res = await fetch(BASE + path, { cache: "no-store", ...init });
  if (!res.ok) throw new Error(`Speed server said ${res.status}`);
  return res;
}

const download = (stop: AbortSignal, tick: Tick) =>
  measure(DOWN_BYTES, 6_250_000, async (bytes, count, signal) => {
    const reader = (await request(`/__down?bytes=${bytes}`, { signal })).body!.getReader();
    for (let part = await reader.read(); !part.done; part = await reader.read()) count(part.value.length);
  }, stop, tick);

/** Round trip to the speed server: the middle of five empty requests, and how much they vary (jitter), in milliseconds. */
async function latency(stop: AbortSignal) {
  const times: number[] = [];
  for (let i = 0; i < 5; i++) {
    const start = performance.now();
    await (await request("/__down?bytes=0", { signal: AbortSignal.any([stop, AbortSignal.timeout(LIMIT_MS)]) })).arrayBuffer();
    times.push(performance.now() - start);
  }
  const jitter = times.slice(1).reduce((sum, t, i) => sum + Math.abs(t - times[i]), 0) / (times.length - 1);
  return { ping: times.sort((a, b) => a - b)[2], jitter };
}

const upload = (stop: AbortSignal, tick: Tick) =>
  measure(UP_BYTES, 250_000, async (bytes, count, signal) => {
    await request("/__up", { method: "POST", body: new Uint8Array(bytes), signal });
    count(bytes);
  }, stop, tick);

type Phase = "idle" | "ping" | "down" | "up" | "done" | "failed";
const TITLES: Record<Phase, string> = { idle: "Ready when you are", ping: "Checking response time", down: "Testing download", up: "Testing upload", done: "Finished", failed: "Test failed. Check the internet and try again." };

// The dial is logarithmic, so both 2 Mbps and 80 Mbps move it visibly.
const fill = (mbps: number) => Math.min(1, Math.log10(1 + mbps) / Math.log10(101));
const MARKS = [0, 1, 5, 10, 25, 50, 100];

type Result = { at: number; down: number; up: number; ping: number };
const HISTORY = "speedTests";
const history = (): Result[] => {
  try {
    return JSON.parse(localStorage.getItem(HISTORY) ?? "[]");
  } catch {
    return [];
  }
};

/** Fastest and slowest moment. The first reading is the connection still warming up, so it doesn't count as slowest. */
function range(samples: number[], result: number) {
  const steady = samples.length > 1 ? samples.slice(1) : [result];
  return `Peak ${Math.max(result, ...samples).toFixed(1)}, lowest ${Math.min(...steady).toFixed(1)}`;
}

/** A smooth line with a soft area under it, left to right over the whole width. */
function Curve({ values, peak, kind }: { values: number[]; peak: number; kind: "down" | "up" }) {
  if (values.length < 2) return null;
  const x = (i: number) => (i / (values.length - 1)) * 400;
  const y = (v: number) => 96 - (v / peak) * 86;
  const line = values
    .map((v, i) => (i ? `C${(x(i - 1) + x(i)) / 2},${y(values[i - 1])} ${(x(i - 1) + x(i)) / 2},${y(v)} ${x(i)},${y(v)}` : `M0,${y(v)}`))
    .join("");
  return (
    <g className={kind}>
      <path className="area" d={`${line}L400,100L0,100Z`} />
      <path d={line} />
    </g>
  );
}

// What the download figure is enough for, with the usual minimum for each in Mbps.
const USES = [["Video calls", 3], ["HD video", 5], ["Gaming", 10], ["4K video", 25]] as const;

export function SpeedTest() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [live, setLive] = useState(0);
  const [ping, setPing] = useState<{ ping: number; jitter: number } | null>(null);
  const [used, setUsed] = useState({ down: 0, up: 0 });
  const [past, setPast] = useState(history);
  const [down, setDown] = useState<number | null>(null);
  const [up, setUp] = useState<number | null>(null);
  const [trace, setTrace] = useState<{ down: number[]; up: number[] }>({ down: [], up: [] });
  const abort = useRef<AbortController>(null);
  const last = useRef({ at: 0, bytes: 0 });
  useEffect(() => () => abort.current?.abort(), []);
  const running = phase === "ping" || phase === "down" || phase === "up";

  // The dial follows the running average; the graph takes one real reading per second.
  const tick = (way: "down" | "up"): Tick => (average, bytes) => {
    setLive(average);
    setUsed((u) => ({ ...u, [way]: bytes }));
    const now = performance.now();
    const span = now - last.current.at;
    if (span < 1000) return;
    const mbps = ((bytes - last.current.bytes) * 8) / (span / 1000) / 1e6;
    last.current = { at: now, bytes };
    setTrace((t) => ({ ...t, [way]: [...t[way], mbps] }));
  };
  const begin = (way: "down" | "up") => {
    last.current = { at: performance.now(), bytes: 0 };
    setLive(0);
    setPhase(way);
  };

  const start = async () => {
    const stop = (abort.current = new AbortController());
    setPing(null);
    setDown(null);
    setUp(null);
    setUsed({ down: 0, up: 0 });
    setTrace({ down: [], up: [] });
    try {
      setPhase("ping");
      const response = await latency(stop.signal);
      setPing(response);
      begin("down");
      const downResult = await download(stop.signal, tick("down"));
      setDown(downResult);
      begin("up");
      const upResult = await upload(stop.signal, tick("up"));
      setUp(upResult);
      setPhase("done");
      const next = [{ at: Date.now(), down: downResult, up: upResult, ping: response.ping }, ...history()].slice(0, 3);
      localStorage.setItem(HISTORY, JSON.stringify(next));
      setPast(next);
    } catch {
      setPhase("failed");
    }
  };

  const reading = running ? live : (down ?? 0);
  const pending = phase === "failed" ? "Not measured" : "Waiting";
  const peak = Math.max(1, ...trace.down, ...trace.up);

  return (
    <Page title="Speed test" subtitle="How fast your internet is right now">
      <div className={`speed-top ${phase === "idle" ? "alone" : ""}`}>
        <Card className={`speed ${phase === "up" ? "up" : ""}`}>
          <div className="dial-wrap">
            <svg viewBox="0 0 200 200" aria-hidden>
              <circle className="track" cx="100" cy="100" r="86" pathLength="100" />
              <circle className="value" cx="100" cy="100" r="86" pathLength="100" style={{ strokeDasharray: `${fill(reading) * 75} 100`, opacity: reading ? 1 : 0 }} />
              {MARKS.map((m) => {
                const angle = ((135 + fill(m) * 270) * Math.PI) / 180;
                return <text key={m} x={100 + 66 * Math.cos(angle)} y={103 + 66 * Math.sin(angle)}>{m}</text>;
              })}
            </svg>
            <div>
              {phase === "idle" ? (
                <button type="button" className="go" onClick={start}><Play size={22} />Start</button>
              ) : (
                <>
                  <strong>{reading.toFixed(1)}</strong>
                  <small>Mbps</small>
                </>
              )}
            </div>
          </div>
          <p role="status">{TITLES[phase]}</p>
          {phase === "idle" ? (
            <small>Download, upload and response time in about 20 seconds, using up to 30 MB of data</small>
          ) : (
            <Button variant="primary" busy={running} onClick={start}>{running ? "Testing" : <><Play size={15} />Test again</>}</Button>
          )}
        </Card>
        {phase !== "idle" && <div className="speed-results">
          {(["down", "up"] as const).map((way) => {
            const value = phase === way ? live : way === "down" ? down : up;
            const Arrow = way === "down" ? ArrowDown : ArrowUp;
            return (
              <Card key={way} className={phase === way ? "active" : ""}>
                <div className={`speed-label ${way === "up" ? "up" : ""}`}><Arrow size={14} />{way === "down" ? "Download" : "Upload"}</div>
                <div className="stat">{value == null ? <span className="waiting">{pending}</span> : <>{value.toFixed(1)}<em>Mbps</em></>}</div>
                <small>{value == null ? "Peak and lowest show here" : range(trace[way], value)}</small>
              </Card>
            );
          })}
          <Card className={phase === "ping" ? "active" : ""}>
            <div className="speed-label plain"><Activity size={14} />Response time</div>
            <div className="stat">{ping ? <>{Math.round(ping.ping)}<em>ms</em></> : <span className="waiting">{phase === "ping" ? "Measuring" : pending}</span>}</div>
            <small>{ping ? `Jitter ${Math.round(ping.jitter)} ms, lower is better` : "Lower is better"}</small>
          </Card>
        </div>}
      </div>
      {phase !== "idle" && <Card className="speed-graph">
        <div className="graph-head">
          <h2>During the test</h2>
          {used.down > 0 && <small>{((used.down + used.up) / 1e6).toFixed(0)} MB used</small>}
        </div>
        <div className="plot">
          <svg viewBox="0 0 400 100" preserveAspectRatio="none" role="img" aria-label="Download and upload speed during the test">
            <path className="grid-line" d="M0,10H400M0,53H400M0,96H400" />
            <Curve values={trace.down} peak={peak} kind="down" />
            <Curve values={trace.up} peak={peak} kind="up" />
          </svg>
          {trace.down.length < 2 && <p>Download and upload draw here while the test runs.</p>}
        </div>
      </Card>}
      {(phase !== "idle" || past.length > 0) && <div className="speed-bottom">
      {phase !== "idle" && <Card className="speed-uses">
        <h2>Good enough for</h2>
        {USES.map(([use, need]) => {
          const ok = down != null && down >= need;
          return (
            <span key={use} className={down == null ? "" : ok ? "yes" : "no"}>
              {down != null && (ok ? <Check size={13} aria-label="Yes:" /> : <X size={13} aria-label="No:" />)}
              {use}
              <small>{need}+ Mbps</small>
            </span>
          );
        })}
      </Card>}
      <Card className="speed-past">
        <h2>Recent tests</h2>
        {past.length === 0 && <p>Your last three results will show here.</p>}
        {past.map((r) => (
          <div key={r.at}>
            <span>{new Date(r.at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span>
            <b>↓ {r.down.toFixed(1)}</b>
            <b className="up">↑ {r.up.toFixed(1)}</b>
            <span>{Math.round(r.ping)} ms</span>
          </div>
        ))}
      </Card>
      </div>}
    </Page>
  );
}
