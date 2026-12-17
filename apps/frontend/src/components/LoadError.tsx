import { useTranslation } from "react-i18next";
import { Icon } from "./Icon";

/**
 * The error state of a data view: an icon, one sentence of what failed (a translated sentence,
 * never raw error text) and a Retry button. It never looks like an empty list.
 */
export default function LoadError({
  message,
  onRetry,
}: Readonly<{ message: string; onRetry: () => void }>) {
  const { t } = useTranslation();
  return (
    <div className="ui-state ui-state--error" role="alert">
      <div className="ui-state-icon" aria-hidden="true">
        {Icon.CircleX(32)}
      </div>
      <p>{message}</p>
      <button type="button" className="btn btn-outline" onClick={onRetry}>
        {t("common.retry")}
      </button>
    </div>
  );
}
