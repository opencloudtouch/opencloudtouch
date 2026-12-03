import type { DiffLine } from "../../ui";

/** Splits a unified-diff style text into DiffView lines: "+" lines are added, "-" lines removed, the rest is context. */
export function parseDiffLines(diff: string): DiffLine[] {
  return diff
    .split("\n")
    .filter((line, index, all) => line !== "" || index < all.length - 1)
    .map((line): DiffLine => {
      if (line.startsWith("+") && !line.startsWith("+++")) {
        return { type: "add", text: line.slice(1) };
      }
      if (line.startsWith("-") && !line.startsWith("---")) {
        return { type: "remove", text: line.slice(1) };
      }
      return { type: "context", text: line };
    });
}
