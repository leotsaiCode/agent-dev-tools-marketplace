// VS Code 的 Mod 狀態列：VS Code 不畫提示框上方的狀態列，所以改在一個 Pane 裡畫同一棵 tree。
// vscode 接上時（session 開始時已接上，或之後才 attach），介面開關 show_on_vscode 開著就自動打開；
// 使用者自己關掉之後，這個 session 不再自動打開。
import { atom, read, update } from 'claude-code'
import type { EngineInterface, On, PluginOptions } from 'claude-code'

import { drawStatusline, isSurfaceShown } from './core'

// Pane 的 id 與標題。
const PANE_ID = 'statusline'
const PANE_TITLE = 'Statusline'
// Pane 沒有狀態列可畫時（非 vscode 介面、開關關閉、沒有排、所有 row 都空）顯示的說明。
const EMPTY_HINT = 'Mod 狀態列沒有內容（Pane 只在 VS Code 畫狀態列）'

// 使用者是否在這個 session 自己關掉過 Pane；存在 $.state（session 內有效，reload 也保留）。
const paneClosedByPerson = atom(
  { plugin: 'statusline-mod', key: 'paneClosedByPerson' } as const,
  false,
)

// 使用者沒關掉過、而且介面開關 show_on_vscode 開著時，打開 Pane。
// 輸入：$、register 收到的 options；回傳：無（等 $.ui.open 完成）。
async function openPaneIfEnabled($: EngineInterface, options: PluginOptions) {
  if (!isSurfaceShown(options, 'vscode') || (await read($, paneClosedByPerson))) return
  await $.ui.open({ id: PANE_ID, title: PANE_TITLE })
}

// session 開始時 vscode 已經接上：打開 Pane。由 register.tsx 唯一的 session.start hook 呼叫
// （同一個 module 不能對 session.start 註冊兩次）。
// 輸入：$、register 收到的 options；回傳：無（等 Pane 打開完成）。
export async function openPaneOnStart($: EngineInterface, options: PluginOptions) {
  if ((await $.session.surfaces()).includes('vscode')) await openPaneIfEnabled($, options)
}

// 註冊 Pane 相關的 hook。
// 輸入：register 收到的 on 與 options（介面開關）；回傳：無。
export function trackPane(on: On, options: PluginOptions) {
  // vscode 之後才接上：打開 Pane。
  // 輸入：$、e（接上的介面）、next；回傳：next(e) 的結果。
  on('session.attach', { surface: 'vscode' }, async ($, e, next) => {
    const attached = await next(e)
    await openPaneIfEnabled($, options)
    return attached
  })

  // 畫 Pane 的內容。Pane 是整個 session 共用的一個實例，會出現在每個接上的介面（例如同時接著
  // desktop 時，desktop 也看得到）。只有 vscode 畫狀態列（desktop、terminal 已經畫在提示框上方）；
  // 其他介面、或 vscode 沒有內容可畫時，畫一行暗色說明。
  // 不交給 next(e)：這個 Pane 是 mod 自己開的，engine 底下沒有它的畫面，畫不出東西時 engine 會關掉 Pane。
  // 輸入：$、e（哪個介面、Pane 的大小等）；回傳：要畫的 tree。
  on('ui.render', { component: 'Pane', requestId: PANE_ID }, async ($, e) => {
    const tree = e.surface === 'vscode' ? await drawStatusline($, e, options) : null
    if (tree !== null) return tree
    const { Text } = $.ui.resolve(e)
    return <Text dimColor>{EMPTY_HINT}</Text>
  })

  // 使用者自己關掉 Pane（origin person）：記下來，之後不再自動打開。
  // 輸入：$、e（關掉的是哪個 Pane、誰關的）、next；回傳：next(e) 的結果（照常關閉）。
  on('ui.close', async ($, e, next) => {
    if (e.id === PANE_ID && e.origin.kind === 'person') {
      // 更新函式：輸入無（不看舊值）；回傳 true（記下已關掉）。
      await update($, paneClosedByPerson, () => true)
    }
    return next(e)
  })
}
