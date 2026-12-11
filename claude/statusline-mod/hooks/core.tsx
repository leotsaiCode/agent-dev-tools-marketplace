// Shared core of the Mod statusline: applies the fixed text templates and configured color overrides, collapses separators, and renders each row as a tree.
// Each element group (under elements/) only computes "each placeholder's value and which color it should use"; everything else is handled here.
import type { EngineInterface, PluginOptions, RenderInput } from 'claude-code'

import { type Action, loadActionVars, resolveAction } from './actions'
import { loadSettings, logOnce } from './config'
import { loadElements } from './elements'
import { setGitNeeded, usesGit } from './elements/git'
import { positionStrategy } from './positions'

// The value of one placeholder (`{name}` in a template).
// text: the displayed text; color: the color key (see colorSource, e.g. 'warn', 'staged', 'branch'); bold: whether bold;
// recolorable: the color key is a level color but not a threshold value (effort), so the element's color can still override it (threshold values and git counts are not overridden).
export type Value = { text: string; color: string; bold?: boolean; recolorable?: boolean }

// A placeholder value using the label color (directory, repo name, token count, time, etc. drawn as DIM/gray text in the classic statusline).
// Input: text; returns: the value.
export function labelValue(text: string): Value {
  return { text, color: 'label' }
}

// The placeholders of one element: placeholder name -> value. A null value means the placeholder has no data, so the whole template segment that uses it is not drawn.
export type Values = Record<string, Value | null>

// The implementation of one element: the group's load function has already fetched the data, so this only returns each placeholder's value; returns null when the whole element has no data (hidden).
// (The engine only lets $ be passed to functions declared at a file's top level or imported, so elements themselves do not take $.)
export type ElementRender = () => Values | null

// Element table: element name -> implementation.
export type ElementTable = Record<string, ElementRender>

// The configured elements.<name>: the element's color, action, url, folder (the user may have written any value).
export type ElementOptions = {
  color?: unknown
  action?: unknown
  url?: unknown
  folder?: unknown
}

// The config needed to render one surface. rows: the element names listed in order for each row of this surface (the user may have written non-strings);
// elements: element name -> element config.
type SurfaceConfig = { surface: string; rows: unknown[][]; elements: Record<string, unknown> }

// A small piece of rendered text. color: the color code written in config (not yet checked, may be any value); source: its path in the config (for logs);
// fixed: threshold values and git counts, which the element's color does not override.
type Part = { text: string; color: unknown; source: string; fixed: boolean; bold?: boolean }

// A piece whose color code has been checked and can be drawn: undefined when color is invalid (not colored).
type CheckedPart = { text: string; color: string | undefined; bold?: boolean }

const SEPARATOR = '|'
// Keys of the global colors: level colors and label color.
const GLOBAL_KEYS = new Set(['ok', 'warn', 'crit', 'label'])
// Levels that change color by threshold; the element `color` does not override these pieces (they still follow the level).
const THRESHOLD_KEYS = new Set(['ok', 'warn', 'crit'])
// Git status color keys for file_changes counts; colors come from elements.file_changes.statusColors, and the element `color` does not override these pieces.
const STATUS_KEYS = new Set(['staged', 'modified', 'untracked', 'added', 'deleted'])
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/
// Placeholder syntax in templates: `{name}`.
const PLACEHOLDER = /\{(\w+)\}/g

// The fixed text template of each element (users cannot override it): element name -> array of segments.
// Each segment may contain placeholders `{name}`; when a segment's placeholder has no data the whole segment is not drawn, and a single space is added between the remaining segments.
const TEMPLATES: Record<string, string[]> = {
  model: ['{model}'],
  effort: ['[{effort}]'],
  model_with_effort: ['{model}', '[{effort}]'],
  current_dir: ['{dir}'],
  repo_name: ['{repo}'],
  remote_repo_name: ['{remote_repo}'],
  branch: ['{branch}'],
  no_git: ['(no git)'],
  file_changes: ['●{staged}', '~{modified}', '?{untracked}', '+{added}', '-{deleted}'],
  context_used_percentage: ['Ctx {percent}%'],
  context_tokens: ['({tokens} input tokens)'],
  cost: ['${usd}'],
  five_hour: ['5h {percent}%', '(in {reset})'],
  seven_day: ['7d {percent}%', '(in {reset})'],
  session_duration: ['Session: {duration}'],
  input_tokens: ['Input: {tokens} tok'],
  cache_read_tokens: ['Cache: {tokens} tok'],
  cache_hit_rate: ['({percent}%)'],
  output_tokens: ['Output: {tokens} tok'],
  cache_countdown: ['Cache {left}'],
}

