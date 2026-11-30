// Tests for actions and buttons: an element with an action gets an extra button after its text; pressing it makes `open` receive the target with variables substituted.
// Both `open` and git are answered by the helper's fake engine; opened records the argv of each `open`.
import { expect, test } from 'claude-code/testing'

import { ALL_ON, everySurface, fakeEngine, rowTexts, mountStatusline, SURFACES } from './helper'

const REPO = {
  root: '/work/my-dotfiles',
  remote: 'git@github.com:leotsaiCode/my-dotfiles.git',
  status: '# branch.head feature/x\n',
}

test(
  '給定預設設定，當畫狀態列並按下按鈕，則 current_dir、repo_name、remote_repo_name 各有按鈕（branch、cost 預設關），open 收到對應目標',
  { options: ALL_ON },
  async ($, on) => {
    const { opened } = fakeEngine(on, {
      config: everySurface([['current_dir', 'repo_name', 'remote_repo_name', 'branch', 'cost', 'model']]),
      usage: { startedAt: 0, context: { window: 200_000 }, rateLimits: [], cost: { usd: 0.5 } },
      cwd: '/work/my-dotfiles/claude',
      repo: REPO,
    })

    for (const surface of SURFACES) {
      const ui = await mountStatusline($, surface)
      expect(await rowTexts(ui)).toEqual(['claude 📁 my-dotfiles 📁 my-dotfiles ↗ feature/x $0.5000 Opus 4.5'])
      for (const button of await ui.findAll({ type: 'Button' })) {
        await ui.press({ key: button.key ?? '' })
      }
      expect(opened).toEqual([
        ['open', '/work/my-dotfiles/claude'],
        ['open', '/work/my-dotfiles'],
        ['open', 'https://github.com/leotsaiCode/my-dotfiles'],
      ])
      opened.length = 0
      await ui.unmount()
    }
  },
)

test(
  '給定 branch、cost 只寫 action: true，當畫狀態列並按下按鈕，則用預設設定裡的目標（分支頁、帳單頁）',
  { options: ALL_ON },
  async ($, on) => {
    const { opened } = fakeEngine(on, {
      config: {
        ...everySurface([['branch', 'cost']]),
        elements: { branch: { action: true }, cost: { action: true } },
      },
      usage: { startedAt: 0, context: { window: 200_000 }, rateLimits: [], cost: { usd: 0.5 } },
      repo: REPO,
    })

    for (const surface of SURFACES) {
      const ui = await mountStatusline($, surface)
      expect(await rowTexts(ui)).toEqual(['feature/x ↗ $0.5000 ↗'])
      for (const button of await ui.findAll({ type: 'Button' })) {
        await ui.press({ key: button.key ?? '' })
      }
      expect(opened).toEqual([
        ['open', 'https://github.com/leotsaiCode/my-dotfiles/tree/feature/x'],
        ['open', 'https://console.anthropic.com/settings/cost'],
      ])
      opened.length = 0
      await ui.unmount()
    }
  },
)

test(
  '給定設定檔寫了 action、url、folder，當畫狀態列並按下按鈕，則 url 優先於 folder、按鈕字元依目標種類、替換變數、action: false 關掉預設',
  { options: ALL_ON },
  async ($, on) => {
    const { opened } = fakeEngine(on, {
      config: {
        ...everySurface([['branch', 'repo_name', 'current_dir', 'model']]),
        elements: {
          branch: { action: true, url: '{remote_url}/pulls' },
          repo_name: { url: '{remote_url}', folder: '{repo_root}' },
          current_dir: { action: false },
          model: { action: true, folder: '{repo_root}/docs/{branch}' },
        },
      },
      cwd: '/work/my-dotfiles/claude',
      repo: REPO,
    })

    for (const surface of SURFACES) {
      const ui = await mountStatusline($, surface)
      expect(await rowTexts(ui)).toEqual(['feature/x ↗ my-dotfiles ↗ claude Opus 4.5 📁'])
      for (const button of await ui.findAll({ type: 'Button' })) {
        await ui.press({ key: button.key ?? '' })
      }
      expect(opened).toEqual([
        ['open', 'https://github.com/leotsaiCode/my-dotfiles/pulls'],
        ['open', 'https://github.com/leotsaiCode/my-dotfiles'],
        ['open', '/work/my-dotfiles/docs/feature/x'],
      ])
      opened.length = 0
      await ui.unmount()
    }
  },
)

test(
  '給定 action 不是 true、沒有 url 也沒有 folder、目標空白、用到的變數是空的（沒有 origin）或元素不認得，當畫狀態列，則不畫按鈕也不寫 log',
  { options: ALL_ON },
  async ($, on) => {
    const options = { config: {} as unknown, repo: { root: '/work/app', status: '# branch.head main\n' } }
    const { logs } = fakeEngine(on, options)

    // Several invalid actions for model (each element can have only one config, so swap them one by one and redraw).
    for (const model of [
      { url: 'https://example.com' },
      { action: 'yes', url: 'https://example.com' },
      { action: true },
      { action: true, url: '  ' },
      { action: true, url: 42, folder: 7 },
    ]) {
      options.config = {
        ...everySurface([['branch', 'repo_name', 'model', 'no_such']]),
        elements: {
          branch: { action: true },
          repo_name: { action: true, folder: '', url: '{remote_url}/pulls' },
          model,
          no_such: { action: true, url: 'https://example.com' },
        },
      }
      for (const surface of SURFACES) {
        const ui = await mountStatusline($, surface)
        expect(await rowTexts(ui)).toEqual(['main app Opus 4.5 ?no_such'])
        expect(await ui.findAll({ type: 'Button' })).toEqual([])
        await ui.unmount()
      }
    }
    expect(logs).toEqual([])
  },
)

test(
  '給定同一元素在多排且前面的元素隱藏，當重繪，則按鈕 key 仍以設定檔的排與位置編號、唯一不換號，多排的動作相同',
  { options: ALL_ON },
  async ($, on) => {
    const { opened } = fakeEngine(on, {
      config: {
        ...everySurface([
          ['file_changes', '|', 'current_dir'],
          ['repo_name', '|', 'current_dir'],
        ]),
      },
      cwd: '/work/app/src',
      repo: { root: '/work/app', status: '# branch.head main\n' },
    })

    for (const surface of SURFACES) {
      for (let draw = 0; draw < 2; draw++) {
        const ui = await mountStatusline($, surface)
        expect(await rowTexts(ui)).toEqual(['src 📁', 'app 📁 | src 📁'])
        const keys = (await ui.findAll({ type: 'Button' })).map(button => button.key)
        expect(keys).toEqual(['action-0-2', 'action-1-0', 'action-1-2'])
        await ui.press({ key: 'action-0-2' })
        await ui.press({ key: 'action-1-2' })
        await ui.unmount()
      }
    }
    expect(opened).toEqual(Array(SURFACES.length * 4).fill(['open', '/work/app/src']))
  },
)
