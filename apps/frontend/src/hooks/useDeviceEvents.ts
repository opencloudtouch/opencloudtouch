/**
 * SSE connection hook for real-time device events.
 *
 * Connects to /api/events/device-stream and distributes parsed
 * events to subscribers by (eventType, deviceId).
 */

import { useEffect, useRef, useCallback, useState } from "react";
import type { components } from "../api/generated/schema";
import { octDebug } from "../utils/debug";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "";
const SSE_URL = `${API_BASE_URL}/api/events/device-stream`;
/** Wait before the page opens a new stream itself, after the browser gave up (CLOSED). */
const RECONNECT_DELAY_MS = 3000;
/**
 * The browser retries a broken stream by itself. When that has not worked after this long, the
 * page offers "Connect now"; the browser keeps retrying meanwhile.
 */
const GIVE_UP_AFTER_MS = 10_000;
/** The server sends a heartbeat event every 15 s; a stream silent for longer is dead. */
const STALE_AFTER_MS = 40_000;
const WATCHDOG_INTERVAL_MS = 10_000;

type Schemas = components["schemas"];

/** The JSON `data` of each device event, as published in openapi.yaml (schema version 1). */
export interface DeviceEventPayloads {
  volume: Schemas["SseVolumeEvent"];
  now_playing: Schemas["SseNowPlayingEvent"];
  metadata_enriched: Schemas["SseNowPlayingEvent"];
  presets: Schemas["SsePresetsEvent"];
  connection: Schemas["SseConnectionEvent"];
  source_error: Schemas["SseSourceErrorEvent"];
  zone: Schemas["SseDeviceEvent"];
  group: Schemas["SseDeviceEvent"];
}

export type DeviceEventType = keyof DeviceEventPayloads;

/** The speaker's WebSocket state as the backend sends it in `connection` events. */
export type DeviceConnectionState = Schemas["SseConnectionEvent"]["connection_state"];

/** True when OCT cannot currently reach the speaker, so shown values may be stale. */
export function isOfflineConnection(state: DeviceConnectionState): boolean {
  return state === "failed" || state === "reconnecting" || state === "disconnected";
}

/** Any device event before it is routed by its `event:` name. */
interface DeviceSSEEvent {
  device_id: string;
}

export type DeviceEventCallback<K extends DeviceEventType> = (data: DeviceEventPayloads[K]) => void;

interface Subscription {
  eventType: DeviceEventType;
  deviceId: string;
  callback: (data: DeviceSSEEvent) => void;
}

/**
 * Safe JSON.parse: returns parsed value or null on error.
 * Trust boundary: the backend's contract (test_event_contract) guarantees the shape.
 */
function safeParse(raw: string): DeviceSSEEvent | null {
  try {
    return JSON.parse(raw) as DeviceSSEEvent;
  } catch {
    console.error("[useDeviceEvents] Failed to parse SSE data:", raw);
    return null;
  }
}

export interface UseDeviceEventsReturn {
  subscribe: <K extends DeviceEventType>(
    eventType: K,
    deviceId: string,
    callback: DeviceEventCallback<K>
  ) => () => void;
  connected: boolean;
  /**
   * "connecting": the first connection. "reconnecting": lost, the page tries again by itself.
   * "disconnected": the connection did not come back for a while; the user may retry at once
   * with `reconnect` (the browser keeps trying meanwhile).
   */
  status: ConnectionStatus;
  /** Opens a new connection at once and starts the count of attempts again. */
  reconnect: () => void;
}

export type ConnectionStatus = "connecting" | "connected" | "reconnecting" | "disconnected";

/**
 * Hook that manages a single SSE connection and distributes events
 * to subscribers. Should be used once at the app level via context.
 */
