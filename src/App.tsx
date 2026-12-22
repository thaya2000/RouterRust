import { getCurrentWindow } from "@tauri-apps/api/window";
import appIcon from "../app-icon.svg";
import { ArrowRight, Gauge, Globe, KeyRound, LogOut, MessageSquare, MonitorSmartphone, Router, Settings, Shield, User, Wifi, Fingerprint, Users, Zap } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent as ReactKey, type ReactNode } from "react";
import { api, toFailure } from "./api";
import { ThemePicker, useTheme } from "./theme";
import { Family } from "./screens/Family";
import { Devices } from "./screens/Devices";
import { Internet } from "./screens/Internet";
import { Messages } from "./screens/Messages";
import { Overview } from "./screens/Overview";
import { Security } from "./screens/Security";
import { System } from "./screens/System";
import { SpeedTest } from "./screens/SpeedTest";
import { WifiScreen } from "./screens/Wifi";
import { Button, Field, Shell } from "./ui";

const SCREENS = [
  ["Overview", Gauge, Overview, "blue"],
  ["Speed test", Zap, SpeedTest, "teal"],
  ["Devices", MonitorSmartphone, Devices, "purple"],
  ["Wi-Fi", Wifi, WifiScreen, "teal"],
  ["Messages", MessageSquare, Messages, "green"],
  ["Internet", Globe, Internet, "orange"],
  ["Security", Shield, Security, "red"],
  ["Family", Users, Family, "purple"],
  ["System", Settings, System, "grey"],
] as const;

type Ask = { title: string; body: string; action: string; danger?: boolean; done(ok: boolean): void };

/** Minimise, maximise and close, drawn and placed the way Windows 11 does it. */
function WindowButtons() {
  const [max, setMax] = useState(false);
  useEffect(() => {
    const w = getCurrentWindow();
    const sync = () => void w.isMaximized().then(setMax);
    sync();
    const stop = w.onResized(sync);
    return () => void stop.then((off) => off());
  }, []);
  const icon = (d: string) => <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" aria-hidden><path d={d} /></svg>;
  return (
    <div className="caption">
      <button aria-label="Minimise" title="Minimise" onClick={() => getCurrentWindow().minimize()}>{icon("M0 5.5h10")}</button>
      <button aria-label={max ? "Restore" : "Maximise"} title={max ? "Restore" : "Maximise"} onClick={() => getCurrentWindow().toggleMaximize()}>
        {icon(max ? "M.5 2.5h7v7h-7zM2.5 2.5v-2h7v7h-2" : "M.5.5h9v9h-9z")}
      </button>
      <button className="close" aria-label="Close" title="Close" onClick={() => getCurrentWindow().close()}>{icon("M.5.5l9 9M9.5.5l-9 9")}</button>
    </div>
  );
}

function SignIn({ onDone, notice }: { onDone(): void; notice?: string }) {
  const [address, setAddress] = useState(localStorage.getItem("address") ?? "192.168.8.1");
  const [username, setUsername] = useState(localStorage.getItem("username") ?? "");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  // The router locks after a few wrong tries, so warn before one is wasted on Caps Lock.
  const [caps, setCaps] = useState(false);
  const watchCaps = (e: ReactKey) => setCaps(e.getModifierState("CapsLock"));

  const [hello, setHello] = useState<{ available: boolean; saved: { address: string; username: string } | null }>();
  const [remember, setRemember] = useState(false);
  useEffect(() => { api<NonNullable<typeof hello>>("hello").then(setHello, () => {}); }, []);

  const unlock = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await api("login_saved");
      onDone();
    } catch (x) {
      setError(toFailure(x).message);
      // A wrong saved password is dropped, so ask again what is left.
      api<NonNullable<typeof hello>>("hello").then(setHello, () => {});
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await api("connect", { address });
      await api("login", { address, username, password, remember: remember && !!hello?.available });
      localStorage.setItem("address", address);
      localStorage.setItem("username", username);
      onDone();
    } catch (x) {
      setError(toFailure(x).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="signin" data-tauri-drag-region>
      <div className="aurora" aria-hidden><i /><i /><i /></div>
      <div className="welcome">
        <aside>
          <div className="orbit" aria-hidden>
            <i /><i /><i />
            <img src={appIcon} alt="" />
          </div>
          <h1>RouterRust</h1>
          <p>Your home network, beautifully in control.</p>
          <ul>
            <li><Gauge size={14} />Live speed</li>
            <li><MonitorSmartphone size={14} />Devices</li>
            <li><Wifi size={14} />Wi-Fi QR</li>
            <li><MessageSquare size={14} />Messages</li>
          </ul>
        </aside>
        <form onSubmit={submit}>
          <header>
            <h2>Welcome back</h2>
            <p>Sign in with the same details as your router's own page.</p>
          </header>
          <Field icon={<Router size={16} />} label="Router address" value={address} onChange={(e) => setAddress(e.target.value)} required />
          <Field icon={<User size={16} />} label="Username" value={username} onChange={(e) => setUsername(e.target.value)} required autoFocus={!username} autoCapitalize="off" spellCheck={false} />
          <Field icon={<KeyRound size={16} />} label="Router password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={watchCaps} onKeyUp={watchCaps} onBlur={() => setCaps(false)} required autoFocus={!!localStorage.getItem("username")} />
          {caps && <div className="banner info" role="status">Caps Lock is on.</div>}
          {error ? <div className="banner" role="alert">{error}</div> : notice && <div className="banner info" role="status">{notice}</div>}
          {hello?.available && (
            <label className="remember">
              <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
              Remember me, unlock with Windows Hello
            </label>
          )}
          <Button type="submit" variant="primary" busy={busy}>{busy ? "Signing in" : <>Sign in<ArrowRight size={16} /></>}</Button>
          {hello?.saved && (
            <div className="saved">
              {hello.available && (
                <>
                  <span className="or">or</span>
                  <Button type="button" busy={busy} onClick={unlock}><Fingerprint size={18} />Sign in with Windows Hello</Button>
                </>
              )}
              <p>
                Saved for {hello.saved.username} at {hello.saved.address}.{" "}
                <button type="button" onClick={async () => { await api("forget_saved"); setHello({ ...hello, saved: null }); }}>Forget</button>
              </p>
            </div>
          )}
          <small><Shield size={13} />Only sign in on your own network: the router connection is not encrypted. A remembered password is locked with Windows Hello.</small>
        </form>
      </div>
    </main>
  );
}

