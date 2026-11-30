// Verify display positions and each position's actions from the engine boundary, not the strategy's internal structure.
import { expect, test } from 'claude-code/testing'

import { ALL_ON, everySurface, fakeEngine, fakePaneEngine, mountBand, mountBelow, mountPane, rowTexts } from './helper'

test(
  '給定 terminal 選下方，當重繪，則只在下方畫完整設定的排與連結',
  {
    options: { ...ALL_ON, position_on_terminal: 'below_prompt' },
  },
  async ($, on) => {
    // Arrange
    fakeEngine(on, {
      config: everySurface([['model'], ['current_dir'], ['model'], ['model'], ['model'], ['model']]),
      cwd: '/work/中文 #?%/app',
    })

    // Act: the number of visible rows is clipped by the engine; the plugin does not rewrite the layout.
    const below = await mountBelow($, 2)

    // Assert
    expect(await rowTexts(below)).toEqual(['Opus 4.5', 'app 📁', 'Opus 4.5', 'Opus 4.5', 'Opus 4.5', 'Opus 4.5'])
    expect(await below.findAll({ type: 'Button' })).toEqual([])
    const links = await below.findAll({ type: 'Link' })
    expect(links.map(link => link.props.href)).toEqual(['file:///work/%E4%B8%AD%E6%96%87%20%23%3F%25/app'])
    await below.unmount()

    const above = await mountBand($, 'terminal')
    expect(await rowTexts(above)).toEqual([])
    await above.unmount()
  },
)

test(
  '給定下方動作含網址與相對目錄，當畫狀態列，則保留網址並以 session 目錄解析 file 連結',
  {
    options: { ...ALL_ON, position_on_terminal: 'below_prompt' },
  },
  async ($, on) => {
    // Arrange
    const { opened } = fakeEngine(on, {
      config: {
        rows: { terminal: [['model', 'current_dir']] },
        elements: {
          model: { action: true, url: 'https://example.com/a?q=1#section' },
          current_dir: { folder: '../docs/a #?%' },
        },
      },
      cwd: '/work/project',
    })

    // Act
    const ui = await mountBelow($)

    // Assert
    expect(await rowTexts(ui)).toEqual(['Opus 4.5 ↗ project 📁'])
    expect((await ui.findAll({ type: 'Link' })).map(link => link.props.href)).toEqual([
      'https://example.com/a?q=1#section',
      'file:///work/docs/a%20%23%3F%25',
    ])
    expect(opened).toEqual([])
    await ui.unmount()
  },
)

test('給定 terminal 未選下方，當下方重繪，則保留 engine 的經典狀態列', { options: ALL_ON }, async ($, on) => {
  // Arrange
  fakeEngine(on, { config: everySurface([['model']]) })

  // Act
  const ui = await mountBelow($)

  // Assert
  expect(await rowTexts(ui)).toEqual([])
  expect((await ui.find({ type: 'Text' }))?.text).toBe('engine')
  await ui.unmount()
})

test(
  '給定 terminal 選下方但介面關閉，當重繪，則不接管 engine 的狀態列',
  {
    options: { ...ALL_ON, show_on_terminal: false, position_on_terminal: 'below_prompt' },
  },
  async ($, on) => {
    // Arrange
    fakeEngine(on, { config: everySurface([['model']]) })

    // Act
    const ui = await mountBelow($)

    // Assert
    expect(await rowTexts(ui)).toEqual([])
    expect((await ui.find({ type: 'Text' }))?.text).toBe('engine')
    await ui.unmount()
  },
)

