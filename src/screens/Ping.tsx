import { Play, Square } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, toFailure } from "../api";
import { Button, Card } from "../ui";

type Reply = { line: string; ms: number | null };
type Line = { text: string; tone?: "cmd" | "good" | "bad" };

// 0 means keep going until Stop.
const COUNTS = [4, 10, 20, 0];

/** A small terminal that pings from this computer, so it tests the whole path out. */
export function Ping() {
  const router = (localStorage.getItem("address") ?? "192.168.8.1").replace(/^http:\/\//, "").split(/[:/]/)[0];
  const [host, setHost] = useState("google.com");
  const [lines, setLines] = useState<Line[]>([]);
  const [running, setRunning] = useState(false);
  const [count, setCount] = useState(4);
  const job = useRef(0); // bumping it cancels the run in progress
  const stop = useRef(false); // ends the run early but still sums it up
  const log = useRef<HTMLDivElement>(null);

  useEffect(() => () => void job.current++, []);
  // Braces matter: newer WebView2 returns a promise from scrollTo, which React would treat as a clean-up.
  useEffect(() => { log.current?.scrollTo(0, log.current.scrollHeight); }, [lines]);

  const run = async (target: string) => {
    const mine = ++job.current;
    stop.current = false;
    const add = (line: Line) => job.current === mine && setLines((l) => [...l.slice(-199), line]);
    setHost(target);
    setRunning(true);
    setLines([{ text: `> ping ${target}`, tone: "cmd" }]);
    let sent = 0;
    let replied = 0;
    let total = 0;
    try {
      while ((count === 0 || sent < count) && job.current === mine && !stop.current) {
        const reply = await api<Reply>("ping", { host: target });
        sent++;
        if (reply.ms != null) {
          replied++;
          total += reply.ms;
        }
        add({ text: reply.line, tone: reply.ms == null ? "bad" : undefined });
        await new Promise((done) => setTimeout(done, 500));
      }
      add(replied
        ? { text: `${replied} of ${sent} replied, average ${Math.round(total / replied)} ms`, tone: "good" }
        : { text: "No replies. Check your connection.", tone: "bad" });
    } catch (e) {
      add({ text: toFailure(e).message, tone: "bad" });
    }
    if (job.current === mine) setRunning(false);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (running) stop.current = true;
    else run(host.trim());
  };

  return (
    <Card className="terminal">
      <div className="term-head">
        <h2>Ping</h2>
        {[["Google", "google.com"], ["Cloudflare", "1.1.1.1"], ["Router", router]].map(([name, target]) => (
          <button key={name} type="button" disabled={running} onClick={() => run(target)}>{name}</button>
        ))}
      </div>
      <div className="term-log" ref={log} role="log" aria-label="Ping results">
        {lines.length === 0 && <div className="hint">Pick a target above, or type one and press Enter.</div>}
        {lines.map((l, i) => <div key={i} className={l.tone}>{l.text}</div>)}
      </div>
      <form onSubmit={submit}>
        <span aria-hidden>&gt;</span>
        <input aria-label="Website or address to ping" value={host} onChange={(e) => setHost(e.target.value)} disabled={running} required spellCheck={false} />
        <div className="counts" role="group" aria-label="How many pings">
          {COUNTS.map((n) => (
            <button key={n} type="button" aria-pressed={count === n} disabled={running} onClick={() => setCount(n)} title={n ? `${n} pings` : "Keep pinging until you press Stop"}>{n || "∞"}</button>
          ))}
        </div>
        <Button type="submit">{running ? <><Square size={13} />Stop</> : <><Play size={13} />Ping</>}</Button>
      </form>
    </Card>
  );
}
