// Shared test helpers: a fake engine and "mount the Mod statusline".
// Every element group's test file imports this; reuse it when adding a new group instead of copying.
import type { On, SessionUsage } from 'claude-code'
import { mock } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

// The three surfaces to verify; the same test runs once on each.
export const SURFACES = ['terminal', 'desktop', 'vscode'] as const
export type Surface = (typeof SURFACES)[number]

// All four surfaces on; ordinary content tests explicitly use the setup above (VS Code uses the pane), unaffected by changes to position defaults.
// Tests that pass no options still use the manifest defaults.
export const ALL_ON = {
  show_on_desktop: true,
  show_on_vscode: true,
  show_on_terminal: true,
  show_on_mobile: true,
  position_on_terminal: 'above_prompt',
  position_on_desktop: 'above_prompt',
  position_on_vscode: 'pane',
}

// Fake home directory; the shared config file is at `${HOME}/.claude/agent-dev-tools.json`.
export const HOME = '/home/me'
export const SHARED_CONFIG_PATH = `${HOME}/.claude/agent-dev-tools.json`

// A config fragment that gives all three surfaces the same rows (`rows` is keyed by surface), spread into the config object so one test draws identical rows on every surface.
// Input: rows; returns: { rows: { terminal, desktop, vscode } }.
export function everySurface(rows: unknown) {
  return { rows: { terminal: rows, desktop: rows, vscode: rows } }
}

// Default colors on screen before the migration (level colors, label, per-element colors, git status colors), used when asserting colors;
// deliberately hand-written rather than derived from hooks/defaults.ts, so a screen change would be caught. The default config lives only in hooks/defaults.ts; the mod imports it directly, so tests need not answer a file read.
export const COLORS = {
  ok: '#93AD7E',
  warn: '#de8536',
  crit: '#d23a3a',
  label: '#8c9099',
  model: '#D97857',
  staged: '#00a000',
  modified: '#c4a000',
  untracked: '#5fe611',
  branch: '#00bcd4',
  cost: '#af5fff',
}

// Options for the fake engine.
// config: the `statusline-mod` section of the shared config file; if given, written as a shared config file of { "statusline-mod": config }.
// sharedFile: the whole shared config file's content (takes precedence over config); a string is returned as is (to test broken JSON), anything else is converted to JSON.
//             When neither config nor sharedFile is given, the shared config file does not exist.
// model: the model name returned by $.session.model().
// usage: the usage returned by $.session.usage(); when omitted, it is the "just started, nothing yet" usage.
// now: the time (ms) returned by $.clock.now(); 0 when omitted.
// ownsClock: set true when the test manages time itself with mock.clock(on); then clock.now is not answered here (one event cannot be registered twice).
// cwd: the current directory returned by $.session.cwd() (default /work/project).
// repo: the fake git repo's content; omitted means not in a repo; read each time git runs, so changing it mid-test changes the repo.
export type FakeEngineOptions = {
  config?: unknown
  sharedFile?: unknown
  model?: string
  usage?: SessionUsage
  now?: number
  ownsClock?: boolean
  cwd?: string
  repo?: FakeRepo
  // Which variable carries the home directory; 'USERPROFILE' stands in for Windows. Default 'HOME'.
  homeVar?: 'HOME' | 'USERPROFILE'
}
// Default usage when none is given: the session starts at time 0, context has no reading yet, no rate limits or cost.
const EMPTY_USAGE: SessionUsage = { startedAt: 0, context: { window: 200_000 }, rateLimits: [] }

// Content of the fake git repo.
// root: toplevel path; remote: origin URL (omitted means no origin);
// status: output of `git status --porcelain=v2 --branch -uall`.
export type FakeRepo = { root: string; remote?: string; status: string }

// Fake mtime per distinct file text: new text gets a new mtime, the same text keeps its mtime.
const mtimes = new Map<string, number>()
function mtimeOf(text: string) {
  if (!mtimes.has(text)) mtimes.set(text, mtimes.size + 1)
  return mtimes.get(text)!
}