for (const surface of ['terminal', 'desktop', 'vscode'] as const) {
  const options = { ...ALL_ON, [`position_on_${surface}`]: 'pane' }

  test(`給定 ${surface} 選面板，當畫各區域，則只在面板畫該介面的排並保留動作按鈕`, { options }, async ($, on) => {
    // Arrange
    const { opened } = fakeEngine(on, {
      config: {
        rows: { terminal: [['current_dir']], desktop: [['current_dir', 'model']], vscode: [['current_dir', 'model']] },
      },
    })

    // Act
    const pane = await mountPane($, surface)

    // Assert
    expect(await rowTexts(pane)).toEqual(surface === 'terminal' ? ['project 📁'] : ['project 📁 Opus 4.5'])
    expect(await pane.findAll({ type: 'Link' })).toEqual([])
    await pane.press({ key: 'action-0-0' })
    expect(opened).toEqual([['open', '/work/project']])
    await pane.unmount()

    const above = await mountBand($, surface)
    expect(await rowTexts(above)).toEqual([])
    await above.unmount()
    if (surface === 'terminal') {
      const below = await mountBelow($)
      expect(await rowTexts(below)).toEqual([])
      await below.unmount()
    }
  })

  test(`給定 ${surface} 選面板且已接上，當 session 開始，則自動打開面板`, { options }, async ($, on) => {
    // Arrange
    fakeEngine(on)
    const { opened } = fakePaneEngine(on, [surface])

    // Act
    await $.session.start({ cwd: '/', surface, isInteractive: true })

    // Assert
    expect(opened).toEqual([{ id: 'statusline', title: 'Statusline' }])
  })

  test(`給定 ${surface} 選面板且之後才接上，當 attach，則自動打開面板`, { options }, async ($, on) => {
    // Arrange
    fakeEngine(on)
    const { opened } = fakePaneEngine(on, [])

    // Act
    await $.session.attach({ surface, clientId: `${surface}:default` })

    // Assert
    expect(opened).toEqual([{ id: 'statusline', title: 'Statusline' }])
  })

  test(
    `給定 ${surface} 選面板但開關關閉，當 session 開始或 attach，則不打開面板`,
    {
      options: { ...options, [`show_on_${surface}`]: false },
    },
    async ($, on) => {
      // Arrange
      fakeEngine(on)
      const { opened } = fakePaneEngine(on, [surface])

      // Act
      await $.session.start({ cwd: '/', surface, isInteractive: true })
      await $.session.attach({ surface, clientId: `${surface}:default` })

      // Assert
      expect(opened).toEqual([])
    },
  )

  test(`給定 ${surface} 選面板且使用者關閉過，當 session 開始或 attach，則不再自動打開`, { options }, async ($, on) => {
    // Arrange
    fakeEngine(on)
    const { opened } = fakePaneEngine(on, [surface])
    on('state.get', (_, e, next) => (e.key === 'paneClosedByPerson' ? { value: { value: true, version: 1 } } : next(e)))

    // Act
    await $.session.start({ cwd: '/', surface, isInteractive: true })
    await $.session.attach({ surface, clientId: `${surface}:default` })

    // Assert
    expect(opened).toEqual([])
  })
}

test(
  '給定 VS Code 選上方，當開始 session、attach 與重繪，則只在上方畫排並保留按鈕、不自動開面板',
  {
    options: { ...ALL_ON, position_on_vscode: 'above_prompt' },
  },
  async ($, on) => {
    // Arrange
    const { opened: actions } = fakeEngine(on, { config: { rows: { vscode: [['current_dir', 'model']] } } })
    const { opened: panes } = fakePaneEngine(on, ['vscode'])

    // Act
    await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
    await $.session.attach({ surface: 'vscode', clientId: 'vscode:default' })
    const above = await mountBand($, 'vscode')

    // Assert
    expect(await rowTexts(above)).toEqual(['project 📁 Opus 4.5'])
    await above.press({ key: 'action-0-0' })
    expect(actions).toEqual([['open', '/work/project']])
    expect(panes).toEqual([])
    await above.unmount()

    const pane = await mountPane($, 'vscode')
    expect(await rowTexts(pane)).toEqual([])
    await pane.unmount()
  },
)

test(
  '給定 VS Code 選上方但介面關閉，當重繪，則不畫狀態列',
  {
    options: { ...ALL_ON, show_on_vscode: false, position_on_vscode: 'above_prompt' },
  },
  async ($, on) => {
    // Arrange
    fakeEngine(on, { config: { rows: { vscode: [['model']] } } })

    // Act
    const ui = await mountBand($, 'vscode')

    // Assert
    expect(await rowTexts(ui)).toEqual([])
    expect((await ui.find({ type: 'Text' }))?.text).toBe('engine')
    await ui.unmount()
  },
)

test(
  '給定 terminal 選下方而 desktop 選面板，當多介面同時顯示，則各自使用自己的位置與排',
  {
    options: { ...ALL_ON, position_on_terminal: 'below_prompt', position_on_desktop: 'pane' },
  },
  async ($, on) => {
    // Arrange
    fakeEngine(on, { config: { rows: { terminal: [['model']], desktop: [['no_git']], vscode: [['current_dir']] } } })

    // Act / Assert
    const terminal = await mountBelow($)
    expect(await rowTexts(terminal)).toEqual(['Opus 4.5'])
    await terminal.unmount()
    const desktop = await mountPane($, 'desktop')
    expect(await rowTexts(desktop)).toEqual(['(no git)'])
    await desktop.unmount()
    const vscode = await mountPane($, 'vscode')
    expect(await rowTexts(vscode)).toEqual(['project 📁'])
    await vscode.unmount()
    const terminalPane = await mountPane($, 'terminal')
    expect(await rowTexts(terminalPane)).toEqual([])
    await terminalPane.unmount()
  },
)
