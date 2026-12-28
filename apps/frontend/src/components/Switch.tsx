import { useTranslation } from "react-i18next";
import { busyProps } from "../utils/busy";
import { Icon } from "./Icon";

/**
 * Switch for a setting that takes effect immediately. The visible label next to it names what it
 * changes (`labelledBy`), its consequence or the reason why it is locked describes it
 * (`describedBy`); "On/Off" is only the state in words. While `busy` a spinner replaces the
 * word, the focus stays and clicks are ignored. `disabled` is for a setting that is not available.
 */
export default function Switch({
  checked,
  onToggle,
  labelledBy,
  describedBy,
  busy = false,
  disabled = false,
}: Readonly<{
  checked: boolean;
  onToggle: () => void;
  /** id of the visible label, see SettingRow's labelId */
  labelledBy: string;
  /** ids of the texts that belong to it: SettingRow's hint (`<labelId>-hint`), a notice, a reason */
  describedBy?: string;
  busy?: boolean;
  disabled?: boolean;
}>) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      className="ui-switch"
      disabled={disabled}
      {...busyProps(busy)}
      onClick={() => {
        if (!busy) onToggle();
      }}
    >
      <span className="ui-switch-val" aria-hidden="true">
        {busy ? (
          <span className="ui-spin">{Icon.Loader(16)}</span>
        ) : (
          t(checked ? "common.on" : "common.off")
        )}
      </span>
      <span className="ui-switch-track" aria-hidden="true" />
    </button>
  );
}
