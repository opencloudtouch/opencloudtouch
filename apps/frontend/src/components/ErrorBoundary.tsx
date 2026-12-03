import { Component, ReactNode } from "react";
import { i18next } from "../i18n";
import { Icon } from "./Icon";
import { Button, CopyableCode, Disclosure, StateBox } from "../ui";
import "./ErrorBoundary.css";

interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: (error: Error, reset: () => void) => ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  reloading: boolean;
}

/**
 * Error Boundary Component
 * Catches JavaScript errors anywhere in the child component tree
 * Displays fallback UI instead of crashing the whole app
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null, reloading: false };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    // Update state so the next render will show the fallback UI
    return { hasError: true, error, reloading: false };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    // Log error to console in development
    console.error("ErrorBoundary caught an error:", error, errorInfo);

    // TODO: In production, log to error reporting service (e.g., Sentry)
    // logErrorToService(error, errorInfo);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null, reloading: false });
  };

  render() {
    if (this.state.hasError && this.state.error) {
      // Custom fallback UI if provided
      if (this.props.fallback) {
        return this.props.fallback(this.state.error, this.handleReset);
      }

      // Default fallback UI (replaces the whole app, so it brings its own <main> and h1)
      const { error } = this.state;
      const t = (key: string, fallback?: string) =>
        fallback ? i18next.t(key, fallback) : i18next.t(key);
      return (
        <main className="eb" id="main-content" tabIndex={-1}>
          <div className="eb-inner">
            <StateBox
              variant="error"
              headingLevel={1}
              className="eb-card"
              title={t("errors.errorBoundaryTitle")}
              actions={
                <>
                  <Button
                    icon={Icon.RefreshCw(18)}
                    busy={this.state.reloading}
                    onClick={() => {
                      this.setState({ reloading: true });
                      window.location.reload();
                    }}
                  >
                    {t("common.reloadPage")}
                  </Button>
                  <Button variant="secondary" icon={Icon.Rotate(18)} onClick={this.handleReset}>
                    {t("common.retry")}
                  </Button>
                </>
              }
            >
              {t("errors.errorBoundaryMessage")}
            </StateBox>
            <Disclosure summary={t("errors.errorDetails")} className="eb-details">
              <CopyableCode
                label={t("errors.stackTrace", "Stack trace")}
                code={error.stack ?? error.toString()}
                labels={{
                  copy: t("errors.stackCopy", "Copy"),
                  copied: t("errors.stackCopied", "Copied"),
                  retry: t("errors.stackCopyRetry", "Try again"),
                  statusCopied: t("errors.stackStatusCopied", "The error details were copied."),
                  statusFailed: t(
                    "errors.stackStatusFailed",
                    "Copying failed. The text is selected: copy it by hand."
                  ),
                }}
              />
            </Disclosure>
          </div>
        </main>
      );
    }

    return this.props.children;
  }
}
