/** Radio rows for a large decision with explanations (56 px high): native radios, so arrow keys and one tab stop come for free. */
import { useId, type ReactNode } from "react";
import "./wizard-base.css";

export interface RadioRow {
  id: string;
  title: ReactNode;
  /** Tag next to the title ("Neueste", "Nicht nutzbar"): the state is a word, never colour alone. */
  tag?: { text: string; tone: "ok" | "warn" | "err" | "mute" };
  sub?: ReactNode;
  /** Why the row cannot be chosen, in words below the title (linked with aria-describedby). */
  reason?: ReactNode;
  disabled?: boolean;
}

interface RadioRowsProps {
  label: string;
  rows: RadioRow[];
  value: string;
  onChange: (id: string) => void;
}

export default function RadioRows({ label, rows, value, onChange }: Readonly<RadioRowsProps>) {
  const groupId = useId();
  return (
    <div className="wz-radios" role="radiogroup" aria-label={label}>
      {rows.map((row) => {
        const reasonId = `${groupId}-${row.id}-reason`;
        const classes = ["wz-radio"];
        if (row.id === value) classes.push("wz-radio--on");
        if (row.disabled) classes.push("wz-radio--off");
        return (
          <label key={row.id} className={classes.join(" ")}>
            <input
              type="radio"
              className="wz-radio-input"
              name={groupId}
              checked={row.id === value}
              disabled={row.disabled}
              aria-describedby={row.reason ? reasonId : undefined}
              onChange={() => onChange(row.id)}
            />
            <span className="wz-radio-mark" aria-hidden="true" />
            <span className="wz-radio-text">
              <span className="wz-radio-title">
                {row.title}
                {row.tag && (
                  <span className={`wz-tag wz-tag--${row.tag.tone}`}>{row.tag.text}</span>
                )}
              </span>
              {row.sub && <span className="wz-radio-sub">{row.sub}</span>}
              {row.reason && (
                <span id={reasonId} className="wz-radio-reason">
                  {row.reason}
                </span>
              )}
            </span>
          </label>
        );
      })}
    </div>
  );
}
