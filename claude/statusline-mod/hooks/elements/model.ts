// model 這組元素：model、effort、model_with_effort。
// 文字模板固定在 core.tsx 的 TEMPLATES，顏色取自設定的 colors，規則照經典狀態列（claude/statusline/src/statusline.rs）。
import { atom, read, update } from 'claude-code'
import type { EngineInterface, TurnStepInput } from 'claude-code'

import type { ElementTable, Value } from '../core'

// 最後一次看到的 effort 等級；存在 $.state，畫面讀它時會自動在變動後重繪。
const effortLevel = atom({ plugin: 'statusline-mod', key: 'effort' } as const, null)

// 依 effort 等級挑 設定 colors 的 key，規則同經典狀態列的 effort_color：
// low 用 label、medium 用 ok、high 用 warn、其他（xhigh、max）用 crit。
// 輸入：等級字串；回傳：設定 colors 的 key。
function effortColor(level: string) {
  if (level === 'low') return 'label'
  if (level === 'medium') return 'ok'
  if (level === 'high') return 'warn'
  return 'crit'
}

// 把 $.session.model() 回傳的模型 ID 轉成顯示名稱，例如 `claude-opus-5-5` → `Opus 5.5`、
// `claude-sonnet-4-5-20250929` → `Sonnet 4.5`、`claude-3-5-haiku-20241022` → `Haiku 3.5`；
// 結尾的 `[1m]`（1M context）轉成 ` (1M)`。不是 claude-* ID 的字串（例如已經是顯示名稱）原樣回傳。
// （engine 沒有提供模型顯示名稱的 API，只能從 ID 推。）
// 輸入：模型 ID；回傳：顯示名稱。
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

// 記下 effort 等級，來源是 turn.step（每次送出模型請求都有，不必等到第一次工具呼叫）；子 agent 的請求不算。
// 不訂閱 classic PostToolUse／Stop：app 內建的 cc-plugin-sec-default 排在前面且不往下傳，訂了也收不到。
// 由 elements/index.ts 唯一的 turn.step hook 呼叫。
// 輸入：$ 與 turn.step 的 e（這次請求的 model、effort；子 agent 的請求帶 agentId）；回傳：無（等寫入完成）。
export async function recordEffort($: EngineInterface, e: TurnStepInput) {
  const level = e.effort
  // 更新函式：輸入無（不看舊值）；回傳這次請求的 effort 等級。
  if (e.agentId === undefined && typeof level === 'string') await update($, effortLevel, () => level)
}

// 取得這組元素要的資料，回傳元素名稱 → 實作的表（由 elements/index.ts 併進總表）。
// 輸入：$；回傳：model、effort、model_with_effort 三個元素；佔位 {model}（粗體、model 色）與
// {effort}（等級名稱，依等級取色，但不是門檻數值，元素 color 也會改它；還沒有資料時是 null）。
export async function loadModelElements($: EngineInterface): Promise<ElementTable> {
  const model: Value = { text: prettyModelName(await $.session.model()), color: 'model', bold: true }
  const level = await read($, effortLevel)
  const effort: Value | null = level === null ? null : { text: level, color: effortColor(level), recolorable: true }

  return {
    // 模型名稱。輸入：無；回傳：{model}，一律有值。
    model: () => ({ model }),
    // effort 等級。輸入：無；回傳：{effort}，還沒有 effort 時 null（整個隱藏）。
    effort: () => (effort === null ? null : { effort }),
    // 模型名稱加 effort。輸入：無；回傳：{model}、{effort}；
    // 沒有 effort 時 {effort} 是 null，模板裡用到它的那一段不畫。
    model_with_effort: () => ({ model, effort }),
  }
}
