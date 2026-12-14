import "./i18n";
import { initLogBuffer } from "./utils/logBuffer";
import { initDebugFromBackend } from "./utils/debug";
import { StrictMode } from "react";

// Observe every API call from the first one on
installReachability();
// Install console interceptors ASAP so all logs are captured
initLogBuffer();
// Sync frontend debug flag from backend log level
void initDebugFromBackend();
import ReactDOM from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { createQueryClient } from "./queryClient";
import { installReachability } from "./reachability/reachability";
import App from "./App";
import "./index.css";

const queryClient = createQueryClient();

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Root element not found");

ReactDOM.createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>
);
