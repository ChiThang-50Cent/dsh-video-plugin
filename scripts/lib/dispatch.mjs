import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { agentName } from './agent-name.mjs'
import { appendRun, readRuns } from './runs-log.mjs'
import { STUDENT_RESULT_SCHEMA, recordGate } from './agent-gates.mjs'
import { recordIssue, waived } from './issues.mjs'

export const name = 'studio-dispatch'
export const inject = ['tools', 'subagents']
const runFile = promisify(execFile)
const statusScript = fileURLToPath(new URL('../studio-status.mjs', import.meta.url))
const storyboardSchema = {
  type: 'object', additionalProperties: false, required: ['status', 'findings'],
  properties: {
    status: { type: 'string', enum: ['pass', 'block'] },
    findings: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'severity', 'criterion', 'evidence', 'impact', 'fix', 'status'], properties: {
      id: { type: 'string' }, severity: { type: 'string', enum: ['critical', 'major', 'minor'] }, criterion: { type: 'string' }, evidence: { type: 'string' }, impact: { type: 'string' }, fix: { type: 'string' }, status: { type: 'string', enum: ['open'] },
    } } },
  },
}

async function status(episode, signal) {
  const { stdout } = await runFile(process.execPath, [statusScript, episode, '--json'], { signal, maxBuffer: 16 * 1024 * 1024 })
  return JSON.parse(stdout)
}

export async function dispatch(ctx, args, exec, config = {}) {
  if (!exec.agent) throw new Error('studio_dispatch requires an agent')
  if (typeof args.episode !== 'string' || !args.episode.trim()) throw new Error('episode is required')
  const episode = path.resolve(args.episode)
  // The plugin worker's cwd is not the session workspace, so a relative path resolves elsewhere.
  if (!existsSync(path.join(episode, 'production.json'))) throw new Error(`episode not found at ${episode}; pass the absolute episode directory`)
  const initial = await status(episode, exec.signal)
  const jobs = initial.dispatch ?? []
  const limit = Math.max(1, Math.min(8, config.concurrency ?? 8, ctx.subagents.config?.maxActiveSubagents?.get?.() ?? 8))
  const stagger = Math.max(0, config.staggerMs ?? 10000)
  const maxRetries = Math.max(0, config.maxRetries ?? 2)
  let next = 0, startAt = 0
  const results = []
  async function worker() {
    while (next < jobs.length) {
      const job = jobs[next++]
      const scope = job.sceneId ? `scene:${job.sceneId}` : `${initial.checkpoint ?? 'master'}:${job.gate ?? 'master'}`
      if (waived(episode, 'studio_dispatch', scope)) continue
      const jobKey = `${initial.stage}:${job.sceneId ?? job.shard ?? job.name}`
      const previousAttempts = readRuns(episode).filter(row => row.kind === 'child' && row.jobKey === jobKey).length
      let outcome, retries = 0, started = Date.now(), attemptStarted, childName
      for (;;) {
        const delay = Math.max(0, startAt - Date.now())
        startAt = Date.now() + delay + stagger
        if (delay) await sleep(delay, undefined, { signal: exec.signal })
        attemptStarted = Date.now()
        childName = agentName('', job.name, `a${previousAttempts + retries + 1}`)
        if (job.error) {
          outcome = { stopReason: 'error', diagnostic: job.error }
          break
        }
        const student = job.gate === 'student'
        const storyboard = job.gate === 'storyboard'
        const schema = student ? STUDENT_RESULT_SCHEMA : storyboard ? storyboardSchema : undefined
        const prompt = job.prompt.replaceAll(job.name, childName) + (schema ? ' Return the structured JSON result; do not record it yourself, the dispatcher records it.' : '')
        try {
          await appendRun(episode, { kind: 'child-start', stage: initial.stage, jobKey, name: childName })
          const activation = await ctx.subagents.startActivation({ provider: 'spawn', name: childName, label: initial.stage, prompt: [{ type: 'text', text: prompt }], parent: exec.agent, signal: exec.signal, delivery: 'caller', maxDepth: 1, ...(job.preset ? { agentPreset: job.preset } : {}), ...(schema ? { outputSchema: schema } : {}) })
          outcome = await activation.result
          if (schema && outcome.stopReason === 'completed' && !outcome.structured) throw new Error('review returned no structured result')
          if (student && outcome.stopReason === 'completed') {
            const resultFile = path.join(episode, 'work', `student-${childName}.json`)
            await mkdir(path.dirname(resultFile), { recursive: true })
            await writeFile(resultFile, JSON.stringify(outcome.structured))
            await runFile(process.execPath, [fileURLToPath(new URL('../agent-gate.mjs', import.meta.url)), episode, 'record', '--gate', 'student', '--reviewer', childName, '--from-json', resultFile], { signal: exec.signal })
          }
          if (storyboard && outcome.stopReason === 'completed') recordGate(episode, { gate: 'storyboard', reviewer: childName, ...outcome.structured })
        } catch (error) {
          outcome = { stopReason: exec.signal.aborted ? 'aborted' : 'error', diagnostic: error.message }
        }
        const retryable = /rate.?limit|429|transport|timeout|timed out|connection/i.test(`${outcome.stopReason} ${outcome.diagnostic ?? ''}`)
        if (exec.signal.aborted || outcome.stopReason === 'completed' || !retryable || retries >= maxRetries) break
        await appendRun(episode, { kind: 'child', stage: initial.stage, jobKey, name: childName, ...(job.preset ? { preset: job.preset } : {}), ...(job.sceneId ? { sceneId: job.sceneId } : {}), stopReason: outcome.stopReason, ...(outcome.diagnostic ? { diagnostic: outcome.diagnostic } : {}), durationMs: Date.now() - attemptStarted, retries })
        retries++
        await sleep(Math.min(60000, 2000 * 2 ** (retries - 1)), undefined, { signal: exec.signal })
      }
      const durationMs = Date.now() - started
      const record = { kind: 'child', stage: initial.stage, jobKey, name: childName, ...(job.preset ? { preset: job.preset } : {}), ...(job.sceneId ? { sceneId: job.sceneId } : {}), stopReason: outcome.stopReason, ...(outcome.diagnostic ? { diagnostic: outcome.diagnostic } : {}), durationMs: Date.now() - attemptStarted, retries }
      await appendRun(episode, record)
      results.push({ name: childName, outcome: outcome.stopReason, durationMs, retries })
      if (outcome.stopReason !== 'completed' && !exec.signal.aborted) {
        recordIssue(episode, { stage: initial.stage, gate: 'studio_dispatch', scope, command: job.prompt, output: outcome.diagnostic || outcome.stopReason, attempts: retries + 1, reason: `Child ${job.name} ended ${outcome.stopReason}` })
      }
      exec.signal.throwIfAborted()
      // Re-measure the current stage after every child; status accounts for waived gates.
      await status(episode, exec.signal)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, jobs.length) }, worker))
  const after = await status(episode, exec.signal)
  return JSON.stringify({ stage: initial.stage, jobs: results, nextStage: after.stage, detail: after.detail ?? null })
}

export function apply(ctx, config = {}) {
  ctx.tools.register({
    name: 'studio_dispatch',
    description: 'Dispatch all pending jobs for an episode stage and return their outcomes without polling.',
    parameters: { type: 'object', properties: { episode: { type: 'string', description: 'Absolute path of the episode directory' } }, required: ['episode'], additionalProperties: false },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    execute: (args, exec) => dispatch(ctx, args, exec, config),
  })
}
