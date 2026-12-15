/**
 * Setup wizard store (WIZ-01, WIZ-02).
 *
 * The step components unmount on every step change ("Back", "Next"). What a step achieved therefore
 * lives here, at wizard level, and not in the step: re-entering a finished step shows its result
 * instead of starting from idle. The store is persisted in sessionStorage per device, so a reload
 * keeps the current step and the results of this tab's setup run.
 *
 * A backup or a reboot that was running when the page was left cannot be observed any more: on load
 * a running backup becomes "interrupted" (it may still be running on the speaker), and the reboot
 * keeps its start time so the verification step can resume the wait instead of starting it again.
 */
import { useCallback, useEffect, useMemo, useReducer } from "react";
import type {
  BackupResponse,
  FinalizeResponse,
  ModifyConfigResponse,
  ModifyHostsResponse,
  PatchNtpResponse,
  VerifyCheck,
} from "../../api/wizard";
import type { SetupOutcomes, SetupStepOutcome } from "./setupOutcome";

/** Step 2: SSH check result and the permanent-SSH choice. */
export interface SshSaved {
  portsAvailable: boolean;
  decision: boolean | null;
}

/** Step 3: the backup. "interrupted" = it was running when the page was left; its end is unknown. */
export type BackupSaved =
  | { status: "running"; startedAt: number }
  | { status: "interrupted"; startedAt: number }
  | { status: "succeeded"; data: BackupResponse }
  | { status: "failed"; error: string };

/** Step 4: the server URL as typed and the applied change. */
export interface ConfigSaved {
  customUrl: string;
  modifyData: ModifyConfigResponse | null;
}

/** Step 5: the IP as typed, the applied change and the IP actually written. */
export interface HostsSaved {
  customIp: string;
  modifyData: ModifyHostsResponse | null;
  effectiveIp?: string;
}

/** Step 6: the NTP server as typed and the patch result. */
export interface NtpSaved {
  server: string;
  result: PatchNtpResponse | null;
}

/** One DNS redirect test of the verification step. */
export interface RedirectTestResult {
  domain: string;
  success: boolean;
  resolved_ip: string;
  expected_ip: string;
  matches_expected: boolean;
  message: string;
}

/** Step 7: finalize result, reboot progress and the final verification. */
export interface VerifySaved {
  finalizeResult: FinalizeResponse | null;
  /** Epoch ms when the reboot command was accepted; null when none is pending. */
  rebootSentAt: number | null;
  /** The speaker was observed back after the reboot. */
  rebootDone: boolean;
  verifyChecks: VerifyCheck[];
  testResults: RedirectTestResult[];
  allTestsPassed: boolean;
  /** The full verification ran to the end (passed or not). */
  verified: boolean;
}

export interface SetupResults {
  ssh?: SshSaved;
  backup?: BackupSaved;
  config?: ConfigSaved;
  hosts?: HostsSaved;
  ntp?: NtpSaved;
  verify?: VerifySaved;
  /** NTP server applied when leaving the NTP step; null = skipped. */
  ntpApplied?: string | null;
}

export interface SetupWizardState {
  /** Device the state belongs to; null until the wizard knows its device. */
  deviceId: string | null;
  /** The setup flow was entered (decides whether a reload skips the choice screen). */
  active: boolean;
  step: number;
  outcomes: SetupOutcomes;
  results: SetupResults;
}

interface Snapshot {
  version: 1;
  step: number;
  outcomes: SetupOutcomes;
  results: SetupResults;
}

const STORAGE_PREFIX = "oct.setupWizard.";
export const setupStorageKey = (deviceId: string) => `${STORAGE_PREFIX}${deviceId}`;

