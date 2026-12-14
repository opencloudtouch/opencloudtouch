import { useState, useRef, useEffect, KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { getDeviceActionError } from "../utils/apiErrors";
import { useQueryClient } from "@tanstack/react-query";
import { renameDevice } from "../api/devices";
import { Icon } from "./Icon";
import "./DeviceNameEditor.css";

interface DeviceNameEditorProps {
  readonly deviceId: string;
  readonly name: string;
  readonly onRenamed?: (newName: string) => void;
  /** Saves the name; default renames the speaker. A stereo pair passes its own rename. */
  readonly rename?: (name: string) => Promise<{ name: string }>;
  readonly maxLength?: number;
}

export default function DeviceNameEditor({
  deviceId,
  name,
  onRenamed,
  rename,
  maxLength = 30,
}: Readonly<DeviceNameEditorProps>) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState(name);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false); // guards a second Enter / a blur in the same tick, before the state is rendered
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  // Set when the editor closes by Enter or Escape: focus goes back to the name button (not when the user tabbed away)
  const refocusButtonRef = useRef(false);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    } else if (!editing && refocusButtonRef.current) {
      refocusButtonRef.current = false;
      buttonRef.current?.focus();
    }
  }, [editing]);

  const startEditing = () => {
    setEditValue(name);
    setError(null);
    setStatus("");
    setEditing(true);
  };

  const cancel = (refocus = false) => {
    if (savingRef.current) return;
    refocusButtonRef.current = refocus;
    setEditing(false);
    setEditValue(name);
    setError(null);
  };

  const save = async (refocus = false) => {
    if (savingRef.current) return;
    const trimmed = editValue.trim();
    if (!trimmed || trimmed === name) {
      cancel(refocus);
      return;
    }
    if (trimmed.length > maxLength) {
      setError(t("deviceRename.tooLong"));
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const result = await (rename ?? ((n: string) => renameDevice(deviceId, n)))(trimmed);
      refocusButtonRef.current = refocus;
      setEditing(false);
      setStatus(t("deviceRename.renamed", { name: result.name }));
      onRenamed?.(result.name);
      void queryClient.invalidateQueries({ queryKey: ["devices"] });
    } catch (err) {
      setError(getDeviceActionError(t, err, "deviceRename.failed"));
      if (refocus) inputRef.current?.focus(); // the input stayed mounted and enabled: keep the user in it
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void save(true);
    } else if (e.key === "Escape") {
      cancel(true);
    }
  };

  const handleBlur = () => {
    if (savingRef.current) return;
    const trimmed = editValue.trim();
    if (trimmed && trimmed !== name) {
      void save();
    } else {
      cancel();
    }
  };

  // Mounted empty and kept across both modes, so the success message is announced
  const statusRegion = (
    <span className="visually-hidden" role="status" data-test="device-name-status">
      {status}
    </span>
  );

  if (editing) {
    return (
      <>
        <div className="dne" data-test="device-name-editor">
          <h2 className="dne-heading">
            <span className="dne-field">
              <input
                ref={inputRef}
                className="ui-input dne-input"
                type="text"
                value={editValue}
                onChange={(e) => setEditValue(e.target.value)}
                onKeyDown={handleKeyDown}
                onBlur={handleBlur}
                maxLength={maxLength}
                // never disabled while saving: the input has focus and would drop it to <body>
                readOnly={saving}
                aria-label={t("deviceRename.inputLabel")}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? "device-name-error" : undefined}
                aria-busy={saving || undefined}
                data-test="device-name-input"
              />
              {saving && (
                <span className="dne-saving ui-spin" aria-hidden="true">
                  {Icon.Loader(18)}
                </span>
              )}
            </span>
          </h2>
          {error && (
            <span
              id="device-name-error"
              className="ui-field-error dne-error"
              role="alert"
              data-test="device-name-error"
            >
              {Icon.CircleX(16)}
              <span>{error}</span>
            </span>
          )}
        </div>
        {statusRegion}
      </>
    );
  }

  return (
    <>
      {/* tabIndex -1: a programmatic focus target, e.g. after the previous device was removed */}
      <h2 className="dne-heading" tabIndex={-1} data-test="device-name-heading">
        <button
          ref={buttonRef}
          type="button"
          className="dne-btn"
          onClick={startEditing}
          title={`${name} — ${t("deviceRename.clickToEdit")}`}
          data-test="device-name"
          aria-label={`${name} — ${t("deviceRename.clickToEdit")}`}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") startEditing();
          }}
        >
          {/* A long name wraps to two lines and is then cut with an ellipsis; it never moves (no marquee).
              The full name stays in the accessible name and title, and a tap opens the editor with the full name. */}
          <span className="dne-text">{name}</span>
          <span className="dne-icon" aria-hidden="true">
            {Icon.Pencil(16)}
          </span>
        </button>
      </h2>
      {statusRegion}
    </>
  );
}
