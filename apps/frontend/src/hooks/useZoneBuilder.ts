import { useState, useCallback, useRef } from "react";
import { useZones } from "./useZones";
import { useZoneNames } from "./useZoneNames";
import { useToast } from "../contexts/ToastContext";
import type { ZoneInfo } from "../api/zones";

interface ZoneBuilderMessages {
  zoneCreated?: string;
  zoneUpdated?: string;
  zoneCreateFailed?: string;
  zoneUpdateFailed?: string;
  zoneDissolved?: string;
  zoneDissolveFailed?: string;
}

const DEFAULT_MESSAGES: Required<ZoneBuilderMessages> = {
  zoneCreated: "Zone erstellt",
  zoneUpdated: "Zone aktualisiert",
  zoneCreateFailed: "Zone konnte nicht erstellt werden",
  zoneUpdateFailed: "Zone konnte nicht aktualisiert werden",
  zoneDissolved: "Zone aufgelöst",
  zoneDissolveFailed: "Zone konnte nicht aufgelöst werden",
};

/** Result of the create/update action, for focus handling in the page */
export type ZoneBuildOutcome = "created" | "updated" | "unchanged" | "failed" | "ignored";

/** The zone's master by its role; master_id when no member carries the role */
export function zoneMasterId(zone: ZoneInfo): string {
  return zone.members.find((m) => m.role === "master")?.device_id ?? zone.master_id;
}

export function useZoneBuilder(messages?: ZoneBuilderMessages) {
  const msgs = { ...DEFAULT_MESSAGES, ...messages };
  const {
    zoneCreated,
    zoneUpdated,
    zoneCreateFailed,
    zoneUpdateFailed,
    zoneDissolved,
    zoneDissolveFailed,
  } = msgs;
  const { zones, isLoading, error, refetch, createZone, dissolveZone, addMembers, removeMembers } =
    useZones();
  const { getZoneName, setZoneName, removeZoneName } = useZoneNames();
  const { show: showToast } = useToast();

  const [selectedDevices, setSelectedDevices] = useState<string[]>([]);
  const [editingZone, setEditingZone] = useState<ZoneInfo | null>(null);
  const [operationLoading, setOperationLoading] = useState(false);
  const [confirmDissolve, setConfirmDissolve] = useState<string | null>(null);

  // Synchronous guard: a second click before the re-render must not send the request twice
  const runningRef = useRef(false);
  // Editing keeps the zone's master: it can neither be deselected nor replaced (changing the master
  // means dissolving the zone and creating it again)
  const editMasterId = editingZone ? zoneMasterId(editingZone) : null;

  const handleDeviceToggle = (deviceId: string) => {
    if (deviceId === editMasterId) return;
    setSelectedDevices((prev) => {
      if (prev.includes(deviceId)) {
        return prev.filter((id) => id !== deviceId);
      }
      return [...prev, deviceId];
    });
  };

  const handleSetMaster = (deviceId: string) => {
    if (editMasterId) return;
    setSelectedDevices((prev) => {
      const without = prev.filter((id) => id !== deviceId);
      return [deviceId, ...without];
    });
  };

  const handleCreateZone = useCallback(async (): Promise<ZoneBuildOutcome> => {
    if (selectedDevices.length < 2 || runningRef.current) return "ignored";

    runningRef.current = true;
    setOperationLoading(true);
    try {
      let outcome: ZoneBuildOutcome;
      if (editingZone) {
        const masterId = zoneMasterId(editingZone);
        const currentMemberIds = editingZone.members.map((m) => m.device_id);
        const toAdd = selectedDevices.filter(
          (id) => id !== masterId && !currentMemberIds.includes(id)
        );
        const toRemove = currentMemberIds.filter(
          (id) => id !== masterId && !selectedDevices.includes(id)
        );

        if (toRemove.length > 0) {
          await removeMembers(masterId, toRemove);
        }
        if (toAdd.length > 0) {
          await addMembers(masterId, toAdd);
        }
        outcome = toAdd.length + toRemove.length > 0 ? "updated" : "unchanged";
      } else {
        await createZone(selectedDevices[0]!, selectedDevices.slice(1));
        outcome = "created";
      }
      setSelectedDevices([]);
      setEditingZone(null);
      // Only report a change that was actually applied
      if (outcome === "created") showToast(zoneCreated, "success");
      else if (outcome === "updated") showToast(zoneUpdated, "success");
      return outcome;
    } catch {
      showToast(editingZone ? zoneUpdateFailed : zoneCreateFailed, "error");
      return "failed";
    } finally {
      runningRef.current = false;
      setOperationLoading(false);
    }
  }, [
    selectedDevices,
    editingZone,
    createZone,
    addMembers,
    removeMembers,
    showToast,
    zoneCreated,
    zoneUpdated,
    zoneCreateFailed,
    zoneUpdateFailed,
  ]);

  const handleDissolveZone = useCallback(
    async (masterId: string) => {
      setOperationLoading(true);
      try {
        await dissolveZone(masterId);
        removeZoneName(masterId);
        setConfirmDissolve(null);
        showToast(zoneDissolved, "success");
      } catch {
        showToast(zoneDissolveFailed, "error");
      } finally {
        setOperationLoading(false);
      }
    },
    [dissolveZone, removeZoneName, showToast, zoneDissolved, zoneDissolveFailed]
  );

  const handleEditZone = (zone: ZoneInfo) => {
    const masterId = zoneMasterId(zone);
    setEditingZone(zone);
    setSelectedDevices([
      masterId,
      ...zone.members.map((m) => m.device_id).filter((id) => id !== masterId),
    ]);
  };

  const cancelEdit = () => {
    setEditingZone(null);
    setSelectedDevices([]);
  };

  return {
    zones,
    isLoading,
    error,
    refetch,
    selectedDevices,
    editingZone,
    editMasterId,
    operationLoading,
    confirmDissolve,
    setConfirmDissolve,
    handleDeviceToggle,
    handleSetMaster,
    handleCreateZone,
    handleDissolveZone,
    handleEditZone,
    cancelEdit,
    getZoneName,
    setZoneName,
  };
}
