// Collects what a release needs into release/: the installer, latest.json
// (which the app reads to find updates) and notes from CHANGELOG.md.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const notes = readFileSync("CHANGELOG.md", "utf8").split(/^## /m).find((part) => part.split("\n")[0].trim() === version)?.split("\n").slice(1).join("\n").trim();
if (!notes) throw new Error(`Add a "## ${version}" section to CHANGELOG.md first.`);
if (process.argv.includes("--check")) process.exit(0);

const built = `src-tauri/target/release/bundle/nsis/SmoothCurve Studio_${version}_x64-setup.exe`;
const name = `SmoothCurve-Studio_${version}_x64-setup.exe`;
mkdirSync("release", { recursive: true });
copyFileSync(built, `release/${name}`);
writeFileSync("release/notes.md", notes);
writeFileSync("release/latest.json", JSON.stringify({
  version,
  notes: notes.replace(/^- /gm, "• "),
  pub_date: new Date().toISOString(),
  platforms: {
    "windows-x86_64": {
      signature: readFileSync(`${built}.sig`, "utf8").trim(),
      url: `https://github.com/VecPrime/SmoothCurve-Studio/releases/download/v${version}/${name}`,
    },
  },
}, null, 2));
