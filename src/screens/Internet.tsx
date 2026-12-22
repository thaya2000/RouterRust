import { Radio, Signal, SignalLow, Zap } from "lucide-react";
import { useContext, useEffect, useState, type FormEvent } from "react";
import { api, bytes, type Internet as Data } from "../api";
import { ApnCard, Ussd } from "./Mobile";
import { Button, Card, Field, Page, Shell, Switch, useAction, useLoad } from "../ui";

const MODES = [
  ["NETWORK_auto", "Automatic", "Best for most homes", Zap],
  ["Only_LTE", "4G only", "Fastest", Signal],
  ["TD_W", "3G only", "Where 4G is weak", Radio],
  ["Only_GSM", "2G only", "Very slow", SignalLow],
] as const;

export function Internet() {
  const { data, error, reload } = useLoad(() => api<Data>("internet"));
  const { busy, run } = useAction();
  const { confirm } = useContext(Shell);
  const [on, setOn] = useState(false);
  const [gb, setGb] = useState("");
  const [alert, setAlert] = useState("80");

  useEffect(() => {
    if (!data) return;
    setOn(data.limitOn);
    setGb(data.limitGb ? String(Math.round(data.limitGb * 10) / 10) : "");
    setAlert(String(data.alertPercent));
  }, [data]);

  const pick = async (mode: string) => {
    if (mode === data?.mode) return;
    if (!(await confirm({ title: "Change network type?", body: "Internet drops for a moment. If your operator has no signal of that type here, choose Automatic again.", action: "Change" }))) return;
    await run("mode", () => api("set_mode", { mode }), "Network type saved");
    reload();
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    await run("limit", () => api("set_limit", { on, gb: Number(gb) || 0, alert: Number(alert) }), "Data limit saved");
    reload();
  };

  const percent = data?.limitOn && data.limitIsData && data.limitGb ? Math.min(100, (data.used / (data.limitGb * 1024 ** 3)) * 100) : undefined;

  const changed = !!data && (on !== data.limitOn || (on && (Number(gb) !== Math.round(data.limitGb * 10) / 10 || Number(alert) !== data.alertPercent || !data.limitIsData)));

  return (
    <Page title="Internet" subtitle="Your data, network type and mobile services" error={error} loading={!data}>
      {data && (
        <div className="net-grid">
          <Card title="Data this month">
            <div className="usage">
              <div className="big">{bytes(data.used)}</div>
              <p>{percent != null ? `${Math.round(percent)}% of your ${data.limitGb.toFixed(1)} GB limit` : "No data limit set"}</p>
              <div className="meter" role="meter" aria-label="Data used" aria-valuenow={Math.round(percent ?? 0)} aria-valuemin={0} aria-valuemax={100}>
                {percent != null && <i className={percent >= data.alertPercent ? "over" : ""} style={{ width: `${percent}%` }} />}
              </div>
            </div>
            <div className="limit-row">
              <span><strong>Data limit</strong><small>Warn me before my package runs out</small></span>
              <Switch label="Data limit" on={on} onChange={setOn} />
            </div>
            {(on || changed) && <form className="form" onSubmit={save}>
              {on && !data.limitIsData && <div className="banner info">The router currently limits by time. Saving switches it to a data limit.</div>}
              {on && (
                <div className="pair">
                  <Field label="Monthly limit (GB)" type="number" min="0.1" step="0.1" value={gb} onChange={(e) => setGb(e.target.value)} required />
                  <Field label="Warn me at (%)" type="number" min="1" max="100" value={alert} onChange={(e) => setAlert(e.target.value)} required />
                </div>
              )}
              <div className="actions"><Button type="submit" variant="primary" busy={busy === "limit"} disabled={!changed}>Save</Button></div>
            </form>}
          </Card>
          <Card title="Network type" hint="Changing it drops the internet for a moment">
            <div className="modes" role="group" aria-label="Network type">
              {MODES.map(([value, label, note, Icon]) => (
                <button key={value} type="button" aria-pressed={data.mode === value} disabled={busy === "mode"} onClick={() => pick(value)}>
                  <Icon size={20} aria-hidden />
                  <strong>{label}</strong>
                  <small>{note}</small>
                </button>
              ))}
            </div>
          </Card>
          <Ussd />
          <ApnCard />
        </div>
      )}
    </Page>
  );
}
