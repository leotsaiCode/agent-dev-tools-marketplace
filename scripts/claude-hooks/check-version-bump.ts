#!/usr/bin/env bun
//
// Claude Code Stop hook: when a plugin under claude/ or coding-guideline/ has unreleased changes
// (since the upstream branch, or HEAD when there is none) but its version was
// not bumped in both plugin.json and marketplace.json, exit 2 so Claude keeps
// working and bumps it. validate.ts only checks the two versions agree, not
// that they moved. Written in TS (not shell) so it also runs on Windows.

import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..", "..");
const PLUGIN_ROOTS = ["claude/", "coding-guideline/"];

const input = (await Bun.stdin.json()) as { stop_hook_active?: boolean };
// Already blocked once this turn: let Claude stop instead of looping.
if (input.stop_hook_active) process.exit(0);

function git(...args: string[]): string | null {
  const run = Bun.spawnSync(["git", ...args], { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
  return run.exitCode === 0 ? run.stdout.toString() : null;
}
const lines = (text: string | null) => (text ?? "").split(/\r?\n/).filter(Boolean);
const versionOf = (json: string | null, name?: string): string | undefined => {
  if (json === null) return undefined;
  const data = JSON.parse(json) as { version?: string; plugins?: { name?: string; version?: string }[] };
  return name === undefined ? data.version : data.plugins?.find((p) => p.name === name)?.version;
};

const base = lines(git("merge-base", "HEAD", "@{upstream}"))[0] ?? "HEAD";
const changed = [
  ...lines(git("diff", "--name-only", base, "--", ...PLUGIN_ROOTS)),
  ...lines(git("ls-files", "--others", "--exclude-standard", "--", ...PLUGIN_ROOTS)),
];
// "claude/foo/README.md" -> "claude/foo"; files directly in a root belong to no plugin.
const pluginDirs = [
  ...new Set(
    changed
      .map((path) => path.split("/"))
      .filter((parts) => parts.length > 2)
      .map((parts) => parts.slice(0, 2).join("/")),
  ),
];

const problems: string[] = [];
for (const dir of pluginDirs) {
  const manifest = join(ROOT, dir, ".claude-plugin", "plugin.json");
  const oldVersion = versionOf(git("show", `${base}:${dir}/.claude-plugin/plugin.json`));
  if (!existsSync(manifest) || oldVersion === undefined) continue; // new or removed plugin
  const manifestText = readFileSync(manifest, "utf8");
  const { name } = JSON.parse(manifestText) as { name: string };
  const newVersion = versionOf(manifestText);
  const listed = versionOf(readFileSync(join(ROOT, ".claude-plugin", "marketplace.json"), "utf8"), name);
  if (newVersion === oldVersion) {
    problems.push(`${name}: files changed but version is still ${oldVersion}`);
  } else if (listed !== newVersion) {
    problems.push(`${name}: plugin.json is ${newVersion} but marketplace.json says ${listed}`);
  }
}

if (problems.length > 0) {
  console.error(
    `Bump the version in both <plugin folder>/.claude-plugin/plugin.json and .claude-plugin/marketplace.json:\n- ${problems.join("\n- ")}`,
  );
  process.exit(2);
}
