// Mod 狀態列的進入點：註冊 engine 的 hook。
// 介面開關（userConfig show_on_<介面>）開著時，terminal、desktop、mobile 在提示框上方（AbovePrompt）依設定（defaults.json 合併 ~/.claude/agent-dev-tools.json）畫出每個 row；
// vscode 畫在 Pane 裡（見 pane.tsx）。各組元素的 hook 集中在 elements/index.ts，新增元素不用改這裡。
import type { Register } from 'claude-code'

import { drawStatusline } from './core'
import { startElements, trackElements } from './elements'
import { openPaneOnStart, trackPane } from './pane'

// engine 載入 mod 時呼叫（hot reload 或使用者在 /config 改了介面開關後也會再呼叫）：
// 輸入 on（用來註冊 hook）、options（userConfig 的四個介面開關 show_on_<介面>）；回傳：無。
export const register: Register = (on, options) => {
  trackElements(on)
  trackPane(on, options)

  // session 開始（hot reload 後也會再跑一次）：各組元素開始背景工作（git 輪詢），vscode 已接上就打開 Pane。
  // 全部集中在這一個 hook，因為同一個 module 不能對 session.start 註冊兩次。
  // 輸入：$、e（session 開始的資料）、next；回傳：next(e) 的結果（engine 開始 session 的結果）。
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    startElements($)
    await openPaneOnStart($, options)
    return started
  })

  // 畫提示框上方的狀態列，vscode 以外的介面都畫（vscode 改用 Pane）。
  // 介面開關關閉、問卷占用、這個介面沒有排或整個 row 都空時，交給 next(e) 不畫。
  // 輸入：$、e（哪個介面、band 的大小等）、next；回傳：要畫的 tree，或 next(e) 的結果。
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.surface === 'vscode' || e.props.hasSurvey) return next(e)
    return (await drawStatusline($, e, options)) ?? next(e)
  })
}
