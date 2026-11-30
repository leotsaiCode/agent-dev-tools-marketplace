// 顏色、文字模板與 rows 設定的測試：設定的 colors 取色、formats 與元素 format 覆寫、
// 字面文字與佔位的顏色、門檻元素的單一字串 color、rows 以介面為鍵。
// 每個測試都在 terminal、desktop、vscode 三種介面上跑（mountStatusline）。
import { expect, test } from 'claude-code/testing'

import { ALL_ON, everySurface, COLORS, fakeEngine, mountStatusline, rowTexts, sendEffort, SURFACES, textColors } from './helper'

test('給定設定 colors 覆寫部分顏色，當畫狀態列，則顏色從合併後的 colors 讀，不認得的元素用 crit 色', async ($, on) => {
  fakeEngine(on, {
    config: {
      surfaces: ALL_ON,
      ...everySurface([['model', '|', 'effort', 'no_such']]),
      colors: { model: '#123456', label: '#abcdef', warn: '#fedcba', crit: '#ff00ff' },
    },
  })
  await sendEffort($, 'high')

  for (const surface of SURFACES) {
    const ui = await mountStatusline($, surface)
    expect(await textColors(ui)).toEqual([
      ['Opus 4.5', '#123456'],
      ['|', undefined],
      ['[', '#abcdef'],
      ['high', '#fedcba'],
      [']', '#abcdef'],
      ['?no_such', '#ff00ff'],
    ])
    await ui.unmount()
  }
})

test('給定 colors 的某個顏色不是字串，當畫狀態列，則只有用到它的段不上色、同一個 key 只寫一行 log', async ($, on) => {
  const { logs } = fakeEngine(on, {
    config: { surfaces: ALL_ON, ...everySurface([['model', '|', 'model', 'effort']]), colors: { model: 42 } },
  })
  await sendEffort($, 'high')

  for (const surface of SURFACES) {
    const ui = await mountStatusline($, surface)
    expect(await textColors(ui)).toEqual([
      ['Opus 4.5', undefined],
      ['|', undefined],
      ['Opus 4.5', undefined],
      ['[', COLORS.label],
      ['high', COLORS.warn],
      [']', COLORS.label],
    ])
    await ui.unmount()
  }
  expect(logs).toEqual(['statusline: colors 缺少 "model"，那段不上色'])
})

test('給定 formats 與元素 format，當畫狀態列，則 formats 決定文字、元素的 format 優先、陣列各段沒資料就整段不畫、不認得的佔位原樣顯示', async ($, on) => {
  fakeEngine(on, {
    config: {
      surfaces: ALL_ON,
      ...everySurface([['model_with_effort', '|', 'model']]),
      formats: { model: '<{model}> {nope}', model_with_effort: 'unused' },
      elements: { model_with_effort: { format: ['{model}', '({effort})'] } },
    },
  })

  for (const surface of SURFACES) {
    const ui = await mountStatusline($, surface)
    expect(await rowTexts(ui)).toEqual(['Opus 4.5 | <Opus 4.5> {nope}'])
    await ui.unmount()
  }

  await sendEffort($, 'low')
  for (const surface of SURFACES) {
    const ui = await mountStatusline($, surface)
    expect(await rowTexts(ui)).toEqual(['Opus 4.5 (low) | <Opus 4.5> {nope}'])
    // 字面文字（含不認得的佔位）用 label 色，佔位用它自己的值色。
    expect((await textColors(ui)).slice(-3)).toEqual([
      ['<', COLORS.label],
      ['Opus 4.5', COLORS.model],
      ['> {nope}', COLORS.label],
    ])
    await ui.unmount()
  }
})

test('給定 formats 沒有該元素（或寫錯），當畫狀態列，則退回只顯示各佔位的值，每個元素只寫一行 log', async ($, on) => {
  const { logs } = fakeEngine(on, {
    config: {
      surfaces: ALL_ON,
      ...everySurface([['five_hour', '|', 'model', '|', 'cost']]),
      formats: { five_hour: 42 },
      elements: { cost: { format: 42, action_type: 0 } },
    },
    now: 0,
    usage: {
      startedAt: 0,
      context: { window: 200_000 },
      rateLimits: [{ kind: 'five_hour', percentUsed: 85, resetsAt: new Date(45 * 60_000).toISOString() }],
      cost: { usd: 1 },
    },
  })

  for (const surface of SURFACES) {
    const ui = await mountStatusline($, surface)
    expect(await rowTexts(ui)).toEqual(['85 45m | Opus 4.5 | 1.0000'])
    expect((await textColors(ui)).slice(0, 3)).toEqual([
      ['85', COLORS.crit],
      [' ', COLORS.label],
      ['45m', COLORS.label],
    ])
    await ui.unmount()
  }
  expect(logs).toEqual([
    'statusline: "five_hour" 沒有可用的模板（formats 缺少或寫錯），只顯示數值',
    'statusline: "cost" 沒有可用的模板（formats 缺少或寫錯），只顯示數值',
  ])
})

test('給定門檻元素寫了 color，當畫狀態列，則單一字串只改字面文字、數值仍依門檻，物件可各自覆寫 ok/warn/crit/label', async ($, on) => {
  fakeEngine(on, {
    config: {
      surfaces: ALL_ON,
      ...everySurface([['five_hour'], ['seven_day']]),
      elements: {
        five_hour: { color: '#0000ff' },
        seven_day: { color: { crit: '#ff0000', label: '#ffffff' } },
      },
    },
    now: 0,
    usage: {
      startedAt: 0,
      context: { window: 200_000 },
      rateLimits: [
        { kind: 'five_hour', percentUsed: 65 },
        { kind: 'seven_day', percentUsed: 90 },
      ],
    },
  })

  for (const surface of SURFACES) {
    const ui = await mountStatusline($, surface)
    expect(await rowTexts(ui)).toEqual(['5h 65%', '7d 90%'])
    expect(await textColors(ui)).toEqual([
      ['5h ', '#0000ff'],
      ['65', COLORS.warn],
      ['%', '#0000ff'],
      ['7d ', '#ffffff'],
      ['90', '#ff0000'],
      ['%', '#ffffff'],
    ])
    await ui.unmount()
  }
})

test('給定 rows 以介面為鍵，當各介面畫狀態列，則各畫自己的排（Box key 是 row-N）', async ($, on) => {
  fakeEngine(on, {
    config: {
      surfaces: ALL_ON,
      rows: {
        terminal: [['model']],
        desktop: [['model'], ['model', '|', 'model']],
        vscode: [['model', 'model'], ['model'], ['model']],
      },
    },
  })
  const drawn = {
    terminal: ['Opus 4.5'],
    desktop: ['Opus 4.5', 'Opus 4.5 | Opus 4.5'],
    vscode: ['Opus 4.5 Opus 4.5', 'Opus 4.5', 'Opus 4.5'],
  }

  for (const surface of SURFACES) {
    const ui = await mountStatusline($, surface)
    expect(await rowTexts(ui)).toEqual(drawn[surface])
    const keys = (await ui.findAll({ type: 'Box' })).map(box => box.key).filter(key => key !== undefined)
    // map 的閉包：輸入序號；回傳該 row 的 Box key。
    expect(keys).toEqual(drawn[surface].map((_, index) => `row-${index}`))
    await ui.unmount()
  }
})

