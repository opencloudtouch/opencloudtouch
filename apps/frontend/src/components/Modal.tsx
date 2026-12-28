import { useEffect, useRef, type ReactNode } from "react";
import { DialogAnnouncer } from "../contexts/AnnouncerContext";
import "./Modal.css";

/**
 * Modal: shared dialog on the native <dialog> element (showModal()).
 * Gives every dialog: focus trap + inert background (native), Esc, backdrop click, focus return to the opener,
 * live regions for messages that come while it is open, body/main scroll lock, aria-labelledby/-describedby,
 * role="alertdialog" variant, sizes sm | md | lg (lg = full-screen sheet on phones <= 600px).
 * Put `data-autofocus` on the element that should get the first focus; otherwise the browser picks the first tabbable one.
 */
export interface ModalProps {
  open: boolean;
  onClose: () => void;
  /** id of the visible title element inside the dialog */
  labelledBy: string;
  describedBy?: string;
  size?: "sm" | "md" | "lg";
  /** only pass "alertdialog" for confirmations: a modal <dialog> already exposes the dialog role and modal semantics */
  role?: "alertdialog";
  /** click on the dimmed area closes (default true) */
  closeOnBackdrop?: boolean;
  /** native Esc calls onClose (default true); set false when the caller handles Esc itself */
  closeOnEscape?: boolean;
  /** extra attributes for the overlay / panel, e.g. { "data-test": "modal-overlay" } */
  overlayData?: Record<string, string>;
  panelData?: Record<string, string>;
  children: ReactNode;
}

let lockCount = 0;
function lockScroll() {
  if (lockCount++ === 0) document.body.classList.add("dlg-scroll-lock");
}
function unlockScroll() {
  if (--lockCount === 0) document.body.classList.remove("dlg-scroll-lock");
}

/** Focus after a dialog closed: the opener, else the dialog it was opened from, else the page. */
function returnFocus(opener: HTMLElement | null) {
  if (opener?.isConnected) opener.focus();
  // A disabled or hidden opener takes no focus and reports nothing, so look where the focus really is
  const active = document.activeElement;
  if (active && active !== document.body) return;
  const parent = Array.from(document.querySelectorAll("dialog[open]")).at(-1);
  const target =
    parent?.querySelector<HTMLElement>(".dlg-panel") ?? document.getElementById("main-content");
  if (target && !target.hasAttribute("tabindex")) target.tabIndex = -1;
  target?.focus();
}

export default function Modal({
  open,
  onClose,
  labelledBy,
  describedBy,
  size = "md",
  role,
  closeOnBackdrop = true,
  closeOnEscape = true,
  overlayData,
  panelData,
  children,
}: Readonly<ModalProps>) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    const active = document.activeElement;
    // <body> is what is "focused" when nothing is (e.g. the opener was disabled): that is no opener
    const opener = active instanceof HTMLElement && active !== document.body ? active : null;
    // jsdom has no showModal(): fall back to the open attribute
    if (typeof dialog.showModal === "function") {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute("open", "");
    }
    lockScroll();
    dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    return () => {
      unlockScroll();
      if (typeof dialog.close === "function") dialog.close();
      else dialog.removeAttribute("open");
      returnFocus(opener);
    };
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={dialogRef}
      className={`dlg dlg--${size}`}
      role={role}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      onCancel={(e) => {
        e.preventDefault(); // React state stays the single source of truth
        // React passes a nested dialog's cancel up to this one: Esc closes only the inner dialog.
        if (e.target !== e.currentTarget) return;
        if (closeOnEscape) onClose();
      }}
    >
      <div
        className="dlg-overlay"
        role="presentation" // click-only backdrop: the dialog carries the semantics, keyboard users close with Escape
        onClick={(e) => {
          if (closeOnBackdrop && e.target === e.currentTarget) onClose();
        }}
        {...overlayData}
      >
        <div className="dlg-panel" {...panelData}>
          {children}
        </div>
      </div>
      <DialogAnnouncer />
    </dialog>
  );
}
