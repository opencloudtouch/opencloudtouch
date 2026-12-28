/**
 * useStereoPairs Hook
 * Lists stereo pairs and offers rename / dissolve / repair. Reloads after each action.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  dissolveStereoPair,
  getStereoPairs,
  renameStereoPair,
  repairStereoPair,
  type StereoPair,
} from "../api/stereoPairs";
import { useDeviceEventContext } from "../contexts/DeviceEventContext";
import { userErrorMessage } from "../utils/errorMessages";

export type PairAction = "rename" | "dissolve" | "repair";

export interface StereoPairs {
  pairs: StereoPair[];
  isLoading: boolean;
  error: string | null;
  reload: () => void;
  /** id of the pair whose rename / dissolve / repair request is running, else null */
  busyId: number | null;
  /** which of the three it is */
  busyAction: PairAction | null;
  /** answers with the renamed pair */
  renamePair: (id: number, name: string) => Promise<StereoPair>;
  dissolvePair: (id: number) => Promise<void>;
  repairPair: (id: number) => Promise<void>;
}

/** `onChanged` runs when the loaded pairs differ from the previous load (not on the first one). */
export function useStereoPairs(onChanged?: () => void): StereoPairs {
  const [pairs, setPairs] = useState<StereoPair[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<{ id: number; action: PairAction } | null>(null);

  const lastSignatureRef = useRef<string | null>(null);
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;

  const load = useCallback(async () => {
    try {
      const loaded = await getStereoPairs();
      setPairs(loaded);
      setError(null);
      const signature = JSON.stringify(loaded.map((p) => [p.id, p.status, p.members]));
      if (lastSignatureRef.current !== null && lastSignatureRef.current !== signature) {
        onChangedRef.current?.();
      }
      lastSignatureRef.current = signature;
    } catch (e) {
      setError(userErrorMessage(e));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // A speaker reports a group change (pair created or dissolved, also outside OCT)
  const { subscribe } = useDeviceEventContext();
  useEffect(() => subscribe("group", "*", () => void load()), [subscribe, load]);

  const reload = useCallback(() => {
    setIsLoading(true);
    void load();
  }, [load]);

  // A failed action rejects (the caller shows it); the list is reloaded either way
  // because a failed dissolve or repair can leave the pair in a new state.
  const run = useCallback(
    async <T>(id: number, action: PairAction, request: () => Promise<T>): Promise<T> => {
      setBusy({ id, action });
      try {
        return await request();
      } finally {
        await load();
        setBusy(null);
      }
    },
    [load]
  );

  const renamePair = useCallback(
    (id: number, name: string) => run(id, "rename", () => renameStereoPair(id, name)),
    [run]
  );
  const dissolvePair = useCallback(
    (id: number) => run(id, "dissolve", () => dissolveStereoPair(id)),
    [run]
  );
  const repairPair = useCallback(
    (id: number) => run(id, "repair", () => repairStereoPair(id)),
    [run]
  );

  return {
    pairs,
    isLoading,
    error,
    reload,
    busyId: busy?.id ?? null,
    busyAction: busy?.action ?? null,
    renamePair,
    dissolvePair,
    repairPair,
  };
}
