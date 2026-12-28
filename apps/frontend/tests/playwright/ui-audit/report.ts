/** Merges the scenario files into issues.json, groups.json and summary.md, and prints the summary. */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BROWSER, OUT, RESULTS } from "./paths";
import { notReachable } from "./scenarios/notReachable";
import type { Issue, ScenarioResult } from "./types";

/** The same defect in many scenarios: one entry per kind and element. */
interface Group {
  kind: string;
  selector: string;
  other?: string;
  count: number;
  scenarios: string[];
  widths: number[];
  locales: string[];
  profiles: string[];
  example: Pick<Issue, "scenario" | "detail" | "worst" | "text">;
}

const table = (head: string[], rows: (string | number)[][]) =>
  [head, head.map(() => "---"), ...rows].map((r) => `| ${r.join(" | ")} |`).join("\n");

function groupIssues(issues: Issue[]): Group[] {
  const groups = new Map<string, Group>();
  const merge = <T>(a: T[], b: T[]) => [...new Set([...a, ...b])];
  for (const i of issues) {
    const key = [i.kind, i.selector, i.other ?? ""].join("|");
    const g = groups.get(key);
    if (!g) {
      const { scenario, detail, worst, text } = i;
      groups.set(key, {
        kind: i.kind,
        selector: i.selector,
        ...(i.other ? { other: i.other } : {}),
        count: 1,
        scenarios: [scenario],
        widths: i.widths,
        locales: i.locales,
        profiles: i.profiles,
        example: { scenario, detail, worst, text },
      });
      continue;
    }
    g.count++;
    g.scenarios.push(i.scenario);
    g.widths = merge(g.widths, i.widths).sort((a, b) => a - b);
    g.locales = merge(g.locales, i.locales);
    g.profiles = merge(g.profiles, i.profiles);
  }
  return [...groups.values()].sort((a, b) => a.kind.localeCompare(b.kind) || b.count - a.count);
}

export default function report() {
  if (!existsSync(RESULTS)) return;
  const results = readdirSync(RESULTS)
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(readFileSync(join(RESULTS, f), "utf8")) as ScenarioResult);
  const issues = results.flatMap((r) => r.issues);
  const groups = groupIssues(issues);
  writeFileSync(join(OUT, "issues.json"), JSON.stringify(issues, null, 1));
  writeFileSync(join(OUT, "groups.json"), JSON.stringify(groups, null, 1));

  const areas = [...new Set(results.map((r) => r.area))].map((area) => {
    const own = results.filter((r) => r.area === area);
    return [
      area,
      own.length,
      own.filter((r) => r.status === "audited").length,
      own.reduce((n, r) => n + r.cells, 0),
      own.reduce((n, r) => n + r.issues.length, 0),
    ];
  });
  const kinds = [...new Set(groups.map((g) => g.kind))].map((kind) => {
    const own = groups.filter((g) => g.kind === kind);
    return [kind, own.length, own.reduce((n, g) => n + g.count, 0)];
  });
  const failed = results.filter((r) => r.status !== "audited");
  const unmocked = [...new Set(results.flatMap((r) => r.unmockedRequests))];
  const summary = [
    `# UI audit (${BROWSER})`,
    `${results.length} scenarios, ${results.reduce((n, r) => n + r.cells, 0)} cells, ` +
      `${issues.length} issues (${groups.length} distinct elements), ` +
      `${Math.round(results.reduce((n, r) => n + r.seconds, 0) / 60)} worker minutes.`,
    "## Areas",
    table(["Area", "Scenarios", "Audited", "Cells", "Issues"], areas),
    "## Issues by kind",
    table(["Kind", "Distinct elements", "Scenario entries"], kinds),
    "## Not reached in this run",
    failed.map((r) => `- ${r.id}: ${(r.error ?? "").split("\n")[0]}`).join("\n") || "none",
    "## States the audit cannot reach",
    notReachable.map((n) => `- ${n.state}: ${n.why}`).join("\n"),
    ...(BROWSER === "webkit"
      ? ["## Not measurable in WebKit", "- Forced colours: the profiles forced and axe-forced."]
      : []),
    ...(unmocked.length
      ? ["## Requests without a mock", unmocked.map((u) => `- ${u}`).join("\n")]
      : []),
  ].join("\n\n");
  writeFileSync(join(OUT, "summary.md"), `${summary}\n`);
  console.log(`\n${summary}\n\nOutput: ${OUT}`);
}
