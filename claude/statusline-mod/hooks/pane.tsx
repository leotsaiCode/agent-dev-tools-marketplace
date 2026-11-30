// Mod statusline in a pane: terminal / desktop / VS Code can be chosen via userConfig.
// When a surface that chose the pane attaches, it opens automatically if the surface toggle is on;
// once the user closes it themselves, it no longer auto-opens for this session.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, On, PluginOptions } from 'claude-code'

import { drawStatusline, isSurfaceShown } from './core'
import { positionStrategy } from './positions'

// Pane id and title.
const PANE_ID = 'statusline'
const PANE_TITLE = 'Statusline'
// Hint shown when the Pane has no statusline to draw (position mismatch, toggle off, no rows, or all rows empty).
const EMPTY_HINT = 'Mod statusline has no content (check the surface toggle, position, and rows settings)'

// Whether the user has closed the Pane themselves in this session; stored in $.state (valid within the session, kept across reload).
const paneClosedByPerson = atom({ plugin: 'statusline-mod', key: 'paneClosedByPerson' } as const, false)

// Open the Pane when an attached surface has the pane enabled and the user has not closed it.
// Input: $, userConfig, the list of surfaces to check; returns: nothing (waits for $.ui.open to finish).
async function openPaneIfEnabled($: EngineInterface, options: PluginOptions, surfaces: readonly string[]) {
  if (
    !surfaces.some(
      surface => isSurfaceShown(options, surface) && positionStrategy(options, surface).component === 'Pane',
    )
  )
    return
  if (await read($, paneClosedByPerson)) return
  await $.ui.open({ id: PANE_ID, title: PANE_TITLE })
}

// Check the already-attached surfaces when the session starts. Called by the only session.start hook in register.tsx
// (a module cannot register session.start twice).
// Input: $, the options received by register; returns: nothing (waits for the Pane to open).
export async function openPaneOnStart($: EngineInterface, options: PluginOptions) {
  await openPaneIfEnabled($, options, await $.session.surfaces())
}

// Register the Pane-related hooks.
// Input: the on and options (surface toggles) received by register; returns: nothing.
export function trackPane(on: On, options: PluginOptions) {
  // Also check surfaces that attach later.
  // Input: $, e (the attached surface), next; returns: the result of next(e).
  on('session.attach', async ($, e, next) => {
    const attached = await next(e)
    await openPaneIfEnabled($, options, [e.surface])
    return attached
  })

  // The Pane is a single instance shared by the whole session; each surface's settings decide whether to draw the statusline here.
  // When no pane is chosen or there is no content, draw one dim line of hint.
  // Not passed to next(e): this Pane is opened by the mod itself, the engine has no view for it, and the engine closes a Pane that draws nothing.
  // Input: $, e (which surface, the Pane size, etc.); returns: the tree to draw.
  on('ui.render', { component: 'Pane', requestId: PANE_ID }, async ($, e) => {
    const tree = await drawStatusline($, e, options)
    if (tree !== null) return tree
    const { Text } = $.ui.resolve(e)
    return <Text dimColor>{EMPTY_HINT}</Text>
  })

  // The user closes the Pane themselves (origin person): record it so it no longer auto-opens.
  // Input: $, e (which Pane was closed and by whom), next; returns: the result of next(e) (closes as usual).
  on('ui.close', async ($, e, next) => {
    if (e.id === PANE_ID && e.origin.kind === 'person') {
      // Updater: input none (ignores the old value); returns true (records that it was closed).
      await update($, paneClosedByPerson, () => true)
    }
    return next(e)
  })
}
