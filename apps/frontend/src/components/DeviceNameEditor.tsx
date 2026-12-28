import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { renameDevice } from "../api/devices";
import InlineRename from "./InlineRename";

interface DeviceNameEditorProps {
  readonly deviceId: string;
  readonly name: string;
  readonly onRenamed?: (newName: string) => void;
  /** Saves the name; default renames the speaker. A stereo pair passes its own rename. */
  readonly rename?: (name: string) => Promise<{ name: string }>;
  readonly maxLength?: number;
}

/** Name of a speaker (or of its stereo pair) on the device card: InlineRename plus the reload of the list. */
export default function DeviceNameEditor({
  deviceId,
  name,
  onRenamed,
  rename,
  maxLength = 30,
}: Readonly<DeviceNameEditorProps>) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  return (
    <InlineRename
      name={name}
      maxLength={maxLength}
      label={t("deviceRename.inputLabel")}
      hint={t("deviceRename.clickToEdit")}
      onSave={async (next) => {
        const result = await (rename ? rename(next) : renameDevice(deviceId, next));
        onRenamed?.(result.name);
        void queryClient.invalidateQueries({ queryKey: ["devices"] });
        return result;
      }}
    />
  );
}