// Turn the shared config file's content into file text: a string as is, anything else as JSON.
// Input: content; returns: text.
function fileText(content: unknown) {
  return typeof content === 'string' ? content : JSON.stringify(content)
}

// Register the fake engine: answers shared config reads, model reads, usage reads, time reads, current directory reads, running git and open, and collects every $.ui.log line.
// Input: the test's on and options; returns: { logs, opened, reads }; logs is the array of log text the mod wrote,
// opened is the full argv received on each `open` run (e.g. [['open', '/work/app']]), used to assert the target after pressing an action button.
// reads is the path of each $.fs.read the mod made.
// Must be called before the test's first call to $.
export function fakeEngine(on: On, options: FakeEngineOptions = {}) {
  const logs: string[] = []
  const opened: string[][] = []
  const reads: string[] = []
  // Current content of the shared config file; computed on each read, so changing options mid-test changes the file.
  // Input: none; returns: file text, or undefined when the file does not exist.
  const sharedText = () => {
    if (options.sharedFile !== undefined) return fileText(options.sharedFile)
    if (options.config !== undefined) return fileText({ 'statusline-mod': options.config })
    return undefined
  }
  // Home directory (the shared config file lives under it).
  mock.env(on, { [options.homeVar ?? 'HOME']: HOME })
  // Whether a file exists: the shared config file follows options, everything else never exists.
  // Input: $ (unused), e (path); returns: { value: whether it exists }.
  on('fs.exists', (_, e) => ({ value: e.path === SHARED_CONFIG_PATH && sharedText() !== undefined }))
  // Stat a file: the shared config file gets an mtime that changes whenever its text changes, like a real save; everything else does not exist.
  // Input: $ (unused), e (path); returns: { value: stat }, throws when the file does not exist.
  on('fs.stat', (_, e) => {
    const text = e.path === SHARED_CONFIG_PATH ? sharedText() : undefined
    if (text === undefined) throw new Error(`stat ${e.path} failed: ENOENT`)
    return { value: { kind: 'file' as const, size: text.length, mtimeMs: mtimeOf(text), isLink: false } }
  })
  // Read a file: the shared config file answers from options, everything else does not exist.
  // Input: $ (unused), e (path to read); returns: { value: file text }, throws when the file does not exist.
  on('fs.read', (_, e) => {
    reads.push(e.path)
    const shared = e.path === SHARED_CONFIG_PATH ? sharedText() : undefined
    if (shared !== undefined) return { value: shared }
    throw new Error(`ENOENT: ${e.path}`)
  })
  // Read the model. Input: none; returns: { value: options.model }, 'Opus 4.5' when omitted.
  on('session.model', () => ({ value: options.model ?? 'Opus 4.5' }))
  // Read usage. Reads options' current value every time, so after a test changes options.usage a redraw sees the new data.
  // Input: none; returns: { value: options.usage }, EMPTY_USAGE when omitted.
  on('session.usage', () => ({ value: options.usage ?? EMPTY_USAGE }))
  // Time: a mock.clock frozen at options.now (0 when omitted); also answers $.clock.every for git polling and cache countdown (never fires unless the test advances time).
  if (!options.ownsClock) mock.clock(on, { now: options.now ?? 0 })
  // Read the current directory. Input: none; returns: { value: options.cwd }, /work/project when omitted.
  on('session.cwd', () => ({ value: options.cwd ?? '/work/project' }))
  // Run a command: `open` (action button) only records argv and reports success; any other command goes to the fake git.
  // Input: $ (unused), e (argv); returns: { value: run result }.
  on('process.run', (_, e) => {
    if (e.argv[0] !== 'open') return { value: fakeGit(options.repo, e.argv) }
    opened.push([...e.argv])
    return {
      value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
    }
  })
  // Write a log: record it in logs. Input: $ (unused), e (log text); returns: { value: undefined }.
  on('ui.log', (_, e) => {
    logs.push(e.text)
    return { value: undefined }
  })
  // The underlying turn.step stand-in for the engine: sends no real request, just returns an empty response.
  // Input: $ (unused), e (this request); returns: an empty response with the same turnId and index.
  on('turn.step', async function* (_, e) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null }
  })
  // This stands in for the engine's own screen (the test is itself a plugin, so this row appears beside the mod's row).
  // textColors skips it with isEngineText and reads only the segments the mod drew.
  // Input: $, e (this ui.render); returns: an engine Text containing the text.
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  return { logs, opened, reads }
}

