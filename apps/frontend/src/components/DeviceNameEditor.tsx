import { useRef, type FocusEvent } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { getDeviceActionError } from "../utils/apiErrors";
import { applyHooks } from "../utils/testHooks";
import { renameDevice } from "../api/devices";
import { InlineEdit } from "../ui";

interface DeviceNameEditorProps {
  readonly deviceId: string;
  readonly name: string;
  readonly onRenamed?: (newName: string) => void;
  /** Saves the name; default renames the speaker. A stereo pair passes its own rename. */
  readonly rename?: (name: string) => Promise<{ name: string }>;
  readonly maxLength?: number;
}

/**
 * The device name as an inline editor (library `InlineEdit`): Enter saves, Esc cancels. Leaving the field with a
 * changed name also saves it, as before: the library field does not do that by itself, so the focus leaving the
 * editor presses its save button (not when the pointer went to one of the editor's own buttons).
 */
export default function DeviceNameEditor({
  deviceId,
  name,
  onRenamed,
  rename,
  maxLength = 30,
}: Readonly<DeviceNameEditorProps>) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const pointerInsideRef = useRef(false);

  const save = async (next: string) => {
    // an empty or unchanged name is the same as cancelling: nothing to send
    if (!next || next === name) return;
    const result = await (rename ?? ((n: string) => renameDevice(deviceId, n)))(next);
    onRenamed?.(result.name);
    queryClient.invalidateQueries({ queryKey: ["devices"] });
  };

  const saveOnLeave = (event: FocusEvent<HTMLDivElement>) => {
    const wrapper = event.currentTarget;
    const editor = wrapper.querySelector<HTMLElement>(".ui-edit");
    const field = wrapper.querySelector<HTMLInputElement>(".ui-edit-input");
    if (editor?.dataset.mode !== "edit" || !field || field.disabled) return;
    if (pointerInsideRef.current || wrapper.contains(event.relatedTarget as Node | null)) return;
    wrapper.querySelector<HTMLButtonElement>(".ui-edit-actions button")?.click();
  };

  return (
    <div
      className="dv-name-edit"
      onPointerDown={() => {
        pointerInsideRef.current = true;
        setTimeout(() => {
          pointerInsideRef.current = false;
        }, 0);
      }}
      onBlur={saveOnLeave}
    >
      <InlineEdit
        ref={(root) =>
          applyHooks(root, [
            { attrs: { "data-test": "device-name-editor" } },
            { selector: ".ui-edit-display", attrs: { "data-test": "device-name" } },
            {
              selector: ".ui-edit-input",
              classes: ["dne-input"],
              attrs: { "data-test": "device-name-input" },
            },
            { selector: ".ui-field-error", attrs: { "data-test": "device-name-error" } },
          ])
        }
        value={name}
        maxLength={maxLength}
        label={t("deviceRename.inputLabel")}
        editHint={t("deviceRename.clickToEdit")}
        saveLabel={t("deviceRename.save", "Save name")}
        cancelLabel={t("common.cancel")}
        hint={t("deviceRename.hint", "Enter saves, Esc cancels")}
        savingHint={t("deviceRename.saving", "Saving…")}
        validate={(next) => (next.length > maxLength ? t("deviceRename.tooLong") : null)}
        saveError={(err) => getDeviceActionError(t, err, "deviceRename.failed")}
        savedAnnouncement={(saved) =>
          t("deviceRename.saved", "Name saved: {{name}}", { name: saved })
        }
        onSave={save}
      />
    </div>
  );
}
