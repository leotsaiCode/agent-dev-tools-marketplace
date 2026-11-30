// git 這組元素（current_dir、repo_name、remote_repo_name、branch、file_changes）的測試。
// git 指令一律由 helper 的假 engine 依 options.repo 回答，不碰真的 repo。
// current_dir、repo_name、remote_repo_name 有內建預設動作（#30），文字後面帶按鈕字元 📁 或 ↗。
import { expect, mock, test } from 'claude-code/testing'

import { ALL_ON, everySurface, COLORS, fakeEngine, mountBand, mountStatusline, rowTexts, SURFACES, textColors } from './helper'

// 分支 main，staged 2、modified 1（其中一個檔案兩者都有）、untracked 3。
const DIRTY_STATUS = [
  '# branch.oid 1234567',
  '# branch.head main',
  '1 M. N... 100644 100644 100644 aaa bbb staged.txt',
  '1 MM N... 100644 100644 100644 aaa bbb both.txt',
  '? new1.txt',
  '? new2.txt',
  '? dir/new3.txt',
  '',
].join('\n')

const ALL_GIT = ['current_dir', 'repo_name', 'remote_repo_name', 'branch', 'file_changes']

test('給定在 repo 裡，當畫五個 git 元素，則以經典狀態列的格式與顏色畫出', async ($, on) => {
  fakeEngine(on, {
    config: { surfaces: ALL_ON, ...everySurface(ALL_GIT.map(name => [name])) },
    cwd: '/work/my-dotfiles/claude',
    repo: {
      root: '/work/my-dotfiles',
      remote: 'git@github.com:leotsaiCode/my-dotfiles.git',
      status: DIRTY_STATUS,
    },
  })

  for (const surface of SURFACES) {
    const ui = await mountStatusline($, surface)
    expect(await rowTexts(ui)).toEqual([
      'claude 📁',
      'my-dotfiles 📁',
      'my-dotfiles ↗',
      'main',
      '●2 ~1 ?3',
    ])
    // 字面文字（●、staged、段落之間的空白…）用 label 色，數量用各自的顏色；按鈕不是 Text，不在這裡。
    expect(await textColors(ui)).toEqual([
      ['claude', '#8c9099'],
      ['my-dotfiles', '#8c9099'],
      ['my-dotfiles', '#8c9099'],
      ['main', '#00bcd4'],
      ['●', COLORS.label],
      ['2', '#00a000'],
      [' ', COLORS.label],
      ['~', COLORS.label],
      ['1', '#c4a000'],
      [' ', COLORS.label],
      ['?', COLORS.label],
      ['3', '#5fe611'],
    ])
    await ui.unmount()
  }
})

test('給定部分檔案狀態數量為 0，當畫 file_changes，則不畫數量為 0 的部分、statusColors 可分別覆寫', async ($, on) => {
  fakeEngine(on, {
    config: {
      surfaces: ALL_ON,
      ...everySurface([['branch', '|', 'file_changes']]),
      elements: { file_changes: { statusColors: { staged: '#111111', untracked: '#333333' } } },
    },
    repo: {
      root: '/work/app',
      status: '# branch.head dev\n1 .M N... 100644 100644 100644 aaa bbb a.txt\n? b.txt\n',
    },
  })

  for (const surface of SURFACES) {
    const ui = await mountStatusline($, surface)
    expect(await rowTexts(ui)).toEqual(['dev | ~1 ?1'])
    expect(await textColors(ui)).toEqual([
      ['dev', '#00bcd4'],
      ['|', undefined],
      ['~', COLORS.label],
      ['1', '#c4a000'],
      [' ', COLORS.label],
      ['?', COLORS.label],
      ['1', '#333333'],
    ])
    await ui.unmount()
  }
})

test('給定沒有變更且是 detached HEAD，當畫狀態列，則 file_changes 隱藏、排尾分隔符號收掉，分支顯示 HEAD', async ($, on) => {
  fakeEngine(on, {
    config: { surfaces: ALL_ON, ...everySurface([['branch', '|', 'file_changes']]) },
    repo: { root: '/work/app', status: '# branch.oid 1234567\n# branch.head (detached)\n' },
  })

  const ui = await mountBand($, 'desktop')
  expect(await rowTexts(ui)).toEqual(['HEAD'])
  await ui.unmount()
})

