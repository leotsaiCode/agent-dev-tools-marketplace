// Mod 狀態列的進入點：註冊 engine 的 hook。
// terminal 與 desktop 在提示框上方（AbovePrompt）依設定（defaults.json 合併 ~/.claude/agent-dev-tools.json）畫出每個 row；
// vscode 畫在 Pane 裡（見 pane.tsx）。各組元素的 hook 集中在 elements/index.ts，新增元素不用改這裡。
import type { Register } from 'claude-code'

import { drawStatusline } from './core'
import { startElements, trackElements } from './elements'
import { openPaneOnStart, trackPane } from './pane'

// engine 載入 mod 時呼叫（hot reload 後也會再呼叫）：輸入 on（用來註冊 hook）；回傳：無。
export const register: Register = on => {
  trackElements(on)
  trackPane(on)

  // session 開始（hot reload 後也會再跑一次）：各組元素開始背景工作（git 輪詢），vscode 已接上就打開 Pane。
  // 全部集中在這一個 hook，因為同一個 module 不能對 session.start 註冊兩次。
  // 輸入：$、e（session 開始的資料）、next；回傳：next(e) 的結果（engine 開始 session 的結果）。
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    startElements($)
    await openPaneOnStart($)
    return started
  })

  // 畫提示框上方的狀態列，只在 terminal 與 desktop 畫（vscode 改用 Pane）。
  // 介面關閉、問卷占用、設定檔壞掉或整個 row 都空時，交給 next(e) 不畫。
  // 輸入：$、e（哪個介面、band 的大小等）、next；回傳：要畫的 tree，或 next(e) 的結果。
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const isAbovePromptSurface = e.surface === 'terminal' || e.surface === 'desktop'
    if (!isAbovePromptSurface || e.props.hasSurvey) return next(e)
    return (await drawStatusline($, e)) ?? next(e)
  })
}