export default function App() {
  const [signedIn, setSignedIn] = useState(false);
  const theme = useTheme();
  const [notice, setNotice] = useState<string>();
  const [screen, setScreen] = useState(0);
  const [toast, setToast] = useState<{ text: string; bad?: boolean; id: number }>();
  const [ask, setAsk] = useState<Ask>();
  const dialog = useRef<HTMLDialogElement>(null);

  const expired = useCallback(() => {
    setSignedIn(false);
    setNotice("Your session ended. Please sign in again.");
  }, []);

  const shell = useMemo(() => ({
    toast: (text: string, bad?: boolean) => setToast({ text, bad, id: Date.now() }),
    confirm: (a: Omit<Ask, "done">) => new Promise<boolean>((done) => setAsk({ ...a, done })),
    expired,
    go: setScreen,
  }), [expired]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(undefined), toast.bad ? 7000 : 3000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (ask) dialog.current?.showModal();
  }, [ask]);

  useEffect(() => {
    // Ctrl+1 … Ctrl+9 switch screens.
    const key = (e: KeyboardEvent) => {
      const n = Number(e.key) - 1;
      if (e.ctrlKey && n >= 0 && n < SCREENS.length) setScreen(n);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const answer = (ok: boolean) => {
    ask?.done(ok);
    dialog.current?.close();
    setAsk(undefined);
  };

  const Screen = SCREENS[screen][2];
  let body: ReactNode;
  if (!signedIn) body = <SignIn notice={notice} onDone={() => { setNotice(undefined); setSignedIn(true); }} />;
  else
    body = (
      <>
        <nav aria-label="Sections" data-tauri-drag-region>
          <div className="brand" data-tauri-drag-region><img src={appIcon} alt="" />RouterRust</div>
          {SCREENS.map(([name, Icon, , tint], i) => (
            <button key={name} className={i === screen ? "active" : ""} aria-current={i === screen ? "page" : undefined} onClick={() => setScreen(i)}>
              <span className={`tile ${tint}`}><Icon size={14} /></span>
              {name}
              <kbd aria-hidden>Ctrl {i + 1}</kbd>
            </button>
          ))}
          <ThemePicker {...theme} />
          <button className="signout" onClick={() => api("logout").catch(() => {}).finally(() => setSignedIn(false))}>
            <span className="tile grey"><LogOut size={14} /></span>
            Sign out
          </button>
        </nav>
        <main><Screen /></main>
      </>
    );

  return (
    <Shell.Provider value={shell}>
      <div className="window">
        <div className="titlebar" data-tauri-drag-region><WindowButtons /></div>
        {body}
      </div>
      {toast && <div key={toast.id} className={`toast ${toast.bad ? "bad" : ""}`} role={toast.bad ? "alert" : "status"}>{toast.text}</div>}
      <dialog ref={dialog} onCancel={(e) => { e.preventDefault(); answer(false); }}>
        {ask && (
          <>
            <h2>{ask.title}</h2>
            <p>{ask.body}</p>
            <div>
              <Button onClick={() => answer(false)} autoFocus>Cancel</Button>
              <Button variant={ask.danger ? "danger" : "primary"} onClick={() => answer(true)}>{ask.action}</Button>
            </div>
          </>
        )}
      </dialog>
    </Shell.Provider>
  );
}
