/**
 * DLNA hooks: state read live from the speaker (decision 35). Exception (maintainer request,
 * 2026-11-27): the media server lists of a device stay cached, so the DLNA tab shows the last
 * list at once while the quick list and the full search refresh it. Likewise (2026-11-28) the
 * folders and paths of the browser stay for the session: a reopened preset shows its saved
 * location at once while every query revalidates in the background.
 */

import {
  keepPreviousData,
  type QueryClient,
  useInfiniteQuery,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useCallback } from "react";
import {
  browseDlna,
  disableNativeServer,
  enableNativeServer,
  getDlnaObjectPath,
  getDlnaServers,
  getFolderPlayability,
  getNativeServers,
  getSearchSettings,
  retestSearch,
  searchDlna,
  setSearchEnabled,
  setServerHidden,
  type DlnaSearchSetting,
  type DlnaSearchStatus,
} from "../api/dlna";

const GC_TIME_MS = 5_000;

/** Where a saved preset opens (resolveDlnaPrefill); only a resolved location is stored. */
export const dlnaPrefillKey = (deviceId: string, account?: string | null, url?: string) => [
  "dlna",
  "prefill",
  deviceId,
  account,
  url,
];

export function useDlnaServers() {
  return useQuery({
    queryKey: ["dlna", "servers"],
    queryFn: ({ signal }) => getDlnaServers(signal),
    staleTime: 0,
    gcTime: GC_TIME_MS,
  });
}

/**
 * discover=false is the quick list of known servers; both share the invalidated key prefix.
 * Every list (the dialog prefetches the quick one) records servers whose search probe failed,
 * so the browser offers only the folder filter, also when an edit opens it without the list.
 */
export const nativeServersQuery = (deviceId: string, discover: boolean) => ({
  queryKey: ["dlna", "native", deviceId, discover],
  queryFn: async ({ signal, client }: { signal: AbortSignal; client: QueryClient }) => {
    const list = await getNativeServers(deviceId, signal, discover);
    for (const s of list.servers) {
      if (s.search_status) {
        // The stored status is the truth: it replaces a verdict learnt earlier in the session.
        client.setQueryData(noSearchKey(s.server_id), false);
        client.setQueryData(searchStatusKey(s.server_id), s.search_status);
      } else if (s.search === false) markDlnaNoSearch(client, s.server_id);
    }
    return list;
  },
  // Always refetched on mount, but the last list stays for an instant display.
  staleTime: 0,
  gcTime: Infinity,
});

export function useNativeServers(deviceId: string, discover = true, enabled = true) {
  return useQuery({ ...nativeServersQuery(deviceId, discover), enabled });
}

function useNativeMutation<T, V>(deviceId: string, fn: (vars: V) => Promise<T>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["dlna", "native", deviceId] }),
  });
}

export const useEnableNativeServer = (deviceId: string) =>
  useNativeMutation(deviceId, (serverId: string) => enableNativeServer(deviceId, serverId));

export const useDisableNativeServer = (deviceId: string) =>
  useNativeMutation(deviceId, ({ serverId, force }: { serverId: string; force: boolean }) =>
    disableNativeServer(deviceId, serverId, force)
  );

/**
 * One folder, paged by `has_more`; one request per page, nothing is prefetched. The previous
 * folder stays as placeholder until the new one answers, so the list never blanks out.
 */
export function useDlnaFolder(serverId: string, objectId: string) {
  return useInfiniteQuery({
    queryKey: ["dlna", "browse", serverId, objectId],
    queryFn: ({ pageParam, signal }) =>
      browseDlna(serverId, objectId, pageParam, undefined, signal),
    initialPageParam: 0,
    getNextPageParam: (last) => (last.has_more ? last.next_index : undefined),
    staleTime: 0,
    gcTime: Infinity,
    retry: false,
    placeholderData: keepPreviousData,
  });
}

/**
 * Folders that hold only FLAC the speaker cannot play: one request per batch of folder ids
 * (one per loaded browse page). Long-lived, since the backend caches its verdict as well;
 * a failed request marks nothing (the rows simply stay unmarked).
 */
