// Display position strategy: chooses the render area and how actions are drawn; rows and elements still go through core.tsx's shared render template.
import type { Elements, PluginOptions, RenderInput } from 'claude-code'

import type { Action } from './actions'

type ActionView = {
  elements: Elements[RenderInput['surface']]
  action: Action
  key: string
  cwd: string
  open: () => Promise<unknown>
}

// A strategy only takes UI components and callbacks and does not hold the engine; the side-effecting open is provided by the shared template.
type PositionStrategy = {
  component: 'AbovePrompt' | 'StatusLine' | 'Pane'
  renderAction: (view: ActionView) => JSX.Element
}

function renderButton({ elements: { Button }, action, key, open }: ActionView) {
  return <Button key={key} plain label={action.button} onPress={open} />
}

function renderLink({ elements: { Link }, action, key, cwd }: ActionView) {
  const path = action.target.startsWith('/') ? action.target : `${cwd}/${action.target}`
  // Encode segment by segment to keep path separators, so #, ?, % are not treated as URL syntax; the URL then normalizes relative paths.
  const href =
    action.kind === 'url' ? action.target : new URL(`file://${path.split('/').map(encodeURIComponent).join('/')}`).href
  return <Link key={key} href={href} label={action.button} />
}

const ABOVE: PositionStrategy = { component: 'AbovePrompt', renderAction: renderButton }
const BELOW: PositionStrategy = { component: 'StatusLine', renderAction: renderLink }
const PANE: PositionStrategy = { component: 'Pane', renderAction: renderButton }

// Each surface picks only one position; an unset or unsupported option keeps the existing position.
export function positionStrategy(options: PluginOptions, surface: string): PositionStrategy {
  if (surface === 'vscode') return options.position_on_vscode === 'above_prompt' ? ABOVE : PANE
  if (surface === 'terminal') {
    if (options.position_on_terminal === 'below_prompt') return BELOW
    if (options.position_on_terminal === 'pane') return PANE
  }
  if (surface === 'desktop' && options.position_on_desktop === 'pane') return PANE
  return ABOVE
}
