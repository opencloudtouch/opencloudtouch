import { useState, type ReactNode } from "react";
import { useLocation } from "react-router";
import { useTranslation } from "react-i18next";
import { ErrorBoundary } from "./ErrorBoundary";
import { Icon } from "./Icon";
import { focusPageHeading, useDocumentTitle } from "../hooks/useRouteAnnouncer";
import "./ErrorBoundary.css";

interface RouteErrorFallbackProps {
  error: Error;
  onRetry: () => void;
}

function RouteErrorFallback({ error, onRetry }: Readonly<RouteErrorFallbackProps>) {
  const { t } = useTranslation();
  useDocumentTitle(t("errors.errorBoundaryTitle"));

  return (
    <div className="eb-route">
      <div className="eb-card" role="alert">
        <div className="eb-icon" aria-hidden="true">
          {Icon.Alert(32)}
        </div>
        <h1 className="eb-title">{t("errors.errorBoundaryTitle")}</h1>
        <p className="eb-message">{t("shell.routeError.message")}</p>

        <details className="eb-details">
          <summary>
            <span>{t("errors.errorDetails")}</span>
            <span className="eb-chevron" aria-hidden="true">
              {Icon.ChevronDown(18)}
            </span>
          </summary>
          <pre
            tabIndex={0} // NOSONAR(S6845): scrollable region must be keyboard-focusable (WCAG 2.1.1)
          >
            {error.toString()}
          </pre>
        </details>

        <div className="eb-actions">
          <button type="button" className="btn btn-primary" onClick={onRetry}>
            {Icon.Rotate(18)} {t("common.retry")}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Error boundary for one route, rendered inside <main>: a crashing page shows an error card while
 * header, navigation, skip link and connection banner stay. It resets on every route change (keyed by
 * pathname), and Retry remounts the page. The app-wide ErrorBoundary stays as the last resort.
 */
export function RouteErrorBoundary({ children }: Readonly<{ children: ReactNode }>) {
  const { pathname } = useLocation();
  const [attempt, setAttempt] = useState(0);

  return (
    <ErrorBoundary
      key={`${pathname}#${attempt}`}
      fallback={(error) => (
        <RouteErrorFallback
          error={error}
          onRetry={() => {
            // A new key remounts the page from scratch; then move focus off the removed button.
            setAttempt((n) => n + 1);
            setTimeout(() => focusPageHeading(document.getElementById("main-content")), 0);
          }}
        />
      )}
    >
      {children}
    </ErrorBoundary>
  );
}
