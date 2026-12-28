import type { ReactNode } from "react";

/**
 * The empty state of a data view: an icon, one sentence of what is missing and the one action that
 * fixes it. `plain` drops the card frame, for lists that already sit in a card or a dialog.
 */
export default function EmptyNotice({
  icon,
  text,
  action,
  plain = false,
}: Readonly<{
  /** e.g. Icon.Bell(32) */
  icon: ReactNode;
  text: string;
  /** A button or link */
  action?: ReactNode;
  plain?: boolean;
}>) {
  return (
    <div className={`ui-state${plain ? " ui-state--plain" : ""}`}>
      <div className="ui-state-icon" aria-hidden="true">
        {icon}
      </div>
      <p>{text}</p>
      {action}
    </div>
  );
}
