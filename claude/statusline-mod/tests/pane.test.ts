// Tests for showing the Mod statusline in a Pane for VS Code: when it auto-opens, no reopen after the user closes it, and what is drawn in the Pane.
import { expect, test } from 'claude-code/testing'

import {
  ALL_ON,
  everySurface,
  fakeEngine,
  fakePaneEngine,
  rowTexts,
  mountBand,
  mountPane,
  sendEffort,
  textColors,
} from './helper'

test(
  '給定 vscode 與 desktop 同一份排，當畫 vscode 的 Pane，則內容與 desktop 提示框上方的狀態列相同',
  { options: ALL_ON },
  async ($, on) => {
    fakeEngine(on, {
      config: {
        ...everySurface([
          ['|', 'model_with_effort', '|', 'effort', '|', '|', 'no_such'],
          ['effort', '|'],
        ]),
      },
    })
    await sendEffort($, 'high')

    const band = await mountBand($, 'desktop')
    const expected = ['Opus 4.5 [high] | [high] | ?no_such', '[high]']
    expect(await rowTexts(band)).toEqual(expected)
    await band.unmount()

    const pane = await mountPane($, 'vscode')
    expect(await rowTexts(pane)).toEqual(expected)
    expect(await textColors(pane)).toContainEqual(['high', '#de8536'])
    await pane.unmount()
  },
)

// When desktop and vscode are attached to the same session, the Pane also appears on desktop.
// For a non-vscode surface, or a vscode with no content, draw only one dim line of hint and do not hand it to the engine (the engine has no view for this Pane).
test(
  '給定非 vscode 介面或沒有內容的 vscode，當畫 Pane，則只畫一行說明、不交給 engine',
  { options: ALL_ON },
  async ($, on) => {
    const options = { config: everySurface([['model']]) as unknown }
    fakeEngine(on, options)
    const hint = 'Mod statusline has no content (check the surface toggle, position, and rows settings)'

    for (const surface of ['terminal', 'desktop'] as const) {
      const pane = await mountPane($, surface)
      expect(await rowTexts(pane)).toEqual([])
      expect((await pane.findAll({ type: 'Text' })).map(text => text.text)).toEqual([hint])
      await pane.unmount()
    }

    for (const config of [everySurface([['effort']]), everySurface([])]) {
      options.config = config
      const pane = await mountPane($, 'vscode')
      expect((await pane.findAll({ type: 'Text' })).map(text => text.text)).toEqual([hint])
      await pane.unmount()
    }
  },
)

test('給定 vscode 已接上且開關沒設定（預設開），當 session 開始，則自動打開 Pane', async ($, on) => {
  fakeEngine(on, { config: everySurface([['model']]) })
  const { opened } = fakePaneEngine(on, ['vscode'])

  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  expect(opened).toEqual([{ id: 'statusline', title: 'Statusline' }])
})

test(
  '給定 vscode 開關關閉，當 session 開始或 vscode 接上，則不打開 Pane，畫 Pane 時只畫一行說明',
  { options: { ...ALL_ON, show_on_vscode: false } },
  async ($, on) => {
    fakeEngine(on, { config: everySurface([['model']]) })
    const { opened } = fakePaneEngine(on, ['vscode'])

    await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
    await $.session.attach({ surface: 'vscode', clientId: 'vscode:default' })
    expect(opened).toEqual([])

    const pane = await mountPane($, 'vscode')
    expect((await pane.findAll({ type: 'Text' })).map(text => text.text)).toEqual([
      'Mod statusline has no content (check the surface toggle, position, and rows settings)',
    ])
    await pane.unmount()
  },
)

test(
  '給定 session 開始時沒有 vscode，當之後 vscode 才接上，則那時才打開 Pane，其他介面接上不打開',
  { options: ALL_ON },
  async ($, on) => {
    fakeEngine(on, { config: everySurface([['model']]) })
    const { opened } = fakePaneEngine(on, ['desktop'])

    await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
    await $.session.attach({ surface: 'mobile', clientId: 'mobile:default' })
    expect(opened).toEqual([])

    await $.session.attach({ surface: 'vscode', clientId: 'vscode:default' })
    expect(opened).toEqual([{ id: 'statusline', title: 'Statusline' }])
  },
)

// The test environment's $ cannot emit ui.close (origin person), so put the "user has closed it" $.state in place directly,
// representing that close having happened earlier in the session.
test(
  '給定使用者在這個 session 自己關掉過 Pane，當 session 開始或 vscode 接上，則不再自動打開',
  { options: ALL_ON },
  async ($, on) => {
    fakeEngine(on, { config: everySurface([['model']]) })
    const { opened } = fakePaneEngine(on, ['vscode'])
    on('state.get', (_, e, next) => (e.key === 'paneClosedByPerson' ? { value: { value: true, version: 1 } } : next(e)))

    await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
    await $.session.attach({ surface: 'vscode', clientId: 'vscode:default' })
    expect(opened).toEqual([])
  },
)
