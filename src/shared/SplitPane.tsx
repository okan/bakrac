import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

interface Props {
  left: ReactNode;
  right: ReactNode;
  storageKey?: string;
}

const MIN = 0.15;
const MAX = 0.85;
const KEY_STEP = 0.02;
const clamp = (r: number) => Math.min(MAX, Math.max(MIN, r));

const KEY_STEPS = new Map<string, (r: number) => number>([
  ["ArrowLeft", (r) => r - KEY_STEP],
  ["ArrowRight", (r) => r + KEY_STEP],
  ["Home", () => MIN],
  ["End", () => MAX],
]);

export function SplitPane({ left, right, storageKey = "split-ratio" }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [ratio, setRatio] = useState(() => {
    try {
      const v = Number(localStorage.getItem(storageKey));
      return v > MIN && v < MAX ? v : 0.5;
    } catch {
      return 0.5;
    }
  });
  const [dragging, setDragging] = useState(false);

  const persist = useCallback(
    (r: number) => {
      try {
        localStorage.setItem(storageKey, String(r));
      } catch {
        /* ignore */
      }
    },
    [storageKey],
  );

  const onMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setDragging(true);
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = KEY_STEPS.get(e.key);
    if (!step) return;
    e.preventDefault();
    // Functional update so repeated key presses within one render each take effect.
    setRatio((r) => clamp(step(r)));
  };

  // Save the ratio after keyboard changes and when a drag ends (not on every mouse move).
  useEffect(() => {
    if (!dragging) persist(ratio);
  }, [ratio, dragging, persist]);

  useEffect(() => {
    if (!dragging) return;
    const move = (e: MouseEvent) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return; // collapsed or not laid out; avoid NaN
      setRatio(clamp((e.clientX - rect.left) / rect.width));
    };
    const up = () => setDragging(false);
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    return () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
    };
  }, [dragging]);

  return (
    <div className="main" ref={containerRef} style={dragging ? { cursor: "col-resize" } : undefined}>
      <div className="pane pane-left" style={{ width: `calc(${ratio * 100}% - 2.5px)`, flex: "none" }}>
        {left}
      </div>
      <div
        className={`divider${dragging ? " active" : ""}`}
        role="slider"
        aria-orientation="horizontal"
        aria-label="Console panel width"
        aria-valuemin={MIN * 100}
        aria-valuemax={MAX * 100}
        aria-valuenow={Math.round(ratio * 100)}
        aria-valuetext={`Console ${Math.round(ratio * 100)}%`}
        tabIndex={0}
        onMouseDown={onMouseDown}
        onKeyDown={onKeyDown}
      />
      <div className="pane pane-right">{right}</div>
    </div>
  );
}
