import { useEffect, useRef, type ReactNode } from "react";
import "./Modal.css";

/**
 * Modal: shared dialog on the native <dialog> element (showModal()).
 * Gives every dialog: focus trap + inert background (native), Esc, backdrop click (press and release both on the backdrop), focus return to the opener,
 * body/main scroll lock, aria-labelledby/-describedby, role="alertdialog" variant, sizes sm | md | lg
 * (lg = full-screen sheet on phones <= 600px).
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
  // Where the last pointer press went down and came up: a press that starts in the panel (text selection,
  // slider drag) and ends on the dimmed area, or the other way round, must not close the dialog.
  const pressRef = useRef<{ down: boolean; up: boolean } | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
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
      // return focus to the opener; if it is gone (e.g. an empty preset became assigned) fall back to <main>
      if (opener?.isConnected) opener.focus();
      else document.getElementById("main-content")?.focus();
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
        onPointerDown={(e) => {
          pressRef.current = { down: e.target === e.currentTarget, up: false };
        }}
        onPointerUp={(e) => {
          if (pressRef.current) pressRef.current.up = e.target === e.currentTarget;
        }}
        onClick={(e) => {
          const press = pressRef.current;
          pressRef.current = null;
          if (!closeOnBackdrop || e.target !== e.currentTarget) return;
          // a click without a recorded press (synthetic or assistive-technology click) is taken as is
          if (press && !(press.down && press.up)) return;
          onClose();
        }}
        {...overlayData}
      >
        <div className="dlg-panel" {...panelData}>
          {children}
        </div>
      </div>
    </dialog>
  );
}
