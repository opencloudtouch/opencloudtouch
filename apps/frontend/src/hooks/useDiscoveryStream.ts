import { useEffect, useState, useCallback, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Device } from "../api/devices";
import { octDebug } from "../utils/debug";

/**
 * Safe JSON.parse: returns parsed value or null on SyntaxError.
 * Prevents a single malformed SSE packet from crashing the discovery stream.
 */
function safeParse<T>(raw: string, eventType: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch (err) {
    console.error(`[SSE] Failed to parse ${eventType} event payload:`, raw, err);
    return null;
  }
}

const nameKey = (d: Device) => d.name.normalize("NFKD").toLowerCase();

/** Adds the devices found during the stream that the cache does not know yet, sorted like the backend list. */
function mergeDevices(old: Device[] | undefined, found: Device[]): Device[] {
  const existing = old || [];
  const known = new Set(existing.map((d) => d.device_id));
  const newDevices = found.filter((d) => !known.has(d.device_id));
  // same order as the backend list (by name): the refetch must not reorder what the user sees
  return [...existing, ...newDevices].sort((x, y) => nameKey(x).localeCompare(nameKey(y)));
}

/** State reducer: one more device counted under `key`. */
const countStat = (key: "discovered" | "failed") => (prev: DiscoveryState) => ({
  ...prev,
  stats: { ...prev.stats, [key]: prev.stats[key] + 1 },
});

const addSynced = (device: Device) => (prev: DiscoveryState) => ({
  ...prev,
  devicesFound: [...prev.devicesFound, device],
  stats: { ...prev.stats, synced: prev.stats.synced + 1 },
});

const stopWith =
  (error: string, errorKind: DiscoveryState["errorKind"]) => (prev: DiscoveryState) => ({
    ...prev,
    isDiscovering: false,
    error,
    errorKind,
  });

/** Message and kind of a server "error" event; a body that is not JSON keeps the defaults. */
function parseServerError(raw: string): { message: string; kind: DiscoveryState["errorKind"] } {
  try {
    const data = JSON.parse(raw);
    return {
      message: data.message || "Discovery failed",
      kind: data.code === "discovery_in_progress" ? "alreadyRunning" : "failed",
    };
  } catch {
    // parse error - use default message
    return { message: "Discovery failed", kind: "failed" };
  }
}

/**
 * Discovery Event Types from Backend SSE
 */
export type DiscoveryEventType =
  | "started"
  | "device_found"
  | "device_synced"
  | "device_failed"
  | "completed"
  | "error";

export interface DiscoveryEvent {
  type: DiscoveryEventType;
  data: unknown;
}

/** A speaker the search found but could not read. The event carries the address, a name only if the backend adds one. */
export interface FailedDevice {
  ip: string;
  name?: string;
}

export interface DiscoveryState {
  isDiscovering: boolean;
  devicesFound: Device[];
  failedDevices: FailedDevice[];
  completed: boolean;
  error: string | null;
  /** "alreadyRunning": the backend refused because a scan is running; "failed": anything else. */
  errorKind: "failed" | "alreadyRunning" | null;
  stats: {
    discovered: number;
    synced: number;
    failed: number;
  };
}

/**
 * Hook for progressive device discovery via SSE
 *
 * Opens EventSource to /api/devices/discover/stream and receives
 * device_found/device_synced events in real-time.
 *
 * Frontend can show devices immediately as they're discovered.
 */
