import type { Scenario } from "../types";
import { deviceScenarios } from "./devices";
import { dialogScenarios } from "./dialogs";
import { pageScenarios } from "./pages";
import { shell } from "./shell";
import { wizardScenarios } from "./wizard";

export const scenarios: readonly Scenario[] = [
  ...shell,
  ...deviceScenarios,
  ...dialogScenarios,
  ...pageScenarios,
  ...wizardScenarios,
];

const ids = scenarios.map((s) => s.id);
const twice = ids.filter((id, i) => ids.indexOf(id) !== i);
if (twice.length) throw new Error(`scenario ids used twice: ${twice.join(", ")}`);
