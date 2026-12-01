// Builds one self-contained HTML file that previews the component library (src/ui) at any viewport width.
// Usage: npm run catalog:preview  ->  .catalog-preview/catalog.html
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const ui = join(here, "..", "..", "src", "ui");
const outDir = join(here, "..", "..", ".catalog-preview");
const read = (p) => readFileSync(p, "utf8");

const css = ["tokens.css", "base.css", "ui.css", "modal.css"]
  .map((f) => read(join(ui, f)))
  .join("\n")
  .replace(/@import[^;]+;/g, "");
const runtime = read(join(here, "runtime.js"));
for (const [name, text] of [["css", css], ["runtime", runtime]]) {
  if (text.includes("</script")) throw new Error(`${name} must not contain a closing script tag`);
}

const demos = [...read(join(here, "demos.html")).matchAll(/<!--DEMO:([\w-]+)-->([\s\S]*?)<!--\/DEMO-->/g)]
  .map(([, id, body]) => `<script type="text/plain" data-demo="${id}">${body}</script>`)
  .join("\n");

const page = read(join(here, "shell.html"))
  .replace("/*@@CSS@@*/", () => css)
  .replace("/*@@RUNTIME@@*/", () => runtime)
  .replace("@@DEMOS@@", () => demos);

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "catalog.html"), page);
console.log(`catalog preview: ${join(outDir, "catalog.html")} (${page.length} bytes)`);
