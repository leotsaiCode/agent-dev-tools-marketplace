// Mod 狀態列的共用核心：套用固定的文字模板與設定的顏色覆寫、收合分隔符號、把每個 row畫成 tree。
// 各組元素（elements/ 底下）只負責「算出每個佔位的值與它該用哪個顏色」，其餘都在這裡處理。
import type { EngineInterface, PluginOptions, RenderInput } from 'claude-code'

import { type Action, loadActionVars, resolveAction } from './actions'
import { loadSettings, logOnce } from './config'
import { loadElements } from './elements'

// 一個佔位（模板裡的 `{名稱}`）的值。
// text：顯示的文字；color：取色用的 key（見 colorSource，例如 'warn'、'staged'、'branch'）；bold：是否粗體；
// recolorable：取色 key 是等級色、但不是門檻數值（effort），所以元素的 color 仍會改它（門檻數值與 git 計數不改）。
export type Value = { text: string; color: string; bold?: boolean; recolorable?: boolean }

// 用 label 色的佔位值（目錄、repo 名稱、token 數、時間等經典狀態列畫成 DIM／灰色的文字）。
// 輸入：文字；回傳：值。
export function labelValue(text: string): Value {
  return { text, color: 'label' }
}

// 一個元素的各個佔位：佔位名稱 → 值。值是 null 代表這個佔位沒有資料，模板裡用到它的那一段整段不畫。
export type Values = Record<string, Value | null>

// 一個元素的實作：資料已由該組的載入函式先取好，這裡只回傳各佔位的值；整個元素沒資料時回傳 null（隱藏）。
// （engine 規定 $ 只能傳給檔案頂層宣告或 import 進來的函式，所以元素本身不拿 $。）
export type ElementRender = () => Values | null

// 元素表：元素名稱 → 實作。
export type ElementTable = Record<string, ElementRender>

// 設定的 elements.<名稱>：該元素的 color、action、url、folder（使用者可能寫錯成任何值）。
export type ElementOptions = {
  color?: unknown
  action?: unknown
  url?: unknown
  folder?: unknown
}

// 畫一個介面要用的設定。rows：這個介面每個 row 依序列出的元素名稱（使用者可能寫成非字串）；
// elements：元素名稱 → 元素設定。
type SurfaceConfig = { surface: string; rows: unknown[][]; elements: Record<string, unknown> }

// 畫出來的一小段文字。color：設定裡寫的色碼（還沒檢查，可能是任何值）；source：它在設定裡的路徑（log 用）；
// fixed：門檻數值與 git 計數，元素的 color 不改它。
type Part = { text: string; color: unknown; source: string; fixed: boolean; bold?: boolean }

// 檢查過色碼、可以畫的一段：color 不合法時 undefined（不上色）。
type CheckedPart = { text: string; color: string | undefined; bold?: boolean }

const SEPARATOR = '|'
// 全域 colors 的 key：等級色與標籤色。
const GLOBAL_KEYS = new Set(['ok', 'warn', 'crit', 'label'])
// 依門檻變色的等級；元素 `color` 不改這些段（仍依等級）。
const THRESHOLD_KEYS = new Set(['ok', 'warn', 'crit'])
// file_changes 計數的 git 狀態色 key；顏色取自 elements.file_changes.statusColors，元素 `color` 不改這些段。
const STATUS_KEYS = new Set(['staged', 'modified', 'untracked', 'added', 'deleted'])
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/
// 模板裡的佔位寫法 `{名稱}`。
const PLACEHOLDER = /\{(\w+)\}/g

// 每個元素固定的文字模板（使用者不能覆寫）：元素名稱 → 段落陣列。
// 每段可含佔位 `{名稱}`；某段的佔位沒資料時整段不畫，留下的段之間補一個空白。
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

// 把模板的各段落填上佔位的值，拆成一串值（字面文字是用 label 色的值）。
// 規則：段落裡任何一個佔位的值是 null（沒資料），整段不畫；不認得的佔位（例如 `{foo}`）原樣當字面文字；
// 留下來的段落之間補一個空白。
// 輸入：段落陣列、元素的各佔位值；回傳：一串值（可能是空的，代表元素隱藏）。
function fillSegments(segments: string[], values: Values): Value[] {
  // 一段字面文字。輸入：文字；回傳：用 label 色的值。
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
  // filter 的閉包：輸入一個值；回傳文字是否非空（空的字面文字不畫）。
  return out.filter(value => value.text !== '')
}

