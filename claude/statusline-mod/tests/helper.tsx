// 測試共用輔助：假的 engine 與「把 Mod 狀態列掛起來」。
// 每組元素的測試檔都 import 這裡，新增一組元素時直接重用，不必重抄。
import type { On, SessionUsage } from 'claude-code'
import { mock } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

// 三種要驗證的介面；同一份測試在每一種上各跑一次。
export const SURFACES = ['terminal', 'desktop', 'vscode'] as const
export type Surface = (typeof SURFACES)[number]

// 三種介面全開的 surfaces。
export const ALL_ON = { terminal: true, desktop: true, vscode: true }

// 假的家目錄；共用設定檔在 `${HOME}/.claude/agent-dev-tools.json`。
export const HOME = '/home/me'
export const SHARED_CONFIG_PATH = `${HOME}/.claude/agent-dev-tools.json`

// 三種介面都用同一組排的設定片段（`rows` 以介面為鍵），展開進設定物件，讓同一份測試在每種介面上畫出一樣的排。
// 輸入：排；回傳：{ rows: { terminal, desktop, vscode } }。
export function everySurface(rows: unknown) {
  return { rows: { terminal: rows, desktop: rows, vscode: rows } }
}

// plugin 內附 defaults.json 的副本，fakeEngine 讀預設設定時回應它。
// 測試 kit 只能 import mod 目錄內的程式檔（不能 import JSON，也沒有真的檔案系統），所以只能放副本。
// 改了正式檔案要跟著改這裡（或反過來）。
export const DEFAULTS = {
  surfaces: { terminal: false, desktop: true, vscode: true },
  rows: {
    terminal: [
      ['remote_repo_name', '|', 'branch', '|', 'file_changes', '|', 'five_hour', '|', 'seven_day'],
      ['cost', 'session_duration', 'output_tokens'],
    ],
    desktop: [
      ['remote_repo_name', '|', 'branch', '|', 'file_changes', '|', 'five_hour', '|', 'seven_day', '|', 'cache_countdown'],
      ['cost', 'session_duration', 'output_tokens'],
    ],
    vscode: [
      ['remote_repo_name', '|', 'branch', '|', 'file_changes'],
      ['context_used_percentage', 'context_tokens'],
      ['five_hour', '|', 'seven_day'],
      ['cost', 'session_duration', 'output_tokens'],
    ],
  },
  colors: {
    ok: '#93AD7E',
    warn: '#de8536',
    crit: '#d23a3a',
    label: '#8c9099',
  },
  elements: {
    model: { color: '#D97857' },
    current_dir: { action: true, folder: '{current_dir}' },
    repo_name: { action: true, folder: '{repo_root}' },
    remote_repo_name: { action: true, url: '{remote_url}' },
    branch: { color: '#00bcd4', action: false, url: '{remote_url}/tree/{branch}' },
    cost: { color: '#af5fff', action: false, url: 'https://console.anthropic.com/settings/cost' },
    file_changes: {
      statusColors: { staged: '#00a000', modified: '#c4a000', untracked: '#5fe611', added: '#00a000', deleted: '#d23a3a' },
    },
  },
  cache_ttl_minutes: { subscription: 60, api_key: 5 },
  cache_warn_minutes: 5,
  formats: {
    model: '{model}',
    effort: '[{effort}]',
    model_with_effort: ['{model}', '[{effort}]'],
    current_dir: '{dir}',
    repo_name: '{repo}',
    remote_repo_name: '{remote_repo}',
    branch: '{branch}',
    no_git: '(no git)',
    file_changes: ['●{staged}', '~{modified}', '?{untracked}', '+{added}', '-{deleted}'],
    context_used_percentage: 'Ctx {percent}%',
    context_tokens: '({tokens} input tokens)',
    cost: '${usd}',
    five_hour: ['5h {percent}%', '(in {reset})'],
    seven_day: ['7d {percent}%', '(in {reset})'],
    session_duration: 'Session: {duration}',
    input_tokens: 'Input: {tokens} tok',
    cache_read_tokens: 'Cache: {tokens} tok',
    cache_hit_rate: '({percent}%)',
    output_tokens: 'Output: {tokens} tok',
    cache_countdown: 'Cache {left}',
  },
}

// 搬遷前畫面上的預設顏色（等級色、label、各元素色、git 狀態色），斷言顏色時用；刻意不從 DEFAULTS 推，才驗得出畫面沒變。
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