// Fake git: returns the fake repo's data by argv, failing with exit code 128 when not in a repo (or there is no origin).
// Input: the fake repo (undefined means not in a repo) and argv; returns: the $.process.run result.
function fakeGit(repo: FakeRepo | undefined, argv: readonly string[]) {
  const base = { isStdoutTruncated: false, isStderrTruncated: false }
  // A successful result. Input: stdout; returns: an exit code 0 $.process.run result.
  const ok = (stdout: string) => ({ ...base, exitCode: 0, stdout, stderr: '' })
  const fail = { ...base, exitCode: 128, stdout: '', stderr: 'fatal: not a git repository' }
  const args = argv.join(' ')
  if (repo === undefined) return fail
  if (args === 'git --no-optional-locks rev-parse --show-toplevel') return ok(`${repo.root}\n`)
  if (args === 'git --no-optional-locks remote get-url origin')
    return repo.remote === undefined ? fail : ok(`${repo.remote}\n`)
  if (args === 'git --no-optional-locks status --porcelain=v2 --branch -uall') return ok(repo.status)
  throw new Error(`fakeGit: 沒有假資料的指令 ${args}`)
}

// Send one main-conversation model request (turn.step) and drain the stream, so the mod records the effort level.
// Input: the test's $, the level string, and agentId (only sub-agents have one); returns: nothing (waits for the stream to finish).
export async function sendEffort($: Engine, level: string, agentId?: string) {
  const effort = level as 'low'
  for await (const _ of $.turn.step({
    turnId: 't1',
    index: 0,
    model: 'claude-opus-5-5',
    effort,
    messageCount: 1,
    agentId,
  })) {
    // We only need to let the stream run to completion.
  }
}

// Draw the band above the prompt (AbovePrompt) on the given surface.
// Input: the test's $ and the surface; returns: the mounted screen, readable with find / findAll.
export function mountBand($: Engine, surface: Surface | 'mobile') {
  return $.ui.mount({
    plugin: 'statusline-mod',
    surface,
    component: 'AbovePrompt',
    props: {
      hasSurvey: false,
      isCollapsed: false,
      isWorking: false,
      maxRows: 10,
      bodyColumns: 120,
      scroll: { offset: 0, bodyRows: 10 },
      view: {},
    },
  })
}

// The statusline below the terminal input box; maxRows is decided by the engine, and the plugin does not trim the user's rows.
export function mountBelow($: Engine, maxRows = 5) {
  return $.ui.mount({
    plugin: 'statusline-mod',
    surface: 'terminal',
    component: 'StatusLine',
    props: { text: null, isManaged: false, isWorking: false, maxRows, columns: 120 },
  })
}

