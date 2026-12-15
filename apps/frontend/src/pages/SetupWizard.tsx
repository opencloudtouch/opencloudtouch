/**
 * Setup Wizard – Geführte Installation
 *
 * Step-by-step wizard to configure a SoundTouch device for OCT.
 * Phase 1: UI Demo only (backend functionality in Phase 3+)
 */
import { useState, useEffect, useMemo, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { motion, AnimatePresence } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Device } from "../api/devices";
import { getServerInfo, enablePermanentSsh, completeWizard } from "../api/wizard";
import { createWizardAudit, WizardAuditLogger } from "../hooks/useWizardAudit";
import DeviceInfoHeader from "../components/wizard/DeviceInfoHeader";
import ProgressTracker, { WizardStep } from "../components/wizard/ProgressTracker";
import Step2USBPreparation from "../components/wizard/Step2USBPreparation";
import Step3PowerCycle from "../components/wizard/Step3PowerCycle";
import Step4Backup from "../components/wizard/Step4Backup";
import Step5ConfigModification from "../components/wizard/Step5ConfigModification";
import Step6HostsModification from "../components/wizard/Step6HostsModification";
import Step7NtpPatch from "../components/wizard/Step7NtpPatch";
import Step8Verification from "../components/wizard/Step8Verification";
import Step9Completion from "../components/wizard/Step9Completion";
import WizardChoice from "../components/wizard/WizardChoice";
import RestoreChoice from "../components/wizard/RestoreChoice";
import SetupWizardNoDevices from "./SetupWizardStates";
import BackupScan from "../components/wizard/BackupScan";
import RestoreExecution from "../components/wizard/RestoreExecution";
import RestoreVerification from "../components/wizard/RestoreVerification";
import RestoreCompletion from "../components/wizard/RestoreCompletion";
import type { RestoreOutcome } from "../components/wizard/RestoreVerification";
import ConfirmDialog from "../components/ConfirmDialog";
import WizardLiveStatus from "../components/wizard/WizardLiveStatus";
import {
  SETUP_STEP,
  backupDirectory,
  type SetupOutcomes,
  type SetupStepOutcome,
} from "../components/wizard/setupOutcome";
import { Icon } from "../components/wizard/Icon";
import { userErrorMessage } from "../utils/errorMessages";
import type { BackupResponse } from "../api/wizard";
import { useExecuteRestore } from "../hooks/useRestore";
import type { BackupSetResponse, RestoreStepResponse, RestoreWizardRequest } from "../api/restore";
import "./SetupWizard.css";
import { octDebug } from "../utils/debug";
import { pickDevice, setLastDeviceId } from "../utils/lastDevice";
import { useSetupWizardStore } from "../components/wizard/setupWizardStore";
import { useRestoreRebootWatch } from "../hooks/useRestoreRebootWatch";
import { useWarnBeforeUnload } from "../hooks/useWarnBeforeUnload";

