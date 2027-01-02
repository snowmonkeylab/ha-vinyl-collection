// Claude Code PostToolUse hook: lint the JS file Claude just edited.
// Exit 0 = nothing to report. Exit 2 = stderr is sent back to Claude to act on.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const input = JSON.parse(readFileSync(0, "utf8"));
const file = input.tool_input?.file_path;
if (!file?.endsWith(".js")) process.exit(0);

const root = process.env.CLAUDE_PROJECT_DIR || input.cwd;
const biome = join(root, "node_modules", ".bin", "biome");
if (!existsSync(biome)) {
  console.error("Biome is not installed, so this edit was not linted. Run: npm install");
  process.exit(2);
}

const result = spawnSync(
  biome,
  ["lint", "--diagnostic-level=error", "--no-errors-on-unmatched", "--colors=off", file],
  { cwd: root, encoding: "utf8" },
);
if (result.status !== 0) {
  console.error(`Biome found lint errors in ${file}. Fix them:\n${result.stdout ?? ""}${result.stderr ?? ""}${result.error ?? ""}`);
  process.exit(2);
}
