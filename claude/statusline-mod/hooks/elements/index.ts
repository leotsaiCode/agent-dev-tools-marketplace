// The collection point for all element groups: the element table (element name in the settings file -> implementation) and each group's hooks; register.tsx touches elements only through here.
//
// What to change to add a new element group:
// 1. Add a file under elements/ that exports loadXxxElements($) (fetch the data first, return a table of "name -> function returning placeholder values"; a placeholder value carries only a key of the configured colors),
//    and add its template to TEMPLATES in core.tsx;
//    to update data along with engine events, also export trackXxx(on) or a function for the shared hooks below to call.
// 2. This file: add a line to loadElements that spreads loadXxxElements; if there is a trackXxx, add a line to trackElements;
//    to do something on turn.step, turn.complete or session.start, add the call to the single hook / startElements below,
//    and do not register again in the new file (one module can register only one hook without a matcher per event, otherwise the whole module fails to load).
// 3. Declare the key's type in types/index.d.ts only when you need to store it in $.state.
// Tests go in a separate tests/xxx.test.ts, reusing tests/helper.tsx. register.tsx needs no change.
import type { EngineInterface, On } from 'claude-code'

import type { ElementTable } from '../core'
import { loadGitElements, refreshGitAndRedraw } from './git'
import { loadCacheElements, recordRequest, recordTurnEnd, startCacheTimer } from './cache'
import { loadModelElements, recordEffort } from './model'
import { loadUsageElements, recordTurnUsage, trackUsage } from './usage'

// Called on every redraw: input: $; returns: one table merging the elements of all groups.
export async function loadElements($: EngineInterface): Promise<ElementTable> {
  return {
    ...(await loadModelElements($)),
    ...(await loadUsageElements($)),
    ...(await loadGitElements($)),
    ...(await loadCacheElements($)),
  }
}

// Register each element group's hooks; called once by register.tsx.
// Input: the on received by register; returns: nothing.
export function trackElements(on: On) {
  trackUsage(on)
  // Fires before each model request from the main conversation (and sub-agents) (a streaming event, hence an async generator):
  // records the effort level and the start time of the cache countdown (neither counts sub-agents), then hands the request to the engine as usual.
  // Everything lives in this one hook, because one module cannot register turn.step twice.
  // Input: $, e (this request), next; returns: the engine's result passed back unchanged (the request is not modified).
  on('turn.step', async function* ($, e, next) {
    await recordEffort($, e)
    await recordRequest($, e)
    return yield* next(e)
  })
  // Fires when a conversation turn ends: records the previous turn's tokens, marks this turn as not running (for the cache countdown notification), and refetches git immediately (the user may have switched branches when this turn ended).
  // Everything lives in this one hook, because one module cannot register turn.complete twice.
  // Input: $, e (with this turn's usage and agentId), next; returns: the result of next(e).
  on('turn.complete', async ($, e, next) => {
    await recordTurnUsage($, e)
    recordTurnEnd(e)
    await refreshGitAndRedraw($)
    return next(e)
  })
}

// What each group does when the session starts (start the cache countdown's 10-second timer); called by the single session.start hook in register.tsx.
// Git polling is not started here: drawStatusline starts it on the first redraw whose rows need git (see setGitNeeded).
// Input: $; returns: nothing.
export function startElements($: EngineInterface) {
  startCacheTimer($)
}