export function useDiscoveryStream() {
  const queryClient = useQueryClient();
  const eventSourceRef = useRef<EventSource | null>(null);
  // Tracks synced devices synchronously to avoid setState batching issues
  const devicesFoundRef = useRef<Device[]>([]);

  const [state, setState] = useState<DiscoveryState>({
    isDiscovering: false,
    devicesFound: [],
    failedDevices: [],
    completed: false,
    error: null,
    errorKind: null,
    stats: { discovered: 0, synced: 0, failed: 0 },
  });

  const startDiscovery = useCallback(() => {
    // Close existing connection
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
    }

    // Reset state
    devicesFoundRef.current = [];
    setState({
      isDiscovering: true,
      devicesFound: [],
      failedDevices: [],
      completed: false,
      error: null,
      errorKind: null,
      stats: { discovered: 0, synced: 0, failed: 0 },
    });

    // Open SSE connection (relative URL for same-origin)
    const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "";
    const eventSource = new EventSource(`${API_BASE_URL}/api/devices/discover/stream`);
    eventSourceRef.current = eventSource;

    // Handle started event
    eventSource.addEventListener("started", (e: MessageEvent) => {
      octDebug("SSE", "Discovery started:", e.data);
    });

    // Handle device_found event
    eventSource.addEventListener("device_found", (e: MessageEvent) => {
      const data = safeParse<unknown>(e.data, "device_found");
      if (!data) return;
      octDebug("SSE", "Device found:", data);

      setState(countStat("discovered"));
    });

    // Handle device_synced event
    eventSource.addEventListener("device_synced", (e: MessageEvent) => {
      const device = safeParse<Device>(e.data, "device_synced");
      if (!device) return;
      octDebug("SSE", "Device synced:", device);

      // Track synchronously via ref (used by completed handler for atomic cache update)
      const already = devicesFoundRef.current.some((d) => d.device_id === device.device_id);
      if (!already) {
        devicesFoundRef.current = [...devicesFoundRef.current, device];
      }

      setState(addSynced(device));

      // NOTE: Do NOT call queryClient.setQueryData here.
      // Doing so updates App.devices incrementally, which triggers the /welcome
      // route guard (devices.length > 0) to redirect to / before all devices
      // are loaded – unmounting EmptyState and closing the SSE connection.
      // Cache is updated atomically in the `completed` handler instead.
    });

    // Handle device_failed event
    eventSource.addEventListener("device_failed", (e: MessageEvent) => {
      const data = safeParse<{ ip?: unknown; name?: unknown }>(e.data, "device_failed");
      if (!data) return;
      console.warn("[SSE] Device failed:", data);

      const failed: FailedDevice | null =
        typeof data.ip === "string" && data.ip
          ? { ip: data.ip, ...(typeof data.name === "string" && data.name && { name: data.name }) }
          : null;
      setState((prev) => ({
        ...countStat("failed")(prev),
        failedDevices:
          failed && !prev.failedDevices.some((f) => f.ip === failed.ip)
            ? [...prev.failedDevices, failed]
            : prev.failedDevices,
      }));
    });

    // Handle completed event
    eventSource.addEventListener("completed", (e: MessageEvent) => {
      const data = safeParse<{ discovered: number; synced: number; failed: number }>(
        e.data,
        "completed"
      );
      if (!data) return;
      octDebug("SSE", "Discovery completed:", data);

      // Atomically update cache with ALL discovered devices before marking
      // completed=true. This ensures the route guard (devices.length > 0)
      // only triggers AFTER all devices are available, preventing EmptyState
      // from unmounting mid-stream and closing the SSE connection prematurely.
      queryClient.setQueryData(["devices"], (old: Device[] | undefined) =>
        mergeDevices(old, devicesFoundRef.current)
      );

      setState((prev) => ({
        ...prev,
        isDiscovering: false,
        completed: true,
        stats: data,
      }));

      // Final refetch to ensure consistency
      void queryClient.invalidateQueries({ queryKey: ["devices"] });

      // Close connection
      eventSource.close();
      eventSourceRef.current = null;
    });

    // Handle error event. EventSource also dispatches connection failures as a plain Event under the same
    // name, those carry no data and are left to onerror.
    let serverErrorHandled = false;
    eventSource.addEventListener("error", (e: Event) => {
      if (!(e instanceof MessageEvent)) return;
      serverErrorHandled = true;
      const { message, kind } = parseServerError(e.data);

      console.error("[SSE] Discovery error:", message);

      setState(stopWith(message, kind));

      // Close connection
      eventSource.close();
      eventSourceRef.current = null;
    });

    // Handle connection errors (network issue, 409 conflict, etc.)
    eventSource.onerror = (e) => {
      // the server already reported the real reason through an "error" event: do not overwrite it
      if (serverErrorHandled) return;
      console.error("[SSE] Connection error:", e);

      // A closed connection can be a 500, a proxy error or a dropped network: the browser does not say which.
      // ("already running" arrives as a regular error event, see above.)
      setState(stopWith("Connection lost", "failed"));

      eventSource.close();
      eventSourceRef.current = null;
    };
  }, [queryClient]);

  const cancelDiscovery = useCallback(() => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }

    setState((prev) => ({
      ...prev,
      isDiscovering: false,
    }));
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
      }
    };
  }, []);

  return {
    ...state,
    startDiscovery,
    cancelDiscovery,
  };
}