// Fill a template's segments with placeholder values and split them into a list of values (literal text is a value using the label color).
// Rules: if any placeholder in a segment has a null value (no data), the whole segment is not drawn; unrecognized placeholders (e.g. `{foo}`) are kept as literal text;
// a single space is added between the remaining segments.
// Input: segment array, the element's placeholder values; returns: a list of values (possibly empty, meaning the element is hidden).
function fillSegments(segments: string[], values: Values): Value[] {
  // One piece of literal text. Input: text; returns: a value using the label color.
  const literal = (text: string): Value => ({ text, color: 'label' })
  const out: Value[] = []
  for (const segment of segments) {
    const pieces: Value[] = []
    let isMissing = false
    let last = 0
    for (const match of segment.matchAll(PLACEHOLDER)) {
      const name = match[1] ?? ''
      if (!Object.hasOwn(values, name)) continue
      const value = values[name]
      if (value === null || value === undefined) {
        isMissing = true
        break
      }
      pieces.push(literal(segment.slice(last, match.index)), value)
      last = match.index + match[0].length
    }
    if (isMissing) continue
    pieces.push(literal(segment.slice(last)))
    if (out.length > 0) out.push(literal(' '))
    out.push(...pieces)
  }
  // filter closure: input one value; returns whether its text is non-empty (empty literal text is not drawn).
  return out.filter(value => value.text !== '')
}

// Get a field of an object; returns undefined when it is not an object. Input: value, field name; returns: the field value.
function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined
}

// Look up where a placeholder's color lives in the config: level colors and label use the global colors; git status uses elements.file_changes.statusColors;
// other keys are element names and use that element's color (e.g. the model name in model_with_effort uses model's color).
// Input: color key, global colors, all element configs; returns: [value written in config, its path].
function colorSource(
  key: string,
  colors: Record<string, unknown>,
  elements: Record<string, unknown>,
): [unknown, string] {
  if (GLOBAL_KEYS.has(key)) return [colors[key], `colors.${key}`]
  if (STATUS_KEYS.has(key)) {
    return [field(field(elements.file_changes, 'statusColors'), key), `elements.file_changes.statusColors.${key}`]
  }
  return [field(elements[key], 'color'), `elements.${key}.color`]
}

// Apply the element's color: only a string takes effect, and every piece except threshold values and git counts is changed to this color; other values (including the old color object) are ignored.
// Input: the rendered pieces, the color from the config file, element name; returns: a new array with the color applied.
function applyColor(parts: Part[], color: unknown, name: string): Part[] {
  if (typeof color !== 'string') return parts
  // map closure: input one piece; returns the piece unchanged if fixed, otherwise a new piece with the color.
  return parts.map(part => (part.fixed ? part : { ...part, color, source: `elements.${name}.color` }))
}

// Collapse separators: remove separators at the start and end of a row, and keep only one of consecutive ones.
// Input: the computed items of one row (separators or elements); returns: the collapsed array (possibly empty).
function collapseSeparators<T>(items: (T | typeof SEPARATOR)[]) {
  const out: (T | typeof SEPARATOR)[] = []
  for (const item of items) {
    if (item === SEPARATOR && (out.length === 0 || out.at(-1) === SEPARATOR)) continue
    out.push(item)
  }
  if (out.at(-1) === SEPARATOR) out.pop()
  return out
}

// One element to draw: parts are the text pieces; action is the action (null when none);
// key is its button key, built from the row number and position in the config (action-row-position), so it never collides with another button even after the element is hidden or redrawn.
type DrawnElement = { parts: CheckedPart[]; action: Action | null; key: string }

