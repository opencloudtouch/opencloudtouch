/**
 * useRestoreRebootWatch - observes the speaker's reboot that ends a restore (REC-06).
 *
 * The watch starts as soon as the restore request is sent (runKey > 0, e.g. the mutation's
 * submittedAt), so a speaker that goes offline while the request is still running, or before the
 * verification step mounts, is not missed. A new runKey starts a fresh observation.
 */
import { useEffect, useState } from "react";
import { useDeviceEventContext } from "../contexts/DeviceEventContext";
import { isOfflineConnection } from "./useDeviceEvents";

export interface RebootObservation {
  /** The speaker was seen offline after the restore request was sent. */
  readonly offlineSeen: boolean;
  /** The speaker was seen connected again after going offline. */
  readonly backOnline: boolean;
}

const NONE: RebootObservation = { offlineSeen: false, backOnline: false };

export function useRestoreRebootWatch(deviceId: string, runKey: number): RebootObservation {
  const { subscribe } = useDeviceEventContext();
  const [observed, setObserved] = useState<{ key: number; value: RebootObservation }>({
    key: runKey,
    value: NONE,
  });

  useEffect(() => {
    if (!deviceId || runKey <= 0) return;
    return subscribe("connection", deviceId, (data) => {
      setObserved((prev) => {
        const current = prev.key === runKey ? prev.value : NONE;
        if (isOfflineConnection(data.connection_state)) {
          if (current.offlineSeen && !current.backOnline) return prev;
          return { key: runKey, value: { offlineSeen: true, backOnline: false } };
        }
        if (data.connection_state === "connected" && current.offlineSeen && !current.backOnline) {
          return { key: runKey, value: { offlineSeen: true, backOnline: true } };
        }
        return prev;
      });
    });
  }, [deviceId, runKey, subscribe]);

  return observed.key === runKey ? observed.value : NONE;
}
