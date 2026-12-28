/** Status box of a step: icon, title, one sentence and the buttons that belong to it. Errors and warnings are read at once. */
import type { ReactNode } from "react";
import { Icon } from "./Icon";

const ICONS = { error: "CircleX", warning: "Alert", success: "CircleCheck" } as const;

export default function StepNotice({
  tone,
  title,
  text,
  className = "",
  children,
  dataTest,
}: Readonly<{
  tone: keyof typeof ICONS;
  title?: string;
  text?: ReactNode;
  className?: string;
  /** Buttons */
  children?: ReactNode;
  dataTest?: string;
}>) {
  return (
    <div
      className={`${className} wz-status wz-status--${tone}`}
      role={tone === "success" ? "status" : "alert"}
      tabIndex={-1}
      data-test={dataTest}
    >
      <span className="wz-icon" aria-hidden="true">
        {Icon[ICONS[tone]]()}
      </span>
      <div className="wz-status-body">
        {title && <strong className="wz-status-title">{title}</strong>}
        {text && <p>{text}</p>}
        {children && <div className="wz-status-actions">{children}</div>}
      </div>
    </div>
  );
}
