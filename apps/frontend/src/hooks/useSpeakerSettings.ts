/** React Query hooks for the speaker settings page: one query, one mutation per row. */
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getSpeakerSettings, type SpeakerSettings } from "../api/speakerSettings";

export const speakerSettingsKey = (deviceId: string) => ["speaker-settings", deviceId] as const;

export function useSpeakerSettings(deviceId: string) {
  return useQuery<SpeakerSettings>({
    queryKey: speakerSettingsKey(deviceId),
    queryFn: () => getSpeakerSettings(deviceId),
    retry: false,
    refetchOnWindowFocus: false,
  });
}

/**
 * One write of the page: the answer is the speaker's read-back state, so it replaces the cached
 * settings. `saved` is true for a short moment after success (quiet inline check).
 */
export function useSettingWrite<V>(
  deviceId: string,
  write: (value: V) => Promise<SpeakerSettings | unknown>
) {
  const queryClient = useQueryClient();
  const mutation = useMutation<SpeakerSettings | unknown, Error, V>({
    mutationFn: write,
    onSuccess: (data) => {
      if (data && typeof data === "object" && "support" in data) {
        queryClient.setQueryData(speakerSettingsKey(deviceId), data);
      }
    },
  });
  const [saved, setSaved] = useState(false);
  const { isSuccess, submittedAt } = mutation;
  useEffect(() => {
    if (!isSuccess) return;
    setSaved(true);
    const timer = setTimeout(() => setSaved(false), 2500);
    return () => clearTimeout(timer);
  }, [isSuccess, submittedAt]);
  return { ...mutation, saved: saved && isSuccess };
}
