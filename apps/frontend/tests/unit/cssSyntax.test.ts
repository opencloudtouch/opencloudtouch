/**
 * Every stylesheet of the app must parse with PostCSS: the production build (postcss-import) fails on a stray brace,
 * while browsers silently skip the broken rule and hide the problem.
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import postcss from "postcss";

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? cssFiles(path) : path.endsWith(".css") ? [path] : [];
  });
}

describe("stylesheet syntax", () => {
  const files = cssFiles(resolve(__dirname, "../../src"));

  it("finds the stylesheets", () => {
    expect(files.length).toBeGreaterThan(10);
  });

  it.each(files.map((f) => [f.slice(f.indexOf("src/")), f]))("%s parses", (_name, file) => {
    expect(() => postcss.parse(readFileSync(file, "utf-8"), { from: file })).not.toThrow();
  });
});
