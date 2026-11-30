// 顏色檔、文字模板與 rows 設定的測試：從 plugin 內附的 colors.json 取色、讀不到時不上色、
// formats 與元素 format 覆寫、字面文字與佔位的顏色、門檻元素的單一字串 color、設定檔的 rows key。
// 每個測試都在 terminal、desktop、vscode 三種介面上跑（mountStatusline）。
import { expect, test } from 'claude-code/testing'

import { ALL_ON, everySurface, COLORS, fakeEngine, mountStatusline, rowTexts, sendEffort, SURFACES, textColors } from './helper'

test('給定 plugin 內附的 colors.json，當畫狀態列，則顏色從它讀、改它就改畫面，不認得的元素用 crit 色', async ($, on) => {
  const { reads } = fakeEngine(on, {
    config: { surfaces: ALL_ON, ...everySurface([['model', '|', 'effort', 'no_such']]) },
    colors: { ...COLORS, model: '#123456', label: '#abcdef', warn: '#fedcba', crit: '#ff00ff' },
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
  const configPath = reads.find(path => path.endsWith('/statusline.json')) ?? ''
  const root = configPath.slice(0, -'/statusline.json'.length)
  expect(reads).toContain(`${root}/colors.json`)
})

const BROKEN_COLORS = { 檔案不存在: null, JSON語法錯誤: '{ not json', 不是物件: '[1, 2]' }

for (const [name, colors] of Object.entries(BROKEN_COLORS)) {
  test(`給定 colors.json 壞掉（${name}），當畫狀態列，則照常畫文字但不上色，只寫一行 log`, async ($, on) => {
    const { logs } = fakeEngine(on, {
      config: { surfaces: ALL_ON, ...everySurface([['model', '|', 'model_with_effort']]) },
      colors,
    })

    for (const surface of SURFACES) {
      const ui = await mountStatusline($, surface)
      expect(await rowTexts(ui)).toEqual(['Opus 4.5 | Opus 4.5'])
      expect((await textColors(ui)).map(([, color]) => color)).toEqual([undefined, undefined, undefined])
      await ui.unmount()
    }
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatch(/colors\.json/)
  })
}

test('給定 colors.json 缺 key，當畫狀態列，則只有那段不上色、同一個 key 只寫一行 log，元素 color 覆寫照樣生效', async ($, on) => {
  const { model: _model, ...withoutModel } = COLORS
  const { logs } = fakeEngine(on, {
    config: { surfaces: ALL_ON, ...everySurface([['model', '|', 'model', { type: 'model', color: '#111111' }, 'cost']]) },
    colors: withoutModel,
    usage: { startedAt: 0, context: { window: 200_000 }, rateLimits: [], cost: { usd: 0.5 } },
  })

  for (const surface of SURFACES) {
    const ui = await mountStatusline($, surface)
    expect(await textColors(ui)).toEqual([
      ['Opus 4.5', undefined],
      ['|', undefined],
      ['Opus 4.5', undefined],
      ['Opus 4.5', '#111111'],
      ['$', COLORS.label],
      ['0.5000', COLORS.cost],
    ])
    await ui.unmount()
  }
  expect(logs).toEqual(['statusline: 顏色檔缺少 "model"，那段不上色'])
})

test('給定 formats 與元素 format，當畫狀態列，則 formats 決定文字、元素的 format 優先、陣列各段沒資料就整段不畫、不認得的佔位原樣顯示', async ($, on) => {
  const options = {
    config: {
      surfaces: ALL_ON,
      ...everySurface([
        ['model_with_effort', '|', { type: 'model', format: 'M={model} {nope}' }],
        [{ type: 'model_with_effort', format: ['<{model}>', 'effort={effort}'] }],
      ]),
      formats: { model: 'unused', model_with_effort: ['{model}', '({effort})'] },
    },
  }
  fakeEngine(on, options)

  for (const surface of SURFACES) {
    const ui = await mountStatusline($, surface)
    expect(await rowTexts(ui)).toEqual(['Opus 4.5 | M=Opus 4.5 {nope}', '<Opus 4.5>'])
    await ui.unmount()
  }

  await sendEffort($, 'low')
  for (const surface of SURFACES) {
    const ui = await mountStatusline($, surface)
    expect(await rowTexts(ui)).toEqual(['Opus 4.5 (low) | M=Opus 4.5 {nope}', '<Opus 4.5> effort=low'])
    // 字面文字（含不認得的佔位）用 label 色，佔位用它自己的值色。
    expect((await textColors(ui)).slice(-6)).toEqual([
      ['<', COLORS.label],
      ['Opus 4.5', COLORS.model],
      ['>', COLORS.label],
      [' ', COLORS.label],
      ['effort=', COLORS.label],
      ['low', COLORS.label],
    ])
    expect(await textColors(ui)).toContainEqual([' {nope}', COLORS.label])
    await ui.unmount()
  }
})

test('給定 formats 沒有該元素（或寫錯），當畫狀態列，則退回只顯示各佔位的值，每個元素只寫一行 log', async ($, on) => {
  const { logs } = fakeEngine(on, {
    config: {
      surfaces: ALL_ON,
      ...everySurface([['five_hour', '|', 'model', '|', { type: 'cost', format: 42 }]]),
      formats: { model: '{model}' },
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
      ...everySurface([
        [{ type: 'five_hour', color: '#0000ff' }],
        [{ type: 'seven_day', color: { crit: '#ff0000', label: '#ffffff' } }],
      ]),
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

test('給定各介面的 <介面>_rows，當各介面畫狀態列，則各畫自己的排（Box key 是 row-N），舊的 rows 不認並寫一行 log', async ($, on) => {
  const options = {
    config: {
      surfaces: ALL_ON,
      terminal_rows: [['model']],
      desktop_rows: [['model'], ['model', '|', 'model']],
      vscode_rows: [['model', 'model'], ['model'], ['model']],
    } as unknown,
  }
  const { logs } = fakeEngine(on, options)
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

  options.config = { surfaces: ALL_ON, rows: [['model']], ...everySurface([['model']]) }
  for (const surface of SURFACES) {
    const ui = await mountStatusline($, surface)
    expect(await rowTexts(ui)).toEqual([])
    await ui.unmount()
  }
  expect(logs).toHaveLength(1)
  expect(logs[0]).toMatch(/"rows".*"desktop_rows"/)
})