function readSnapshot(deviceId: string): Snapshot | null {
  try {
    const raw = globalThis.sessionStorage?.getItem(setupStorageKey(deviceId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Snapshot>;
    if (parsed?.version !== 1 || typeof parsed.step !== "number") return null;
    return {
      version: 1,
      step: parsed.step,
      outcomes: parsed.outcomes ?? {},
      results: parsed.results ?? {},
    };
  } catch {
    return null; // storage unavailable or corrupt: start fresh
  }
}

function writeSnapshot(deviceId: string, snapshot: Snapshot) {
  try {
    globalThis.sessionStorage?.setItem(setupStorageKey(deviceId), JSON.stringify(snapshot));
  } catch {
    // storage full or unavailable: the wizard still works, it just does not survive a reload
  }
}

export function clearSetupSnapshot(deviceId: string) {
  try {
    globalThis.sessionStorage?.removeItem(setupStorageKey(deviceId));
  } catch {
    // ignore
  }
}

/** A loaded snapshot cannot observe requests of the previous page: a running backup is "interrupted". */
function reviveResults(results: SetupResults): SetupResults {
  if (results.backup?.status === "running") {
    return { ...results, backup: { status: "interrupted", startedAt: results.backup.startedAt } };
  }
  return results;
}

type Action =
  | { type: "hydrate"; deviceId: string; fallbackStep: number }
  | { type: "activate" }
  | { type: "setStep"; step: number }
  | { type: "recordOutcome"; step: number; outcome: SetupStepOutcome }
  | { type: "save"; key: keyof SetupResults; value: SetupResults[keyof SetupResults] }
  | { type: "mergeHosts"; value: Partial<HostsSaved> }
  | { type: "reset"; step: number };

function reducer(state: SetupWizardState, action: Action): SetupWizardState {
  switch (action.type) {
    case "hydrate": {
      const snapshot = readSnapshot(action.deviceId);
      if (!snapshot) {
        return {
          deviceId: action.deviceId,
          active: state.active,
          step: action.fallbackStep,
          outcomes: {},
          results: {},
        };
      }
      return {
        deviceId: action.deviceId,
        active: true,
        step: snapshot.step,
        outcomes: snapshot.outcomes,
        results: reviveResults(snapshot.results),
      };
    }
    case "activate":
      return state.active ? state : { ...state, active: true };
    case "setStep":
      return state.step === action.step ? state : { ...state, step: action.step };
    case "recordOutcome":
      if (state.outcomes[action.step] === action.outcome) return state;
      return { ...state, outcomes: { ...state.outcomes, [action.step]: action.outcome } };
    case "save":
      // Steps report on every render that changed their result; skip identical values (no re-render loop)
      if (JSON.stringify(state.results[action.key]) === JSON.stringify(action.value)) return state;
      return { ...state, results: { ...state.results, [action.key]: action.value } };
    case "mergeHosts": {
      const prev = state.results.hosts ?? { customIp: "", modifyData: null };
      const next = { ...prev, ...action.value };
      if (JSON.stringify(prev) === JSON.stringify(next) && state.results.hosts) return state;
      return { ...state, results: { ...state.results, hosts: next } };
    }
    case "reset":
      return { ...state, active: false, step: action.step, outcomes: {}, results: {} };
    default:
      return state;
  }
}

export interface SetupWizardStore {
  state: SetupWizardState;
  /** True once the state was loaded for `deviceId` (render no setup step before). */
  hydrated: boolean;
  activate: () => void;
  setStep: (step: number) => void;
  recordOutcome: (step: number, outcome: SetupStepOutcome) => void;
  save: <K extends keyof SetupResults>(key: K, value: SetupResults[K]) => void;
  /** Merge into the hosts result (the step and the wizard both write parts of it). */
  mergeHosts: (value: Partial<HostsSaved>) => void;
  /** Forget this device's run (after the wizard was completed). */
  reset: () => void;
}

/**
 * Wizard-level state of the setup flow for one device, persisted in sessionStorage.
 * `initialStep` is used when no stored run exists (for example from the ?step= URL parameter).
 */
export function useSetupWizardStore(
  deviceId: string | null | undefined,
  initialStep: number
): SetupWizardStore {
  const [state, dispatch] = useReducer(reducer, {
    deviceId: null,
    active: false,
    step: initialStep,
    outcomes: {},
    results: {},
  });

  useEffect(() => {
    if (deviceId) dispatch({ type: "hydrate", deviceId, fallbackStep: initialStep });
    // initialStep is only the fallback for a device without a stored run
  }, [deviceId]); // eslint-disable-line @eslint-react/exhaustive-deps

  const hydrated = Boolean(deviceId) && state.deviceId === deviceId;

  // Persist only a run that was actually entered: opening the wizard alone stores nothing
  useEffect(() => {
    if (!hydrated || !state.deviceId || !state.active) return;
    writeSnapshot(state.deviceId, {
      version: 1,
      step: state.step,
      outcomes: state.outcomes,
      results: state.results,
    });
  }, [hydrated, state]);

  const activate = useCallback(() => dispatch({ type: "activate" }), []);
  const setStep = useCallback((step: number) => dispatch({ type: "setStep", step }), []);
  const recordOutcome = useCallback(
    (step: number, outcome: SetupStepOutcome) => dispatch({ type: "recordOutcome", step, outcome }),
    []
  );
  const save = useCallback(
    <K extends keyof SetupResults>(key: K, value: SetupResults[K]) =>
      dispatch({ type: "save", key, value }),
    []
  );
  const mergeHosts = useCallback(
    (value: Partial<HostsSaved>) => dispatch({ type: "mergeHosts", value }),
    []
  );
  const reset = useCallback(() => {
    if (state.deviceId) clearSetupSnapshot(state.deviceId);
    dispatch({ type: "reset", step: 1 });
  }, [state.deviceId]);

  return useMemo(
    () => ({ state, hydrated, activate, setStep, recordOutcome, save, mergeHosts, reset }),
    [state, hydrated, activate, setStep, recordOutcome, save, mergeHosts, reset]
  );
}
