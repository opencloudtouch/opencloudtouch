import { BrowserRouter, Routes, Route, Navigate } from "react-router";
import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { ToastProvider } from "./contexts/ToastContext";
import { DeviceEventProvider } from "./contexts/DeviceEventContext";
import { MotionConfig } from "framer-motion";
import { ErrorBoundary } from "./components/ErrorBoundary";
import Navigation from "./components/Navigation";
import { Button, SkipLink, StateBox } from "./ui";
import EmptyState from "./components/EmptyState";
import { Icon } from "./components/Icon";
import Devices from "./pages/Devices";
import MultiRoom from "./pages/MultiRoom";
import Settings from "./pages/Settings";
import About from "./pages/About";
import Licenses from "./pages/Licenses";
import Diagnostics from "./pages/Diagnostics";
import SetupWizard from "./pages/SetupWizard";
import NotFound from "./pages/NotFound";
import { Device } from "./api/devices";
import { useDevices } from "./hooks/useDevices";
import "./app-shell.css";

/**
 * AppRouter - Handles routing logic with device-based guards
 */
interface AppRouterProps {
  devices: Device[];
  isLoading: boolean;
  error: Error | null;
  onRetry: () => void;
}

function AppRouter({ devices: initialDevices, isLoading, error, onRetry }: AppRouterProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const devices = initialDevices;

  // The device was deleted in the backend: drop it from the cached list at once. (It used to be hidden by a local
  // "removed" set that was never cleared, so a device found again by a later scan stayed invisible until a reload.)
  const handleRemoveDevice = (deviceId: string) => {
    queryClient.setQueryData<Device[]>(["devices"], (old) =>
      (old ?? []).filter((d) => d.device_id !== deviceId)
    );
  };

  // REFACT-137: Show hint after 3s loading, retry hint after 8s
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

  if (isLoading) {
    const hints = [
      loadingSeconds >= 3 && loadingSeconds < 10 ? t("common.loadingHint") : null,
      loadingSeconds >= 8 ? t("common.retryHint") : null,
    ].filter((hint): hint is string => hint !== null);
    const loadingMessage =
      loadingSeconds < 4
        ? t("common.openCloudTouchLoading")
        : loadingSeconds < 10
          ? t("common.connectingToServer")
          : t("common.loadingTimeout");
    return (
      <div className="app">
        <main id="main-content" tabIndex={-1} className="app-main app-main--center">
          <StateBox
            variant="loading"
            headingLevel={1}
            className="app-state"
            title={loadingMessage}
            actions={
              loadingSeconds >= 8 ? (
                <Button variant="secondary" icon={Icon.RefreshCw(18)} onClick={onRetry}>
                  {t("common.retry")}
                </Button>
              ) : undefined
            }
          >
            {hints.length > 0
              ? hints.map((hint, i) => (
                  <span key={hint} className="app-state-hint">
                    {i > 0 ? " " : ""}
                    {hint}
                  </span>
                ))
              : null}
          </StateBox>
        </main>
      </div>
    );
  }

  if (error) {
    return (
      <div className="app">
        <main id="main-content" tabIndex={-1} className="app-main app-main--center">
          <StateBox
            variant="error"
            headingLevel={1}
            className="app-state"
            title={t("errors.devicesLoadTitle")}
            actions={
              <Button icon={Icon.RefreshCw(18)} onClick={onRetry}>
                {t("common.retry")}
              </Button>
            }
          >
            {t("errors.devicesLoadMessage")}
          </StateBox>
        </main>
      </div>
    );
  }
  return (
    <Routes>
      {/* Welcome Screen - shown when no devices, rendered WITHOUT NavBar/main */}
      <Route
        path="/welcome"
        element={
          devices.length === 0 ? (
            <div className="app">
              <div className="app-main">
                <EmptyState />
              </div>
            </div>
          ) : (
            <Navigate to="/" replace />
          )
        }
      />

      {/* All other routes - with NavBar and main wrapper */}
      <Route
        path="/*"
        element={
          <div className="app">
            <SkipLink>{t("a11y.skipToContent")}</SkipLink>
            <div className="app-header" data-test="app-header">
              <Navigation />
            </div>
            {/* every page brings its own <main id="main-content"> (ui/Page); this is only the scrolling area */}
            <div className="app-main">
              <Routes>
                {/* Setup Wizard — always available, manages its own loading/empty states */}
                <Route
                  path="/setup-wizard"
                  element={<SetupWizard devices={devices} isLoading={false} />}
                />

                {/* Main App Routes - require devices */}
                <Route
                  path="/*"
                  element={
                    devices.length > 0 ? (
                      <Routes>
                        <Route
                          path="/"
                          element={
                            <Devices
                              devices={devices}
                              onRemoveDevice={handleRemoveDevice}
                              onDevicesChanged={() =>
                                void queryClient.invalidateQueries({ queryKey: ["devices"] })
                              }
                            />
                          }
                        />
                        <Route
                          path="/multiroom"
                          element={
                            <MultiRoom
                              devices={devices}
                              onDevicesStale={() =>
                                void queryClient.invalidateQueries({ queryKey: ["devices"] })
                              }
                            />
                          }
                        />
                        <Route path="/settings" element={<Settings />} />
                        <Route path="/diagnostics" element={<Diagnostics />} />
                        <Route path="/about" element={<About />} />
                        <Route path="/licenses" element={<Licenses />} />
                        <Route path="*" element={<NotFound />} />
                      </Routes>
                    ) : (
                      <Navigate to="/welcome" replace />
                    )
                  }
                />
              </Routes>
            </div>
          </div>
        }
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
