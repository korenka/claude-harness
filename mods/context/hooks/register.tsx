// context: a context window bar above the prompt. It shows how full the window
// is (green, then orange from 25%, red from 50%) with a Compact button. It also
// draws the other mods' band buttons in its row, so the band is one line.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { ContextFill } from '../types'

const context = atom({ plugin: 'context', key: 'fill' } as const, null)

type $ = EngineInterface

const CONTEXT_POLL_MS = 5000
const BAR_WIDTH = 10
const WARN_PERCENT = 25
const CRITICAL_PERCENT = 50
const FILL_COLORS = { ok: '#4EBA65', warn: '#F28C28', critical: '#E5484D' } as const

/** The bar's color for a fill: orange from 25%, red from 50%. */
export function fillColor(percent: number): string {
  if (percent >= CRITICAL_PERCENT) return FILL_COLORS.critical
  if (percent >= WARN_PERCENT) return FILL_COLORS.warn

  return FILL_COLORS.ok
}

/** A short token count: `850`, `90k`, `1M`, `1.2M`. */
export function shortTokens(n: number): string {
  if (n >= 1_000_000) return `${Number((n / 1_000_000).toFixed(1))}M`
  if (n >= 1000) return `${Math.round(n / 1000)}k`

  return String(n)
}

/** The filled and empty parts of a bar `width` cells wide. */
export function barParts(percent: number, width: number): [string, string] {
  const filled = Math.min(width, Math.max(0, Math.round((percent / 100) * width)))

  return ['█'.repeat(filled), '░'.repeat(width - filled)]
}

/** Measured against the current model's window, or its smaller compaction window, as /context does. */
async function liveFill($: $): Promise<ContextFill | null> {
  const { context: live } = await $.session.usage({ breakdown: 'summary' })
  const window = live.breakdown?.rawMaxTokens ?? live.window
  if (window <= 0) return null
  const tokens = live.breakdown?.totalTokens ?? live.tokens ?? 0

  return { tokens, window, percent: Math.min(100, Math.round((tokens / window) * 100)) }
}

async function refreshContext($: $) {
  const fill = await liveFill($)
  const prev = await read($, context)
  const isSame = prev?.tokens === fill?.tokens && prev?.window === fill?.window
  if (!isSame) await update($, context, () => fill)
}

/**
 * The other mods' band buttons, drawn in this row so the band is one line.
 * Each press runs that mod's slash command. Their own rows are hidden.
 */
type ToolbarButton = { label: string; command: string; args?: string }

// Other mods' state, read (never written) for the labels they show.
const agentRuns = atom({ plugin: 'agent-dock', key: 'runs' } as const, {})
const rephraseBusy = atom({ plugin: 'rephrase', key: 'busy' } as const, false)
const rephraseOriginal = atom({ plugin: 'rephrase', key: 'original' } as const, '')

/** The toolbar's buttons, in the order the mods drew them. */
async function toolbarButtons($: $, isWorking: boolean): Promise<ToolbarButton[]> {
  const running = Object.values(await read($, agentRuns)).filter(r => r.status === 'running').length
  const isRephrasing = await read($, rephraseBusy)
  const canUndo = (await read($, rephraseOriginal)) !== ''
  const buttons: (ToolbarButton | false)[] = [
    !isWorking && { label: 'TLDR', command: 'tldr' },
    !isWorking && { label: 'Diagram', command: 'diagram' },
    { label: running > 0 ? `Agents · ${running}` : 'Agents', command: 'agents-panel' },
    { label: isRephrasing ? 'Rephrasing…' : 'Rephrase', command: 'rephrase' },
    canUndo && !isRephrasing && { label: 'Undo', command: 'rephrase', args: 'undo' },
    { label: 'Blind Spots', command: 'blind-spots' },
  ]

  return buttons.filter((b): b is ToolbarButton => b !== false)
}
const TOOLBAR_PLUGINS = new Set(['tldr', 'diagram', 'agent-dock', 'rephrase', 'blind-spots'])