// 取物件的某個欄位；不是物件時回傳 undefined。輸入：值、欄位名稱；回傳：欄位值。
function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined
}

// 查一個佔位的顏色在設定裡的位置：等級色與 label 用全域 colors；git 狀態用 elements.file_changes.statusColors；
// 其他 key 是元素名稱，用那個元素的 color（例如 model_with_effort 的模型名稱用 model 的 color）。
// 輸入：取色用的 key、全域 colors、所有元素設定；回傳：[設定裡寫的值, 它的路徑]。
function colorSource(key: string, colors: Record<string, unknown>, elements: Record<string, unknown>): [unknown, string] {
  if (GLOBAL_KEYS.has(key)) return [colors[key], `colors.${key}`]
  if (STATUS_KEYS.has(key)) {
    return [field(field(elements.file_changes, 'statusColors'), key), `elements.file_changes.statusColors.${key}`]
  }
  return [field(elements[key], 'color'), `elements.${key}.color`]
}

// 套用元素的 color：只有字串生效，門檻數值與 git 計數以外的段全部改成這個顏色；其他值（含舊的 color 物件）忽略。
// 輸入：畫出的幾段文字、設定檔的 color、元素名稱；回傳：套好顏色的新陣列。
function applyColor(parts: Part[], color: unknown, name: string): Part[] {
  if (typeof color !== 'string') return parts
  // map 的閉包：輸入一段；回傳 fixed 的段原樣、其他段換成 color 的新段。
  return parts.map(part => (part.fixed ? part : { ...part, color, source: `elements.${name}.color` }))
}

// 收合分隔符號：刪掉row 頭、row 尾的分隔符號，連續的只留一個。
// 輸入：一個 row 已算好的項目（分隔符號或元素）；回傳：收合後的陣列（可能是空的）。
function collapseSeparators<T>(items: (T | typeof SEPARATOR)[]) {
  const out: (T | typeof SEPARATOR)[] = []
  for (const item of items) {
    if (item === SEPARATOR && (out.length === 0 || out.at(-1) === SEPARATOR)) continue
    out.push(item)
  }
  if (out.at(-1) === SEPARATOR) out.pop()
  return out
}

// 一個要畫的元素：parts 是文字段；action 是動作（沒有時 null）；
// key 是它的按鈕 key，用設定檔裡的row 號與位置組成（action-row-位置），元素隱藏或重繪後也不會跟別的按鈕撞號。
type DrawnElement = { parts: CheckedPart[]; action: Action | null; key: string }

