// Builds one self-contained HTML file that previews the component library (src/ui) at any viewport width.
// Usage: npm run catalog:preview  ->  .catalog-preview/catalog.html
// Inputs: src/ui/tokens.css + the @import list of src/ui/styles.css + modal.css, tools/catalog-preview/demos*.html and runtime*.js.
// A demo block starts with <!--DEMO:id|group|label--> and ends with <!--/DEMO-->; group and label build the navigation.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const ui = join(here, "..", "..", "src", "ui");
const outDir = join(here, "..", "..", ".catalog-preview");
const read = (p) => readFileSync(p, "utf8");

const imports = [...read(join(ui, "styles.css")).matchAll(/@import\s+"\.\/([\w.-]+)"/g)].map((m) => m[1]);
const css = ["tokens.css", ...imports, "modal.css"]
  .map((f) => read(join(ui, f)))
  .join("\n")
  .replace(/@import[^;]+;/g, "");
const files = (prefix, ext) =>
  readdirSync(here)
    .filter((f) => f.startsWith(prefix) && f.endsWith(ext))
    .sort();
const runtime = files("runtime", ".js")
  .map((f) => `(function(){\n${read(join(here, f))}\n})();`)
  .join("\n");
for (const [name, text] of [
  ["css", css],
  ["runtime", runtime],
]) {
  if (text.includes("</script")) throw new Error(`${name} must not contain a closing script tag`);
}

const nav = [];
const demos = files("demos", ".html")
  .flatMap((f) => [
    ...read(join(here, f)).matchAll(
      /<!--DEMO:([\w-]+)(?:\|([^|]*)\|([^>]*?))?-->([\s\S]*?)<!--\/DEMO-->/g
    ),
  ])
  .map(([, id, group, label, body]) => {
    nav.push({ id, group: group || "Weitere", label: label || id });
    return `<script type="text/plain" data-demo="${id}">${body}</script>`;
  })
  .join("\n");
const ids = nav.map((n) => n.id);
if (new Set(ids).size !== ids.length) {
  throw new Error(`duplicate demo ids: ${ids.filter((x, i) => ids.indexOf(x) !== i)}`);
}

const page = read(join(here, "shell.html"))
  .replace("/*@@CSS@@*/", () => css)
  .replace("/*@@RUNTIME@@*/", () => runtime)
  .replace("@@NAV@@", () => JSON.stringify(nav).replace(/</g, "\\u003c"))
  .replace("@@DEMOS@@", () => demos);

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "catalog.html"), page);
console.log(`catalog preview: ${join(outDir, "catalog.html")} (${page.length} bytes, ${nav.length} demos)`);
