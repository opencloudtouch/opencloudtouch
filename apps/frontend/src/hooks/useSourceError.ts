import { useCallback, useEffect, useRef, useState } from "react";
import { useDeviceEventContext } from "../contexts/DeviceEventContext";

/** Specific codes within this time belong to one press (e.g. 3101, then 1651). */
const PRESS_MS = 5000;
/** OCT's own name for code 0: the media server was lost while a track played. */
const SERVER_LOST = "MEDIA_SERVER_LOST";

interface SourceError {
  code: number;
  notSetUp?: boolean;
  name?: typeof SERVER_LOST;
}

/**
 * `source_error` code (0 = INVALID_SOURCE) of a device (a press the speaker could not start);
 * cleared when playback starts. `notSetUp`: the speaker's margeURL does not point at this OCT.
 * Of one press the first specific code is kept: it names the cause, later ones are follow-ups.
 */
export function useSourceError(deviceId: string | undefined) {
  const { subscribe } = useDeviceEventContext();
  const [error, setError] = useState<SourceError | null>(null);
  const pressAtRef = useRef(0); // time of the first specific code of the latest press

  useEffect(() => {
    setError(null);
    if (!deviceId) return;
    const unsubError = subscribe("source_error", deviceId, (data) => {
      const code = data.code;
      if (typeof code !== "number") return;
      // INVALID_SOURCE (code 0) follows a specific speaker error for the same press: keep the specific one.
      // shortcut: presses are told apart by time (PRESS_MS), add a press id if presses overlap.
      const next: SourceError = { code };
      if (data.not_set_up === true) next.notSetUp = true;
      if (data.name === SERVER_LOST) next.name = SERVER_LOST;
      const now = Date.now();
      const samePress = code !== 0 && now - pressAtRef.current < PRESS_MS;
      if (code !== 0 && !samePress) pressAtRef.current = now;
      setError((prev) => (prev && prev.code !== 0 && (code === 0 || samePress) ? prev : next));
    });
    const unsubPlaying = subscribe("now_playing", deviceId, (data) => {
      if (data.state === "PLAY_STATE") setError(null);
    });
    return () => {
      unsubError();
      unsubPlaying();
    };
  }, [deviceId, subscribe]);

  const dismiss = useCallback(() => setError(null), []);
  return { error, dismiss };
}
