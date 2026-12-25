// Assembles the two installable panels into panels/dist. The app embeds them.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { zipSync } from "fflate";

const read = (path) => readFileSync(new URL(`../panels/${path}`, import.meta.url));
const out = new URL("../panels/dist/", import.meta.url);
mkdirSync(out, { recursive: true });

const shared = read("shared/bake.js").toString().replace(/\nif \(typeof module[\s\S]*$/, "\n");
const core = shared + "\n" + read("after-effects/core.jsx");
writeFileSync(new URL("ae-core.jsx", out), core);
writeFileSync(new URL("SmoothCurve Studio.jsx", out), core + "\n" + read("after-effects/ui.jsx"));

// A .ccx is a plain zip with the manifest at the top. The fixed date keeps builds identical.
const files = { "bake.js": read("shared/bake.js") };
for (const name of ["manifest.json", "index.html", "styles.css", "host.js", "main.js", "icons/icon.png", "icons/icon@2x.png"]) {
  files[name] = read(`premiere-uxp/${name}`);
}
writeFileSync(new URL("SmoothCurveStudio.ccx", out), zipSync(files, { level: 9, mtime: new Date(2026, 0, 1) }));
// Lets the UXP Developer Tool load the folder directly.
writeFileSync(new URL("../panels/premiere-uxp/bake.js", import.meta.url), files["bake.js"]);
console.log("Panels built in panels/dist");