// Render each row of the config as a tree: an outer vertical Box, with each row a horizontal Box keyed row-N;
// each element is a Text, and each piece inside it (literal text, placeholder) is a colored Text;
// the action step is delegated to the position strategy; data, text templates, colors, separators and layout flow are shared.
// Input: $, the render event, surface config, element table, global colors, position strategy;
// returns: the tree; null when all rows are empty (the caller hands off to next(e), drawing nothing).
export async function drawRows(
  $: EngineInterface,
  e: RenderInput,
  config: SurfaceConfig,
  table: ElementTable,
  colors: Record<string, unknown>,
  strategy: ReturnType<typeof positionStrategy>,
) {
  const elements = $.ui.resolve(e)
  const { Box, Text } = elements
  const vars = await loadActionVars($)

  // Look up a value as a piece: find the color code in config via colorSource (not yet checked). Input: value; returns: a piece of text.
  const toPart = (value: Value): Part => {
    const [color, source] = colorSource(value.color, colors, config.elements)
    const fixed = !value.recolorable && (THRESHOLD_KEYS.has(value.color) || STATUS_KEYS.has(value.color))
    return { text: value.text, color, source, fixed, bold: value.bold }
  }

  // Check the color code: if it is not #RRGGBB, write one log line naming the config path (the same one only once), and this piece is not colored.
  // Input: a piece; returns: a piece that can be drawn.
  const check = (part: Part): CheckedPart => {
    if (typeof part.color === 'string' && HEX_COLOR.test(part.color))
      return { text: part.text, color: part.color, bold: part.bold }
    logOnce($, `${part.source} color code ${JSON.stringify(part.color)} is not #RRGGBB, leaving that segment uncolored`)
    return { text: part.text, color: undefined, bold: part.bold }
  }

  // Compute the text pieces to draw for one element: an unrecognized name is drawn as a crit-colored `?name`, and no data returns null.
  // The template is the fixed one in TEMPLATES (the config's formats and element format are never read).
  // Input: element name, its element config; returns: the colored text pieces, or null.
  const renderElement = (name: string, options: ElementOptions): CheckedPart[] | null => {
    const render = table[name]
    if (render === undefined) return [check(toPart({ text: `?${name}`, color: 'crit' }))]
    const values = render()
    if (values === null) return null
    // In the element table but missing from TEMPLATES is a plugin bug: fall back to one piece per placeholder, so the values can at least be drawn.
    // map closure: input a placeholder name; returns a piece whose template is just this placeholder `{name}`.
    const segments = TEMPLATES[name] ?? Object.keys(values).map(key => `{${key}}`)
    const parts = fillSegments(segments, values).map(toPart)
    return parts.length === 0 ? null : applyColor(parts, options.color, name).map(check)
  }

  const rows = []
  for (const [rowIndex, row] of config.rows.entries()) {
    const items: (DrawnElement | typeof SEPARATOR)[] = []
    for (const [itemIndex, item] of row.entries()) {
      if (item === SEPARATOR) {
        items.push(SEPARATOR)
        continue
      }
      const key = `action-${rowIndex}-${itemIndex}`
      // A non-string item in a row: treated as an unrecognized element and drawn as a crit-colored `?`, and the log says which row and which item.
      if (typeof item !== 'string') {
        logOnce(
          $,
          `rows.${config.surface} row ${rowIndex + 1} item ${itemIndex + 1} is not an element name, drawn as ?`,
        )
        items.push({ parts: [check(toPart({ text: '?', color: 'crit' }))], action: null, key })
        continue
      }
      const raw = config.elements[item]
      const options: ElementOptions = typeof raw === 'object' && raw !== null ? raw : {}
      const parts = renderElement(item, options)
      if (parts === null) continue
      // Unrecognized elements (drawn as ?name) do not get a button.
      const action = item in table ? resolveAction(options, vars) : null
      items.push({ parts, action, key })
    }
    const kept = collapseSeparators(items)
    if (kept.length > 0) rows.push(kept)
  }
  if (rows.length === 0) return null

  return (
    <Box flexDirection="column">
      {/* map closure: input a row and its index; returns that row's horizontal Box (key row-N). */}
      {rows.map((row, index) => (
        <Box key={`row-${index}`} flexDirection="row" flexWrap="wrap" gap={1}>
          {/* flatMap closure: input one item in the row; returns the array of nodes to draw (separator, element text, plus a button when there is an action). */}
          {row.flatMap(item => {
            if (item === SEPARATOR) return [<Text dimColor>|</Text>]
            const text = (
              <Text>
                {/* map closure: input one piece; returns a colored (and bold) Text. */}
                {item.parts.map(part => (
                  <Text color={part.color} bold={part.bold}>
                    {part.text}
                  </Text>
                ))}
              </Text>
            )
            const { action } = item
            if (action === null) return [text]
            // The shared render template hands the action step to the position strategy: above/pane draw a button, below draws a link.
            // The open closure still uses the $ received by this top-level function, satisfying the engine's call restriction.
            return [
              text,
              strategy.renderAction({
                elements,
                action,
                key: item.key,
                cwd: vars.current_dir ?? '',
                open: () => $.process.run(['open', action.target]),
              }),
            ]
          })}
        </Box>
      ))}
    </Box>
  )
}

// Whether this surface's toggle (the plugin's userConfig `show_on_<surface>`) is on.
// Input: the options received by register, surface name; returns: whether it is on.
export function isSurfaceShown(options: PluginOptions, surface: string) {
  return options[`show_on_${surface}`] === true
}

// Drawing shared by all display positions: check the surface toggle and position, read the config (defaults merged with the shared config file),
// get this surface's rows, get element data, and draw each row.
// Input: $, this ui.render's e, the options received by register (surface toggles);
// returns: the tree; null when the surface is off, has no rows, or all rows are empty.
export async function drawStatusline($: EngineInterface, e: RenderInput, options: PluginOptions) {
  if (!isSurfaceShown(options, e.surface)) return null
  const strategy = positionStrategy(options, e.surface)
  if (e.component !== strategy.component) return null
  const settings = await loadSettings($)
  const rows = settings.rows[e.surface]
  setGitNeeded($, e.surface, rows !== undefined && usesGit(rows, settings.elements))
  if (rows === undefined) return null
  const config = { surface: e.surface, rows, elements: settings.elements }
  return drawRows($, e, config, await loadElements($), settings.colors, strategy)
}
