import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "./Icon";

/**
 * One setting: label and consequence on the left, the control (children) on the right, the result
 * under it. On narrow screens the control wraps below the text.
 *
 *   <SettingRow label={label} labelId={id} hint={consequence} error={failed ? sentence : null}>
 *     <Switch checked={on} labelledBy={id} onToggle={toggle} />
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
  /** id for the label, to name the control with aria-labelledby */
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
        {hint && <span className="ui-setting-hint">{hint}</span>}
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
      {error && (
        <div className="ui-setting-error ui-field-error" role="alert">
          {Icon.CircleX(16)}
          <span>{error}</span>
          {onRetry && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onRetry}>
              {t("common.retry")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