test('給定 HTTPS remote，當畫 remote_repo_name 與 repo_name，則去掉 .git 後取 owner/repo、repo_name 是 toplevel 目錄名稱', async ($, on) => {
  fakeEngine(on, {
    config: {
      surfaces: ALL_ON,
      ...everySurface([['repo_name', '|', 'remote_repo_name']]),
      elements: { remote_repo_name: { format: '{remote}' } },
    },
    repo: {
      root: '/work/local-name',
      remote: 'https://gitlab.com/team/project.git',
      status: '# branch.head main\n',
    },
  })

  const ui = await mountBand($, 'desktop')
  expect(await rowTexts(ui)).toEqual(['local-name 📁 | team/project ↗'])
  await ui.unmount()
})

test('給定模板拆開用 {owner}、{remote_repo}，當畫 remote_repo_name，則各自顯示，模板只寫 {remote_repo} 時不顯示 owner', async ($, on) => {
  // 每個元素只能有一份設定，所以兩種模板逐一換上重畫。
  const withFormat = (format: string) => ({
    surfaces: ALL_ON,
    ...everySurface([['remote_repo_name']]),
    elements: { remote_repo_name: { format } },
  })
  const options = {
    config: withFormat('{owner}/{remote_repo}'),
    repo: {
      root: '/work/my-dotfiles',
      remote: 'git@github.com:leotsaiCode/my-dotfiles.git',
      status: '# branch.head main\n',
    },
  }
  fakeEngine(on, options)

  const owner = await mountBand($, 'desktop')
  expect(await rowTexts(owner)).toEqual(['leotsaiCode/my-dotfiles ↗'])
  await owner.unmount()

  options.config = withFormat('{remote_repo}')
  const repoOnly = await mountBand($, 'desktop')
  expect(await rowTexts(repoOnly)).toEqual(['my-dotfiles ↗'])
  await repoOnly.unmount()
})

test('給定 repo 沒有 origin，當畫 remote_repo_name，則隱藏', async ($, on) => {
  fakeEngine(on, {
    config: { surfaces: ALL_ON, ...everySurface([['repo_name', '|', 'remote_repo_name']]) },
    repo: { root: '/work/local-name', status: '# branch.head main\n' },
  })

  const ui = await mountBand($, 'desktop')
  expect(await rowTexts(ui)).toEqual(['local-name 📁'])
  await ui.unmount()
})

test('給定切換分支或改檔案，當重繪，則 5 秒內反映到畫面、5 秒前仍用快取', async ($, on) => {
  const clock = mock.clock(on)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  const repo = { root: '/work/app', status: '# branch.head main\n' }
  fakeEngine(on, {
    ownsClock: true,
    config: { surfaces: ALL_ON, ...everySurface([['branch', '|', 'file_changes']]) },
    repo,
  })
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })

  const ui = await mountBand($, 'desktop')
  expect(await rowTexts(ui)).toEqual(['main'])

  repo.status = '# branch.head feature\n? new.txt\n'
  await clock.advance(4999)
  expect(await rowTexts(ui)).toEqual(['main'])
  await clock.advance(1)
  expect(await rowTexts(ui)).toEqual(['feature | ?1'])
  await ui.unmount()
})

test('給定 repo 已改變，當一輪對話結束（turn.complete），則立即重取 git、不必等 5 秒', async ($, on) => {
  mock.clock(on)
  on('turn.complete', (_, e) => ({ text: e.answer }))
  const repo = { root: '/work/app', status: '# branch.head main\n' }
  fakeEngine(on, { ownsClock: true, config: { surfaces: ALL_ON, ...everySurface([['branch']]) }, repo })

  const ui = await mountBand($, 'desktop')
  expect(await rowTexts(ui)).toEqual(['main'])

  repo.status = '# branch.head feature\n'
  await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: 'turn-1', reason: 'answer' })
  expect(await rowTexts(ui)).toEqual(['feature'])
  await ui.unmount()
})

test('給定沒有 session.start（例如 mod 在 session 進行中才載入），當第一次重繪，則開始每 5 秒輪詢', async ($, on) => {
  const clock = mock.clock(on)
  const repo = { root: '/work/app', status: '# branch.head main\n' }
  fakeEngine(on, { ownsClock: true, config: { surfaces: ALL_ON, ...everySurface([['branch']]) }, repo })

  const ui = await mountBand($, 'desktop')
  expect(await rowTexts(ui)).toEqual(['main'])

  repo.status = '# branch.head feature\n'
  await clock.advance(5000)
  expect(await rowTexts(ui)).toEqual(['feature'])
  await ui.unmount()
})

