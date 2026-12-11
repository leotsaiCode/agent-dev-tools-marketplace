// The single entry point for config: reads the `statusline-mod` section of the user's shared config file (~/.claude/agent-dev-tools.json),
// and deep-merges it over the plugin's bundled defaults (defaults.ts) (objects merge key by key; arrays and scalars are replaced wholesale). Re-read only when the file changes (see loadSettings).
// When broken or wrongly typed it only falls back to the defaults and writes one log line, never throwing.
import type { EngineInterface } from 'claude-code'

import { DEFAULTS } from './defaults'

// The merged config. Wrongly typed fields (see dropWrongFields) have fallen back to defaults; deeper values (color code contents, thresholds, items in rows,
// element action/url/folder) may still be any value and are checked where used.
export type Settings = {
  rows: Record<string, unknown[][]>
  colors: Record<string, unknown>
  elements: Record<string, unknown>
  cache_ttl_minutes: { subscription: number; api_key: number }
  cache_warn_minutes: number
}

// The key in the shared config file that belongs to this plugin.
const PLUGIN_KEY = 'statusline-mod'

// Log messages already written; the same message is written only once, to avoid flooding on every redraw (restarts after hot reload).
const logged = new Set<string>()

// Write one log line to the transcript; the same message is written only the first time.
// Input: $ and the message; returns: nothing.
export function logOnce($: EngineInterface, message: string) {
  if (logged.has(message)) return
  logged.add(message)
  $.ui.log(`statusline: ${message}`)
}

// Whether it is a plain object (excluding null and arrays). Input: value; returns: whether it is an object.
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// Deep merge: when both sides are objects merge key by key, otherwise over replaces base wholesale (base is kept when over is unset).
// Input: default value, the user's value; returns: the merged new value (inputs are not mutated).
function deepMerge(base: unknown, over: unknown): unknown {
  if (over === undefined) return base
  if (!isObject(base) || !isObject(over)) return over
  const out: Record<string, unknown> = { ...base }
  for (const [key, value] of Object.entries(over)) out[key] = deepMerge(base[key], value)
  return out
}

// Check the field types of the user's section, delete wrongly typed fields (so the default is used when merging) and write one log line.
// Top-level fields must have the same type as the default (object or number); each surface under rows must be an "array of arrays"; cache minutes must be positive;
// elements.<name> must be an object, its color must be a string, and statusColors must be an object whose values are all strings.
// Input: $, shared config file path, default config, the user's section (object); returns: a new object with the wrong fields removed.
function dropWrongFields($: EngineInterface, path: string, defaults: Settings, section: Record<string, unknown>) {
  // Write one log line for a wrongly typed field. Input: field path; returns: nothing.
  const wrong = (field: string) =>
    logOnce($, `Shared config ${path}: ${PLUGIN_KEY}.${field} has the wrong type or value, using the default`)
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(section)) {
    const fallback = (defaults as Record<string, unknown>)[key]
    const isSameType = isObject(fallback) ? isObject(value) : fallback === undefined || typeof value === typeof fallback
    if (isSameType) out[key] = value
    else wrong(key)
  }
  // Keep only the keys that pass isValid, and log the others. Input: object, its field path, check function; returns: a new object.
  const keepValid = (value: Record<string, unknown>, at: string, isValid: (item: unknown, key: string) => boolean) => {
    const kept: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value)) {
      if (isValid(item, key)) kept[key] = item
      else wrong(`${at}.${key}`)
    }
    return kept
  }
  // Minutes must be positive. Input: value; returns: whether it is positive.
  const isMinutes = (value: unknown) => typeof value === 'number' && value > 0
  // every closure: input one row; returns whether it is an array.
  if (isObject(out.rows))
    out.rows = keepValid(out.rows, 'rows', value => Array.isArray(value) && value.every(row => Array.isArray(row)))
  if (isObject(out.cache_ttl_minutes))
    out.cache_ttl_minutes = keepValid(out.cache_ttl_minutes, 'cache_ttl_minutes', isMinutes)
  if ('cache_warn_minutes' in out && !isMinutes(out.cache_warn_minutes)) {
    delete out.cache_warn_minutes
    wrong('cache_warn_minutes')
  }
  if (isObject(out.elements)) {
    const elements = keepValid(out.elements, 'elements', isObject)
    for (const [name, element] of Object.entries(elements)) {
      const at = `elements.${name}`
      // An element's color and statusColors values accept only strings; other values (e.g. the old color object) are dropped, leaving the default color.
      const isString = (item: unknown) => typeof item === 'string'
      const kept = keepValid(element as Record<string, unknown>, at, (item, key) =>
        key === 'color' ? isString(item) : key === 'statusColors' ? isObject(item) : true,
      )
      if (isObject(kept.statusColors)) kept.statusColors = keepValid(kept.statusColors, `${at}.statusColors`, isString)
      elements[name] = kept
    }
    out.elements = elements
  }
  return out
}

// Read this plugin's section of the shared config file.
// Input: $, the file path, default config (used to check field types); returns: that section (wrongly typed fields removed);
// returns {} when the file is broken or the section is not an object (both log one line naming the path).
async function readUserSection($: EngineInterface, path: string, defaults: Settings) {
  let raw: unknown
  try {
    raw = JSON.parse(await $.fs.read(path))
  } catch (error) {
    logOnce($, `Shared config ${path} is not valid JSON, using the default config: ${String(error)}`)
    return {}
  }
  if (!isObject(raw)) {
    logOnce($, `Shared config ${path} is not an object, using the default config`)
    return {}
  }
  const section = raw[PLUGIN_KEY]
  if (section === undefined) return {}
  if (!isObject(section)) {
    logOnce($, `Shared config ${path}: "${PLUGIN_KEY}" is not an object, using the default config`)
    return {}
  }
  return dropWrongFields($, path, defaults, section)
}

// The last merged config and the file version it came from; like .NET's IOptionsMonitor, the file is re-read only when it changes.
// Module variables start over after hot reload, so the first redraw reads the file again.
let cachedSettings: { version: string; settings: Settings } | undefined

// The shared config file's version: path, mtime and size, or `missing:<path>` when it does not exist (or there is no home directory).
// shortcut: two saves within the same millisecond with the same size look unchanged; add a content hash if that ever matters.
// Input: $, the file path (undefined when there is no home directory); returns: the version string.
async function fileVersion($: EngineInterface, path: string | undefined) {
  if (path === undefined) return 'missing:'
  try {
    const stat = await $.fs.stat(path)
    return `${path}:${stat.mtimeMs}:${stat.size}`
  } catch {
    return `missing:${path}`
  }
}

// Read the config to use for this redraw: the defaults merged with the user's section.
// Each call costs one stat; the file is read and merged again only when its version changed.
// Input: $; returns: the merged config (shared between calls, so callers must not mutate it).
export async function loadSettings($: EngineInterface): Promise<Settings> {
  // Windows sets USERPROFILE, not HOME (HOME only exists there under Git Bash/WSL).
  const home = (await $.env.get('HOME')) ?? (await $.env.get('USERPROFILE'))
  const path = home === undefined ? undefined : `${home}/.claude/agent-dev-tools.json`
  const version = await fileVersion($, path)
  if (cachedSettings?.version === version) return cachedSettings.settings
  const section = path === undefined || version.startsWith('missing:') ? {} : await readUserSection($, path, DEFAULTS)
  const settings = deepMerge(DEFAULTS, section) as Settings
  cachedSettings = { version, settings }
  return settings
}
