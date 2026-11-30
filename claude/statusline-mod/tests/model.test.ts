// Tests for the model element group (model, effort, model_with_effort).
import { expect, test } from 'claude-code/testing'

import { prettyModelName } from '../hooks/elements/model'
import {
  ALL_ON,
  everySurface,
  COLORS,
  fakeEngine,
  mountStatusline,
  rowTexts,
  sendEffort,
  SURFACES,
  textColors,
} from './helper'

test('給定排裡有 model，當畫狀態列，則以經典狀態列的格式與顏色畫出', { options: ALL_ON }, async ($, on) => {
  fakeEngine(on, {
    config: everySurface([['model']]),
    model: 'Opus 4.5',
  })

  for (const surface of SURFACES) {
    const ui = await mountStatusline($, surface)
    expect(await rowTexts(ui)).toEqual(['Opus 4.5'])
    expect(await textColors(ui)).toEqual([['Opus 4.5', '#D97857']])
    // The innermost Text (placeholder {model}) is bold.
    const model = (await ui.findAll({ type: 'Text', text: 'Opus 4.5' })).at(-1)
    expect(model?.props.bold).toBe(true)
    await ui.unmount()
  }
})

test(
  '給定還沒有 effort 資料，當畫 effort 與 model_with_effort，則 effort 隱藏、model_with_effort 只畫模型',
  { options: ALL_ON },
  async ($, on) => {
    fakeEngine(on, {
      config: everySurface([['effort'], ['model_with_effort']]),
    })

    for (const surface of SURFACES) {
      const ui = await mountStatusline($, surface)
      expect(await rowTexts(ui)).toEqual(['Opus 4.5'])
      await ui.unmount()
    }
  },
)

test(
  '給定各 effort 等級，當畫狀態列，則 effort 依等級顯示預設色（括號是字面文字，用 label 色），model_with_effort 合在一起',
  { options: ALL_ON },
  async ($, on) => {
    fakeEngine(on, {
      config: everySurface([['effort'], ['model_with_effort']]),
    })
    const expected = {
      low: '#8c9099',
      medium: '#93AD7E',
      high: '#de8536',
      xhigh: '#d23a3a',
      max: '#d23a3a',
    }

    for (const [level, color] of Object.entries(expected)) {
      await sendEffort($, level)
      for (const surface of SURFACES) {
        const ui = await mountStatusline($, surface)
        expect(await rowTexts(ui)).toEqual([`[${level}]`, `Opus 4.5 [${level}]`])
        expect((await textColors(ui)).slice(0, 3)).toEqual([
          ['[', COLORS.label],
          [level, color],
          [']', COLORS.label],
        ])
        await ui.unmount()
      }
    }
  },
)

test('給定模型 ID claude-opus-5-5，當畫 model，則轉成顯示名稱 Opus 5.5', { options: ALL_ON }, async ($, on) => {
  expect(prettyModelName('claude-opus-5-5')).toBe('Opus 5.5')
  expect(prettyModelName('claude-sonnet-4-5-20250929')).toBe('Sonnet 4.5')
  expect(prettyModelName('claude-3-5-haiku-20241022')).toBe('Haiku 3.5')
  expect(prettyModelName('claude-opus-5-5[1m]')).toBe('Opus 5.5 (1M)')
  expect(prettyModelName('Opus 4.5')).toBe('Opus 4.5')

  fakeEngine(on, { config: everySurface([['model']]), model: 'claude-opus-5-5' })
  for (const surface of SURFACES) {
    const ui = await mountStatusline($, surface)
    expect(await rowTexts(ui)).toEqual(['Opus 5.5'])
    await ui.unmount()
  }
})

test(
  '給定主對話送出 turn.step，當畫 effort，則不必等到工具呼叫就取得等級，子 agent 的請求不算',
  { options: ALL_ON },
  async ($, on) => {
    fakeEngine(on, { config: everySurface([['model_with_effort']]) })
    await sendEffort($, 'xhigh')
    await sendEffort($, 'low', 'agent-1')
    for (const surface of SURFACES) {
      const ui = await mountStatusline($, surface)
      expect(await rowTexts(ui)).toEqual(['Opus 4.5 [xhigh]'])
      await ui.unmount()
    }
  },
)