// 測 cost 本身的格式與顏色時用的 elements 片段：cost 預設已沒有按鈕，照預設設定畫即可。
export const PLAIN_COST = {}

// 假 engine 的選項。
// config：共用設定檔裡 `statusline-mod` 那一段；給了就寫成 { "statusline-mod": config } 的共用設定檔。
// sharedFile：整份共用設定檔的內容（優先於 config）；字串原樣回傳（用來測壞掉的 JSON），其他轉成 JSON。
//             config 與 sharedFile 都沒給時，共用設定檔不存在。
// model：$.session.model() 回傳的模型名稱。
// usage：$.session.usage() 回傳的用量；不給時是「剛開始、什麼都還沒有」的用量。
// now：$.clock.now() 回傳的時間（毫秒）；不給時是 0。
// ownsClock：測試自己用 mock.clock(on) 管時間時設 true，這裡就不回應 clock.now（同一個事件不能註冊兩次）。
// cwd：$.session.cwd() 回傳的目前目錄（預設 /work/project）。
// repo：假 git repo 的內容，不給代表不在 repo 裡；每次執行 git 時才讀，測試中途改它就等於改了 repo。
export type FakeEngineOptions = {
  config?: unknown
  sharedFile?: unknown
  model?: string
  usage?: SessionUsage
  now?: number
  ownsClock?: boolean
  cwd?: string
  repo?: FakeRepo
}
// 沒給 usage 時用的預設用量：session 在時間 0 開始，context 還沒有讀數、沒有 rate limit 與花費。
const EMPTY_USAGE: SessionUsage = { startedAt: 0, context: { window: 200_000 }, rateLimits: [] }

// 假 git repo 的內容。
// root：toplevel 路徑；remote：origin 網址（不給代表沒有 origin）；
// status：`git status --porcelain=v2 --branch -uall` 的輸出。
export type FakeRepo = { root: string; remote?: string; status: string }

// 把設定檔或顏色檔的內容轉成檔案文字：字串原樣，其他轉成 JSON。
// 輸入：內容；回傳：文字。
function fileText(content: unknown) {
  return typeof content === 'string' ? content : JSON.stringify(content)
}

