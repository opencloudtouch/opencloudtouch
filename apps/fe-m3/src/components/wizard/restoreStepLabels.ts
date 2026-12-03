// English fallback labels of the restore steps; the UI translates them via restore.step_labels.<name>
export const STEP_LABELS: Record<string, string> = {
  pre_snapshot: "Pre-Restore Snapshot",
  config: "Config Files",
  presets: "Presets",
  hosts: "/etc/hosts",
  ntp: "/etc/ntpservers.txt",
  remote_services: "SSH Persistence",
  reboot: "Reboot",
};
