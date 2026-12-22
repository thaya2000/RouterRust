import { getCurrentWindow } from "@tauri-apps/api/window";
import { Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

const MODES = [["light", "Light", Sun], ["dark", "Dark", Moon], ["system", "Match Windows", Monitor]] as const;
const ACCENTS = ["ocean", "emerald", "graphite", "amber"] as const;

/** Light or dark, and one of four color themes. Both are remembered on this computer. */
export function useTheme() {
  const [mode, setMode] = useState(localStorage.getItem("mode") ?? "light");
  const [accent, setAccent] = useState(localStorage.getItem("accent") ?? "ocean");

  useEffect(() => {
    localStorage.setItem("mode", mode);
    localStorage.setItem("accent", accent);
    document.documentElement.dataset.accent = accent;
    const system = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme = mode === "system" ? (system.matches ? "dark" : "light") : mode;
    };
    // The window has to follow too, or the frosted backdrop stays in the other mode.
    getCurrentWindow().setTheme(mode === "system" ? null : (mode as "light" | "dark")).catch(() => {}).finally(apply);
    apply();
    system.addEventListener("change", apply);
    return () => system.removeEventListener("change", apply);
  }, [mode, accent]);

  return { mode, setMode, accent, setAccent };
}

export function ThemePicker({ mode, setMode, accent, setAccent }: ReturnType<typeof useTheme>) {
  return (
    <div className="appearance">
      <div className="segmented" role="group" aria-label="Appearance">
        {MODES.map(([value, label, Icon]) => (
          <button key={value} type="button" aria-label={label} title={label} aria-pressed={mode === value} onClick={() => setMode(value)}><Icon size={14} /></button>
        ))}
      </div>
      <div className="swatches" role="group" aria-label="Color theme">
        {ACCENTS.map((a) => (
          <button key={a} type="button" data-accent={a} aria-label={`${a} theme`} title={a[0].toUpperCase() + a.slice(1)} aria-pressed={accent === a} onClick={() => setAccent(a)} />
        ))}
      </div>
    </div>
  );
}
