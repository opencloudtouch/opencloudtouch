/** Setup and restore wizard: leads through the steps that connect a speaker to OCT or undo that. */
import { useState, useEffect, useMemo, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { motion } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Device } from "../api/devices";
import { getServerInfo, enablePermanentSsh, completeWizard } from "../api/wizard";
import { createWizardAudit, WizardAuditLogger } from "../hooks/useWizardAudit";
import { useExecuteRestore } from "../hooks/useRestore";
import DeviceInfoHeader from "../components/wizard/DeviceInfoHeader";
import ConfirmDialog from "../components/ConfirmDialog";
import BackToDevice from "../components/BackToDevice";
import ProgressTracker, { WizardStep } from "../components/wizard/ProgressTracker";
import Step2USBPreparation from "../components/wizard/Step2USBPreparation";
import Step3PowerCycle from "../components/wizard/Step3PowerCycle";
import Step4Backup from "../components/wizard/Step4Backup";
import Step5ConfigModification from "../components/wizard/Step5ConfigModification";
import Step6HostsModification from "../components/wizard/Step6HostsModification";
import Step7NtpPatch from "../components/wizard/Step7NtpPatch";
import Step8Verification from "../components/wizard/Step8Verification";
import Step9Completion from "../components/wizard/Step9Completion";
import RestoreChoice from "../components/wizard/RestoreChoice";
import PageTitle from "../components/PageTitle";
import SetupWizardStates from "./SetupWizardStates";
import BackupScan from "../components/wizard/BackupScan";
import RestoreExecution from "../components/wizard/RestoreExecution";
import RestoreVerification from "../components/wizard/RestoreVerification";
import RestoreCompletion from "../components/wizard/RestoreCompletion";
import type { BackupSetResponse, RestoreStepResponse } from "../api/restore";
import "../components/wizard/wizard-base.css";
import { octDebug } from "../utils/debug";
import { pickDevice, setLastDeviceId } from "../utils/lastDevice";
import {
  WizardBusyContext,
  WizardMemoryContext,
  forgetWizardState,
  type WizardMemory,
} from "../hooks/useWizardState";

interface SetupWizardProps {
  devices: Device[];
  isLoading?: boolean;
}

/** Internal id of the hosts step (Step6HostsModification). */
const HOSTS_STEP = 5;

