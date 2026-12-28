import { useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { focusSurroundings } from "../utils/focus";
import { Icon } from "./Icon";

/**
 * The error state of a data view: an icon, one sentence of what failed (a translated sentence,
 * never raw error text) and a Retry button. It never looks like an empty list.
 * `variant="inline"` is the flat box for dialogs and cards.
 */
export default function LoadError({
  message,
  onRetry,
  title,
  headingLevel = 2,
  variant = "page",
}: Readonly<{
  message: string;
  onRetry: () => void;
  title?: string;
  /** Level of the title: 1 only where this is the whole page */
  headingLevel?: 1 | 2;
  variant?: "page" | "inline";
}>) {
  const { t } = useTranslation();
  const boxRef = useRef<HTMLDivElement>(null);
  const Title = `h${headingLevel}` as const;

  // Retry usually swaps this box for a loading view: the focus must not vanish with it
  useLayoutEffect(() => {
    const box = boxRef.current;
    return () => {
      if (box?.contains(document.activeElement)) focusSurroundings(box);
    };
  }, []);

  const retry = (
    <button
      type="button"
      className={`btn btn-outline${variant === "inline" ? " btn-sm" : ""}`}
      onClick={() => {
        boxRef.current?.focus();
        onRetry();
      }}
    >
      {t("common.retry")}
    </button>
  );

  if (variant === "inline") {
    return (
      <div
        ref={boxRef}
        className="wz-status wz-status--error ui-error-inline"
        role="alert"
        tabIndex={-1}
      >
        <span className="wz-icon" aria-hidden="true">
          {Icon.CircleX(22)}
        </span>
        <div className="wz-status-body">
          {title && <span className="wz-status-title">{title}</span>}
          <span className="wz-status-text">{message}</span>
        </div>
        {retry}
      </div>
    );
  }
  return (
    <div ref={boxRef} className="ui-state ui-state--error" role="alert" tabIndex={-1}>
      <div className="ui-state-icon" aria-hidden="true">
        {Icon.CircleX(32)}
      </div>
      {title && <Title>{title}</Title>}
      <p>{message}</p>
      {retry}
    </div>
  );
}