// Register the Pane-related fake engine: answers $.session.surfaces(), session.start, session.attach,
// ui.open, ui.close, and records the arguments of each $.ui.open call the mod makes. Use it together with fakeEngine (which reads the config file).
// Input: the test's on and the list of currently attached surfaces; returns: { opened }, the id and title received by each $.ui.open.
export function fakePaneEngine(on: On, surfaces: Surface[]) {
  const opened: { id: string; title?: string }[] = []
  // Read the attached surfaces. Input: none; returns: { value: surfaces }.
  on('session.surfaces', () => ({ value: surfaces }))
  // Underlying session start and surface attach: respond with the data received. Input: $ (unused), e; returns: the result fields the engine needs.
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.attach', (_, e) => ({ clientId: e.clientId }))
  // Open a Pane: record the id and title. Input: $ (unused), e; returns: { value: { isPlaced: true } }.
  on('ui.open', (_, e) => {
    opened.push({ id: e.id, title: e.title })
    return { value: { isPlaced: true } }
  })
  // Underlying Pane close: just complete. Input: none; returns: { value: undefined }.
  on('ui.close', () => ({ value: undefined }))
  return { opened }
}

// Draw the Mod statusline's Pane (id statusline) on the given surface.
// Input: the test's $ and the surface; returns: the mounted screen, readable with find / findAll / rowTexts.
export function mountPane($: Engine, surface: Surface) {
  return $.ui.mount({
    plugin: 'statusline-mod',
    surface,
    component: 'Pane',
    requestId: 'statusline',
    props: {
      title: 'Statusline',
      isFocused: false,
      bodyColumns: 80,
      placement: 'dock',
      scroll: { offset: 0, bodyRows: 20 },
      view: {},
    },
  })
}

// Draw the Mod statusline on the given surface: vscode draws in the Pane, terminal and desktop draw above the prompt.
// Lets one test run once on each of the three surfaces.
// Input: the test's $ and the surface; returns: the mounted screen.
export function mountStatusline($: Engine, surface: Surface) {
  return surface === 'vscode' ? mountPane($, surface) : mountBand($, surface)
}

// Read the text of each row on screen (each row is a Box whose key is row-N).
// The Box's gap leaves a blank between elements in a row (on screen only, not in the text); a space is added here to ease comparison.
// Input: the mounted screen (band above the prompt or Pane both work); returns: an array of each row's text, e.g. ['Opus 4.5 [high] | ?foo'].
export async function rowTexts(ui: Pick<Awaited<ReturnType<typeof mountBand>>, 'findAll'>) {
  const boxes = await ui.findAll({ type: 'Box' })
  // Filter closure: input a Box; returns whether it is a row. Map closure: input a row's Box; returns its children's text joined by spaces.
  return boxes.filter(box => box.key?.startsWith('row-')).map(box => box.children.map(textOf).join(' '))
}

// Extract the displayed text from one child node returned by find (a string or an element description).
// Input: a child node; returns: text (a Button returns its label).
function textOf(node: unknown): string {
  if (typeof node === 'string') return node
  const element = node as { props?: { label?: unknown }; children?: unknown[] }
  const label = typeof element.props?.label === 'string' ? element.props.label : ''
  return label + (element.children ?? []).map(textOf).join('')
}

// Whether this is the segment drawn by the fakeEngine standing in for the engine (uncolored engine text; the mod never draws it).
// Input: one Text returned by find; returns: whether it is the engine's segment.
function isEngineText(text: { text: string; props: { color?: unknown } }) {
  return text.text === 'engine' && text.props.color === undefined
}

// Read each small piece of text on screen with its color: each element is a Text, and each segment inside (literal text, placeholder) is a colored Text,
// and only the layer with no further Text inside is taken (the separator `|` counts as a segment too).
// Input: the mounted screen; returns: an array of [text, color], e.g. [['Ctx ', '#8c9099'], ['42', '#93AD7E'], ['%', '#8c9099']].
export async function textColors(ui: Pick<Awaited<ReturnType<typeof mountBand>>, 'findAll'>) {
  const texts = await ui.findAll({ type: 'Text' })
  // Filter closure: input a Text; returns whether it contains only strings (innermost) and is not the segment standing in for the engine.
  // Map closure: input a Text; returns [text, color].
  return texts
    .filter(text => !isEngineText(text) && text.children.every(child => typeof child === 'string'))
    .map(text => [text.text, text.props.color])
}
