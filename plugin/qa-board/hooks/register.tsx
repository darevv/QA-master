import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'
import type { Finding, Severity, Status } from '../types'

const PANE = 'qa-board'
const TOOL = 'mcp__qa-board__update'
const findings = atom({ plugin: 'qa-board', key: 'findings' } as const, [] as Finding[])
const phase = atom({ plugin: 'qa-board', key: 'phase' } as const, '')

const SEVERITIES: readonly Severity[] = ['Blocker', 'Major', 'Minor', 'Polish']
const COLOR: Record<Severity, string> = { Blocker: 'error', Major: 'warning', Minor: 'suggestion', Polish: 'subtle' }
const GLYPH: Record<Status, string> = { open: '○', fixing: '◐', fixed: '●', verified: '✓', failed: '✗', skipped: '–' }

type UpdateInput = {
  phase?: string
  reset?: boolean
  findings?: Finding[]
  set?: { id: string; status: Status; agent?: string }[]
}

const counts = (list: Finding[]) =>
  SEVERITIES.map(s => {
    const of = list.filter(f => f.severity === s)
    return of.length ? `${s[0]}${of.length}` : ''
  }).filter(Boolean).join(' ')


const STATUS_FROM_REPORT: Record<string, Status> = { new: 'open', 'still open': 'open', fixed: 'verified', 'not reproduced': 'skipped' }

type DispatchBlock = { findings: { id: string; title?: string; severity: Severity; fix_with?: string; status?: string }[] }

const parseDispatch = (text: string): DispatchBlock | undefined => {
  const blocks = [...text.matchAll(/```json\s*([\s\S]*?)```/g)].map(m => m[1])
  for (const raw of blocks.reverse()) {
    try {
      const v = JSON.parse(raw) as DispatchBlock
      if (Array.isArray(v?.findings)) return v
    } catch {}
  }
  return undefined
}

const toFindings = (b: DispatchBlock): Finding[] =>
  b.findings
    .filter(f => f.id && SEVERITIES.includes(f.severity))
    .map(f => ({ id: f.id, title: f.title ?? '', severity: f.severity, status: STATUS_FROM_REPORT[f.status ?? 'new'] ?? 'open', fix_with: f.fix_with }))

const merge = (list: Finding[], incoming: Finding[]) => [
  ...list.filter(f => !incoming.some(n => n.id === f.id)).map(f => f),
  ...incoming.map(n => {
    const old = list.find(f => f.id === n.id)
    return old ? { ...old, ...n, title: n.title || old.title } : n
  }),
]

const watched = new Set<string>()

