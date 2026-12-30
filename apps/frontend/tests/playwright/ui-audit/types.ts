import type { Page, Route } from "@playwright/test";

/** One mocked answer. "hang" never answers (loading states), "abort" fails like a dead server. */
export type Reply =
  | "hang"
  | "abort"
  | { json: unknown; status?: number }
  | { body: string | Buffer; status?: number; contentType: string };

export type Handler = Reply | ((request: ReturnType<Route["request"]>) => Reply);

/** Key: "METHOD /path"; "*" stands for one path segment. The first match wins. */
export type Mocks = Record<string, Handler>;

export type Area =
  | "shell"
  | "welcome"
  | "devices"
  | "presets"
  | "device-panels"
  | "search-dialog"
  | "dlna-dialog"
  | "multiroom"
  | "stereo"
  | "alarms"
  | "settings"
  | "speaker-settings"
  | "system-pages"
  | "setup-wizard"
  | "restore-wizard"
  | "combinations";

export interface Ctx {
  page: Page;
  /** Overrides mocked answers from now on. */
  mock: (mocks: Mocks) => void;
  /** Sends a live event of the device stream. */
  emit: (type: string, data: Record<string, unknown>) => Promise<void>;
  /** Sends an event of the discovery stream. */
  discover: (type: string, data: unknown) => Promise<void>;
  /** Breaks the live stream like a lost connection. */
  dropStream: () => Promise<void>;
  /** Lets the app's own timers run on by this many seconds. */
  advance: (seconds: number) => Promise<void>;
  /** The app's text for a key in the language of this run. */
  t: (key: string, params?: Record<string, string | number>) => string;
}

export interface Scenario {
  id: string;
  area: Area;
  title: string;
  path: string;
  mocks?: Mocks;
  /** Brings the page from `path` into the state. */
  actions?: (ctx: Ctx) => Promise<void>;
  /** Proves the state was reached; throws otherwise. */
  ready: (ctx: Ctx) => Promise<void>;
  /**
   * "full": the whole matrix. "compact": states that differ from a full one only in a message or
   * an icon run at the design-rule widths, the zoom cells and the narrow locale cells.
   */
  matrix?: "full" | "compact";
  /** A menu or panel that is no <dialog>: Escape must close it and return focus to the trigger. */
  popup?: { selector: string; trigger: string };
  /** An element that lies over the page and is the only thing in use: just this is measured. */
  overlay?: string;
}

export type IssueKind = string;

/** What a check inside the page reports. */
export interface RawIssue {
  kind: IssueKind;
  selector: string;
  detail: string;
  other?: string;
  /** Visible text of the element, for finding it in a screenshot. */
  text?: string;
  /** Size of the defect in px (or count), to keep the worst cell as the example. */
  amount?: number;
}

export interface Cell {
  profile: string;
  width: number;
  height: number;
  locale: string;
}

export interface Issue {
  scenario: string;
  area: Area;
  kind: IssueKind;
  selector: string;
  other?: string;
  text?: string;
  detail: string;
  /** The cell of `detail`: the worst one. */
  worst: string;
  profiles: string[];
  widths: number[];
  locales: string[];
  cells: string[];
}

export interface ScenarioResult {
  id: string;
  area: Area;
  title: string;
  path: string;
  matrix: "full" | "compact";
  status: "audited" | "not-reached";
  error?: string;
  seconds: number;
  /** Seconds per part of the run. */
  phases: Record<string, number>;
  cells: number;
  /** Texts the state keeps in the old language; the audit exchanges them for the other locales. */
  exchangedTexts: number;
  focusStops: string[];
  unmockedRequests: string[];
  issues: Issue[];
}
