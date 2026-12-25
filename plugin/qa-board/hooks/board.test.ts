import { test, expect } from 'claude-code/testing'
import type { On } from 'claude-code'

const TOOL = 'mcp__qa-board__update'
const PANE = {
  plugin: 'qa-board',
  component: 'Pane',
  requestId: 'qa-board',
  props: { title: 'QA board', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
} as const

const bottom = (on: On) => {
  on('ui.panes', () => ({ value: [] }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', () => ({ value: undefined }))
}

test('update tool stores findings and the pane draws them by severity', async ($, on) => {
  bottom(on)
  const first = await $.tool.call({
    tool: TOOL,
    reset: true,
    phase: 'round 1 · testing',
    findings: [
      { id: 'QA-001', title: 'Donate spinner never ends', severity: 'Blocker', status: 'open', fix_with: 'fable' },
      { id: 'QA-002', title: 'Label unclear', severity: 'Minor', status: 'open', fix_with: 'sonnet' },
    ],
  })
  expect(first.result).toBe('board: 2 findings; B1 M1; phase: round 1 · testing')

  await $.tool.call({ tool: TOOL, set: [{ id: 'QA-001', status: 'fixing', agent: 'fable' }] })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ui.find({ type: 'Text', text: /Blocker 0\/1/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /◐ QA-001 Donate spinner never ends ← fable/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Minor 0\/1/ })).toBeDefined()
    await ui.unmount()
  }
})

test('replacing a finding by id keeps one row', async ($, on) => {
  bottom(on)
  await $.tool.call({ tool: TOOL, reset: true, findings: [{ id: 'QA-003', title: 'a', severity: 'Major', status: 'open' }] })
  const second = await $.tool.call({ tool: TOOL, findings: [{ id: 'QA-003', title: 'b', severity: 'Major', status: 'verified' }] })
  expect(second.result).toBe('board: 1 findings; M1; phase: none')
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /Major 1\/1/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /✓ QA-003 b/ })).toBeDefined()
  await ui.unmount()
})

test('a qa-tester run opens the board and fills it from the dispatch block', async ($, on) => {
  bottom(on)
  on('agent.spawn', () => ({ model: 'sonnet', agentId: 'agent-1' }))
  on('turn.complete', (_$, e) => ({ text: e.answer }))
  await $.agent.spawn({ prompt: 'mode: explore', subagentType: 'qa-tester', description: 'qa', parentModel: 'sonnet', tool_use_id: 't1', provider: { plugin: 'engine', tier: 'core' }, background: true, fork: false })
  const answer = [
    'Report written.',
    '```json',
    JSON.stringify({ findings: [{ id: 'QA-010', title: 'Hero CTA unreadable on mobile', severity: 'Major', fix_with: 'opus', status: 'new' }] }),
    '```',
  ].join('\n')
  await $.turn.complete({ answer, durationMs: 1, isAborted: false, turnId: 'turn-1', agentId: 'agent-1', reason: 'answer' })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /qa-tester · done · M1/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /○ QA-010 Hero CTA unreadable on mobile/ })).toBeDefined()
  await ui.unmount()
})

test('launching /qa opens the board', async ($, on) => {
  let opens = 0
  on('ui.panes', () => ({ value: [] }))
  on('ui.open', () => { opens += 1; return { value: { isPlaced: true } } })
  on('ui.status', () => ({ value: undefined }))
  on('skill.prompt', (_$, e) => ({ text: e.text }))
  await $.skill.prompt({ skill: 'qa', text: '# /qa' })
  expect(opens).toBe(1)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /round 1 · starting/ })).toBeDefined()
  await ui.unmount()
})
