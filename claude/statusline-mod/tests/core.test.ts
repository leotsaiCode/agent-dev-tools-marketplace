// 共用核心的測試：介面開關、分隔符號收合、不認得的元素、color 覆寫、設定檔壞掉、每次重繪重讀設定檔。
// 這張 ticket 只有 model 那組元素，所以拿它們當受測元素。
import { expect, test } from 'claude-code/testing'

import { ALL_ON, everySurface, COLORS, SURFACES, fakeEngine, mountBand, mountStatusline, rowTexts, sendEffort, textColors } from './helper'

test('給定 vscode 介面開啟，當畫提示框上方的狀態列，則不畫（vscode 改用 Pane）', async ($, on) => {
  fakeEngine(on, { config: { surfaces: ALL_ON, ...everySurface([['model']]) } })

  const ui = await mountBand($, 'vscode')
  expect(await rowTexts(ui)).toEqual([])
  expect((await ui.find({ type: 'Text' }))?.text).toBe('engine')
  await ui.unmount()
})

test('給定只開部分介面，當各介面畫狀態列，則只有開啟的介面會畫，沒寫到的介面（含 terminal）視為關閉', async ($, on) => {
  fakeEngine(on, { config: { surfaces: { desktop: true }, ...everySurface([['model']]) } })
  const drawn = { terminal: [], desktop: ['Opus 4.5'], vscode: [] }

  for (const surface of SURFACES) {
    const ui = await mountBand($, surface)
    expect(await rowTexts(ui)).toEqual(drawn[surface])
    await ui.unmount()
  }
})

test('給定排裡有隱藏的元素，當畫狀態列，則排頭排尾與連續的分隔符號收掉，整排空了就不畫', async ($, on) => {
  fakeEngine(on, {
    config: {
      surfaces: ALL_ON,
      ...everySurface([
        ['|', 'effort', '|', 'model', '|', 'effort', '|', '|', 'model', '|'],
        ['effort', '|', 'effort'],
        ['|'],
        ['model', 'model'],
      ]),
    },
  })

  for (const surface of SURFACES) {
    const ui = await mountBand($, surface)
    const expected = surface === 'vscode' ? [] : ['Opus 4.5 | Opus 4.5', 'Opus 4.5 Opus 4.5']
    expect(await rowTexts(ui)).toEqual(expected)
    await ui.unmount()
  }
})

test('給定排裡有不認得的元素名稱，當畫狀態列，則顯示成 ?名稱', async ($, on) => {
  fakeEngine(on, {
    config: { surfaces: ALL_ON, ...everySurface([['model', '|', 'no_such', { type: 'typo_x' }, null]]) },
  })

  for (const surface of SURFACES) {
    const ui = await mountBand($, surface)
    const expected = surface === 'vscode' ? [] : ['Opus 4.5 | ?no_such ?typo_x ?undefined']
    expect(await rowTexts(ui)).toEqual(expected)
    await ui.unmount()
  }
})

test('給定元素寫了 color 覆寫，當畫狀態列，則字串改整個元素（字面文字與佔位）、物件只改寫到的部位', async ($, on) => {
  fakeEngine(on, {
    config: {
      surfaces: ALL_ON,
      ...everySurface([
        [{ type: 'model', color: '#111111' }],
        [{ type: 'effort', color: { high: '#222222', low: '#999999' } }],
        [{ type: 'model_with_effort', color: '#333333' }],
        [{ type: 'model_with_effort', color: { high: '#444444' } }],
      ]),
    },
  })
  await sendEffort($, 'high')

  for (const surface of SURFACES) {
    const ui = await mountStatusline($, surface)
    expect(await textColors(ui)).toEqual([
      ['Opus 4.5', '#111111'],
      ['[', COLORS.label],
      ['high', '#222222'],
      [']', COLORS.label],
      ...['Opus 4.5', ' ', '[', 'high', ']'].map(text => [text, '#333333']),
      ['Opus 4.5', '#D97857'],
      [' ', COLORS.label],
      ['[', COLORS.label],
      ['high', '#444444'],
      [']', COLORS.label],
    ])
    await ui.unmount()
  }
})

const BROKEN_CONFIGS = {
  檔案不存在: undefined,
  JSON語法錯誤: '{ not json',
  不是物件: '[]',
}

for (const [name, config] of Object.entries(BROKEN_CONFIGS)) {
  test(`給定設定檔壞掉（${name}），當畫狀態列，則不畫、不出錯，只寫一行 log`, async ($, on) => {
    const { logs } = fakeEngine(on, { config })

    for (const surface of SURFACES) {
      const ui = await mountBand($, surface)
      expect(await rowTexts(ui)).toEqual([])
      expect((await ui.find({ type: 'Text' }))?.text).toBe('engine')
      await ui.unmount()
    }
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatch(/statusline\.json/)
  })
}

// 開關開著、排卻缺少或寫錯：只有那個介面不畫（vscode 的 Pane 畫一行說明），另一個介面照常，並寫一行指名 key 的 log。
const BROKEN_VSCODE_ROWS = {
  缺少: {},
  不是陣列: { vscode_rows: 'model' },
  row不是陣列: { vscode_rows: ['model'] },
}

for (const [name, broken] of Object.entries(BROKEN_VSCODE_ROWS)) {
  test(`給定 vscode_rows ${name}，當各介面畫狀態列，則只有 vscode 不畫、desktop 照常，並寫一行 log`, async ($, on) => {
    const { logs } = fakeEngine(on, { config: { surfaces: ALL_ON, desktop_rows: [['model']], ...broken } })

    const band = await mountBand($, 'desktop')
    expect(await rowTexts(band)).toEqual(['Opus 4.5'])
    await band.unmount()

    const pane = await mountStatusline($, 'vscode')
    expect(await rowTexts(pane)).toEqual([])
    await pane.unmount()
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatch(/"vscode_rows"/)
  })
}

test('給定設定檔在兩次重繪之間被改，當再次重繪，則重新讀設定檔並畫出新內容', async ($, on) => {
  const options = { config: { surfaces: ALL_ON, ...everySurface([['model']]) } as unknown }
  fakeEngine(on, options)

  const before = await mountBand($, 'desktop')
  expect(await rowTexts(before)).toEqual(['Opus 4.5'])
  await before.unmount()

  options.config = { surfaces: ALL_ON, ...everySurface([['model', '|', 'oops']]) }
  const after = await mountBand($, 'desktop')
  expect(await rowTexts(after)).toEqual(['Opus 4.5 | ?oops'])
  await after.unmount()
})
