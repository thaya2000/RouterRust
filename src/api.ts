import { invoke } from "@tauri-apps/api/core";

export type Failure = { code: string; message: string };

export const api = <T = void>(command: string, args?: Record<string, unknown>) => invoke<T>(command, args);

export const toFailure = (e: unknown): Failure =>
  typeof e === "object" && e && "message" in e ? (e as Failure) : { code: "unknown", message: String(e) };

export type Overview = {
  operator: string; networkType: string; bars: number | null; rsrp: number | null; rsrq: number | null; sinr: number | null;
  band: string; online: boolean; ip: string; number: string; uptime: number | null; rxRate: number | null; txRate: number | null;
  monthRx: number | null; monthTx: number | null; devices: number; unread: number; ssid: string; firmware: string | null; hardware: string;
};
export type Device = { mac: string; name: string; ip: string; wired: boolean; online: boolean; blocked: boolean };
export type Devices = { devices: Device[]; allowMode: boolean };
export type Wifi = { enabled: boolean; ssid: string; password: string; open: boolean; hidden: boolean; security: string; channel: number };
export type Guest = { enabled: boolean; ssid: string; password: string };
export type Message = { id: string; number: string; body: string; date: string; unread: boolean; outgoing: boolean; failed: boolean };
export type Internet = { mode: string; limitOn: boolean; limitIsData: boolean; limitGb: number; alertPercent: number; used: number };
export type Forward = { id: number; ip: string; start: string; end: string; protocol: string; note: string };
export type Security = { sites: string[]; upnp: boolean; dmz: boolean; dmzIp: string; forwarding: boolean; forwards: Forward[] };

export function bytes(n: number | null | undefined) {
  if (n == null) return "–";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(i < 2 ? 0 : 1)} ${units[i]}`;
}

export function duration(seconds: number | null) {
  if (!seconds) return "–";
  const d = Math.floor(seconds / 86400), h = Math.floor((seconds % 86400) / 3600), m = Math.floor((seconds % 3600) / 60);
  return [d && `${d}d`, (d || h) && `${h}h`, `${m}m`].filter(Boolean).join(" ");
}

/** "10:42", "Yesterday"-style short time for message lists. */
export function when(date: string) {
  const d = new Date(date);
  if (!date || Number.isNaN(d.getTime())) return "";
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString([], { timeStyle: "short" })
    : d.toLocaleDateString([], { day: "numeric", month: "short" });
}

/** The router's own timestamp format: "yy;MM;dd;HH;mm;ss;+tz". */
export function routerTime(d = new Date()) {
  const two = (n: number) => String(n).padStart(2, "0");
  const tz = -d.getTimezoneOffset() / 60;
  return [d.getFullYear() % 100, d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()].map(two).join(";") + `;${tz > 0 ? "+" : ""}${tz}`;
}
