// 顏色、文字模板與 rows 設定的測試：設定的 colors 取色、文字模板固定（設定的 formats 與元素 format 被忽略）、
// 字面文字與佔位的顏色、門檻元素的單一字串 color、rows 以介面為鍵。
// 每個測試都在 terminal、desktop、vscode 三種介面上跑（mountStatusline）。
import { expect, test } from 'claude-code/testing'

import { ALL_ON, everySurface, COLORS, fakeEngine, mountStatusline, rowTexts, sendEffort, SURFACES, textColors } from './helper'

test('給定 colors 覆寫等級色與 label（並寫了不再認得的 model），當畫狀態列，則所有元素一起換色、model 色不變，不認得的元素用 crit 色', { options: ALL_ON }, async ($, on) => {
  fakeEngine(on, {
    config: {
      ...everySurface([['model', '|', 'effort', 'no_such']]),
      colors: { model: '#123456', label: '#abcdef', warn: '#fedcba', crit: '#ff00ff' },
    },
  })
  await sendEffort($, 'high')

  for (const surface of SURFACES) {
    const ui = await mountStatusline($, surface)
    expect(await textColors(ui)).toEqual([
      ['Opus 4.5', COLORS.model],
      ['|', undefined],
      ['[', '#abcdef'],
      ['high', '#fedcba'],
      [']', '#abcdef'],
      ['?no_such', '#ff00ff'],
    ])
    await ui.unmount()
  }
})

test('給定色碼不是合法的 #RRGGBB，當畫狀態列，則只有用到它的段不上色、同一個色碼只寫一行 log', { options: ALL_ON }, async ($, on) => {
  const { logs } = fakeEngine(on, {
    config: {
      ...everySurface([['model', '|', 'model', 'effort']]),
      colors: { warn: '#12345' },
      elements: { model: { color: 'orange' } },
    },
  })
  await sendEffort($, 'high')

  for (const surface of SURFACES) {
    const ui = await mountStatusline($, surface)
    expect(await textColors(ui)).toEqual([
      ['Opus 4.5', undefined],
      ['|', undefined],
      ['Opus 4.5', undefined],
      ['[', COLORS.label],
      ['high', undefined],
      [']', COLORS.label],
    ])
    await ui.unmount()
  }
  expect(logs).toEqual([
    'statusline: elements.model.color 的色碼 "orange" 不是 #RRGGBB，那段不上色',
    'statusline: colors.warn 的色碼 "#12345" 不是 #RRGGBB，那段不上色',
  ])
})

test('給定設定寫了 formats 與元素 format，當畫狀態列，則照固定模板畫：沒資料的段整段不畫、段間補一個空白、不寫 log', { options: ALL_ON }, async ($, on) => {
  const { logs } = fakeEngine(on, {
    config: {
      ...everySurface([['model_with_effort', '|', 'model', '|', 'five_hour', '|', 'cost']]),
      formats: { model: '<{model}> {nope}', model_with_effort: 'unused', five_hour: 42 },
      elements: { model_with_effort: { format: ['{model}', '({effort})'] }, cost: { format: 42, action_type: 0 } },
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
    expect(await rowTexts(ui)).toEqual(['Opus 4.5 | Opus 4.5 | 5h 85% (in 45m) | $1.0000'])
    await ui.unmount()
  }

  await sendEffort($, 'low')
  for (const surface of SURFACES) {
    const ui = await mountStatusline($, surface)
    expect(await rowTexts(ui)).toEqual(['Opus 4.5 [low] | Opus 4.5 | 5h 85% (in 45m) | $1.0000'])
    // 字面文字用 label 色，佔位用它自己的值色。
    expect((await textColors(ui)).slice(0, 3)).toEqual([
      ['Opus 4.5', COLORS.model],
      [' ', COLORS.label],
      ['[', COLORS.label],
    ])
    await ui.unmount()
  }
  expect(logs).toEqual([])
})

test('給定門檻元素寫了 color，當畫狀態列，則單一字串只改字面文字、數值仍依門檻，color 物件不生效', { options: ALL_ON }, async ($, on) => {
  fakeEngine(on, {
    config: {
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
      ['7d ', COLORS.label],
      ['90', COLORS.crit],
      ['%', COLORS.label],
    ])
    await ui.unmount()
  }
})

test('給定 rows 以介面為鍵，當各介面畫狀態列，則各畫自己的排（Box key 是 row-N）', { options: ALL_ON }, async ($, on) => {
  fakeEngine(on, {
    config: {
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

