#!/usr/bin/env bun
//
// Claude Code PostToolUse hook (Edit|Write|MultiEdit): runs `bun fmt` on the
// edited file when it is inside the `format` script's scope. Wired in
// .claude/settings.json. Written in TS (not shell) so it also runs on Windows.

import { relative, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..", "..");
// Same scope as package.json "format"; bunfig.toml already ignores .claude-plugin/types/.
const IN_SCOPE = /^(scripts\/.+\.ts|claude\/.+\.tsx?)$/;

const input = (await Bun.stdin.json()) as { tool_input?: { file_path?: string } };
const file = input.tool_input?.file_path;
if (file !== undefined) {
  const path = relative(ROOT, resolve(file)).replaceAll("\\", "/");
  if (IN_SCOPE.test(path) && !path.includes("/.claude-plugin/types/")) {
    const run = Bun.spawnSync([process.execPath, "fmt", path], { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
    if (run.exitCode !== 0) {
      // Non-blocking: Claude Code shows this to the user; the edit stays as written.
      console.error(`bun fmt ${path} failed:\n${run.stderr.toString()}`);
      process.exit(1);
    }
  }
}
