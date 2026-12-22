/**
 * DLNA media server API client.
 * Contract: /api/dlna/* and /api/presets/dlna (see apps/backend/openapi.yaml)
 */

import type { components } from "./generated/schema";
import { throwIfNotOk } from "./types";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "";

type Schemas = components["schemas"];
export type DlnaItem = Schemas["DlnaItem"];
export type DlnaBrowsePage = Schemas["DlnaBrowseResponse"];
export type DlnaSearchPage = Schemas["DlnaSearchResponse"];
export type DlnaObjectPath = Schemas["DlnaObjectPath"];
export type NativeServer = Schemas["NativeServer"];
export type DlnaSearchSetting = Schemas["DlnaSearchSetting"];
export type DlnaSearchStatus = Schemas["DlnaSearchStatus"];
export type DlnaRetestResult = Schemas["DlnaRetestResponse"];
export type NativeServerList = Schemas["NativeServerList"];
export type DlnaPresetRequest = Schemas["PresetDlnaRequest"];
export type PresetResponse = Schemas["PresetResponse"];
export type FolderPlayability = Schemas["DlnaFolderPlayabilityEntry"]["playability"];
export type DlnaSaveRequest = Omit<DlnaPresetRequest, "confirm"> & { confirm?: boolean };
export type DlnaRecentSaveRequest = Omit<Schemas["PresetDlnaFromRecentRequest"], "confirm"> & {
  confirm?: boolean;
};

export const DLNA_PAGE_SIZE = 50;

const serverUrl = (serverId: string) =>
  `${API_BASE_URL}/api/dlna/servers/${encodeURIComponent(serverId)}`;
const nativeUrl = (deviceId: string, serverId: string) =>
  `${API_BASE_URL}/api/dlna/native/${encodeURIComponent(deviceId)}/servers/${encodeURIComponent(serverId)}`;

export async function getDlnaServers(signal?: AbortSignal): Promise<Record<string, unknown>[]> {
  const response = await fetch(`${API_BASE_URL}/api/dlna/servers`, { signal });
  await throwIfNotOk(response, "Failed to list media servers");
  return response.json();
}

/** One page of a folder (objectId "0" is the root); has_more drives paging. */
export async function browseDlna(
  serverId: string,
  objectId: string,
  startingIndex: number,
  requestedCount = DLNA_PAGE_SIZE,
  signal?: AbortSignal
): Promise<DlnaBrowsePage> {
  const query = new URLSearchParams({
    object_id: objectId,
    starting_index: String(startingIndex),
    requested_count: String(requestedCount),
  });
  const response = await fetch(`${serverUrl(serverId)}/browse?${query}`, { signal });
  await throwIfNotOk(response, "Failed to browse media server");
  return response.json();
}

/** The server's own library search: one merged first page, no paging (has_more is false). */
export async function searchDlna(
  serverId: string,
  q: string,
  signal?: AbortSignal
): Promise<DlnaSearchPage> {
  const query = new URLSearchParams({
    q,
    container_id: "0",
    requested_count: String(DLNA_PAGE_SIZE),
  });
  const response = await fetch(`${serverUrl(serverId)}/search?${query}`, { signal });
  await throwIfNotOk(response, "Failed to search media server");
  return response.json();
}

export async function getDlnaObjectPath(
  serverId: string,
  objectId: string,
  signal?: AbortSignal
): Promise<DlnaObjectPath> {
  const response = await fetch(
    `${serverUrl(serverId)}/objects/path?${new URLSearchParams({ object_id: objectId })}`,
    { signal }
  );
  await throwIfNotOk(response, "Failed to resolve media server path");
  return response.json();
}

export async function getAlbumRoot(serverId: string, signal?: AbortSignal): Promise<string | null> {
  const response = await fetch(`${serverUrl(serverId)}/album-root`, { signal });
  await throwIfNotOk(response, "Failed to load album root");
  const body: Schemas["DlnaAlbumRoot"] = await response.json();
  return body.object_id;
}

export async function getFirstChildAudio(
  serverId: string,
  objectId: string,
  signal?: AbortSignal
): Promise<Schemas["FirstChildAudio"]> {
  const response = await fetch(
    `${serverUrl(serverId)}/first-child-audio?${new URLSearchParams({ object_id: objectId })}`,
    { signal }
  );
  await throwIfNotOk(response, "Failed to check folder content");
  return response.json();
}

/** Max. folders per playability request (one browse page); the backend refuses more. */
export const PLAYABILITY_BATCH = 50;