test('給定不在 repo，當畫狀態列，則 git 元素隱藏、分隔符號收合，current_dir 照常顯示', async ($, on) => {
  fakeEngine(on, {
    config: {
      surfaces: ALL_ON,
      ...everySurface([
        ['current_dir', '|', 'repo_name', '|', 'remote_repo_name', '|', 'branch', '|', 'file_changes'],
        ['repo_name', '|', 'branch'],
      ]),
    },
    cwd: '/tmp/scratch',
  })

  for (const surface of SURFACES) {
    const ui = await mountStatusline($, surface)
    expect(await rowTexts(ui)).toEqual(['scratch 📁'])
    await ui.unmount()
  }
})

test('給定有新增（A）與刪除（D）的檔案，當畫 file_changes，則另外計數，statusColors 可用 added／deleted 覆寫', async ($, on) => {
  fakeEngine(on, {
    config: {
      surfaces: ALL_ON,
      ...everySurface([['file_changes']]),
      elements: { file_changes: { statusColors: { deleted: '#222222' } } },
    },
    repo: {
      root: '/work/app',
      // a.txt 新增並 staged、b.txt staged 刪除、c.txt 在工作目錄刪除、d.txt 只是修改。
      status: [
        '# branch.head dev',
        '1 A. N... 000000 100644 100644 000 aaa a.txt',
        '1 D. N... 100644 000000 000000 bbb 000 b.txt',
        '1 .D N... 100644 100644 000000 ccc ccc c.txt',
        '1 .M N... 100644 100644 100644 ddd ddd d.txt',
        '',
      ].join('\n'),
    },
  })

  for (const surface of SURFACES) {
    const ui = await mountStatusline($, surface)
    expect(await rowTexts(ui)).toEqual(['●2 ~2 +1 -2'])
    const colors = await textColors(ui)
    expect(colors).toContainEqual(['+', COLORS.label])
    expect(colors.slice(-4)).toEqual([
      ['1', COLORS.staged],
      [' ', COLORS.label],
      ['-', COLORS.label],
      ['2', '#222222'],
    ])
    await ui.unmount()
  }
})

test('給定改了 staged、crit 與 file_changes 的 color，當畫 file_changes，則 added／deleted 不跟著變、計數不吃元素 color、只有標籤換色', async ($, on) => {
  fakeEngine(on, {
    config: {
      surfaces: ALL_ON,
      ...everySurface([['file_changes']]),
      colors: { crit: '#222222' },
      elements: { file_changes: { color: '#0000ff', statusColors: { staged: '#111111' } } },
    },
    repo: {
      root: '/work/app',
      status: ['# branch.head dev', '1 A. N... 000000 100644 100644 000 aaa a.txt', '1 .D N... 100644 100644 000000 ccc ccc c.txt', ''].join('\n'),
    },
  })

  const ui = await mountStatusline($, 'desktop')
  expect(await rowTexts(ui)).toEqual(['●1 ~1 +1 -1'])
  expect(await textColors(ui)).toEqual([
    ['●', '#0000ff'],
    ['1', '#111111'],
    [' ', '#0000ff'],
    ['~', '#0000ff'],
    ['1', COLORS.modified],
    [' ', '#0000ff'],
    ['+', '#0000ff'],
    ['1', COLORS.staged],
    [' ', '#0000ff'],
    ['-', '#0000ff'],
    ['1', COLORS.crit],
  ])
  await ui.unmount()
})

test('給定不在 repo，當畫 no_git，則顯示經典狀態列的 (no git)', async ($, on) => {
  fakeEngine(on, {
    config: { surfaces: ALL_ON, ...everySurface([['current_dir', 'branch', 'no_git']]) },
    cwd: '/tmp/scratch',
  })
  const ui = await mountStatusline($, 'desktop')
  expect(await rowTexts(ui)).toEqual(['scratch 📁 (no git)'])
  expect(await textColors(ui)).toContainEqual(['(no git)', COLORS.label])
  await ui.unmount()
})

test('給定在 repo 裡，當畫 no_git，則隱藏', async ($, on) => {
  fakeEngine(on, {
    config: { surfaces: ALL_ON, ...everySurface([['branch', 'no_git']]) },
    repo: { root: '/work/app', status: DIRTY_STATUS },
  })
  const ui = await mountStatusline($, 'desktop')
  expect(await rowTexts(ui)).toEqual(['main'])
  await ui.unmount()
})
