// context: a context window bar above the prompt. It shows how full the window
// is (green, then orange from 25%, red from 50%) with a Compact button.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { ContextFill } from '../types'

const context = atom({ plugin: 'context', key: 'fill' } as const, null)

type $ = EngineInterface

const CONTEXT_POLL_MS = 5000
const BAR_WIDTH = 16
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

  // The context bar on the left, then what others draw and Compact on the right.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const others = await next(e)
    if (e.props.hasSurvey) return others
    const fill = (await read($, context)) ?? (await liveFill($).catch(() => null))
    if (!fill) return others
    const { Box, Button, Text } = $.ui.resolve(e)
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

    return (
      <Box flexDirection="row" alignItems="center" gap={1}>
        <Box flexDirection="row" alignItems="center" flexShrink={0} gap={1}>
          <Text color="inactive">context</Text>
          {bar}
          <Text color={color} bold>
            {fill.percent}%
          </Text>
          <Text color="inactive">
            {shortTokens(fill.tokens)}/{shortTokens(fill.window)}
          </Text>
        </Box>
        <Box flexGrow={1} />
        <Box flexDirection="row" alignItems="center" flexShrink={0} gap={1}>
          {others}
          {!e.props.isWorking && <Button key="compact" label="Compact" onPress={() => compactNow($)} />}
        </Box>
      </Box>
    )
  })
}
