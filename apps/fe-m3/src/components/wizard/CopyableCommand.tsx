/**
 * CopyableCommand: a shell command or path with a copy button (library CopyableCode).
 * The library component handles the clipboard API with an execCommand fallback and announces the result, also on failure.
 */
import { useTranslation } from "react-i18next";
import { CopyableCode } from "../../ui";

interface CopyableCommandProps {
  command: string;
  /** visible name of the code box (regular variant); defaults to "Command" */
  label?: string;
  /** compact variant: icon-only copy button after the code (paths, short commands) */
  compact?: boolean;
  /** decorative prompt in front of the command, for example "$ " */
  prompt?: string;
}

export default function CopyableCommand({
  command,
  label,
  compact = false,
  prompt,
}: Readonly<CopyableCommandProps>) {
  const { t } = useTranslation();
  const name = label ?? t("setup.copy.commandLabel", "Command");

  return (
    <CopyableCode
      code={command}
      prompt={prompt}
      label={compact ? undefined : name}
      regionLabel={name}
      compact={compact}
      labels={{
        copy: t("setup.copy.copy", "Copy"),
        copied: t("setup.copy.copied", "Copied"),
        retry: t("setup.copy.retry", "Try again"),
        statusCopied: t("setup.copy.statusCopied", "Copied to the clipboard"),
        statusFailed: t(
          "setup.copy.statusFailed",
          "Copying failed. The text is selected, copy it by hand."
        ),
        copyAria: t("a11y.copyCommand"),
      }}
    />
  );
}