export function useFolderPlayability(serverId: string, batches: string[][]) {
  return useQueries({
    queries: batches.map((ids) => ({
      queryKey: ["dlna", "playability", serverId, ids],
      queryFn: ({ signal }: { signal: AbortSignal }) => getFolderPlayability(serverId, ids, signal),
      staleTime: 10 * 60_000,
      gcTime: 10 * 60_000,
      retry: false,
    })),
    combine: (results) => {
      const unplayable = new Set<string>();
      for (const r of results)
        for (const f of r.data?.folders ?? [])
          if (f.playability === "unplayable") unplayable.add(f.object_id);
      return unplayable;
    },
  });
}

/** Library search: one merged page; never cached (gcTime 0), so neither are its errors. */
export function useDlnaSearch(serverId: string, q: string) {
  return useQuery({
    queryKey: ["dlna", "search", serverId, q],
    queryFn: ({ signal }) => searchDlna(serverId, q, signal),
    enabled: q !== "",
    staleTime: 0,
    gcTime: 0,
    retry: false,
    placeholderData: keepPreviousData,
  });
}

const noSearchKey = (serverId: string) => ["dlna", "noSearch", serverId];
const searchStatusKey = (serverId: string) => ["dlna", "searchStatus", serverId];

/** Records that a server cannot search (e.g. its stored search probe failed). */
export const markDlnaNoSearch = (queryClient: QueryClient, serverId: string) => {
  queryClient.setQueryData(noSearchKey(serverId), true);
  queryClient.setQueryData(searchStatusKey(serverId), null);
};

/**
 * Whether a server's search failed (unsupported, UPnP error, timeout): its browsers then only
 * filter the open folder, for the session, so a weak server is not searched again.
 */
export function useDlnaNoSearch(serverId: string) {
  const queryClient = useQueryClient();
  const { data: status } = useQuery({
    queryKey: searchStatusKey(serverId),
    queryFn: () =>
      queryClient.getQueryData<DlnaSearchStatus | null>(searchStatusKey(serverId)) ?? null,
    initialData: null,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  const { data } = useQuery({
    queryKey: noSearchKey(serverId),
    // Never refetched (staleTime Infinity); a refetch would keep the verdict anyway.
    queryFn: () => queryClient.getQueryData<boolean>(noSearchKey(serverId)) ?? false,
    initialData: false,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  // A runtime failure is stored by the backend: the lists refetch to show its reason.
  const markNoSearch = useCallback(() => {
    markDlnaNoSearch(queryClient, serverId);
    void queryClient.invalidateQueries({ queryKey: ["dlna", "native"] });
  }, [queryClient, serverId]);
  return { noSearch: data || (!!status && !status.enabled), status, markNoSearch };
}

export function useDlnaObjectPath(serverId: string, objectId: string | undefined) {
  return useQuery({
    queryKey: ["dlna", "path", serverId, objectId],
    queryFn: ({ signal }) => getDlnaObjectPath(serverId, objectId ?? "0", signal),
    enabled: objectId !== undefined && objectId !== "0",
    staleTime: 0,
    gcTime: Infinity,
    retry: false,
  });
}

const SETTINGS_KEY = ["dlna", "searchSettings"];

/** The library search setting of every known server (Settings page). */
export const useSearchSettings = () =>
  useQuery({
    queryKey: SETTINGS_KEY,
    queryFn: ({ signal }) => getSearchSettings(false, signal),
    staleTime: 0,
  });

/** "Find media servers": the same list after an SSDP rescan. */
export function useRescanSearchSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => getSearchSettings(true),
    onSuccess: (list) => queryClient.setQueryData(SETTINGS_KEY, list),
  });
}

/** A changed setting replaces its row at once and stales the speakers' server lists. */
function useSettingMutation<V, T extends { setting: DlnaSearchSetting }>(
  fn: (vars: V) => Promise<T>
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: ({ setting }) => {
      queryClient.setQueryData<DlnaSearchSetting[]>(SETTINGS_KEY, (list) =>
        list?.map((s) => (s.server_id === setting.server_id ? setting : s))
      );
      void queryClient.invalidateQueries({ queryKey: ["dlna", "native"] });
    },
  });
}

export const useSetServerHidden = () =>
  useSettingMutation(async ({ serverId, hidden }: { serverId: string; hidden: boolean }) => ({
    setting: await setServerHidden(serverId, hidden),
  }));

export const useSetSearchEnabled = () =>
  useSettingMutation(async ({ serverId, enabled }: { serverId: string; enabled: boolean }) => ({
    setting: await setSearchEnabled(serverId, enabled),
  }));

export const useRetestSearch = () =>
  useSettingMutation((serverId: string) => retestSearch(serverId));
