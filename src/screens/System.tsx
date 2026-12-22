import { Cpu, Globe, Radio, RotateCw, Router, Smartphone } from "lucide-react";
import { useContext, useState, type FormEvent } from "react";
import { api, duration, type Overview } from "../api";
import { Button, Card, Field, Page, Shell, Wave, useAction, useLoad } from "../ui";

export function System() {
  const { busy, run } = useAction();
  const { data } = useLoad(() => api<Overview>("overview"), 5000);
  const { confirm, expired } = useContext(Shell);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const mismatch = !!again && again !== next;

  const change = async (e: FormEvent) => {
    e.preventDefault();
    if (next !== again) return;
    if (await run("password", () => api("change_password", { current, next }), "Router password changed")) {
      setCurrent("");
      setNext("");
      setAgain("");
    }
  };

  const reboot = async () => {
    if (!(await confirm({ title: "Restart the router?", body: "Internet and Wi-Fi are down for about a minute.", action: "Restart", danger: true }))) return;
    if (await run("reboot", () => api("reboot"), "Restarting. Sign in again in about a minute.")) expired();
  };

  return (
    <Page title="System" subtitle="Your router, its password and restart">
      {data && (
        <>
          <Card className="router-hero">
            <span className="orb blue"><Router size={30} /></span>
            <div>
              <h2>{data.ssid || "Router"}</h2>
              <p>{[data.operator, data.networkType].filter(Boolean).join(", ")}</p>
            </div>
            <span className={`health ${data.online ? "good" : "weak"}`}>{data.online ? `Online for ${duration(data.uptime)}` : "Offline"}</span>
          </Card>
          <div className="facts-grid">
            {([["Firmware", data.firmware, Cpu], ["4G band", data.band, Radio], ["Internet address", data.ip, Globe], ["SIM number", data.number || "Not on SIM", Smartphone]] as const).map(([label, value, Icon]) => (
              <Card key={label}>
                <Icon size={18} aria-hidden />
                <dl><dt>{label}</dt><dd>{value || "–"}</dd></dl>
              </Card>
            ))}
          </div>
        </>
      )}
      <div className="system-actions">
        <Card title="Router password" hint="The password for this app and the router's own page">
          <form className="form" onSubmit={change}>
            <Field label="Current password" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
            <div className="pair">
            <Field label="New password" type="password" value={next} minLength={4} maxLength={32} onChange={(e) => setNext(e.target.value)} required />
            <Field label="New password again" type="password" value={again} onChange={(e) => setAgain(e.target.value)} required />
            </div>
            {mismatch && <div className="banner" role="alert">The two passwords don't match.</div>}
            <div className="actions"><Button type="submit" variant="primary" busy={busy === "password"} disabled={mismatch}>Change password</Button></div>
          </form>
        </Card>
        <Card className="restart-card">
          <button type="button" className="restart" disabled={busy === "reboot"} onClick={reboot}>
            <span>{busy === "reboot" ? <Wave /> : <RotateCw size={28} />}</span>
            <span><strong>Restart router</strong></span>
          </button>
          <p>Fixes many connection problems.<br />Internet is off for about a minute.</p>
        </Card>
      </div>
    </Page>
  );
}
