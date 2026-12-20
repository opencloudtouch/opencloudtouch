/**
 * Setup Wizard – Geführte Installation
 *
 * Step-by-step wizard to configure a SoundTouch device for OCT.
 * Phase 1: UI Demo only (backend functionality in Phase 3+)
 */
import { useState, useEffect, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { motion, AnimatePresence } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Device } from "../api/devices";
import { getServerInfo, enablePermanentSsh, completeWizard } from "../api/wizard";
import { createWizardAudit, WizardAuditLogger } from "../hooks/useWizardAudit";
import DeviceInfoHeader from "../components/wizard/DeviceInfoHeader";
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
import WizardChoice from "../components/wizard/WizardChoice";
import RestoreChoice from "../components/wizard/RestoreChoice";
import SetupWizardNoDevices from "./SetupWizardStates";
import BackupScan from "../components/wizard/BackupScan";
import RestoreExecution from "../components/wizard/RestoreExecution";
import RestoreVerification from "../components/wizard/RestoreVerification";
import RestoreCompletion from "../components/wizard/RestoreCompletion";
import type { BackupSetResponse, RestoreStepResponse } from "../api/restore";
import "./SetupWizard.css";
import { octDebug } from "../utils/debug";
import { pickDevice, setLastDeviceId } from "../utils/lastDevice";
import { WizardMemoryContext, forgetWizardState, type WizardMemory } from "../hooks/useWizardState";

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
  const [restoreRunning, setRestoreRunning] = useState(false);
  const [restoreType, setRestoreType] = useState<"backup" | "clean">("clean");
  const [selectedBackupSet, setSelectedBackupSet] = useState<BackupSetResponse | null>(null);
  const [restoreResults, setRestoreResults] = useState<RestoreStepResponse[]>([]);
  // Step can be initialized via URL param ?step=N (N is 1-based, matching old step numbering where
  // step 1 was device selection; remaining steps 2-9 map to internal steps 1-8).
  const urlStep = Number.parseInt(urlStepParam ?? "2", 10);
  const [currentStep, setCurrentStep] = useState(
    Number.isNaN(urlStep) ? 1 : Math.max(1, Math.min(urlStep - 1, 8))
  );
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

  // Fetch resolved server IP on mount (hostname → numeric IP for /etc/hosts)
  useEffect(() => {
    getServerInfo()
      .then((info) => {
        if (info.server_ip) setServerIp(info.server_ip);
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

  // Always render the outer wrapper so tests/transitions can find it immediately.
  // Inner content transitions: loading → empty → main wizard.
  if (devices.length === 0) {
    return <SetupWizardNoDevices isLoading={isLoading} />;
  }

  // Devices are available — wizard starts directly at step 1.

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

  const handleNext = () => {
    audit?.log("navigation", `step_complete:${currentStep}`, currentStep);
    completeCurrentStep();
    const maxSteps = WIZARD_STEPS.length;
    audit?.log(
      "navigation",
      `step_enter:${Math.min(currentStep + 1, maxSteps)}`,
      Math.min(currentStep + 1, maxSteps)
    );
    setCurrentStep((prev) => {
      const next = Math.min(prev + 1, maxSteps);
      return next === HOSTS_STEP && !hostsStepNeeded ? next + 1 : next;
    });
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
    audit?.log("navigation", `step_back:${currentStep}`, currentStep);
    setCurrentStep((prev) => {
      const back = Math.max(prev - 1, 1);
      return back === HOSTS_STEP && !hostsStepNeeded ? back - 1 : back;
    });
  };

  const handleSSHDecision = (makePermanent: boolean) => {
    audit?.logDetail("user_action", "ssh_decision", 2, { make_permanent: makePermanent });
    if (selectedDevice?.ip) {
      enablePermanentSsh({
        device_id: selectedDevice.device_id,
        ip: selectedDevice.ip,
        make_permanent: makePermanent,
      }).catch((err) => console.error("enable-permanent-ssh failed:", err));
    }
    handleNext();
  };

  const handleComplete = async () => {
    audit?.log("wizard", "wizard_complete", WIZARD_STEPS.length);
    // Mark final step as complete
    completeCurrentStep();
    // Persist setup_status = "configured" in backend DB
    if (selectedDevice) {
      try {
        await completeWizard({ device_id: selectedDevice.device_id });
        void queryClient.invalidateQueries({ queryKey: ["devices"] });
      } catch (err) {
        console.error("Failed to mark setup as complete:", err);
      }
    }
    // Navigate to dashboard after brief delay
    setTimeout(() => {
      void navigate("/");
    }, 500);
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

  /** Leaving the restore before its execution: a new choice starts a new restore. */
  const forgetRestore = () => forgetWizardState(memory, "restore:");

  const handleBackToChoice = () => {
    forgetRestore();
    setWizardMode("choice");
    setRestoreStep(1);
    setRestoreType("clean");
    setSelectedBackupSet(null);
    setRestoreResults([]);
  };

  const renderRestoreStep = () => {
    const ip = selectedDevice?.ip || "";
    const id = selectedDevice?.device_id || "";

    switch (restoreStep) {
      case 1:
        return (
          <RestoreChoice
            deviceId={id}
            onCleanRestore={() => {
              setRestoreType("clean");
              setRestoreStep(3); // Skip backup scan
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
            deviceIp={ip}
            deviceId={id}
            onBackupSelected={(set) => {
              setSelectedBackupSet(set);
              setRestoreStep(3);
            }}
            onPrevious={() => setRestoreStep(1)}
          />
        );

      case 3: // Execution
        return (
          <RestoreExecution
            deviceIp={ip}
            deviceId={id}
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
            onRunningChange={setRestoreRunning}
          />
        );

      case 4: // Verification
        return (
          <RestoreVerification
            deviceId={id}
            restoreType={restoreType}
            onVerified={() => setRestoreStep(5)}
            onPrevious={() => setRestoreStep(3)}
          />
        );

      case 5: // Completion
        return (
          <RestoreCompletion
            restoreType={restoreType}
            steps={restoreResults}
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
          settingsHref={
            selectedDevice
              ? `/devices/${encodeURIComponent(selectedDevice.device_id)}/settings`
              : undefined
          }
        />
      );
    }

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
            deviceName={selectedDevice?.name || "Device"}
            onSSHDecision={handleSSHDecision}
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
              // Skipping after an earlier run drops the server from the check, so the check starts over
              if (server !== ntpServer) resetVerification();
              audit?.logDetail("config", server === null ? "ntp_skipped" : "ntp_patched", 6, {
                device_id: selectedDevice?.device_id,
                ntp_server: server,
              });
              setNtpServer(server);
              handleNext();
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
        <div className="wz-back">
          <BackToDevice deviceId={selectedDevice.device_id} name={selectedDevice.name} />
        </div>
      )}
      {selectedDevice && <DeviceInfoHeader device={selectedDevice} rebootLocked={restoreRunning} />}

      <WizardMemoryContext value={memory}>
        <div className="wizard-content-v2">
          {wizardMode === "setup" && <ProgressTracker steps={steps} currentStep={currentStep} />}
          {wizardMode === "restore" && (
            <ProgressTracker steps={restoreTrackerSteps} currentStep={restoreStep} />
          )}
          <AnimatePresence mode="wait">
            {/* Only with the speaker: a step without it would be replaced at once and act without an address while it fades out */}
            {selectedDevice && (
              <motion.div
                key={`${deviceId}-${currentStep}`}
                initial={{ opacity: 0, x: 50 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -50 }}
                transition={{ duration: 0.3 }}
              >
                {renderStep()}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </WizardMemoryContext>
    </div>
  );
}