// 把設定檔的每個 row畫成 tree：外層直向 Box，每個 row 是一個 key 為 row-N 的橫向 Box；
// 每個元素是一個 Text，裡面每段（字面文字、佔位）各是一個帶顏色的 Text；
// 有動作的元素在文字後面接一個 plain Button（label 是按鈕字元），按下時 `open` 目標。
// 輸入：$、這次 ui.render 的 e（決定用哪個介面的元素表）、這個介面的設定（排與模板）、元素表、全域 colors；
// 回傳：tree；所有 row 都空了時回傳 null（呼叫端交給 next(e)，什麼都不畫）。
export async function drawRows(
  $: EngineInterface,
  e: RenderInput,
  config: SurfaceConfig,
  table: ElementTable,
  colors: Record<string, unknown>,
) {
  const { Box, Text, Button } = $.ui.resolve(e)
  const vars = await loadActionVars($)

  // 把一個值查成一段：依 colorSource 找到設定裡的色碼（還沒檢查）。輸入：值；回傳：一段文字。
  const toPart = (value: Value): Part => {
    const [color, source] = colorSource(value.color, colors, config.elements)
    const fixed = !value.recolorable &&(THRESHOLD_KEYS.has(value.color) || STATUS_KEYS.has(value.color))
    return { text: value.text, color, source, fixed, bold: value.bold }
  }

  // 檢查色碼：不是 #RRGGBB 時寫一行指出設定路徑的 log（同樣的只寫一次），這段不上色。
  // 輸入：一段；回傳：可以畫的一段。
  const check = (part: Part): CheckedPart => {
    if (typeof part.color === 'string' && HEX_COLOR.test(part.color)) return { text: part.text, color: part.color, bold: part.bold }
    logOnce($, `${part.source} 的色碼 ${JSON.stringify(part.color)} 不是 #RRGGBB，那段不上色`)
    return { text: part.text, color: undefined, bold: part.bold }
  }

  // 算出一個元素要畫的文字段：不認得的名稱畫成 crit 色的 `?名稱`，沒資料回傳 null。
  // 模板取 TEMPLATES 裡固定的那一份（設定的 formats 與元素 format 一律不看）。
  // 輸入：元素名稱、它的元素設定；回傳：套好顏色的文字段，或 null。
  const renderElement = (name: string, options: ElementOptions): CheckedPart[] | null => {
    const render = table[name]
    if (render === undefined) return [check(toPart({ text: `?${name}`, color: 'crit' }))]
    const values = render()
    if (values === null) return null
    // 元素表有、TEMPLATES 漏寫是 plugin bug：退回各佔位各一段，至少畫得出數值。
    // map 的閉包：輸入佔位名稱；回傳只含這個佔位的一段模板 `{名稱}`。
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
      // 排裡不是字串的項目：當成不認得的元素畫 crit 色的 `?`，並指出是哪一排哪一個。
      if (typeof item !== 'string') {
        logOnce($, `rows.${config.surface} 第 ${rowIndex + 1} 排第 ${itemIndex + 1} 個不是元素名稱，畫成 ?`)
        items.push({ parts: [check(toPart({ text: '?', color: 'crit' }))], action: null, key })
        continue
      }
      const raw = config.elements[item]
      const options: ElementOptions = typeof raw === 'object' && raw !== null ? raw : {}
      const parts = renderElement(item, options)
      if (parts === null) continue
      // 不認得的元素（畫成 ?名稱）不畫按鈕。
      const action = item in table ? resolveAction(options, vars) : null
      items.push({ parts, action, key })
    }
    const kept = collapseSeparators(items)
    if (kept.length > 0) rows.push(kept)
  }
  if (rows.length === 0) return null

  return (
    <Box flexDirection="column">
      {/* map 的閉包：輸入一個 row 與它的序號；回傳該 row 的橫向 Box（key 為 row-N）。 */}
      {rows.map((row, index) => (
        <Box key={`row-${index}`} flexDirection="row" flexWrap="wrap" gap={1}>
          {/* flatMap 的閉包：輸入 row 裡的一項；回傳要畫的節點陣列（分隔符號、元素文字，有動作時再加按鈕）。 */}
          {row.flatMap(item => {
            if (item === SEPARATOR) return [<Text dimColor>|</Text>]
            const text = (
              <Text>
                {/* map 的閉包：輸入一段；回傳帶顏色（與粗體）的 Text。 */}
                {item.parts.map(part => (
                  <Text color={part.color} bold={part.bold}>
                    {part.text}
                  </Text>
                ))}
              </Text>
            )
            const { action } = item
            if (action === null) return [text]
            // 有動作：文字後面接一個按鈕，按下時（onPress）用 open 打開替換好變數的目標。
            // onPress 閉包直接用 drawRows 收到的 $ 呼叫 $.process.run：engine 的限制是「$ 只能當參數傳給
            // 檔案頂層宣告或 import 的函式」，閉包裡直接呼叫 $ 的方法不受影響，所以不用另外包一層函式。
            // 輸入：無（不需要 press 的資料）；回傳：$.process.run 的 Promise（open 的執行結果）。
            return [
              text,
              <Button
                key={item.key}
                plain
                label={action.button}
                onPress={() => $.process.run(['open', action.target])}
              />,
            ]
          })}
        </Box>
      ))}
    </Box>
  )
}

// 這個介面的開關（plugin 的 userConfig `show_on_<介面>`）是否開著。
// 輸入：register 收到的 options、介面名稱；回傳：是否開著。
export function isSurfaceShown(options: PluginOptions, surface: string) {
  return options[`show_on_${surface}`] === true
}

// 提示框上方的狀態列與 VS Code 的 Pane 共用的畫法：查這個介面的開關、讀設定（預設設定合併共用設定檔）、
// 取這個介面的排、取元素資料、畫出每個 row。
// 輸入：$、這次 ui.render 的 e、register 收到的 options（介面開關）；
// 回傳：tree；介面關閉、這個介面沒有排、所有 row 都空時回傳 null。
export async function drawStatusline($: EngineInterface, e: RenderInput, options: PluginOptions) {
  if (!isSurfaceShown(options, e.surface)) return null
  const settings = await loadSettings($)
  const rows = settings.rows[e.surface]
  if (rows === undefined) return null
  const config = { surface: e.surface, rows, elements: settings.elements }
  return drawRows($, e, config, await loadElements($), settings.colors)
}
