// Element actions: decide whether an element draws a button after its text, and what pressing it `open`s (the `open` on press is in core.tsx's onPress).
// elements.<name>.action: true enables the button; the target goes in url (opens a URL, button `↗`) or folder (opens a directory in Finder, button `📁`); url wins when both are set.
// Which elements are on by default and what their targets are is written in defaults.ts. Targets can use the variables {current_dir}, {repo_root}, {remote_url}, {branch}.
import type { EngineInterface } from 'claude-code'

import type { ElementOptions } from './core'
import { readGitInfo } from './elements/git'

// Action variables: variable name -> current value (an empty string when unavailable).
export type ActionVars = Record<string, string>

// A computed action. target: the target to `open` after variable substitution; button: the button character.
export type Action = { target: string; button: string; kind: 'url' | 'folder' }

// Get the current values of the four action variables. Git info uses the git element's cache, so no extra git runs.
// Input: $; returns: the variable table; outside a repo or without an origin, the corresponding variable is an empty string.
export async function loadActionVars($: EngineInterface): Promise<ActionVars> {
  const git = await readGitInfo($)
  return {
    current_dir: await $.session.cwd(),
    repo_root: git?.repoRoot ?? '',
    remote_url: git?.remoteUrl ?? '',
    branch: git?.branch ?? '',
  }
}

// Compute one element's action: it exists only when action is true and there is a url (preferred) or folder; then substitute variables.
// If any variable used is empty (e.g. {remote_url} is used but there is no origin), or the target is empty after substitution, treat it as no action.
// Input: element config (already merged with defaults), variable table; returns: an Action, or null when there is no action.
export function resolveAction(config: ElementOptions, vars: ActionVars): Action | null {
  if (config.action !== true) return null
  const isUrl = typeof config.url === 'string'
  const raw = isUrl ? config.url : config.folder
  if (typeof raw !== 'string') return null

  let isMissing = false
  // replace closure: input the whole `{name}` and the name; returns the variable value, returns unrecognized variables unchanged, and records isMissing when the value is an empty string.
  const target = raw
    .replace(/\{(\w+)\}/g, (whole, key: string) => {
      const value = vars[key]
      if (value === undefined) return whole
      if (value === '') isMissing = true
      return value
    })
    .trim()
  if (isMissing || target === '') return null
  return { target, button: isUrl ? '↗' : '📁', kind: isUrl ? 'url' : 'folder' }
}
