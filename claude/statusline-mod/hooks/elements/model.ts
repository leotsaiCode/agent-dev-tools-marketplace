// The model element group: model, effort, model_with_effort.
// Text templates are fixed in TEMPLATES in core.tsx, colors come from the configured colors, and the rules follow the classic statusline (claude/statusline/src/statusline.rs).
import { atom, read, update } from 'claude-code'
import type { EngineInterface, TurnStepInput } from 'claude-code'

import type { ElementTable, Value } from '../core'

// The last effort level seen; stored in $.state, so a view that reads it redraws automatically after it changes.
const effortLevel = atom({ plugin: 'statusline-mod', key: 'effort' } as const, null)

// Pick a key of the configured colors by effort level, same rules as the classic statusline's effort_color:
// low uses label, medium uses ok, high uses warn, anything else (xhigh, max) uses crit.
// Input: level string; returns: a key of the configured colors.
function effortColor(level: string) {
  if (level === 'low') return 'label'
  if (level === 'medium') return 'ok'
  if (level === 'high') return 'warn'
  return 'crit'
}

// Convert the model ID returned by $.session.model() into a display name, e.g. `claude-opus-5-5` → `Opus 5.5`,
// `claude-sonnet-4-5-20250929` → `Sonnet 4.5`, `claude-3-5-haiku-20241022` → `Haiku 3.5`;
// a trailing `[1m]` (1M context) becomes ` (1M)`. Strings that are not claude-* IDs (e.g. already a display name) are returned unchanged.
// (The engine has no API for the model display name, so it can only be derived from the ID.)
// Input: model ID; returns: display name.
export function prettyModelName(id: string) {
  const match = /^claude-(.+?)(\[1m\])?$/.exec(id)
  if (match === null) return id
  const words = (match[1] ?? '').replace(/-\d{8}$/, '').split('-')
  const family = words.find(word => /^[a-z]+$/.test(word))
  if (family === undefined) return id
  const version = words.filter(word => /^\d+$/.test(word)).join('.')
  const name = `${family[0]?.toUpperCase()}${family.slice(1)}${version ? ` ${version}` : ''}`
  return match[2] ? `${name} (1M)` : name
}

// Record the effort level, sourced from turn.step (present on every model request, no need to wait for the first tool call); sub-agent requests do not count.
// Do not subscribe to classic PostToolUse / Stop: the app's built-in cc-plugin-sec-default is ordered first and does not pass events on, so they would never arrive.
// Called by the single turn.step hook in elements/index.ts.
// Input: $ and the turn.step e (this request's model and effort; a sub-agent's request carries agentId); returns: nothing (waits for the write to finish).
export async function recordEffort($: EngineInterface, e: TurnStepInput) {
  const level = e.effort
  // Updater function: input: none (ignores the old value); returns the effort level of this request.
  if (e.agentId === undefined && typeof level === 'string') await update($, effortLevel, () => level)
}

// Get the data this element group needs and return a table of element name -> implementation (merged into the full table by elements/index.ts).
// Input: $; returns: the three elements model, effort, model_with_effort; placeholder {model} (bold, model color) and
// {effort} (the level name, colored by level, but not a threshold value, so the element color can also change it; null when there is no data yet).
export async function loadModelElements($: EngineInterface): Promise<ElementTable> {
  const model: Value = { text: prettyModelName(await $.session.model()), color: 'model', bold: true }
  const level = await read($, effortLevel)
  const effort: Value | null = level === null ? null : { text: level, color: effortColor(level), recolorable: true }

  return {
    // Model name. Input: none; returns: {model}, always has a value.
    model: () => ({ model }),
    // Effort level. Input: none; returns: {effort}, or null (hidden entirely) when there is no effort yet.
    effort: () => (effort === null ? null : { effort }),
    // Model name plus effort. Input: none; returns: {model}, {effort};
    // when there is no effort, {effort} is null and the segment of the template that uses it is not drawn.
    model_with_effort: () => ({ model, effort }),
  }
}
