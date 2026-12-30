import { useLayoutEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { focusSurroundings } from "../utils/focus";
import { Icon } from "./Icon";

/** The failed change with its Retry. Both go away together: the row's control takes over the focus. */
function RowError({ text, onRetry }: Readonly<{ text: string; onRetry?: () => void }>) {
  const { t } = useTranslation();
  const boxRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = boxRef.current;
    const row = box?.parentElement;
    return () => {
      if (!box?.contains(document.activeElement)) return;
      const controls = [
        ...(row?.querySelectorAll<HTMLElement>(
          ".ui-setting-control :is(button, a[href], select, input):not(:disabled)"
        ) ?? []),
      ];
      const usable = controls.find((el) => !el.hasAttribute("aria-disabled")) ?? controls[0];
      if (usable) usable.focus();
      else focusSurroundings(row ?? null);
    };
  }, []);
  return (
    <div ref={boxRef} className="ui-setting-error ui-field-error" role="alert">
      {Icon.CircleX(16)}
      <span>{text}</span>
      {onRetry && (
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={(e) => {
            e.currentTarget.focus(); // Safari does not focus a clicked button: nothing could be handed on
            onRetry();
          }}
        >
          {t("common.retry")}
        </button>
      )}
    </div>
  );
}

/**
 * One setting: label and consequence on the left, the control (children) on the right, the result
 * under it. On narrow screens the control wraps below the text.
 *
 *   <SettingRow label={label} labelId={id} hint={consequence} error={failed ? sentence : null}>
 *     <Switch checked={on} labelledBy={id} describedBy={`${id}-hint`} onToggle={toggle} />
 *   </SettingRow>
 */
export default function SettingRow({
  label,
  labelId,
  hint,
  error,
  onRetry,
  saved = false,
  children,
}: Readonly<{
  label: string;
  /** id for the label, to name the control with aria-labelledby; the hint gets `<labelId>-hint` */
  labelId?: string;
  /** What the setting does, one sentence */
  hint?: ReactNode;
  /** Translated sentence of a failed change */
  error?: string | null;
  onRetry?: () => void;
  /** Shows "Saved" next to the control */
  saved?: boolean;
  children: ReactNode;
}>) {
  const { t } = useTranslation();
  return (
    <div className="ui-setting">
      <div className="ui-setting-text">
        <span className="ui-setting-label" id={labelId}>
          {label}
        </span>
        {hint && (
          <span className="ui-setting-hint" id={labelId && `${labelId}-hint`}>
            {hint}
          </span>
        )}
      </div>
      <div className="ui-setting-control">
        {saved && (
          <output className="ui-setting-saved">
            <span aria-hidden="true">{Icon.Check(16)}</span>
            {t("common.saved")}
          </output>
        )}
        {children}
      </div>
      {error && <RowError text={error} onRetry={onRetry} />}
    </div>
  );
}