const openPane = async ($: EngineInterface) => {
  const isUp = (await $.ui.panes()).some(p => p.id === PANE)
  if (!isUp) await $.ui.open({ id: PANE, title: 'QA board' })
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.tool.register({
      name: 'update',
      description:
        'Update the QA board sidebar. reset clears it; phase sets the headline; findings adds or replaces findings by id; set changes status (open|fixing|fixed|verified|failed|skipped) and optionally names the agent working on it.',
      isDeferred: false,
      inputSchema: {
        type: 'object',
        properties: {
          phase: { type: 'string' },
          reset: { type: 'boolean' },
          findings: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                title: { type: 'string' },
                severity: { type: 'string', enum: [...SEVERITIES] },
                status: { type: 'string', enum: Object.keys(GLYPH) },
                fix_with: { type: 'string' },
                agent: { type: 'string' },
              },
              required: ['id', 'title', 'severity', 'status'],
            },
          },
          set: {
            type: 'array',
            items: {
              type: 'object',
              properties: { id: { type: 'string' }, status: { type: 'string', enum: Object.keys(GLYPH) }, agent: { type: 'string' } },
              required: ['id', 'status'],
            },
          },
        },
      },
    })
    await $.command.register({ name: 'qa-board', description: 'Open the QA findings sidebar' })
    return next(e)
  })

  on('command.run', { command: 'qa-board' }, async $ => {
    const opened = await $.ui.open({ id: PANE, title: 'QA board' })
    return { text: opened.isPlaced ? 'QA board opened.' : `QA board waiting: ${opened.reason}` }
  })

  on('tool.call', { tool: TOOL }, async ($, e) => {
    const input = e as unknown as UpdateInput
    if (input.reset) {
      await update($, findings, () => [])
      await update($, phase, () => '')
    }
    if (input.phase !== undefined) await update($, phase, () => input.phase ?? '')
    if (input.findings?.length) {
      const incoming = input.findings
      await update($, findings, list => merge(list, incoming))
    }
    if (input.set?.length) {
      const changes = input.set
      await update($, findings, list =>
        list.map(f => {
          const c = changes.find(x => x.id === f.id)
          return c ? { ...f, status: c.status, agent: c.agent ?? f.agent } : f
        }),
      )
    }
    const list = await read($, findings)
    const head = await read($, phase)
    await openPane($)
    $.ui.status(list.length ? `QA ${head}: ${counts(list)}` : undefined)
    return { result: `board: ${list.length} findings; ${counts(list) || 'none'}; phase: ${head || 'none'}` }
  }).catch(($, e, next) => (next.called ? next(e) : { result: `qa-board: update failed, board unchanged` }))

  on('skill.prompt', { skill: 'qa' }, async ($, e, next) => {
    await update($, phase, () => 'round 1 · starting')
    await openPane($)
    return next(e)
  })

  on('agent.spawn', async ($, e, next) => {
    if (e.subagentType !== 'qa-tester') return next(e)
    const isVerify = /mode:\s*verify/i.test(e.prompt)
    await update($, phase, () => (isVerify ? 'qa-tester · verifying' : 'qa-tester · testing'))
    await openPane($)
    const spawned = await next(e)
    if (spawned.agentId) watched.add(spawned.agentId)
    return spawned
  })

  on('turn.complete', async ($, e, next) => {
    if (!e.agentId || !watched.has(e.agentId)) return next(e)
    watched.delete(e.agentId)
    const block = parseDispatch(e.answer)
    if (block) {
      const incoming = toFindings(block)
      await update($, findings, list => merge(list, incoming))
      const list = await read($, findings)
      await update($, phase, () => `qa-tester · done · ${counts(list)}`)
      $.ui.status(`QA: ${counts(list)}`)
    } else {
      await update($, phase, () => 'qa-tester · done · no dispatch block in reply')
    }
    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const list = await read($, findings)
    const head = await read($, phase)
    const width = Math.max(20, (e.props.bodyColumns ?? 40) - 1)

    return (
      <Box flexDirection="column">
        <Text bold>{head || 'QA board'}</Text>
        {list.length === 0 && <Text dimColor>No findings yet. Run /qa.</Text>}
        {SEVERITIES.map(sev => {
          const group = list.filter(f => f.severity === sev)
          if (!group.length) return null
          const done = group.filter(f => f.status === 'verified').length
          return (
            <Box flexDirection="column" marginTop={1}>
              <Text color={COLOR[sev]} bold>
                {sev} {done}/{group.length}
              </Text>
              {group.map(f => {
                const isDone = f.status === 'verified' || f.status === 'skipped'
                const who = f.status === 'fixing' && f.agent ? ` ← ${f.agent}` : ''
                const line = `${GLYPH[f.status]} ${f.id} ${f.title}${who}`
                return (
                  <Text color={isDone ? undefined : COLOR[sev]} dimColor={isDone} wrap="truncate-end">
                    {line.slice(0, width)}
                  </Text>
                )
              })}
            </Box>
          )
        })}
        <Box marginTop={1}>
          <Text dimColor>○ open ◐ fixing ● fixed ✓ verified ✗ failed</Text>
        </Box>
      </Box>
    )
  })
}
