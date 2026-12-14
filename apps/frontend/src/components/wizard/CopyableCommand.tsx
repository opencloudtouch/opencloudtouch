/**
 * CopyableCommand – displays a shell command with a clipboard copy button.
 * Supports both secure (navigator.clipboard) and non-secure (execCommand fallback) contexts.
 * The copy button is always visible (no hover reveal, touch-safe) and uses Lucide icons.
 * The outcome is announced in a polite live region; a failed copy is reported as failure, never as success.
 * The fallback restores focus to the copy button after its temporary textarea is removed.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "./Icon";
import WizardLiveStatus from "./WizardLiveStatus";
import "./wizard-base.css";

interface CopyableCommandProps {
  command: string;
}

type CopyState = "idle" | "copied" | "failed";

const RESET_AFTER_MS = 2000;

export default function CopyableCommand({ command }: Readonly<CopyableCommandProps>) {
  const { t } = useTranslation();
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const buttonRef = useRef<HTMLButtonElement>(null);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    },
    []
  );

  const showResult = (state: Exclude<CopyState, "idle">) => {
    if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    setCopyState(state);
    resetTimerRef.current = setTimeout(() => setCopyState("idle"), RESET_AFTER_MS);
  };

  const legacyCopy = () => {
    // Fallback for HTTP (non-secure context) or a rejected clipboard write
    const textarea = document.createElement("textarea");
    textarea.value = command;
    textarea.setAttribute("readonly", "");
    textarea.setAttribute("aria-hidden", "true");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    let copied: boolean;
    try {
      copied = document.execCommand("copy"); // NOSONAR(S1874): only way to copy in a non-secure (HTTP) context
    } catch {
      copied = false;
    } finally {
      textarea.remove();
      buttonRef.current?.focus();
    }
    showResult(copied ? "copied" : "failed");
  };

  const handleCopy = () => {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard
        .writeText(command)
        .then(() => showResult("copied"))
        .catch(legacyCopy);
    } else {
      legacyCopy();
    }
  };

  let announcement = "";
  if (copyState === "copied") announcement = t("setup.wizard.copyCommand.copied");
  if (copyState === "failed") announcement = t("setup.wizard.copyCommand.failed");

  return (
    <div className="ssh-command-wrapper">
      <pre
        className="ssh-hint-command"
        tabIndex={0} // NOSONAR(S6845): keyboard-focusable so scrollable content can be scrolled
      >
        {command}
      </pre>
      <button
        ref={buttonRef}
        type="button"
        className={`ssh-copy-btn ${copyState === "copied" ? "copied" : ""}`}
        onClick={handleCopy}
        title={t("a11y.copyToClipboard")}
        aria-label={t("a11y.copyCommand")}
      >
        {copyState === "copied" ? Icon.Check(18) : Icon.Copy(18)}
      </button>
      <WizardLiveStatus message={announcement} />
    </div>
  );
}