interface SetupWizardProps {
  devices: Device[];
  isLoading?: boolean;
}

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
  // Wizard mode: choice screen → setup or restore flow
  // Auto-skip choice screen when ?step= or ?mode= is present in URL
  const urlMode = searchParams.get("mode");
  const urlStepParam = searchParams.get("step");
  let initialMode: "choice" | "setup" | "restore" = "choice";
  if (urlMode === "restore") {
    initialMode = "restore";
  } else if (urlStepParam || urlMode === "setup") {
    initialMode = "setup";
  }
  const [wizardMode, setWizardMode] = useState<"choice" | "setup" | "restore">(initialMode);
  // Restore flow state
  const [restoreStep, setRestoreStep] = useState(1); // 1=RestoreChoice, 2=BackupScan, 3=Execution, 4=Verification, 5=Completion
  // The restore request lives in the wizard, not in the execution step: the step can remount ("Back" from the
  // verification) without starting a second restore, and its result survives the step change.
  const restoreMutation = useExecuteRestore();
  // REC-06: watch the speaker's connection from the moment the restore request is sent
  const rebootObservation = useRestoreRebootWatch(
    selectedDevice?.device_id ?? "",
    restoreMutation.submittedAt
  );
  // REC-05: warn before closing or reloading while a restore runs
  useWarnBeforeUnload(restoreMutation.isPending);
  const [restoreConfirmOpen, setRestoreConfirmOpen] = useState(false);
  const [restoreOutcome, setRestoreOutcome] = useState<RestoreOutcome>("confirmed");
  const [restoreType, setRestoreType] = useState<"backup" | "clean">("clean");
  const [selectedBackupSet, setSelectedBackupSet] = useState<BackupSetResponse | null>(null);
  const [restoreResults, setRestoreResults] = useState<RestoreStepResponse[]>([]);
  // Step can be initialized via URL param ?step=N (N is 1-based, matching old step numbering where
  // step 1 was device selection; remaining steps 2-9 map to internal steps 1-8).
  const urlStep = Number.parseInt(urlStepParam ?? "2", 10);
  const urlInitialStep = Number.isNaN(urlStep) ? 1 : Math.max(1, Math.min(urlStep - 1, 8));
  // Step, outcomes and step results live in a wizard-level store persisted per device (WIZ-01, WIZ-02):
  // a step that unmounts ("Back") or a reload does not throw away what the step achieved.
  // Only the progress is state: the labels are derived from the current language on every render, so
  // switching the language inside the wizard also translates the tracker.
  // Each step records what it actually did (WIZ-05): the tracker and the summary show that, not "done".
  const store = useSetupWizardStore(selectedDevice?.device_id, urlInitialStep);
  const { save: saveResult, setStep: setCurrentStep } = store;
  const currentStep = store.state.step;
  const outcomes: SetupOutcomes = store.state.outcomes;
  const results = store.state.results;
  const steps = useMemo<WizardStep[]>(
    () =>
      WIZARD_STEPS.map((step) => {
        const outcome = outcomes[step.id];
        if (outcome === "done") return { ...step, status: "completed" };
        if (outcome === "failed") return { ...step, status: "error" };
        if (outcome === "skipped") return { ...step, status: "skipped" };
        return step;
      }),
    [WIZARD_STEPS, outcomes]
  );
  // Saving the SSH decision (WIZ-04): the wizard moves on only after the request succeeded
  const [sshPending, setSshPending] = useState(false);
  const [sshError, setSshError] = useState("");
  const [lastSshDecision, setLastSshDecision] = useState<boolean | null>(null);
  // Operations the header reboot must not interrupt (WIZ-16)
  const [backupBusy, setBackupBusy] = useState(false);
  const [verifyRebootBusy, setVerifyRebootBusy] = useState(false);
  const handleBackupBusy = useCallback((busy: boolean) => setBackupBusy(busy), []);
  const handleVerifyRebootBusy = useCallback((busy: boolean) => setVerifyRebootBusy(busy), []);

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
  const [detectedServerIp, setDetectedServerIp] = useState<string>(window.location.hostname);
  // The IP written into /etc/hosts (step 5) overrides the detected one for the verification
  const serverIp = results.hosts?.effectiveIp || detectedServerIp;
  const ntpServer = results.ntpApplied ?? null;
  const backupSaved = results.backup;
  const backupPath =
    backupSaved?.status === "succeeded" ? (backupDirectory(backupSaved.data) ?? "") : "";
  const [audit, setAudit] = useState<WizardAuditLogger | null>(null);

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

  // Fetch resolved server IP on mount (hostname → numeric IP for /etc/hosts)
  useEffect(() => {
    getServerInfo()
      .then((info) => {
        if (info.server_ip) setDetectedServerIp(info.server_ip);
      })
      .catch(() => {}); // fallback stays window.location.hostname
  }, []);

  // Auto-select device from URL parameter OR first available device
  useEffect(() => {
    const deviceId = searchParams.get("deviceId");
    if (deviceId && devices.length > 0) {
      const device = devices.find((d) => d.device_id === deviceId);
      if (device) {
        setSelectedDevice(device);
        return;
      }
    }
    // Fallback: the last visited device, else the first device
    if (!selectedDevice && devices.length > 0) {
      setSelectedDevice(pickDevice(devices, null) ?? null);
    }
  }, [searchParams, devices]); // eslint-disable-line @eslint-react/exhaustive-deps

  useEffect(() => {
    setLastDeviceId(selectedDevice?.device_id);
  }, [selectedDevice]);

  // A stored setup run of this device (reload, re-entry) continues in the setup flow, at its step
  const storedRunActive = store.hydrated && store.state.active;
  useEffect(() => {
    if (storedRunActive && urlMode !== "restore") setWizardMode("setup");
  }, [storedRunActive, urlMode]);
  // Entering the setup flow (choice card or URL) starts a run that is persisted from now on
  const { activate: activateRun } = store;
  useEffect(() => {
    if (wizardMode === "setup" && store.hydrated) activateRun();
  }, [wizardMode, store.hydrated, activateRun]);

  // Always render the outer wrapper so tests/transitions can find it immediately.
  // Inner content transitions: loading → empty → main wizard.
  if (devices.length === 0) {
    return <SetupWizardNoDevices isLoading={isLoading} />;
  }

  // Devices are available — wizard starts directly at step 1.

  const handleBackToPresets = () => {
    // Leaving before any step finished: nothing to keep, the next visit starts at the choice screen
    if (Object.keys(outcomes).length === 0) {
      store.reset();
      setWizardMode("choice");
    }
    // Navigate back to presets page with device parameter
    if (selectedDevice) {
      void navigate(`/?device=${selectedDevice.device_id}`);
    } else {
      void navigate("/");
    }
  };

  const recordOutcome = (step: number, outcome: SetupStepOutcome) => {
    store.recordOutcome(step, outcome);
  };

  /** Leave the current step forward, recording its outcome ("done" unless the step says otherwise). */
  const handleNext = (outcome: SetupStepOutcome = "done") => {
    audit?.log("navigation", `step_complete:${currentStep}`, currentStep);
    recordOutcome(currentStep, outcome);
    const maxSteps = WIZARD_STEPS.length;
    audit?.log(
      "navigation",
      `step_enter:${Math.min(currentStep + 1, maxSteps)}`,
      Math.min(currentStep + 1, maxSteps)
    );
    setCurrentStep(Math.min(currentStep + 1, maxSteps));
  };

  const handlePrevious = () => {
    audit?.log("navigation", `step_back:${currentStep}`, currentStep);
    setCurrentStep(Math.max(currentStep - 1, 1));
  };

  /** Saves the SSH decision; the wizard moves on only when it was saved (WIZ-04). */
  const handleSSHDecision = async (makePermanent: boolean) => {
    if (sshPending) return;
    audit?.logDetail("user_action", "ssh_decision", 2, { make_permanent: makePermanent });
    setLastSshDecision(makePermanent);
    setSshError("");
    if (!selectedDevice?.ip) {
      handleNext();
      return;
    }
    setSshPending(true);
    try {
      const result = await enablePermanentSsh({
        device_id: selectedDevice.device_id,
        ip: selectedDevice.ip,
        make_permanent: makePermanent,
      });
      if (result?.success === false) throw new Error(result.message || t("errors.unknown"));
      handleNext();
    } catch (err) {
      audit?.logDetail("user_action", "ssh_decision_failed", 2, { make_permanent: makePermanent });
      setSshError(userErrorMessage(err));
    } finally {
      setSshPending(false);
    }
  };

  /** Saves setup_status = "configured" and leaves the wizard; rejects so the completion step can offer Retry. */
  const handleComplete = async () => {
    audit?.log("wizard", "wizard_complete", WIZARD_STEPS.length);
    if (selectedDevice) {
      await completeWizard({ device_id: selectedDevice.device_id });
      void queryClient.invalidateQueries({ queryKey: ["devices"] });
    }
    recordOutcome(WIZARD_STEPS.length, "done");
    // The run is finished: a later visit starts a new one
    store.reset();
    await navigate("/");
  };

  const handleConfigModified = (data: unknown) => {
    audit?.logDetail("config", "config_modified", 4, { data: JSON.stringify(data) });
    octDebug("wizard", "Config modified:", data);
    // In Phase 3+: Store modification details
  };

  const handleHostsModified = (data: unknown, effectiveIp: string) => {
    audit?.logDetail("config", "hosts_modified", 5, { data: JSON.stringify(data) });
    octDebug("wizard", "Hosts modified:", data);
    // Propagate user-overridden IP so Step7 verification uses the correct address
    if (effectiveIp) {
      store.mergeHosts({ effectiveIp });
    }
  };

  const handleBackupComplete = (backupData: BackupResponse) => {
    audit?.logDetail("config", "backup_complete", 3, { data: JSON.stringify(backupData) });
    octDebug("wizard", "Backup completed:", backupData);
    // The summary shows the directory of the first volume (backupDirectory), not an individual file
    saveResult(
      "backup",
      backupData.success
        ? { status: "succeeded", data: backupData }
        : { status: "failed", error: backupData.message || "" }
    );
  };

  const handleBackupNext = () => {
    // An interrupted backup (page left while it ran) is not confirmed: it counts as not made
    let outcome: SetupStepOutcome = "skipped";
    if (backupSaved?.status === "succeeded") outcome = "done";
    else if (backupSaved?.status === "failed") outcome = "failed";
    if (outcome !== "done") audit?.logDetail("config", `backup_${outcome}`, 3, {});
    handleNext(outcome);
  };

  const handleBackToChoice = () => {
    restoreMutation.reset();
    setWizardMode("choice");
    setRestoreStep(1);
    setRestoreType("clean");
    setSelectedBackupSet(null);
    setRestoreResults([]);
  };

  /** The only place that sends the restore request: after the user confirmed the dialog. */
  const startRestore = () => {
    setRestoreConfirmOpen(false);
    if (!selectedDevice || restoreMutation.isPending) return;
    const backupSet = restoreType === "backup" ? selectedBackupSet : null;
    const request: RestoreWizardRequest = {
      device_ip: selectedDevice.ip || "",
      device_id: selectedDevice.device_id,
      restore_type: restoreType,
      backup_set: backupSet
        ? {
            device_id: backupSet.device_id,
            backup_date: backupSet.backup_date,
            files: backupSet.files.map((f) => ({
              file_path: f.file_path,
              volume_type: f.volume_type,
            })),
          }
        : null,
      skip_snapshot: false,
    };
    audit?.logDetail("user_action", "restore_confirmed", 3, { restore_type: restoreType });
    restoreMutation.mutate(request);
    setRestoreStep(3);
  };

  const speakerName = selectedDevice?.name || selectedDevice?.device_id || "";

  // The header reboot must not interrupt a running restore, the setup backup or step 7's reboot (WIZ-16)
  const setupBackupRunning = wizardMode === "setup" && backupBusy;
  const setupRebootRunning = wizardMode === "setup" && verifyRebootBusy;
  const headerRebootLocked = restoreMutation.isPending || setupBackupRunning || setupRebootRunning;
  let headerRebootReason: string | undefined;
  if (setupBackupRunning) headerRebootReason = t("deviceHeader.rebootLockedBackup");
  else if (setupRebootRunning) headerRebootReason = t("deviceHeader.rebootLockedRestarting");
  const restoreConfirmMessage =
    restoreType === "backup"
      ? t(
          "restore.confirm.backup_message",
          "The original configuration from the USB backup is written back to “{{name}}” and all OCT changes are removed. The speaker then restarts. This takes about 8 to 9 minutes. Do not unplug it during this time.",
          { name: speakerName }
        )
      : t(
          "restore.confirm.clean_message",
          "All OCT changes on “{{name}}” are removed: presets, the hosts entry and the NTP servers are reset to the original state. The speaker then restarts. This takes about 8 to 9 minutes. Do not unplug it during this time.",
          { name: speakerName }
        );

  const renderRestoreStep = () => {
    const ip = selectedDevice?.ip || "";
    const id = selectedDevice?.device_id || "";

    switch (restoreStep) {
      case 1:
        return (
          <RestoreChoice
            stepNumber={1}
            deviceId={id}
            onCleanRestore={() => {
              setRestoreType("clean");
              setSelectedBackupSet(null);
              setRestoreConfirmOpen(true); // the backup scan is skipped after confirming
            }}
            onBackupRestore={() => {
              setRestoreType("backup");
              setRestoreStep(2); // Go to backup scan
            }}
            onPrevious={handleBackToChoice}
          />
        );

      case 2: // Backup Scan
        return (
          <BackupScan
            stepNumber={2}
            deviceIp={ip}
            deviceId={id}
            onBackupSelected={(set) => {
              setSelectedBackupSet(set);
              setRestoreConfirmOpen(true);
            }}
            onPrevious={() => setRestoreStep(1)}
          />
        );

      case 3: // Execution
        return (
          <RestoreExecution
            stepNumber={3}
            startedAt={restoreMutation.submittedAt}
            data={restoreMutation.data}
            isPending={restoreMutation.isPending}
            error={restoreMutation.error}
            onComplete={(steps) => {
              setRestoreResults(steps);
              setRestoreStep(4);
            }}
            onCheckDevice={() => {
              setRestoreResults([]);
              setRestoreStep(4);
            }}
            onRetry={() => setRestoreConfirmOpen(true)}
            onPrevious={() => setRestoreStep(restoreType === "backup" ? 2 : 1)}
          />
        );

      case 4: // Verification
        return (
          <RestoreVerification
            stepNumber={4}
            rebootObservation={rebootObservation}
            deviceId={id}
            restoreType={restoreType}
            onVerified={(outcome) => {
              setRestoreOutcome(outcome);
              setRestoreStep(5);
            }}
            onPrevious={() => setRestoreStep(3)}
          />
        );

      case 5: // Completion
        return (
          <RestoreCompletion
            stepNumber={5}
            restoreType={restoreType}
            steps={restoreResults}
            outcome={restoreOutcome}
            onFinish={() => navigate("/")}
          />
        );

      default:
        return null;
    }
  };

  const renderStep = () => {
    // Show choice screen before entering any flow
    if (wizardMode === "choice") {
      return (
        <WizardChoice
          onSelectSetup={() => setWizardMode("setup")}
          onSelectRestore={() => {
            setWizardMode("restore");
            setRestoreStep(1);
          }}
        />
      );
    }

    // Restore flow
    if (wizardMode === "restore") {
      return renderRestoreStep();
    }

    // Setup flow: wait until the stored run of this device is loaded, so no step starts from idle first
    if (!store.hydrated) return null;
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
            onNext={() => handleNext()}
            onPrevious={handleBackToPresets}
          />
        );

      case 2: // Power Cycle
        return (
          <>
            <Step3PowerCycle
              deviceIp={selectedDevice?.ip || ""}
              deviceName={selectedDevice?.name || "Device"}
              saved={results.ssh}
              onSave={(value) => saveResult("ssh", value)}
              onSSHDecision={(makePermanent) => void handleSSHDecision(makePermanent)}
              onPrevious={handlePrevious}
            />
            <WizardLiveStatus message={sshPending ? t("setup.wizard.step3.sshSaving") : ""} />
            {sshPending && (
              <div className="wz-status setup-ssh-status">
                <span className="spinner-small" />
                <span>{t("setup.wizard.step3.sshSaving")}</span>
              </div>
            )}
            {sshError && !sshPending && (
              <div className="wz-status wz-status--error setup-ssh-status">
                <span className="wz-icon" aria-hidden="true">
                  {Icon.CircleX()}
                </span>
                <div className="wz-status-body">
                  <div role="alert">
                    <strong>{t("setup.wizard.step3.sshSaveFailed")}</strong>
                    <p>{sshError}</p>
                  </div>
                  <div className="wz-status-actions">
                    <button
                      className="btn btn-secondary"
                      onClick={() => void handleSSHDecision(lastSshDecision ?? false)}
                    >
                      {Icon.Rotate()} {t("common.retry")}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        );

      case 3: // Backup
        return (
          <Step4Backup
            deviceId={selectedDevice?.device_id || ""}
            deviceIp={selectedDevice?.ip || ""}
            deviceName={selectedDevice?.name || "Device"}
            onNext={handleBackupNext}
            onPrevious={handlePrevious}
            saved={backupSaved}
            onBackupStarted={(startedAt) => saveResult("backup", { status: "running", startedAt })}
            onBackupComplete={handleBackupComplete}
            onBackupFailed={(error) =>
              saveResult("backup", { status: "failed", error: error ?? "" })
            }
            onBusyChange={handleBackupBusy}
          />
        );

      case 4: // Config Modification
        return (
          <Step5ConfigModification
            deviceId={selectedDevice?.device_id || ""}
            deviceIp={selectedDevice?.ip || ""}
            octUrl={octUrl}
            saved={results.config}
            onSave={(value) => saveResult("config", value)}
            onNext={() => handleNext()}
            onPrevious={handlePrevious}
            onConfigModified={handleConfigModified}
          />
        );

      case 5: // Hosts Modification
        return (
          <Step6HostsModification
            deviceId={selectedDevice?.device_id || ""}
            deviceIp={selectedDevice?.ip || ""}
            octIp={octIp}
            saved={results.hosts}
            onSave={store.mergeHosts}
            onNext={() => handleNext()}
            onPrevious={handlePrevious}
            onHostsModified={handleHostsModified}
          />
        );

      case 6: // NTP Server Patch (optional, skippable)
        return (
          <Step7NtpPatch
            deviceIp={selectedDevice?.ip || ""}
            saved={results.ntp}
            onSave={(value) => saveResult("ntp", value)}
            onNext={(server) => {
              audit?.logDetail("config", server === null ? "ntp_skipped" : "ntp_patched", 6, {
                device_id: selectedDevice?.device_id,
                ntp_server: server,
              });
              saveResult("ntpApplied", server);
              handleNext(server === null ? "skipped" : "done");
            }}
            onPrevious={handlePrevious}
          />
        );

      case 7: // Verification
        return (
          <Step8Verification
            deviceIp={selectedDevice?.ip || ""}
            deviceId={selectedDevice?.device_id || ""}
            octIp={octIp}
            ntpServer={ntpServer}
            saved={results.verify}
            onSave={(value) => saveResult("verify", value)}
            onNext={() => handleNext()}
            onPrevious={handlePrevious}
            onBusyChange={handleVerifyRebootBusy}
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
            backupPath={outcomes[SETUP_STEP.backup] === "done" && backupPath ? backupPath : null}
            ntpServer={ntpServer}
            outcomes={outcomes}
            onFinish={handleComplete}
          />
        );

      default:
        return null;
    }
  };

  // Page title for assistive technology. On the choice screen it differs from the card titles on purpose
  // (the cards are the visible "Setup Wizard" / "Restore Wizard" actions).
  let pageTitle = t("restore.choice.title", "What would you like to do?");
  if (wizardMode === "restore") pageTitle = t("restore.choice.restore_title", "Restore Wizard");
  else if (wizardMode === "setup") pageTitle = t("restore.choice.setup_title", "Setup Wizard");

  return (
    <div className="page setup-wizard-page">
      <h1
        className={`visually-hidden wz-page-title${wizardMode === "choice" ? " wz-page-title--sr" : ""}`}
      >
        {pageTitle}
      </h1>
      {/* Dev Banner - only visible in development mode, not in production */}
      {import.meta.env.DEV && (
        <div className="global-demo-banner">
          🛠️ <strong>DEV MODE</strong> – Setup Wizard (Phase 1)
        </div>
      )}

      {selectedDevice && (
        <DeviceInfoHeader
          device={selectedDevice}
          rebootLocked={headerRebootLocked}
          rebootLockedReason={headerRebootReason}
        />
      )}

      <div className="wizard-content-v2">
        {wizardMode === "setup" && <ProgressTracker steps={steps} currentStep={currentStep} />}
        {wizardMode === "restore" && (
          <ProgressTracker steps={restoreTrackerSteps} currentStep={restoreStep} />
        )}
        <AnimatePresence mode="wait">
          <motion.div
            key={currentStep}
            initial={{ opacity: 0, x: 50 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -50 }}
            transition={{ duration: 0.3 }}
          >
            {renderStep()}
          </motion.div>
        </AnimatePresence>
      </div>

      <ConfirmDialog
        open={restoreConfirmOpen}
        title={t("restore.confirm.title", "Start the restore?")}
        message={restoreConfirmMessage}
        confirmLabel={t("restore.confirm.confirm", "Restore and restart")}
        destructive
        onConfirm={startRestore}
        onCancel={() => setRestoreConfirmOpen(false)}
      />
    </div>
  );
}