async function runCommand($: $, command: string, args?: string) {
  try {
    await $.command.run({ command, args })
  } catch (error) {
    $.ui.toast(`Could not run /${command}: ${messageOf(error)}`)
  }
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

async function compactNow($: $) {
  try {
    const done = await $.session.compact({})
    if ('skip' in done) $.ui.toast(`Compact skipped: ${done.skip}`)
    // The calling plugin's own session.compact hook is skipped, so refresh here.
    else await refreshContext($)
  } catch (error) {
    // An SDK host (the desktop Code tab) compacts only through the /compact command.
    try {
      await $.command.run({ command: 'compact' })
      await refreshContext($)
    } catch (fallback) {
      $.ui.toast(`Could not compact (${messageOf(error)}). Type /compact instead: ${messageOf(fallback)}`)
    }
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    // Catches a /model switch between turns.
    $.clock.every(CONTEXT_POLL_MS, () => refreshContext($).catch(() => undefined))
    await refreshContext($).catch(() => undefined)

    return next(e)
  })

  on('session.compact', async ($, e, next) => {
    const done = await next(e)
    await refreshContext($).catch(() => undefined)

    return done
  })

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    if (e.agentId === undefined) await refreshContext($).catch(() => undefined)

    return done
  })

  // The engine draws one band row per mod, stacked. To get one line, this row
  // carries the other mods' buttons and the list hook hides their own rows.
  on('ui.render', { component: 'AbovePromptList', plugin: '*' }, async ($, e, next) => {
    const hasToolbar = !e.props.hasSurvey && e.props.rows.some(r => r.plugin === 'context')
    if (!hasToolbar) return next(e)
    const rows = e.props.rows.filter(r => !TOOLBAR_PLUGINS.has(r.plugin))

    return next({ ...e, props: { ...e.props, rows } })
  })

  // The context bar and Compact on the left, then the toolbar buttons on the right.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const others = await next(e)
    if (e.props.hasSurvey) return others
    const { Box, Button, Text } = $.ui.resolve(e)
    // Only an engine that draws a row per mod names it. An older one draws
    // every mod's buttons in one tree, so the toolbar would repeat them.
    const isPerRow = 'plugin' in e && e.plugin === 'context'
    const toolbar = isPerRow
      ? (await toolbarButtons($, e.props.isWorking)).map(b => (
          <Button key={`toolbar-${b.command}-${b.args ?? ''}`} label={b.label} onPress={() => runCommand($, b.command, b.args)} />
        ))
      : []
    const fill = (await read($, context)) ?? (await liveFill($).catch(() => null))
    let gauge = null
    if (fill) {
      const color = fillColor(fill.percent)
      const [filled, empty] = barParts(fill.percent, BAR_WIDTH)
      // The desktop draws a solid track; the terminal draws block characters.
      const bar =
        e.surface === 'desktop' ? (
          <Box width={BAR_WIDTH} height={1} backgroundColor="#8080802E" flexDirection="row">
            <Box width={filled.length} height={1} backgroundColor={color} />
          </Box>
        ) : (
          <Text>
            <Text color={color}>{filled}</Text>
            <Text color="inactive">{empty}</Text>
          </Text>
        )
      gauge = (
        <Box flexDirection="row" alignItems="center" flexShrink={0} gap={1}>
          {bar}
          <Text color={color} bold>
            {fill.percent}%
          </Text>
          <Text color="inactive">
            {shortTokens(fill.tokens)}/{shortTokens(fill.window)}
          </Text>
          {!e.props.isWorking && <Button key="compact" label="Compact" onPress={() => compactNow($)} />}
        </Box>
      )
    }
    if (!gauge && toolbar.length === 0) return others

    return (
      <Box flexDirection="row" alignItems="center" gap={1}>
        {gauge}
        <Box flexDirection="row" alignItems="center" justifyContent="flex-end" flexGrow={1} flexShrink={1} flexWrap="wrap" gap={1}>
          {others}
          {toolbar}
        </Box>
      </Box>
    )
  })
}