export function useDeviceEvents(): UseDeviceEventsReturn {
  const subscriptionsRef = useRef<Subscription[]>([]);
  const eventSourceRef = useRef<EventSource | null>(null);
  const connectedRef = useRef(false);
  // Bumping this re-runs the connection effect, which opens a fresh EventSource.
  const [reconnects, setReconnects] = useState(0);
  const [status, setStatus] = useState<ConnectionStatus>("connecting");

  // Dispatch incoming event to matching subscribers
  const dispatch = useCallback((eventType: DeviceEventType, data: DeviceSSEEvent) => {
    const matchCount = subscriptionsRef.current.filter(
      (s) => s.eventType === eventType && (s.deviceId === "*" || s.deviceId === data.device_id)
    ).length;
    octDebug("SSE", `← ${eventType} for ${data.device_id} (${matchCount} subscribers)`, data);
    for (const sub of subscriptionsRef.current) {
      if (
        sub.eventType === eventType &&
        (sub.deviceId === "*" || sub.deviceId === data.device_id)
      ) {
        sub.callback(data);
      }
    }
  }, []);

  // Set up EventSource connection
  useEffect(() => {
    const eventSource = new EventSource(SSE_URL);
    eventSourceRef.current = eventSource;

    const eventTypes: DeviceEventType[] = [
      "volume",
      "now_playing",
      "presets",
      "zone",
      "group",
      "connection",
      "metadata_enriched",
      "source_error",
    ];

    // A connection can die without any error event (sleep, Wi-Fi change, a proxy dropping the
    // stream): the browser then waits forever and the page shows stale data. Any message,
    // including the server's heartbeat, proves the stream lives.
    let lastActivity = Date.now();
    // Started by the first error of a lost connection, cleared when the stream opens.
    let giveUpTimer: ReturnType<typeof setTimeout> | undefined;
    // A stream the page opened because the old one was lost may hang without any error event.
    if (reconnects > 0) giveUpTimer = setTimeout(() => setStatus("disconnected"), GIVE_UP_AFTER_MS);
    const handlers: Record<string, (e: MessageEvent) => void> = {};
    const heartbeat = () => {
      lastActivity = Date.now();
    };
    eventSource.addEventListener("heartbeat", heartbeat);
    for (const type of eventTypes) {
      const handler = (e: MessageEvent) => {
        lastActivity = Date.now();
        const data = safeParse(e.data);
        if (data) {
          dispatch(type, data);
        }
      };
      handlers[type] = handler;
      // Removed in the cleanup function below (iterates `handlers`).
      // eslint-disable-next-line @eslint-react/web-api-no-leaked-event-listener
      eventSource.addEventListener(type, handler);
    }

    eventSource.onopen = () => {
      lastActivity = Date.now();
      clearTimeout(giveUpTimer);
      giveUpTimer = undefined; // onerror starts a new timer only when none is set
      setStatus("connected");
      connectedRef.current = true;
      octDebug("SSE", "EventSource connected to " + SSE_URL);
    };

    const reconnect = () => setReconnects((n) => n + 1);
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;

    // The browser reconnects a broken stream by itself (readyState CONNECTING, delay from the
    // server's `retry:` field) and sends Last-Event-ID; the page only reports it. Where the
    // browser gives up (CLOSED, e.g. an HTTP error) the page opens a new stream.
    eventSource.onerror = () => {
      connectedRef.current = false;
      setStatus((s) => (s === "disconnected" ? s : "reconnecting"));
      giveUpTimer ??= setTimeout(() => setStatus("disconnected"), GIVE_UP_AFTER_MS);
      if (eventSource.readyState === EventSource.CLOSED && reconnectTimer === undefined) {
        octDebug("SSE", "EventSource closed — reconnecting");
        reconnectTimer = setTimeout(reconnect, RECONNECT_DELAY_MS);
      }
    };

    const isStale = () => Date.now() - lastActivity > STALE_AFTER_MS;

    // Reconnect at once when the tab becomes visible again on a closed or silent stream
    const onVisibilityChange = () => {
      if (
        document.visibilityState === "visible" &&
        (eventSource.readyState === EventSource.CLOSED || isStale())
      ) {
        setStatus("reconnecting");
        reconnect();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    // The network came back: the old connection is gone even if the browser has not noticed
    const onOnline = () => {
      setStatus("reconnecting");
      reconnect();
    };
    window.addEventListener("online", onOnline);

    const watchdog = setInterval(() => {
      if (isStale()) {
        // No error event comes from a dead connection: only the page can notice and replace it
        octDebug("SSE", "stream silent — reconnecting");
        connectedRef.current = false;
        setStatus("reconnecting");
        reconnect();
      }
    }, WATCHDOG_INTERVAL_MS);

    return () => {
      clearTimeout(reconnectTimer);
      clearTimeout(giveUpTimer);
      clearInterval(watchdog);
      window.removeEventListener("online", onOnline);
      eventSource.removeEventListener("heartbeat", heartbeat);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      for (const [type, handler] of Object.entries(handlers)) {
        eventSource.removeEventListener(type, handler);
      }
      eventSource.close();
      eventSourceRef.current = null;
      connectedRef.current = false;
    };
  }, [dispatch, reconnects]);

  // Subscribe API: returns an unsubscribe function
  const subscribe = useCallback(
    <K extends DeviceEventType>(
      eventType: K,
      deviceId: string,
      callback: DeviceEventCallback<K>
    ): (() => void) => {
      // Routed by eventType in dispatch(), so the data has the payload type of K
      const sub: Subscription = {
        eventType,
        deviceId,
        callback: (data) => callback(data as DeviceEventPayloads[K]),
      };
      subscriptionsRef.current = [...subscriptionsRef.current, sub];

      return () => {
        subscriptionsRef.current = subscriptionsRef.current.filter((s) => s !== sub);
      };
    },
    []
  );

  const reconnectNow = useCallback(() => {
    setStatus("reconnecting");
    setReconnects((n) => n + 1);
  }, []);

  return {
    subscribe,
    status,
    reconnect: reconnectNow,
    get connected() {
      return connectedRef.current;
    },
  };
}