// 註冊假的 engine：回應讀設定檔與顏色檔、讀模型、讀用量、讀時間、讀目前目錄、執行 git 與 open，並收集 $.ui.log 的每一行。
// 輸入：測試的 on 與選項；回傳：{ logs, opened, reads }，logs 是 mod 寫出的 log 文字陣列，
// opened 是每次執行 `open` 時收到的完整 argv（例如 [['open', '/work/app']]），按下動作按鈕後用它斷言目標。
// reads 是 mod 每次 $.fs.read 的路徑。
// 必須在測試第一次呼叫 $ 之前呼叫。
export function fakeEngine(on: On, options: FakeEngineOptions = {}) {
  const logs: string[] = []
  const opened: string[][] = []
  const reads: string[] = []
  // 共用設定檔目前的內容；每次讀檔時才算，測試中途改 options 就等於改了檔案。
  // 輸入：無；回傳：檔案文字，檔案不存在時 undefined。
  const sharedText = () => {
    if (options.sharedFile !== undefined) return fileText(options.sharedFile)
    if (options.config !== undefined) return fileText({ 'statusline-mod': options.config })
    return undefined
  }
  // 家目錄（共用設定檔在它底下）。
  mock.env(on, { HOME })
  // 檔案是否存在：共用設定檔依 options，plugin 內附的 defaults.json 一律存在，其他一律不存在。
  // 輸入：$（不用）、e（路徑）；回傳：{ value: 是否存在 }。
  on('fs.exists', (_, e) => ({
    value: e.path === SHARED_CONFIG_PATH ? sharedText() !== undefined : e.path.endsWith('/defaults.json'),
  }))
  // 讀檔：共用設定檔回應 options，defaults.json 回應 DEFAULTS，其他一律不存在。
  // 輸入：$（不用）、e（要讀的路徑）；回傳：{ value: 檔案文字 }，檔案不存在時丟錯。
  on('fs.read', (_, e) => {
    reads.push(e.path)
    const shared = e.path === SHARED_CONFIG_PATH ? sharedText() : undefined
    if (shared !== undefined) return { value: shared }
    if (e.path.endsWith('/defaults.json')) return { value: JSON.stringify(DEFAULTS) }
    throw new Error(`ENOENT: ${e.path}`)
  })
  // 讀模型。輸入：無；回傳：{ value: options.model }，沒給時 'Opus 4.5'。
  on('session.model', () => ({ value: options.model ?? 'Opus 4.5' }))
  // 讀用量。每次都讀 options 當下的值，測試改掉 options.usage 後再重繪就會看到新資料。
  // 輸入：無；回傳：{ value: options.usage }，沒給時 EMPTY_USAGE。
  on('session.usage', () => ({ value: options.usage ?? EMPTY_USAGE }))
  // 時間：停在 options.now（沒給時 0）的 mock.clock；也回應 git 輪詢與快取倒數的 $.clock.every（測試不推進就不觸發）。
  if (!options.ownsClock) mock.clock(on, { now: options.now ?? 0 })
  // 讀目前目錄。輸入：無；回傳：{ value: options.cwd }，沒給時 /work/project。
  on('session.cwd', () => ({ value: options.cwd ?? '/work/project' }))
  // 執行指令：`open`（動作按鈕）只記下 argv 並回報成功；其他指令交給假的 git。
  // 輸入：$（不用）、e（argv）；回傳：{ value: 執行結果 }。
  on('process.run', (_, e) => {
    if (e.argv[0] !== 'open') return { value: fakeGit(options.repo, e.argv) }
    opened.push([...e.argv])
    return {
      value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
    }
  })
  // 寫 log：記進 logs。輸入：$（不用）、e（log 文字）；回傳：{ value: undefined }。
  on('ui.log', (_, e) => {
    logs.push(e.text)
    return { value: undefined }
  })
  // turn.step 的底層代表 engine：不真的送請求，直接回一個空的回應。
  // 輸入：$（不用）、e（這次請求）；回傳：同一個 turnId、index 的空回應。
  on('turn.step', async function* (_, e) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null }
  })
  // 由這裡代表 engine 自己的畫面（測試本身也是一個 plugin，這一列與 mod 那一列並排出現）。
  // textColors 用 isEngineText 略過它，只讀 mod 畫的段落。
  // 輸入：$、e（這次 ui.render）；回傳：文字為 engine 的 Text。
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  return { logs, opened, reads }
}

// 假的 git：依 argv 回傳假 repo 的資料，不在 repo 裡（或沒有 origin）時以 exit code 128 失敗。
// 輸入：假 repo（undefined 代表不在 repo 裡）與 argv；回傳：$.process.run 的結果。
function fakeGit(repo: FakeRepo | undefined, argv: readonly string[]) {
  const base = { isStdoutTruncated: false, isStderrTruncated: false }
  // 成功的結果。輸入：stdout；回傳：exit code 0 的 $.process.run 結果。
  const ok = (stdout: string) => ({ ...base, exitCode: 0, stdout, stderr: '' })
  const fail = { ...base, exitCode: 128, stdout: '', stderr: 'fatal: not a git repository' }
  const args = argv.join(' ')
  if (repo === undefined) return fail
  if (args === 'git rev-parse --show-toplevel') return ok(`${repo.root}\n`)
  if (args === 'git remote get-url origin') return repo.remote === undefined ? fail : ok(`${repo.remote}\n`)
  if (args === 'git status --porcelain=v2 --branch -uall') return ok(repo.status)
  throw new Error(`fakeGit: 沒有假資料的指令 ${args}`)
}

// 送一次主對話的模型請求（turn.step）並讀完串流，讓 mod 記下 effort 等級。
// 輸入：測試的 $、等級字串與（子 agent 才有的）agentId；回傳：無（等串流跑完）。
export async function sendEffort($: Engine, level: string, agentId?: string) {
  const effort = level as 'low'
  for await (const _ of $.turn.step({ turnId: 't1', index: 0, model: 'claude-opus-5-5', effort, messageCount: 1, agentId })) {
    // 只需要讓串流跑完。
  }
}

