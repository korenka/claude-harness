// Tests for context: the fill colors, short token counts, and the bar above
// the prompt with its Compact button.
import type { SessionContextBreakdown, SessionContextUsage } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { barParts, fillColor, shortTokens } from '../hooks/register'

const BAND_PROPS = { hasSurvey: false, isWorking: false, maxRows: 10, bodyColumns: 120, scroll: { offset: 0, bodyRows: 10 }, view: {} }

test('context fill turns orange from 25% and red from 50%', async () => {
  expect(fillColor(9)).toBe('#4EBA65')
  expect(fillColor(25)).toBe('#F28C28')
  expect(fillColor(49)).toBe('#F28C28')
  expect(fillColor(50)).toBe('#E5484D')
})

test('token counts and bar parts read short', async () => {
  expect(shortTokens(850)).toBe('850')
  expect(shortTokens(90_400)).toBe('90k')
  expect(shortTokens(1_000_000)).toBe('1M')
  expect(barParts(50, 10)).toEqual(['█████', '░░░░░'])
  expect(barParts(140, 4)).toEqual(['████', ''])
})

test('the context bar shows the fill and Compact compacts', async ($, on) => {
  let compacts = 0
  on('ui.render', { component: 'AbovePrompt' }, async () => ({ type: 'Box', props: {}, children: [] }))
  let usage: SessionContextUsage = { tokens: 300_000, window: 1_000_000, percent: 30 }
  on('session.usage', async () => ({ value: { startedAt: 0, rateLimits: [], context: usage } }))
  on('ui.toast', async () => ({ value: undefined }))
  const summary = [{ role: 'user' as const, text: 'summary', toolUses: [] }]
  on('session.compact', async () => {
    compacts += 1
    return { messages: summary }
  })
  // A compaction refreshes the fill from the usage the session reports.
  await $.session.compact({ trigger: 'manual', messages: summary })

  const band = await $.ui.mount({ plugin: 'context', surface: 'terminal', component: 'AbovePrompt', props: BAND_PROPS })
  expect((await band.find({ type: 'Text', text: '30%' }))?.props.color).toBe('#F28C28')
  expect(await band.find({ text: '300k/1M' })).toBeTruthy()
  // A smaller model's window comes from the breakdown, not the status line's 1M.
  // Only the two fields the mod reads; the rest of the breakdown does not matter here.
  const breakdown = { totalTokens: 10_000, rawMaxTokens: 200_000 } as SessionContextBreakdown
  usage = { tokens: 10_000, window: 1_000_000, percent: 1, breakdown }
  await band.press({ key: 'compact' })
  expect(compacts).toBe(2)
  expect((await band.find({ type: 'Text', text: '5%' }))?.props.color).toBe('#4EBA65')
  expect(await band.find({ text: '10k/200k' })).toBeTruthy()
  await band.unmount()
})

test('Compact runs /compact where the session cannot compact directly', async ($, on) => {
  const ran: string[] = []
  const toasts: string[] = []
  on('ui.render', { component: 'AbovePrompt' }, async () => ({ type: 'Box', props: {}, children: [] }))
  on('session.usage', async () => ({
    value: { startedAt: 0, rateLimits: [], context: { tokens: 300_000, window: 1_000_000, percent: 30 } },
  }))
  on('ui.toast', async (_$, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  // No session.compact hook: the kit's bottom rejects it, as an SDK host does.
  on('command.run', async (_$, e) => {
    ran.push(e.command)
    return { text: '' }
  })

  const band = await $.ui.mount({ plugin: 'context', surface: 'desktop', component: 'AbovePrompt', props: BAND_PROPS })
  await band.press({ key: 'compact' })
  expect(ran).toEqual(['compact'])
  expect(toasts).toEqual([])
  await band.unmount()
})
