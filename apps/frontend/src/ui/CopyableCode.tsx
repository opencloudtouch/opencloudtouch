import {
  useEffect,
  useId,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
  type Ref,
} from "react";
import { Icon } from "./Icon";
import { cx } from "./cx";

export interface CopyableCodeLabels {
  /** visible button text in the idle state (regular variant) */
  copy: string;
  /** button text after a successful copy */
  copied: string;
  /** button text after a failed copy ("try again") */
  retry: string;
  /** status text after a successful copy */
  statusCopied: string;
  /** status text after a failure; says that the text is selected and can be copied by hand */
  statusFailed: string;
  /** compact variant (icon only): accessible name when idle */
  copyAria?: string;
  /** compact variant: accessible name after a failure; defaults to statusFailed */
  failedAria?: string;
}

export type CopyState = "idle" | "copied" | "failed";

export interface CopyableCodeProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  "children" | "onCopy"
> {
  /** the text that is copied (and shown) */
  code: string;
  /** decorative prompt in front of the first line ("$ "); shown, not copied, hidden from assistive tech */
  prompt?: string;
  /** head label of the regular variant; names the code region */
  label?: ReactNode;
  /** accessible name of the code region when there is no label (compact variant) */
  regionLabel?: string;
  /** compact: no head, icon-only copy button after the code (for paths) */
  compact?: boolean;
  labels: CopyableCodeLabels;
  /** called with the result of every copy attempt */
  onCopy?: (ok: boolean) => void;
  ref?: Ref<HTMLDivElement>;
}

const RESET_OK_MS = 2000;
const RESET_FAIL_MS = 7000;

function legacyCopy(text: string): boolean {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.cssText = "position:fixed;top:0;left:0;opacity:0";
  document.body.appendChild(ta);
  ta.select();
  let ok: boolean;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

/** Command or path in its own box with a copy button. Result is shown and announced politely, also on failure. */
export function CopyableCode({
  code,
  prompt,
  label,
  regionLabel,
  compact = false,
  labels,
  onCopy,
  className,
  ...rest
}: Readonly<CopyableCodeProps>) {
  const labelId = useId();
  const [state, setState] = useState<CopyState>("idle");
  const codeRef = useRef<HTMLElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timerRef.current), []);

  const finish = (ok: boolean) => {
    setState(ok ? "copied" : "failed");
    if (!ok && codeRef.current) {
      const selection = window.getSelection();
      if (selection) {
        const range = document.createRange();
        range.selectNodeContents(codeRef.current);
        selection.removeAllRanges();
        selection.addRange(range);
      }
    }
    onCopy?.(ok);
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setState("idle"), ok ? RESET_OK_MS : RESET_FAIL_MS);
  };

  const copy = () => {
    const fallback = () => finish(legacyCopy(code));
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(code).then(() => finish(true), fallback);
    } else {
      fallback();
    }
  };

  const failedAria = labels.failedAria ?? labels.statusFailed;
  let ariaLabel: string | undefined;
  if (compact) {
    if (state === "copied") ariaLabel = labels.copied;
    else if (state === "failed") ariaLabel = failedAria;
    else ariaLabel = labels.copyAria ?? labels.copy;
  }
  let text = labels.copy;
  if (state === "copied") text = labels.copied;
  else if (state === "failed") text = labels.retry;
  let icon = Icon.Copy(18);
  if (state === "copied") icon = Icon.Check(18);
  else if (state === "failed") icon = Icon.RefreshCw(18);

  const button = (
    <button
      type="button"
      className={cx(
        "btn",
        compact ? "btn-ghost btn-icon" : "btn-secondary btn-sm",
        "ui-copycode-btn"
      )}
      data-copy-state={state}
      aria-label={ariaLabel}
      onClick={copy}
    >
      {icon}
      {compact ? null : <span>{text}</span>}
    </button>
  );
  const status = (
    <span
      className={cx("ui-copycode-status", compact && state !== "failed" && "visually-hidden")}
      role="status"
      data-tone={state === "copied" ? "success" : state === "failed" ? "error" : undefined}
    >
      {state === "idle" ? null : (
        <>
          {state === "copied" ? Icon.CircleCheck(16) : Icon.CircleX(16)}
          <span>{state === "copied" ? labels.statusCopied : labels.statusFailed}</span>
        </>
      )}
    </span>
  );
  const pre = (
    <pre
      className="ui-copycode-pre"
      tabIndex={0}
      role="region"
      aria-labelledby={label != null && !compact ? labelId : undefined}
      aria-label={label != null && !compact ? undefined : regionLabel}
    >
      <code ref={codeRef}>
        {prompt ? (
          <span className="ui-copycode-prompt" aria-hidden="true">
            {prompt}
          </span>
        ) : null}
        {code}
      </code>
    </pre>
  );

  return (
    <div {...rest} className={cx("ui-copycode", compact && "ui-copycode--compact", className)}>
      {compact ? (
        <>
          {pre}
          {button}
          {status}
        </>
      ) : (
        <>
          <div className="ui-copycode-head">
            {label != null ? (
              <span className="ui-copycode-label" id={labelId}>
                {label}
              </span>
            ) : null}
            {status}
            {button}
          </div>
          {pre}
        </>
      )}
    </div>
  );
}
