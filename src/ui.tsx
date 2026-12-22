import { createContext, useCallback, useContext, useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";
import { toFailure, type Failure } from "./api";

type Ask = { title: string; body: string; action: string; danger?: boolean };

export const Shell = createContext<{
  toast(text: string, bad?: boolean): void;
  confirm(ask: Ask): Promise<boolean>;
  expired(): void;
  go(screen: number): void;
}>(null!);

/** Loads data, optionally re-loading every `every` ms without overlapping requests. */
export function useLoad<T>(load: () => Promise<T>, every?: number) {
  const { expired } = useContext(Shell);
  const [data, setData] = useState<T>();
  const [error, setError] = useState<Failure>();
  const latest = useRef(load);
  latest.current = load;

  const reload = useCallback(async () => {
    try {
      setData(await latest.current());
      setError(undefined);
    } catch (e) {
      const f = toFailure(e);
      if (f.code === "session") expired();
      else setError(f);
    }
  }, [expired]);

  useEffect(() => {
    let timer: number;
    let alive = true;
    const tick = async () => {
      if (!document.hidden) await reload();
      if (alive && every) timer = window.setTimeout(tick, every);
    };
    tick();
    return () => { alive = false; clearTimeout(timer); };
  }, [reload, every]);

  return { data, error, reload };
}

/** Runs one change at a time, showing progress and the outcome. */
export function useAction() {
  const { toast, expired } = useContext(Shell);
  const [busy, setBusy] = useState<string>();
  const running = useRef(false);
  const run = async (key: string, work: () => Promise<unknown>, done?: string) => {
    if (running.current) return false;
    running.current = true;
    setBusy(key);
    try {
      await work();
      if (done) toast(done);
      return true;
    } catch (e) {
      const f = toFailure(e);
      if (f.code === "session") expired();
      else toast(f.message, true);
      return false;
    } finally {
      running.current = false;
      setBusy(undefined);
    }
  };
  return { busy, run };
}

export function Page({ title, subtitle, actions, error, loading, fill, children }: {
  title: string; subtitle?: string; actions?: ReactNode; error?: Failure; loading?: boolean; fill?: boolean; children: ReactNode;
}) {
  return (
    <section className={`page ${fill ? "fill" : ""}`}>
      <header data-tauri-drag-region>
        <div>
          <h1>{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {actions}
      </header>
      {error && <div className="banner" role="alert">{error.message}</div>}
      {loading && !error ? <div className="skeletons" aria-label="Loading"><i /><i /><i /></div> : !loading && children}
    </section>
  );
}

export function Card({ title, hint, side, children, className = "" }: { title?: string; hint?: string; side?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={`card ${className}`}>
      {(title || side) && (
        <div className="card-head">
          <div>
            {title && <h2>{title}</h2>}
            {hint && <p>{hint}</p>}
          </div>
          {side}
        </div>
      )}
      {children}
    </div>
  );
}

/** Three dots in a wave, the app's one way of saying "working on it". */
export const Wave = () => <span className="wave" aria-hidden><i /><i /><i /></span>;

export function Button({ busy, variant = "", children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean; variant?: "" | "primary" | "danger" | "ghost" }) {
  return (
    <button type="button" {...rest} className={`btn ${variant} ${rest.className ?? ""}`} disabled={rest.disabled || busy}>
      {busy && <Wave />}
      {children}
    </button>
  );
}

export function Switch({ on, onChange, label, busy }: { on: boolean; onChange(on: boolean): void; label: string; busy?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className={`switch ${on ? "on" : ""} ${busy ? "busy" : ""}`} disabled={busy} onClick={() => onChange(!on)}>
      <span />
    </button>
  );
}

export function Field({ label, icon, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: string; icon?: ReactNode }) {
  const [shown, setShown] = useState(false);
  const secret = rest.type === "password";
  return (
    <label className="field">
      <span>{label}</span>
      <div className={icon ? "with-icon" : ""}>
        {icon && <i aria-hidden>{icon}</i>}
        <input {...rest} type={secret && shown ? "text" : rest.type} spellCheck={false} autoComplete="off" />
        {secret && (
          <button type="button" onClick={() => setShown(!shown)} aria-label={shown ? "Hide password" : "Show password"}>
            {shown ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        )}
      </div>
    </label>
  );
}

export function Row({ icon, tint = "grey", off, title, note, children }: { icon?: ReactNode; tint?: string; off?: boolean; title: ReactNode; note?: ReactNode; children?: ReactNode }) {
  return (
    <div className={`row ${off ? "off" : ""}`}>
      {icon && <div className={`tile big ${tint}`}>{icon}</div>}
      <div className="row-text">
        <strong>{title}</strong>
        {note && <small>{note}</small>}
      </div>
      <div className="row-side">{children}</div>
    </div>
  );
}

export const Empty = ({ icon, children }: { icon?: ReactNode; children: ReactNode }) => <div className="empty">{icon}<p>{children}</p></div>;
