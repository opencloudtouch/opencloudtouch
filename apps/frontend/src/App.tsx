import { BrowserRouter, Routes, Route, Navigate } from "react-router";
import { useState, useEffect, useRef, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { ToastProvider } from "./contexts/ToastContext";
import { DeviceEventProvider } from "./contexts/DeviceEventContext";
import ConnectionBanner from "./components/ConnectionBanner";
import { MotionConfig } from "framer-motion";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { RouteErrorBoundary } from "./components/RouteErrorBoundary";
import Navigation from "./components/Navigation";
import EmptyState from "./components/EmptyState";
import { Icon } from "./components/Icon";
import Devices from "./pages/Devices";
import MultiRoom from "./pages/MultiRoom";
import Settings from "./pages/Settings";
import About from "./pages/About";
import Licenses from "./pages/Licenses";
import Diagnostics from "./pages/Diagnostics";
import EmergencyRecovery from "./pages/EmergencyRecovery";
import ServerBackups from "./pages/ServerBackups";
import Alarms from "./pages/Alarms";
import SetupWizard from "./pages/SetupWizard";
import NotFound from "./pages/NotFound";
import { Device } from "./api/devices";
import { useDevices } from "./hooks/useDevices";
import { useRouteAnnouncer } from "./hooks/useRouteAnnouncer";
import "./ui-base.css";
import "./app-shell.css";

/** Device list state shared by the shell and the device-bound routes. */
interface DeviceLoadState {
  devices: Device[];
  isLoading: boolean;
  error: Error | null;
  onRetry: () => void;
}

/** REFACT-137: seconds the device list has been loading (hint after 3 s, retry hint after 8 s). */
function useLoadingSeconds(isLoading: boolean): number {
  const [loadingSeconds, setLoadingSeconds] = useState(0);
  useEffect(() => {
    if (!isLoading) {
      setLoadingSeconds(0);
      return;
    }
    const timer = setInterval(() => {
      setLoadingSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isLoading]);
  return loadingSeconds;
}

function DevicesLoading({
  loadingSeconds,
  onRetry,
}: Readonly<{ loadingSeconds: number; onRetry: () => void }>) {
  const { t } = useTranslation();
  let loadingMessage = t("common.loadingTimeout");
  if (loadingSeconds < 4) loadingMessage = t("common.openCloudTouchLoading");
  else if (loadingSeconds < 10) loadingMessage = t("common.connectingToServer");
  return (
    <div className="app-state" role="status" aria-live="polite" aria-label={t("common.loading")}>
      <div className="spinner" aria-hidden="true" />
      <p className="app-state-message">{loadingMessage}</p>
      {loadingSeconds >= 3 && loadingSeconds < 10 && (
        <p className="app-state-hint">{t("common.loadingHint")}</p>
      )}
      {loadingSeconds >= 8 && (
        <>
          <button className="btn btn-secondary" onClick={onRetry}>
            {Icon.RefreshCw(18)} {t("common.retry")}
          </button>
          <p className="app-state-hint">{t("common.retryHint")}</p>
        </>
      )}
    </div>
  );
}

function DevicesLoadError({ onRetry }: Readonly<{ onRetry: () => void }>) {
  const { t } = useTranslation();
  return (
    <div className="app-state" role="alert">
      <div className="app-state-icon" aria-hidden="true">
        {Icon.Alert(32)}
      </div>
      <h1 className="app-state-title">{t("errors.devicesLoadTitle")}</h1>
      <p className="app-state-message">{t("errors.devicesLoadMessage")}</p>
      <button className="btn btn-primary" onClick={onRetry} aria-label={t("common.retry")}>
        {Icon.RefreshCw(18)} {t("common.retry")}
      </button>
    </div>
  );
}

/**
 * SHELL-01: gate for the device-bound routes (/, /multiroom, /alarms) only. Loading and the
 * device-load error are shown in place of the page, inside the shell; with zero devices the user is
 * sent to the welcome screen. All other routes never wait for the device list.
 */
function DeviceRoute({
  devices,
  isLoading,
  error,
  onRetry,
  loadingSeconds,
  children,
}: Readonly<DeviceLoadState & { loadingSeconds: number; children: ReactNode }>) {
  if (isLoading) {
    return (
      <div className="app-route-state">
        <DevicesLoading loadingSeconds={loadingSeconds} onRetry={onRetry} />
      </div>
    );
  }
  if (error) {
    return (
      <div className="app-route-state">
        <DevicesLoadError onRetry={onRetry} />
      </div>
    );
  }
  if (devices.length === 0) return <Navigate to="/welcome" replace />;
  return <>{children}</>;
}

/** Welcome screen (zero devices): rendered without header and navigation. */
function WelcomeScreen({
  devices,
  isLoading,
  error,
  onRetry,
  loadingSeconds,
  mainRef,
}: Readonly<DeviceLoadState & { loadingSeconds: number; mainRef: RefObject<HTMLElement | null> }>) {
  // Errors are shown inside the shell (on the Devices route), where navigation stays available
  if (error || (!isLoading && devices.length > 0)) return <Navigate to="/" replace />;

  return (
    <div className="app">
      <ConnectionBanner />
      <main
        ref={mainRef}
        id="main-content"
        className={isLoading ? "app-main app-main--center" : "app-main"}
        tabIndex={-1}
      >
        {isLoading ? (
          <DevicesLoading loadingSeconds={loadingSeconds} onRetry={onRetry} />
        ) : (
          <EmptyState />
        )}
      </main>
    </div>
  );
}

/** App shell: skip link, header with navigation, connection banner and the routed <main>. */
function AppShell({
  mainRef,
  ...props
}: Readonly<DeviceLoadState & { loadingSeconds: number; mainRef: RefObject<HTMLElement | null> }>) {
  const { devices, isLoading } = props;
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  // The device was deleted in the backend: drop it from the cached list at once. (It used to be hidden by a local
  // "removed" set that was never cleared, so a device found again by a later scan stayed invisible until a reload.)
  const handleRemoveDevice = (deviceId: string) => {
    queryClient.setQueryData<Device[]>(["devices"], (old) =>
      (old ?? []).filter((d) => d.device_id !== deviceId)
    );
  };
  const invalidateDevices = () => void queryClient.invalidateQueries({ queryKey: ["devices"] });

  return (
    <div className="app">
      <a className="skip-link" href="#main-content">
        {t("a11y.skipToContent")}
      </a>
      <header className="app-header" data-test="app-header">
        <Navigation />
      </header>
      <ConnectionBanner />
      <main ref={mainRef} id="main-content" tabIndex={-1} className="app-main">
        <RouteErrorBoundary>
          <Routes>
            {/* Device-bound routes: wait for the device list */}
            <Route
              path="/"
              element={
                <DeviceRoute {...props}>
                  <Devices
                    devices={devices}
                    onRemoveDevice={handleRemoveDevice}
                    onDevicesChanged={invalidateDevices}
                  />
                </DeviceRoute>
              }
            />
            <Route
              path="/multiroom"
              element={
                <DeviceRoute {...props}>
                  <MultiRoom devices={devices} onDevicesStale={invalidateDevices} />
                </DeviceRoute>
              }
            />
            <Route
              path="/alarms"
              element={
                <DeviceRoute {...props}>
                  <Alarms />
                </DeviceRoute>
              }
            />

            {/* Setup Wizard — manages its own loading/empty states */}
            <Route
              path="/setup-wizard"
              element={<SetupWizard devices={devices} isLoading={isLoading} />}
            />

            {/* Device-independent routes: always reachable, also with zero devices or a failed load */}
            <Route path="/settings" element={<Settings />} />
            <Route path="/diagnostics" element={<Diagnostics />} />
            <Route path="/recovery/emergency" element={<EmergencyRecovery />} />
            <Route path="/recovery/backups" element={<ServerBackups />} />
            <Route path="/about" element={<About />} />
            <Route path="/licenses" element={<Licenses />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </RouteErrorBoundary>
      </main>
    </div>
  );
}

/**
 * AppRouter - the welcome screen (zero devices) and the app shell with all other routes
 */
function AppRouter(props: Readonly<DeviceLoadState>) {
  const loadingSeconds = useLoadingSeconds(props.isLoading);
  // One announcer for both screens (only one <main> exists at a time), so a change from the welcome
  // screen into the shell is a route change too (title, focus, scroll)
  const mainRef = useRef<HTMLElement>(null);
  useRouteAnnouncer(mainRef);
  return (
    <Routes>
      <Route
        path="/welcome"
        element={<WelcomeScreen {...props} loadingSeconds={loadingSeconds} mainRef={mainRef} />}
      />
      <Route
        path="/*"
        element={<AppShell {...props} loadingSeconds={loadingSeconds} mainRef={mainRef} />}
      />
    </Routes>
  );
}

function App() {
  const { data: devices = [], isLoading, error, refetch } = useDevices();

  const routerFutureFlags = {
    future: { v7_startTransition: true, v7_relativeSplatPath: true },
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const routerFutureFlagsAny = routerFutureFlags as any;

  return (
    <ErrorBoundary>
      {/* reducedMotion="user": framer-motion animations respect the OS "reduce motion" setting */}
      <MotionConfig reducedMotion="user">
        <BrowserRouter {...routerFutureFlagsAny}>
          <ToastProvider>
            <DeviceEventProvider>
              <AppRouter
                devices={devices}
                isLoading={isLoading}
                error={error}
                onRetry={() => refetch()}
              />
            </DeviceEventProvider>
          </ToastProvider>
        </BrowserRouter>
      </MotionConfig>
    </ErrorBoundary>
  );
}

export default App;