export default function SetupWizard({ devices, isLoading = false }: Readonly<SetupWizardProps>) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // The wizard changes setup_status in the backend: refresh the device list as soon as the wizard is left,
  // so the status badge on the Presets page is current without a page reload.
  useEffect(
    () => () => {
      void queryClient.invalidateQueries({ queryKey: ["devices"] });
    },
    [queryClient]
  );
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();

  const WIZARD_STEPS = useMemo<WizardStep[]>(
    () => [
      {
        id: 1,
        label: t("setup.step1.label"),
        description: t("setup.step1.description"),
        status: "pending",
      },
      {
        id: 2,
        label: t("setup.step2.label"),
        description: t("setup.step2.description"),
        status: "pending",
      },
      {
        id: 3,
        label: t("setup.step3.label"),
        description: t("setup.step3.description"),
        status: "pending",
      },
      {
        id: 4,
        label: t("setup.step4.label"),
        description: t("setup.step4.description"),
        status: "pending",
      },
      {
        id: 5,
        label: t("setup.step5.label"),
        description: t("setup.step5.description"),
        status: "pending",
      },
      {
        id: 6,
        label: t("setup.step6.label"),
        description: t("setup.step6.description"),
        status: "pending",
      },
      {
        id: 7,
        label: t("setup.step7.label"),
        description: t("setup.step7.description"),
        status: "pending",
      },
      {
        id: 8,
        label: t("setup.step8.label"),
        description: t("setup.step8.description"),
        status: "pending",
      },
    ],
    [t]
  );

  const [selectedDevice, setSelectedDevice] = useState<Device | null>(null);
  // Wizard mode comes from the URL: the gear menu links straight to ?mode=setup or ?mode=restore.
  // Without a mode (EmptyState, old links) the setup flow starts directly; there is no choice screen.
  const urlStepParam = searchParams.get("step");
  const wizardMode: "setup" | "restore" =
    searchParams.get("mode") === "restore" ? "restore" : "setup";
  // Restore flow state
  const [restoreStep, setRestoreStep] = useState(1); // 1=RestoreChoice, 2=BackupScan, 3=Execution, 4=Verification, 5=Completion
  const [restoreType, setRestoreType] = useState<"backup" | "clean">("clean");
  const [selectedBackupSet, setSelectedBackupSet] = useState<BackupSetResponse | null>(null);
  // A restore changes the speaker as soon as its step opens: this question stands before it
  const [confirmRestore, setConfirmRestore] = useState<"backup" | "clean" | null>(null);
  // Sent only by startRestore, once per confirmation: a render, a remount or a new address never sends it
  const restoreRun = useExecuteRestore();
  // Counts the starts, so a retry shows its step from the beginning
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const [restoreConfirmed, setRestoreConfirmed] = useState(false);
  const [restoreResults, setRestoreResults] = useState<RestoreStepResponse[]>([]);
  // Step can be initialized via URL param ?step=N (N is 1-based, matching old step numbering where
  // step 1 was device selection; remaining steps 2-9 map to internal steps 1-8).
  const urlStep = Number.parseInt(urlStepParam ?? "2", 10);
  const [currentStep, setCurrentStep] = useState(
    Number.isNaN(urlStep) ? 1 : Math.max(1, Math.min(urlStep - 1, 8))
  );
  // The step that was reached last, known before the next render: a second click on a button comes from a step
  // that the wizard has already left, and must not skip another one.
  const reachedStepRef = useRef(currentStep);
  // The step whose fade-in is over
  const [shownStep, setShownStep] = useState("");
  // The step works on the speaker right now: it must not be restarted from the header
  const [stepBusy, setStepBusy] = useState(false);
  // Only the progress is state: the labels are derived from the current language on every render, so
  // switching the language inside the wizard also translates the tracker.
  const [completedSteps, setCompletedSteps] = useState<number[]>([]);
  // Detected in the config step; the hosts step (id 5) only runs with an HTTPS proxy (strategy "hosts_only")
  const [strategy, setStrategy] = useState<string | null>(null);
  const hostsStepNeeded = strategy === "hosts_only";
  const steps = useMemo<WizardStep[]>(
    () =>
      WIZARD_STEPS.map((step) => {
        if (step.id === HOSTS_STEP && strategy !== null && strategy !== "hosts_only") {
          return { ...step, status: "skipped" };
        }
        return completedSteps.includes(step.id) ? { ...step, status: "completed" } : step;
      }),
    [WIZARD_STEPS, completedSteps, strategy]
  );

  // Restore flow has its own 5-step tracker (1=choice, 2=backup scan, 3=execution, 4=verification, 5=completion).
  // A clean restore skips the backup scan, so step 2 counts as done once the flow moves past the choice.
  const restoreTrackerSteps = useMemo<WizardStep[]>(() => {
    const keys = ["choice", "backup", "restore", "verify", "done"];
    return keys.map((key, index) => {
      const id = index + 1;
      const skipped = id === 2 && restoreType === "clean" && restoreStep > 1;
      const done = id < restoreStep;
      let status: WizardStep["status"] = "pending";
      if (skipped) status = "skipped";
      else if (done) status = "completed";
      return { id, label: t(`restore.steps.${key}`), status };
    });
  }, [t, restoreStep, restoreType]);
  const [backupPath, setBackupPath] = useState<string>("");
  const [ntpServer, setNtpServer] = useState<string | null>(null);
  const [serverIp, setServerIp] = useState<string>(window.location.hostname);
  const [audit, setAudit] = useState<WizardAuditLogger | null>(null);
  // Results of all steps, so going back shows each step as it was left; a new speaker starts empty
  const [memory, setMemory] = useState<WizardMemory>(() => new Map());
  const deviceId = selectedDevice?.device_id;
  const [memoryDeviceId, setMemoryDeviceId] = useState(deviceId);
  if (deviceId !== memoryDeviceId) {
    setMemoryDeviceId(deviceId);
    setMemory(new Map());
    setCompletedSteps([]);
    setBackupPath("");
    setNtpServer(null);
    setStrategy(null);
    // What was confirmed for one speaker never goes on with another one
    setRestoreStep(1);
    setSelectedBackupSet(null);
    setConfirmRestore(null);
  }

  // Initialize audit logger when device is selected
  useEffect(() => {
    if (selectedDevice) {
      const logger = createWizardAudit(selectedDevice.device_id);
      setAudit(logger);
      logger.logDetail("wizard", "wizard_start", 0, {
        device_id: selectedDevice.device_id,
        device_ip: selectedDevice.ip,
        device_name: selectedDevice.name,
        device_model: selectedDevice.model,
      });
    }
  }, [selectedDevice]);

  // A link to a speaker that is not in the list: never go on with another one
  const linkedId = searchParams.get("deviceId");
  const unknownDevice =
    linkedId !== null &&
    linkedId !== selectedDevice?.device_id &&
    devices.length > 0 &&
    !devices.some((d) => d.device_id === linkedId);

  // Fetch resolved server IP on mount (hostname → numeric IP for /etc/hosts)
  useEffect(() => {
    if (unknownDevice) return;
    getServerInfo()
      .then((info) => {
        if (info.server_ip) setServerIp(info.server_ip);
      })
      .catch(() => {}); // fallback stays window.location.hostname
  }, [unknownDevice]);

  // Auto-select device from URL parameter OR first available device
  useEffect(() => {
    const deviceId = searchParams.get("deviceId");
    if (deviceId && devices.length > 0) {
      const device = devices.find((d) => d.device_id === deviceId);
      if (device) setSelectedDevice(device);
      return;
    }
    // Without a speaker in the address: the last visited device, else the first device
    if (!selectedDevice && devices.length > 0) {
      setSelectedDevice(pickDevice(devices, null) ?? null);
    }
  }, [searchParams, devices]); // eslint-disable-line @eslint-react/exhaustive-deps

  useEffect(() => {
    setLastDeviceId(selectedDevice?.device_id);
  }, [selectedDevice]);

  const wizardName =
    wizardMode === "restore" ? t("restore.choice.restore_title") : t("restore.choice.setup_title");

  if (devices.length === 0 || unknownDevice) {
    let state: "loading" | "noDevices" | "unknownDevice" = "unknownDevice";
    if (devices.length === 0) state = isLoading ? "loading" : "noDevices";
    return <SetupWizardStates state={state} title={wizardName} />;
  }

  const handleBackToPresets = () => {
    // Navigate back to presets page with device parameter
    if (selectedDevice) {
      void navigate(`/?device=${selectedDevice.device_id}`);
    } else {
      void navigate("/");
    }
  };

  const completeCurrentStep = () => {
    setCompletedSteps((prev) => (prev.includes(currentStep) ? prev : [...prev, currentStep]));
  };

  /** Leaves the step this page was rendered for; false when that already happened. */
  const moveTo = (step: number) => {
    if (reachedStepRef.current !== currentStep) return false;
    reachedStepRef.current = step;
    setCurrentStep(step);
    return true;
  };

  const handleNext = () => {
    const maxSteps = WIZARD_STEPS.length;
    const following = Math.min(currentStep + 1, maxSteps);
    if (!moveTo(following === HOSTS_STEP && !hostsStepNeeded ? following + 1 : following)) {
      return false;
    }
    audit?.log("navigation", `step_complete:${currentStep}`, currentStep);
    completeCurrentStep();
    audit?.log("navigation", `step_enter:${following}`, following);
    return true;
  };

  /** Steps 4 to 6 changed the speaker: it needs a new restart, so the restart-and-check step starts over. */
  const resetVerification = () => {
    // Say so only when a check had started (or this already was said): else there is nothing to begin again
    const phase = memory.get("verify:phase");
    const restarted =
      (phase !== undefined && phase !== "idle") || memory.get("verify:reset") === true;
    forgetWizardState(memory, "verify:");
    if (restarted) memory.set("verify:reset", true);
    setCompletedSteps((prev) => prev.filter((id) => id !== 7));
  };

  const handlePrevious = () => {
    const back = Math.max(currentStep - 1, 1);
    if (moveTo(back === HOSTS_STEP && !hostsStepNeeded ? back - 1 : back)) {
      audit?.log("navigation", `step_back:${currentStep}`, currentStep);
    }
  };

  /**
   * What came of the SSH decision, for the summary. "Temporary" undoes nothing, so permanent SSH stays permanent, and
   * after a request without an answer (Step3PowerCycle) nobody knows.
   */
  const rememberSsh = (result: "permanent" | "temporary" | "failed") => {
    if (memory.get("power:sshResult") === "permanent") return;
    const unknown = result !== "permanent" && memory.get("power:sshLost") === true;
    memory.set("power:sshResult", unknown ? "unknown" : result);
  };

  /** Rejects when the speaker did not take permanent SSH: the step then stays and says so. */
  const handleSSHDecision = async (makePermanent: boolean) => {
    audit?.logDetail("user_action", "ssh_decision", 2, { make_permanent: makePermanent });
    if (selectedDevice?.ip) {
      const request = enablePermanentSsh({
        device_id: selectedDevice.device_id,
        ip: selectedDevice.ip,
        make_permanent: makePermanent,
      });
      // "Not permanent" changes nothing on the speaker, so there is nothing that could be missing
      await (makePermanent
        ? request
        : request.catch((err) => console.error("enable-permanent-ssh failed:", err)));
    }
    rememberSsh(makePermanent ? "permanent" : "temporary");
    handleNext();
  };

  const handleContinueWithoutSsh = () => {
    rememberSsh("failed");
    handleNext();
  };

  /** Rejects when the result could not be saved: the last step then stays and says so. */
  const handleComplete = async () => {
    audit?.log("wizard", "wizard_complete", WIZARD_STEPS.length);
    // Persist setup_status = "configured" in backend DB
    if (selectedDevice) {
      await completeWizard({ device_id: selectedDevice.device_id });
      void queryClient.invalidateQueries({ queryKey: ["devices"] });
    }
    completeCurrentStep();
    // Navigate to dashboard after brief delay
    await new Promise((resolve) => setTimeout(resolve, 500));
    void navigate("/");
  };

  const handleConfigModified = (data: unknown) => {
    audit?.logDetail("config", "config_modified", 4, { data: JSON.stringify(data) });
    octDebug("wizard", "Config modified:", data);
    resetVerification();
  };

  const handleHostsModified = (data: unknown, effectiveIp: string) => {
    audit?.logDetail("config", "hosts_modified", 5, { data: JSON.stringify(data) });
    octDebug("wizard", "Hosts modified:", data);
    resetVerification();
    // Propagate user-overridden IP so Step7 verification uses the correct address
    if (effectiveIp) {
      setServerIp(effectiveIp);
    }
  };

  const handleBackupComplete = (backupData: unknown) => {
    audit?.logDetail("config", "backup_complete", 3, { data: JSON.stringify(backupData) });
    octDebug("wizard", "Backup completed:", backupData);
    // Extract backup directory from first successful volume
    if (backupData && typeof backupData === "object" && "volumes" in backupData) {
      const volumes = (backupData as Record<string, unknown>).volumes as
        | Array<Record<string, unknown>>
        | undefined;
      const firstPath = volumes?.find((v) => v.path)?.path as string | undefined;
      if (firstPath) {
        // Show directory, not individual file
        const dir = firstPath.substring(0, firstPath.lastIndexOf("/"));
        setBackupPath(dir || firstPath);
      } else if ((backupData as Record<string, unknown>).success) {
        setBackupPath("USB:/oct-backup");
      }
    }
  };

  /** Leaving the restore before its execution: a new visit starts a new restore. */
  const forgetRestore = () => forgetWizardState(memory, "restore:");

  /** Back on the first restore step leaves the wizard to the selected speaker (the gear menu's origin). */
  const handleLeaveRestore = () => {
    forgetRestore();
    handleBackToPresets();
  };

  /** The one place that sends a restore. */
  const startRestore = (type: "backup" | "clean") => {
    setConfirmRestore(null);
    if (!selectedDevice) return;
    restoreRun.mutate({
      device_ip: selectedDevice.ip ?? "",
      device_id: selectedDevice.device_id,
      restore_type: type,
      backup_set: selectedBackupSet && {
        device_id: selectedBackupSet.device_id,
        backup_date: selectedBackupSet.backup_date,
        files: selectedBackupSet.files.map(({ file_path, volume_type }) => ({
          file_path,
          volume_type,
        })),
      },
      skip_snapshot: false,
    });
    forgetRestore();
    setRestoreAttempt((n) => n + 1);
    setRestoreType(type);
    setRestoreStep(3);
  };

  const renderRestoreStep = () => {
    const ip = selectedDevice?.ip || "";
    const id = selectedDevice?.device_id || "";

    switch (restoreStep) {
      case 1:
        return (
          <RestoreChoice
            deviceId={id}
            onCleanRestore={() => setConfirmRestore("clean")}
            onBackupRestore={() => {
              setRestoreType("backup");
              setRestoreStep(2); // Go to backup scan
            }}
            onPrevious={handleLeaveRestore}
          />
        );

      case 2: // Backup Scan
        return (
          <BackupScan
            deviceIp={ip}
            deviceId={id}
            onBackupSelected={(set) => {
              setSelectedBackupSet(set);
              setConfirmRestore("backup");
            }}
            onPrevious={() => setRestoreStep(1)}
          />
        );

      case 3: // Execution
        return (
          <RestoreExecution
            key={restoreAttempt}
            deviceId={id}
            run={restoreRun}
            restoreType={restoreType}
            backupSet={selectedBackupSet}
            onComplete={(steps) => {
              setRestoreResults(steps);
              setRestoreStep(4);
            }}
            onPrevious={() => {
              forgetRestore();
              setRestoreStep(restoreType === "backup" ? 2 : 1);
            }}
            onRetry={() => setConfirmRestore(restoreType)}
          />
        );

      case 4: // Verification
        return (
          <RestoreVerification
            deviceId={id}
            restoreType={restoreType}
            onVerified={(confirmed) => {
              setRestoreConfirmed(confirmed);
              setRestoreStep(5);
            }}
            onPrevious={() => setRestoreStep(3)}
          />
        );

      case 5: // Completion
        return (
          <RestoreCompletion
            restoreType={restoreType}
            confirmed={restoreConfirmed}
            backupDate={selectedBackupSet?.backup_date}
            steps={restoreResults}
            onFinish={() => navigate("/")}
          />
        );

      default:
        return null;
    }
  };

  const renderStep = () => {
    // Restore flow
    if (wizardMode === "restore") {
      return renderRestoreStep();
    }

    // Setup flow (existing)
    const step = WIZARD_STEPS[currentStep - 1];
    if (!step) return null;

    const stepId = step.id;
    // OCT server config: auto-detect from browser (wizard runs ON the OCT server)
    const octIp = serverIp;
    const octUrl = window.location.origin;

    switch (stepId) {
      case 1: // USB Preparation
        return (
          <Step2USBPreparation
            deviceModel={selectedDevice?.model || "SoundTouch"}
            onNext={handleNext}
            onPrevious={handleBackToPresets}
          />
        );

      case 2: // Power Cycle
        return (
          <Step3PowerCycle
            deviceIp={selectedDevice?.ip || ""}
            onSSHDecision={handleSSHDecision}
            onContinueWithoutSsh={handleContinueWithoutSsh}
            onPrevious={handlePrevious}
          />
        );

      case 3: // Backup
        return (
          <Step4Backup
            deviceId={selectedDevice?.device_id || ""}
            deviceIp={selectedDevice?.ip || ""}
            deviceName={selectedDevice?.name || "Device"}
            onNext={handleNext}
            onPrevious={handlePrevious}
            onBackupComplete={handleBackupComplete}
          />
        );

      case 4: // Config Modification
        return (
          <Step5ConfigModification
            deviceId={selectedDevice?.device_id || ""}
            deviceIp={selectedDevice?.ip || ""}
            octUrl={octUrl}
            onNext={handleNext}
            onPrevious={handlePrevious}
            onConfigModified={handleConfigModified}
            onStrategyDetected={(detected) => setStrategy(detected.strategy)}
          />
        );

      case 5: // Hosts Modification
        return (
          <Step6HostsModification
            deviceId={selectedDevice?.device_id || ""}
            deviceIp={selectedDevice?.ip || ""}
            octIp={octIp}
            onNext={handleNext}
            onPrevious={handlePrevious}
            onHostsModified={handleHostsModified}
          />
        );

      case 6: // NTP Server Patch (optional, skippable)
        return (
          <Step7NtpPatch
            deviceIp={selectedDevice?.ip || ""}
            onPatched={resetVerification}
            onNext={(server) => {
              if (!handleNext()) return;
              // Skipping after an earlier run drops the server from the check, so the check starts over
              if (server !== ntpServer) resetVerification();
              audit?.logDetail("config", server === null ? "ntp_skipped" : "ntp_patched", 6, {
                device_id: selectedDevice?.device_id,
                ntp_server: server,
              });
              setNtpServer(server);
            }}
            onPrevious={handlePrevious}
          />
        );

      case 7: // Verification
        return (
          <Step8Verification
            deviceIp={selectedDevice?.ip || ""}
            deviceId={selectedDevice?.device_id || ""}
            deviceName={selectedDevice?.name || "Device"}
            octIp={octIp}
            ntpServer={ntpServer}
            hostsExpected={hostsStepNeeded}
            onNext={handleNext}
            onPrevious={handlePrevious}
            onSkip={() => {
              audit?.logDetail("wizard", "verification_skipped", 7, {
                device_id: selectedDevice?.device_id,
              });
              void navigate(selectedDevice ? `/?device=${selectedDevice.device_id}` : "/");
            }}
          />
        );

      case 8: // Completion
        return (
          <Step9Completion
            deviceName={selectedDevice?.name || "Device"}
            backupPath={backupPath || null}
            ntpServer={ntpServer}
            onFinish={handleComplete}
            onLeave={() => void navigate("/")}
          />
        );

      default:
        return null;
    }
  };

  const stepKey = `${deviceId}-${currentStep}-${restoreStep}`;
  const progress =
    wizardMode === "restore"
      ? { steps: restoreTrackerSteps, currentStep: restoreStep }
      : { steps, currentStep };
  const stepName = t("setup.stepOf", {
    current: progress.currentStep,
    total: progress.steps.length,
    label: progress.steps[progress.currentStep - 1]?.label ?? "",
  });

  return (
    <div className="page setup-wizard-page">
      <PageTitle title={`${stepName} · ${wizardName}`} />
      <h1 className="ui-h1 wz-page-title">{wizardName}</h1>
      {/* Dev Banner - only visible in development mode, not in production */}
      {import.meta.env.DEV && (
        <div className="global-demo-banner">
          🛠️ <strong>DEV MODE</strong> – Setup Wizard (Phase 1)
        </div>
      )}

      {selectedDevice && (
        <div className="wz-back">
          <BackToDevice deviceId={selectedDevice.device_id} name={selectedDevice.name} />
        </div>
      )}
      {selectedDevice && <DeviceInfoHeader device={selectedDevice} rebootLocked={stepBusy} />}

      <WizardMemoryContext value={memory}>
        <WizardBusyContext value={setStepBusy}>
          <div className="wizard-content-v2">
            <ProgressTracker name={wizardName} {...progress} />
            {/* Only with the speaker: a step without it would act without an address.
                Fades in only: a step that slides makes the page scroll sideways to a clicked button. It takes clicks
                when it is fully there, so a double click on Next does not press the next step's button too. */}
            {selectedDevice && (
              <motion.div
                key={stepKey}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.2, ease: "easeOut" }}
                onAnimationComplete={() => setShownStep(stepKey)}
                style={shownStep === stepKey ? undefined : { pointerEvents: "none" }}
              >
                {renderStep()}
              </motion.div>
            )}
          </div>
        </WizardBusyContext>
      </WizardMemoryContext>

      <ConfirmDialog
        open={confirmRestore !== null}
        title={t("restore.confirm.title", { name: selectedDevice?.name ?? "" })}
        message={t(`restore.confirm.${confirmRestore ?? "clean"}`)}
        confirmLabel={t("restore.confirm.action")}
        destructive
        notice
        onConfirm={() => confirmRestore && startRestore(confirmRestore)}
        onCancel={() => setConfirmRestore(null)}
      />
    </div>
  );
}
