import { useEffect, useRef, useState } from "react";
import { type ThemeSetting, REQUEST_TIMEOUT_CHOICES, useSettingsStore } from "@/features/settings";
import brandMark from "@/assets/bakrac-mark.svg";
import { useOverlayStore } from "./overlays";
import { selectActive, useConnectionsStore } from "@/features/connections";
import { useVariablesStore } from "@/features/variables";
import { useUpdatesStore } from "@/features/updates";
import { updatesSupported } from "@/platform/updater";
import { describeDuration } from "@/core/text";

const iconProps = {
  width: 15,
  height: 15,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

const RefreshIcon = () => (
  <svg {...iconProps}>
    <path d="M20 12a8 8 0 1 1-2.34-5.66" />
    <path d="M20 4v4h-4" />
  </svg>
);

const GearIcon = () => (
  <svg {...iconProps}>
    <path d="M18.96 9.8L21.45 10.33L21.45 13.67L18.96 14.2L18.48 15.37L19.86 17.51L17.51 19.86L15.37 18.48L14.2 18.96L13.67 21.45L10.33 21.45L9.8 18.96L8.63 18.48L6.49 19.86L4.14 17.51L5.52 15.37L5.04 14.2L2.55 13.67L2.55 10.33L5.04 9.8L5.52 8.63L4.14 6.49L6.49 4.14L8.63 5.52L9.8 5.04L10.33 2.55L13.67 2.55L14.2 5.04L15.37 5.52L17.51 4.14L19.86 6.49L18.48 8.63Z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

const ChevronDownIcon = () => (
  <svg {...iconProps} width={13} height={13} className="conn-select-chevron">
    <path d="M6 9l6 6 6-6" />
  </svg>
);

const SHORTCUTS: Array<[string, string[]]> = [
  ["Run request", ["⌘", "↩"]],
  ["New tab", ["⌘", "T"]],
  ["Close tab", ["⌘", "W"]],
  ["Previous / next tab", ["⌘", "⇧", "[ ]"]],
  ["Stop running request", ["Esc"]],
  ["Format", ["⌘", "I"]],
  ["Save request", ["⌘", "S"]],
  ["Toggle comment", ["⌘", "/"]],
  ["Previous / next request", ["⌘", "↑↓"]],
  ["Fold / unfold all", ["⌘", "⌥", "L"]],
  ["Fold response to level", ["⌥", "1–3"]],
  ["Unfold response", ["⌥", "0"]],
  ["Autocomplete", ["⌃", "Space"]],
  ["Search", ["⌘", "F"]],
];

export function TopBar() {
  const connections = useConnectionsStore((s) => s.connections);
  const activeId = useConnectionsStore((s) => s.activeConnectionId);
  const status = useConnectionsStore((s) => s.status);
  const indexCount = useConnectionsStore((s) => s.indices.length);
  const active = useConnectionsStore(selectActive);
  const environment = active?.environment ?? "local";
  const variableCount = useVariablesStore((s) => s.variables.length);
  const theme = useSettingsStore((s) => s.theme);
  const requestTimeoutMs = useSettingsStore((s) => s.requestTimeoutMs);
  const checkForUpdates = useSettingsStore((s) => s.checkForUpdates);
  const openOverlay = useOverlayStore((s) => s.set);
  const [connMenuOpen, setConnMenuOpen] = useState(false);
  const connMenuRef = useRef<HTMLDivElement>(null);
  const connButtonRef = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!connMenuOpen) return;
    const close = (e: MouseEvent) => {
      if (connMenuRef.current && !connMenuRef.current.contains(e.target as Node)) setConnMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setConnMenuOpen(false);
        connButtonRef.current?.focus();
      }
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [connMenuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [menuOpen]);

  const statusDot =
    status.kind === "ok" ? "ok" : status.kind === "error" ? "err" : status.kind === "connecting" ? "busy" : "";
  const statusText =
    status.kind === "ok"
      ? `${status.info.name} · v${status.info.version} · ${indexCount} indices`
      : status.kind === "error"
        ? status.message
        : status.kind === "connecting"
          ? "Connecting…"
          : "No connection";

  return (
    <div className={`topbar env-${environment}`}>
      <div className="brand">
        <img className="brand-mark" src={brandMark} alt="" />
        <span>Bakrac</span>
      </div>
      <div className="menu-wrap" ref={connMenuRef}>
        <button
          ref={connButtonRef}
          type="button"
          className={`select conn-select${connMenuOpen ? " open" : ""}`}
          aria-label="Active connection"
          aria-haspopup="menu"
          aria-expanded={connMenuOpen}
          onClick={() => {
            setMenuOpen(false);
            setConnMenuOpen((o) => !o);
          }}
        >
          <span className="conn-select-label">{active ? active.name : "No connections"}</span>
          <ChevronDownIcon />
        </button>
        {connMenuOpen && (
          <div className="menu menu-left conn-menu" role="menu">
            {connections.map((c) => (
              <button
                key={c.id}
                type="button"
                role="menuitemradio"
                aria-checked={c.id === activeId}
                className={`menu-item${c.id === activeId ? " active" : ""}`}
                onClick={(e) => {
                  if (document.activeElement === e.currentTarget) connButtonRef.current?.focus();
                  setConnMenuOpen(false);
                  useConnectionsStore.getState().select(c.id);
                }}
              >
                <span className="conn-menu-name">{c.name}</span>
                {c.id === activeId && <span aria-hidden>✓</span>}
              </button>
            ))}
            {connections.length > 0 && <div className="menu-sep" />}
            <button
              type="button"
              role="menuitem"
              className="menu-item"
              onClick={(e) => {
                if (document.activeElement === e.currentTarget) connButtonRef.current?.focus();
                setConnMenuOpen(false);
                openOverlay({ connections: true });
              }}
            >
              Manage connections…
            </button>
          </div>
        )}
      </div>
      {environment === "production" && <span className="env-badge env-production">Production</span>}
      {environment === "test" && <span className="env-badge env-test">Test</span>}
      <div className="conn-status" title={statusText}>
        <span className={`dot ${statusDot}`} />
        <span className="name">{statusText}</span>
      </div>
      {activeId && (
        <button
          type="button"
          className="icon-btn"
          onClick={() => useConnectionsStore.getState().reconnect()}
          disabled={status.kind === "connecting"}
          aria-label="Reconnect"
          title="Reconnect and reload the index list"
        >
          <RefreshIcon />
        </button>
      )}
      <div className="spacer" />
      <button
        className="btn btn-ghost"
        onClick={() => openOverlay({ variables: true })}
        title="Variables usable as ${name} in requests"
      >
        Variables{variableCount > 0 && <span className="count">{variableCount}</span>}
      </button>
      <button className="btn btn-ghost" onClick={() => openOverlay({ drawer: true })} title="Request history">
        History
      </button>
      <div className="topbar-sep" />
      <div className="menu-wrap" ref={menuRef}>
        <button
          type="button"
          className={`icon-btn${menuOpen ? " open" : ""}`}
          onClick={() => {
            setConnMenuOpen(false);
            setMenuOpen((o) => !o);
          }}
          aria-label="Settings"
          aria-expanded={menuOpen}
          title="Settings"
        >
          <GearIcon />
        </button>
        {menuOpen && (
          <div className="menu">
            <div className="menu-label">Theme</div>
            {(["system", "light", "dark"] as ThemeSetting[]).map((t) => (
              <button
                key={t}
                className={`menu-item${theme === t ? " active" : ""}`}
                onClick={() => useSettingsStore.getState().setTheme(t)}
              >
                {t === "system" ? "Follow system" : t === "light" ? "Light" : "Dark"}
                {theme === t && <span>✓</span>}
              </button>
            ))}
            <div className="menu-sep" />
            <div className="menu-label">Request timeout</div>
            {REQUEST_TIMEOUT_CHOICES.map((ms) => (
              <button
                key={ms}
                className={`menu-item${requestTimeoutMs === ms ? " active" : ""}`}
                onClick={() => useSettingsStore.getState().setRequestTimeoutMs(ms)}
              >
                {ms === 0 ? "No limit" : describeDuration(ms)}
                {requestTimeoutMs === ms && <span>✓</span>}
              </button>
            ))}
            {updatesSupported && (
              <>
                <div className="menu-sep" />
                <div className="menu-label">Updates</div>
                <button
                  className="menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    void useUpdatesStore.getState().check();
                  }}
                >
                  Check for updates
                </button>
                <button
                  className={`menu-item${checkForUpdates ? " active" : ""}`}
                  aria-pressed={checkForUpdates}
                  onClick={() => useSettingsStore.getState().setCheckForUpdates(!checkForUpdates)}
                >
                  Check when Bakrac starts
                  {checkForUpdates && <span aria-hidden>✓</span>}
                </button>
              </>
            )}
            <div className="menu-sep" />
            <div className="menu-label">Shortcuts</div>
            <div className="shortcuts">
              {SHORTCUTS.map(([label, keys]) => (
                <div key={label} className="shortcut">
                  <span>{label}</span>
                  <span className="keys">
                    {keys.map((k) => (
                      <kbd key={k} className="kbd">
                        {k}
                      </kbd>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
