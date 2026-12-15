import { useEffect, useState } from "react";
import { getDeviceDiagnosis } from "../api/diagnostics";

const POLL_EVERY_S = 3;
/** Accept an answer without a seen outage only after this long: it still answers a few seconds after the command. */
const MIN_WAIT_S = 100;
const GIVE_UP_S = 240;

/** True when the speaker answers, false when it does not, null when OCT itself failed (proves nothing). */
export async function speakerAnswers(deviceId: string): Promise<boolean | null> {
  try {
    const report = await getDeviceDiagnosis(deviceId);
    return report.findings.some((f) => f.code === "reachable.ok");
  } catch {
    return null;
  }
}

/**
 * While `active`, asks OCT's diagnosis of the speaker every 3 s and ends with "done" once the speaker was gone
 * and came back (plan W7), or "timeout" after 4 minutes. `goneSeen` mirrors "the speaker was gone", for the words.
 * Seconds are counted by the interval (not the clock), so tests can drive the wait with fake timers.
 */
export function useRestartWait(
  active: boolean,
  deviceId: string,
  onEnd: (result: "done" | "timeout") => void
) {
  const [goneSeen, setGoneSeen] = useState(false);
  // A new wait starts without the outage of the last one
  const [wasActive, setWasActive] = useState(active);
  if (active !== wasActive) {
    setWasActive(active);
    if (active) setGoneSeen(false);
  }

  useEffect(() => {
    if (!active) return;
    let seconds = 0;
    let gone = false;
    let polling = false;
    let stopped = false;
    const stop = (result: "done" | "timeout") => {
      stopped = true;
      clearInterval(timer);
      onEnd(result);
    };
    const timer = setInterval(() => {
      seconds += 1;
      if (seconds >= GIVE_UP_S) return stop("timeout");
      if (seconds % POLL_EVERY_S !== 0 || polling) return;
      polling = true;
      void speakerAnswers(deviceId).then((answers) => {
        polling = false;
        if (stopped) return;
        if (answers === false) {
          gone = true;
          setGoneSeen(true);
        }
        if (answers && (gone || seconds >= MIN_WAIT_S)) stop("done");
      });
    }, 1000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [active, deviceId, onEnd]);

  return goneSeen;
}
