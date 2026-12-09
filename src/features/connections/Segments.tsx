import { useId } from "react";

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  tone?: "test" | "production";
}

interface Props<T extends string> {
  label: string;
  value: T;
  options: SegmentOption<T>[];
  onChange: (value: T) => void;
}

/** A choice between a few values, drawn as segments. Real radio inputs, so arrow keys move the choice. */
export function Segments<T extends string>(p: Props<T>) {
  const labelId = useId();
  const name = useId();
  return (
    <div className="field">
      <span id={labelId} className="field-label">
        {p.label}
      </span>
      <div className="segments" role="radiogroup" aria-labelledby={labelId}>
        {p.options.map((o) => (
          <label key={o.value} className={`segment${o.tone ? ` tone-${o.tone}` : ""}`}>
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={p.value === o.value}
              onChange={() => p.onChange(o.value)}
            />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </div>
  );
}