/** Per folder: "unplayable" when all of its tracks are FLAC the speaker cannot play. */
export async function getFolderPlayability(
  serverId: string,
  objectIds: string[],
  signal?: AbortSignal
): Promise<Schemas["DlnaFolderPlayability"]> {
  const query = new URLSearchParams(objectIds.map((id) => ["object_id", id]));
  const response = await fetch(`${serverUrl(serverId)}/folder-playability?${query}`, { signal });
  await throwIfNotOk(response, "Failed to check folder playability");
  return response.json();
}

/** Why the speaker could not start a folder or track; asked once the speaker gave up. */
export async function getStartFailure(
  serverId: string,
  objectId: string,
  isContainer: boolean
): Promise<Schemas["DlnaStartFailure"]> {
  const query = new URLSearchParams({ object_id: objectId, is_container: String(isContainer) });
  const response = await fetch(`${serverUrl(serverId)}/start-failure?${query}`);
  await throwIfNotOk(response, "Failed to check the failed start");
  return response.json();
}

/**
 * Live server states plus the speaker's migration state (migration_failed disables enable).
 * discover=false answers at once from the known servers instead of a ~6 s SSDP search.
 */
export async function getNativeServers(
  deviceId: string,
  signal?: AbortSignal,
  discover = true
): Promise<NativeServerList> {
  const query = new URLSearchParams({ device_id: deviceId });
  if (!discover) query.set("discover", "false");
  const response = await fetch(`${API_BASE_URL}/api/dlna/native?${query}`, { signal });
  await throwIfNotOk(response, "Failed to load media server state");
  return response.json();
}

export async function enableNativeServer(
  deviceId: string,
  serverId: string
): Promise<NativeServer> {
  const response = await fetch(nativeUrl(deviceId, serverId), { method: "PUT" });
  await throwIfNotOk(response, "Failed to set up media server");
  return response.json();
}

/** Without force, 409 dlna_native_slots_affected carries extra.slots; force removes anyway. */
export async function disableNativeServer(
  deviceId: string,
  serverId: string,
  force: boolean
): Promise<void> {
  const response = await fetch(`${nativeUrl(deviceId, serverId)}?force=${force}`, {
    method: "DELETE",
  });
  await throwIfNotOk(response, "Failed to remove media server");
}

/** Library search setting of every known server; discover=true rescans the network first. */
export async function getSearchSettings(
  discover: boolean,
  signal?: AbortSignal
): Promise<DlnaSearchSetting[]> {
  const response = await fetch(`${API_BASE_URL}/api/dlna/search-settings?discover=${discover}`, {
    signal,
  });
  await throwIfNotOk(response, "Failed to load media server search settings");
  return response.json();
}

export async function setSearchEnabled(
  serverId: string,
  enabled: boolean
): Promise<DlnaSearchSetting> {
  const response = await fetch(`${serverUrl(serverId)}/search`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled }),
  });
  await throwIfNotOk(response, "Failed to save media server search setting");
  return response.json();
}

/** Hide a media server from the source dialog (or show it again). */
export async function setServerHidden(
  serverId: string,
  hidden: boolean
): Promise<DlnaSearchSetting> {
  const response = await fetch(`${serverUrl(serverId)}/hidden`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ hidden }),
  });
  await throwIfNotOk(response, "Failed to save media server visibility");
  return response.json();
}

/** At most three small searches (title, album, artist); the answer comes at the end. */
export async function retestSearch(serverId: string): Promise<DlnaRetestResult> {
  const response = await fetch(`${serverUrl(serverId)}/search/retest`, { method: "POST" });
  await throwIfNotOk(response, "Failed to test media server search");
  return response.json();
}

/** 409 dlna_folder_no_audio_first carries extra.title; resend with confirm: true to save anyway. */
export async function saveDlnaPreset(request: DlnaSaveRequest): Promise<PresetResponse> {
  const response = await fetch(`${API_BASE_URL}/api/presets/dlna`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  await throwIfNotOk(response, "Failed to save media preset");
  return response.json();
}

/** Saves a media library recent; the same 409 dlna_folder_no_audio_first as saveDlnaPreset. */
export async function saveDlnaFromRecent(request: DlnaRecentSaveRequest): Promise<PresetResponse> {
  const response = await fetch(`${API_BASE_URL}/api/presets/dlna/from-recent`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  await throwIfNotOk(response, "Failed to save media preset");
  return response.json();
}