// 在指定介面把提示框上方的狀態列（AbovePrompt）畫出來。
// 輸入：測試的 $ 與介面；回傳：掛好的畫面，可用 find / findAll 讀內容。
export function mountBand($: Engine, surface: Surface) {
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

// 註冊 Pane 相關的假 engine：回應 $.session.surfaces()、session.start、session.attach、
// ui.open、ui.close，並記下 mod 每次呼叫 $.ui.open 的參數。要和 fakeEngine（讀設定檔）一起用。
// 輸入：測試的 on 與目前接上的介面清單；回傳：{ opened }，每次 $.ui.open 收到的 id 與 title。
export function fakePaneEngine(on: On, surfaces: Surface[]) {
  const opened: { id: string; title?: string }[] = []
  // 讀接上的介面。輸入：無；回傳：{ value: surfaces }。
  on('session.surfaces', () => ({ value: surfaces }))
  // session 開始、介面接上的底層：照收到的資料回應。輸入：$（不用）、e；回傳：engine 要的結果欄位。
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.attach', (_, e) => ({ clientId: e.clientId }))
  // 打開 Pane：記下 id 與 title。輸入：$（不用）、e；回傳：{ value: { isPlaced: true } }。
  on('ui.open', (_, e) => {
    opened.push({ id: e.id, title: e.title })
    return { value: { isPlaced: true } }
  })
  // 關掉 Pane 的底層：直接完成。輸入：無；回傳：{ value: undefined }。
  on('ui.close', () => ({ value: undefined }))
  return { opened }
}

// 在指定介面把 Mod 狀態列的 Pane（id 為 statusline）畫出來。
// 輸入：測試的 $ 與介面；回傳：掛好的畫面，可用 find / findAll / rowTexts 讀內容。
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

// 在指定介面把 Mod 狀態列畫出來：vscode 畫在 Pane，terminal 與 desktop 畫在提示框上方。
// 讓同一份測試能在三種介面上各跑一次。
// 輸入：測試的 $ 與介面；回傳：掛好的畫面。
export function mountStatusline($: Engine, surface: Surface) {
  return surface === 'vscode' ? mountPane($, surface) : mountBand($, surface)
}

// 讀出畫面上每個 row 的文字（每個 row 是一個 key 為 row-N 的 Box）。
// row 裡的各元素之間由 Box 的 gap 留一格空白（畫面才有，文字裡沒有），這裡補上空白方便比對。
// 輸入：掛好的畫面（提示框上方的狀態列或 Pane 皆可）；回傳：每個 row 文字的陣列，例如 ['Opus 4.5 [high] | ?foo']。
export async function rowTexts(ui: Pick<Awaited<ReturnType<typeof mountBand>>, 'findAll'>) {
  const boxes = await ui.findAll({ type: 'Box' })
  // filter 的閉包：輸入一個 Box；回傳它是不是 row。map 的閉包：輸入一個 row 的 Box；回傳各子節點文字以空白串起。
  return boxes
    .filter(box => box.key?.startsWith('row-'))
    .map(box => box.children.map(textOf).join(' '))
}

// 取出 find 回傳的一個子節點（字串或元素描述）裡顯示的文字。
// 輸入：子節點；回傳：文字（Button 回傳它的 label）。
function textOf(node: unknown): string {
  if (typeof node === 'string') return node
  const element = node as { props?: { label?: unknown }; children?: unknown[] }
  const label = typeof element.props?.label === 'string' ? element.props.label : ''
  return label + (element.children ?? []).map(textOf).join('')
}

// 讀出畫面上每一小段文字與它的顏色：每個元素是一個 Text，裡面每段（字面文字、佔位）各是一個帶顏色的 Text，
// 這裡只取沒有再包 Text 的那一層（分隔符號 `|` 也算一段）。
// 輸入：掛好的畫面；回傳：[文字, 顏色] 的陣列，例如 [['Ctx ', '#8c9099'], ['42', '#93AD7E'], ['%', '#8c9099']]。
// 是不是 fakeEngine 代表 engine 畫的那段（沒上色的 engine 文字；mod 不會畫出這段）。
// 輸入：find 回傳的一個 Text；回傳：是否為 engine 那段。
function isEngineText(text: { text: string; props: { color?: unknown } }) {
  return text.text === 'engine' && text.props.color === undefined
}

export async function textColors(ui: Pick<Awaited<ReturnType<typeof mountBand>>, 'findAll'>) {
  const texts = await ui.findAll({ type: 'Text' })
  // filter 的閉包：輸入一個 Text；回傳它是否只含字串（最內層）且不是 fakeEngine 代表 engine 的那段。
  // map 的閉包：輸入一個 Text；回傳 [文字, 顏色]。
  return texts
    .filter(text => !isEngineText(text) && text.children.every(child => typeof child === 'string'))
    .map(text => [text.text, text.props.color])
}
