/**
 * CopyableCommand – displays a shell command with a clipboard copy button.
 * Supports both secure (navigator.clipboard) and non-secure (execCommand fallback) contexts.
 * Markup change only: the copy button is always visible (no hover reveal, touch-safe) and uses Lucide icons.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useAnnounce } from "../../contexts/AnnouncerContext";
import { Icon } from "./Icon";
import "./wizard-base.css";

interface CopyableCommandProps {
  command: string;
}

export default function CopyableCommand({ command }: Readonly<CopyableCommandProps>) {
  const { t } = useTranslation();
  const announce = useAnnounce();
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);

  const markCopied = () => {
    setCopied(true);
    setFailed(false);
    announce(t("setup.copied"));
    setTimeout(() => setCopied(false), 2000);
  };

  const legacyCopy = () => {
    // Fallback for HTTP (non-secure context) or a rejected clipboard write
    const textarea = document.createElement("textarea");
    textarea.value = command;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    const button = document.activeElement;
    textarea.focus();
    textarea.select();
    let done = false;
    try {
      done = document.execCommand("copy"); // NOSONAR(S1874): only way to copy in a non-secure (HTTP) context
    } catch {
      // the message below says so
    }
    textarea.remove();
    if (button instanceof HTMLElement) button.focus(); // the textarea took the focus with it
    if (done) markCopied();
    else {
      setFailed(true);
      announce(t("setup.copyFailed"));
    }
  };

  const handleCopy = () => {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(command).then(markCopied).catch(legacyCopy);
    } else {
      legacyCopy();
    }
  };

  return (
    <div className="ssh-command">
      <div className="ssh-command-wrapper">
        <pre
          className="ssh-hint-command"
          tabIndex={0} // NOSONAR(S6845): keyboard-focusable so scrollable content can be scrolled
        >
          {command}
        </pre>
        <button
          className={`btn btn-icon btn-ghost ssh-copy-btn${copied ? " copied" : ""}`}
          onClick={handleCopy}
          title={t("a11y.copyToClipboard")}
          aria-label={t("a11y.copyCommand")}
        >
          {copied ? Icon.Check(18) : Icon.Copy(18)}
        </button>
      </div>
      {failed && (
        <p className="ui-field-error">
          {Icon.CircleX(16)}
          <span>{t("setup.copyFailed")}</span>
        </p>
      )}
    </div>
  );
}
