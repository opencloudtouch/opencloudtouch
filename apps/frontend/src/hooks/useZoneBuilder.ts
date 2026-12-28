import { useState, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useZones } from "./useZones";
import { useZoneNames } from "./useZoneNames";
import { useToast } from "../contexts/ToastContext";
import type { ZoneInfo } from "../api/zones";
import { getDeviceActionError } from "../utils/apiErrors";

/** Message for an update that stopped half-way, by what was already done. */
function partialKey(masterChanged: boolean, removed: boolean): string {
  if (masterChanged && removed) return "multiroom.partialMasterRemoved";
  return masterChanged ? "multiroom.partialMaster" : "multiroom.partialRemoved";
}

/** The zone after `masterId` became its master; the new master may not have been a member before. */
function withMaster(zone: ZoneInfo, masterId: string): ZoneInfo {
  const known = zone.members.some((m) => m.device_id === masterId);
  const members = known
    ? zone.members
    : [...zone.members, { device_id: masterId, ip_address: "", role: "slave" as const }];
  return {
    ...zone,
    master_id: masterId,
    members: members.map((m) => ({ ...m, role: m.device_id === masterId ? "master" : "slave" })),
  };
}

export function useZoneBuilder() {
  const { t } = useTranslation();
  const {
    zones,
    isLoading,
    error,
    refetch,
    createZone,
    dissolveZone,
    addMembers,
    removeMembers,
    changeMaster,
  } = useZones();
  const { getZoneName, setZoneName, removeZoneName } = useZoneNames();
  const { show: showToast } = useToast();

  const [selectedDevices, setSelectedDevices] = useState<string[]>([]);
  const [editingZone, setEditingZone] = useState<ZoneInfo | null>(null);
  const [operationLoading, setOperationLoading] = useState(false);
  /** master id of the zone that is being dissolved */
  const [dissolvingZone, setDissolvingZone] = useState<string | null>(null);

  const handleDeviceToggle = (deviceId: string) => {
    setSelectedDevices((prev) => {
      if (prev.includes(deviceId)) {
        return prev.filter((id) => id !== deviceId);
      }
      return [...prev, deviceId];
    });
  };

  const handleSetMaster = (deviceId: string) => {
    setSelectedDevices((prev) => {
      const without = prev.filter((id) => id !== deviceId);
      return [deviceId, ...without];
    });
  };

  const closeEdit = useCallback(() => {
    setEditingZone(null);
    setSelectedDevices([]);
  }, []);

  /** Not while an update runs: its requests are on the way, and a failed one continues in this edit. */
  const updating = operationLoading && dissolvingZone === null;
  const cancelEdit = () => {
    if (!updating) closeEdit();
  };

  /** Sends only the differences: master first, then the members to remove, then those to add. */
  const updateZone = useCallback(
    async (zone: ZoneInfo, selected: string[]) => {
      const masterId = selected[0]!;
      let current = zone;
      let removed = false;
      let sent = false;
      try {
        if (masterId !== zone.master_id) {
          await changeMaster(zone.master_id, masterId);
          sent = true;
          current = withMaster(zone, masterId);
          const customName = getZoneName(zone.master_id, "");
          if (customName) {
            setZoneName(masterId, customName);
            removeZoneName(zone.master_id);
          }
        }
        const memberIds = current.members.map((m) => m.device_id);
        const toRemove = memberIds.filter((id) => !selected.includes(id));
        const toAdd = selected.filter((id) => !memberIds.includes(id));
        if (toRemove.length > 0) {
          await removeMembers(masterId, toRemove);
          sent = true;
          removed = true;
          current = {
            ...current,
            members: current.members.filter((m) => !toRemove.includes(m.device_id)),
          };
        }
        if (toAdd.length > 0) {
          await addMembers(masterId, toAdd);
          sent = true;
        }
        closeEdit();
        if (sent) showToast(t("multiroom.zoneUpdated"), "success");
      } catch (err) {
        if (sent) {
          // Stay in the edit with what is true now, so a second try sends only the rest
          setEditingZone((open) => (open?.master_id === zone.master_id ? current : open));
          showToast(t(partialKey(current.master_id !== zone.master_id, removed)), "error");
          void refetch();
        } else {
          showToast(getDeviceActionError(t, err, "multiroom.zoneUpdateFailed"), "error");
        }
      }
    },
    [
      changeMaster,
      removeMembers,
      addMembers,
      getZoneName,
      setZoneName,
      removeZoneName,
      closeEdit,
      refetch,
      showToast,
      t,
    ]
  );

  const handleCreateZone = useCallback(async () => {
    if (operationLoading || selectedDevices.length < 2) return;

    setOperationLoading(true);
    try {
      if (editingZone) {
        await updateZone(editingZone, selectedDevices);
        return;
      }
      await createZone(selectedDevices[0]!, selectedDevices.slice(1));
      setSelectedDevices([]);
      showToast(t("multiroom.zoneCreated"), "success");
    } catch (err) {
      showToast(getDeviceActionError(t, err, "multiroom.zoneCreateFailed"), "error");
    } finally {
      setOperationLoading(false);
    }
  }, [operationLoading, selectedDevices, editingZone, updateZone, createZone, showToast, t]);

  const handleDissolveZone = useCallback(
    async (masterId: string) => {
      if (operationLoading) return;
      setOperationLoading(true);
      setDissolvingZone(masterId);
      try {
        await dissolveZone(masterId);
        removeZoneName(masterId);
        showToast(t("multiroom.zoneDissolved"), "success");
      } catch (err) {
        showToast(getDeviceActionError(t, err, "multiroom.zoneDissolveFailed"), "error");
      } finally {
        setOperationLoading(false);
        setDissolvingZone(null);
      }
    },
    [operationLoading, dissolveZone, removeZoneName, showToast, t]
  );

  const handleEditZone = (zone: ZoneInfo) => {
    setEditingZone(zone);
    // The first entry is the master
    const members = zone.members.map((m) => m.device_id).filter((id) => id !== zone.master_id);
    setSelectedDevices([zone.master_id, ...members]);
  };

  return {
    zones,
    isLoading,
    error,
    refetch,
    selectedDevices,
    editingZone,
    updating,
    operationLoading,
    dissolvingZone,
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
