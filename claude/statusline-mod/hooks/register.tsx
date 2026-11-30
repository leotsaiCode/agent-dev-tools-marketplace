// Entry point of the Mod statusline: registers the engine hooks.
// Draws the statusline according to userConfig's surface toggles and display positions; the pane lifecycle is in pane.tsx.
// Each element group's hooks are gathered in elements/index.ts, so adding an element does not require changing this file.
import type { Register } from 'claude-code'

import { drawStatusline } from './core'
import { startElements, trackElements } from './elements'
import { openPaneOnStart, trackPane } from './pane'

// Called when the engine loads the mod (also again on hot reload or after the user changes the surface toggles in /config):
// Input: on (used to register hooks), options (userConfig's surface toggles and display positions); returns: nothing.
export const register: Register = (on, options) => {
  trackElements(on)
  trackPane(on, options)

  // Session start (runs again after hot reload): start background work, and open the Pane according to the connected surface config.
  // All gathered in this one hook, because the same module cannot register session.start twice.
  // Input: $, e (session start data), next; returns: the result of next(e) (the engine's result of starting the session).
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    startElements($)
    await openPaneOnStart($, options)
    return started
  })

  // Draw the surface that picks the above position; defer to next(e) when a questionnaire occupies it, the toggle is off, the position does not match, or there is no content.
  // Input: $, e (which surface, the band size, etc.), next; returns: the tree to draw, or the result of next(e).
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    return (await drawStatusline($, e, options)) ?? next(e)
  })

  // Below the terminal input box; the shared template applies the link strategy, and when this position is not chosen the engine's classic statusline is kept.
  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    return (await drawStatusline($, e, options)) ?? next(e)
  })
}
