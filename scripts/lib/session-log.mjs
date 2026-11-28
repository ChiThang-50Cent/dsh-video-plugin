/**
 * Read DSH session logs as tool calls and summarize agent behavior.
 *
 * Shared by the eval scorer and the retro script. Forked sessions repeat their
 * parent's events, so calls are de-duplicated across the given sessions.
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { discover, readSessionFile } from '../collect-metrics.mjs'

/** Studio gate scripts whose repeated runs count as gate loops. */
export const GATES = ['validate-narration', 'check-layout', 'check-speech', 'validate-episode']

const INLINE = /python3?\s+-(?:\s|c\b)|python3?\s+<<|node\s+-e\b|node\s+--input-type|node\s+-\s|node\s+<<|cat\s*>+\s*\S+\.(?:py|m?js)\s*<</
const READ_SOURCE = /\b(?:sed -n|cat|head|tail|grep|rg|wc|nl)\b[^|;&>\n]*\b(?:scripts|lib)\/[\w\-/.]*\.(?:mjs|py)/
const STUDIO = /node\s+\S*scripts\/([\w\-/]+)\.mjs/
const SHELL_WRITE = /open\([^)]*,\s*['"][wa]|writeFileSync|json\.dump\(|>\s*\S+|\btee\b|\bcp\b|\bmv\b|\bsed -i\b/

export const sessionsRoot = () => path.join(process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh'), 'sessions')

const textOf = (message) => (message?.content ?? []).map((part) => part?.text ?? '').join(' ')

/**
 * Load every session under a directory; unreadable files are skipped.
 * @param {string} dir - a sessions root, one workspace's sessions directory, or an exported trace.
 */
export function readSessions(dir) {
  const sessions = []
  for (const file of discover(dir)) {
    try { sessions.push(readSessionFile(file)) } catch { /* no header: not a session log */ }
  }
  return sessions
}

/**
 * Sessions whose recorded working directory is `cwd`, including its subagents.
 * @param {string} cwd - absolute workspace path the sessions ran in.
 * @param {string} [root] - sessions root.
 */
function sessionHeader(file) {
  let line
  if (file.endsWith('.zstd')) {
    const result = spawnSync('sh', ['-c', 'zstd -dc -- "$1" 2>/dev/null | head -n 1', 'session-header', file], { encoding: 'utf8', maxBuffer: 1024 * 1024 })
    line = result.stdout
  } else {
    const fd = fs.openSync(file, 'r')
    try {
      const chunks = []
      const buffer = Buffer.alloc(4096)
      let bytes, length = 0
      while ((bytes = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) {
        const chunk = buffer.subarray(0, bytes)
        const end = chunk.indexOf(10)
        chunks.push(Buffer.from(end < 0 ? chunk : chunk.subarray(0, end)))
        length += bytes
        if (end >= 0 || length >= 1024 * 1024) break
      }
      line = Buffer.concat(chunks).toString('utf8')
    } finally { fs.closeSync(fd) }
  }
  try {
    const header = JSON.parse(line)
    return header.type === 'session' ? header : null
  } catch { return null }
}

export function sessionsForCwd(cwd, root = sessionsRoot(), options = {}) {
  if (!fs.existsSync(root)) return []
  const normalize = value => String(value ?? '').replace(/^session-/, '')
  const entries = []
  for (const file of discover(root)) {
    try {
      const header = sessionHeader(file)
      if (header) entries.push({ file, header, id: normalize(header.id), parent: normalize(header.parentSession) })
    } catch { /* unreadable session */ }
  }
  let selected
  if (options.rootSession) {
    const ids = new Set([normalize(options.rootSession)])
    let changed = true
    while (changed) {
      changed = false
      for (const entry of entries) if (entry.parent && ids.has(entry.parent) && !ids.has(entry.id)) { ids.add(entry.id); changed = true }
    }
    selected = entries.filter(entry => ids.has(entry.id))
  } else {
    const target = path.resolve(cwd)
    const workspaces = new Set(entries.filter(entry => entry.header.cwd === target).map(entry => path.dirname(path.dirname(entry.file))))
    selected = entries.filter(entry => workspaces.has(path.dirname(path.dirname(entry.file))))
  }
  const found = []
  for (const entry of selected) {
    try {
      const session = readSessionFile(entry.file)
      if (!options.episode || session.raw.includes(options.episode) || (options.episodeRelative && session.raw.includes(options.episodeRelative))) {
        delete session.raw
        found.push(session)
      }
    } catch { /* unreadable session */ }
  }
  return found
}

/**
 * Classify one call: `studio:<script>`, `inline-script`, `read-source`, `shell`, or the tool name.
 * @param {string} name - tool name.
 * @param {string} command - bash command, empty for other tools.
 */
export function callKind(name, command) {
  if (name !== 'bash') return name
  if (READ_SOURCE.test(command)) return 'read-source'
  const studio = STUDIO.exec(command)
  if (studio) return `studio:${studio[1]}`
  if (INLINE.test(command)) return 'inline-script'
  return 'shell'
}

/**
 * De-duplicated tool calls with their results, in session order.
 * @param {ReturnType<typeof readSessions>} sessions
 */
export function toolCalls(sessions) {
  const seen = new Set()
  const calls = []
  for (const session of sessions) {
    let route = null, skill = null, preset = session.header.agentPreset ?? null
    const pending = new Map()
    for (const event of session.events) {
      const data = event.data ?? {}
      if (event.type === 'agent-preset/selected') preset = data.agentPreset ?? preset
      else if (event.type === 'request/context') route = `${data.provider}/${data.model}`
      if (event.type !== 'tool/call' && event.type !== 'tool/result') continue
      const key = `${event.type}:${event.time}:${createHash('md5').update(JSON.stringify(data).slice(0, 400)).digest('hex')}`
      const duplicate = seen.has(key)
      seen.add(key)
      if (event.type === 'tool/call') {
        let args = {}
        try { args = JSON.parse(data.arguments) } catch { /* malformed arguments never ran */ }
        if (data.name === 'skill' && typeof args.name === 'string') skill = args.name
        const command = data.name === 'bash' ? String(args.command ?? '') : ''
        pending.set(data.callId, { duplicate, sessionId: session.sessionId, depth: session.header.delegationDepth ?? 0, preset, route, skill, name: data.name, args, command, kind: callKind(data.name, command), startedAt: event.time })
        continue
      }
      const call = pending.get(data.message?.toolCallId)
      if (!call) continue
      pending.delete(data.message.toolCallId)
      if (call.duplicate) continue
      const output = textOf(data.message)
      const exit = call.name === 'bash' ? /\[exit code: (\d+)\]\s*$/.exec(output) : null
      calls.push({ ...call, output, endedAt: event.time, failed: data.message.isError === true || (exit !== null && exit[1] !== '0') })
    }
    // A call cut off before its result (timeout, crash) still happened.
    for (const call of pending.values()) if (!call.duplicate) calls.push({ ...call, output: '', endedAt: null, failed: false })
  }
  return calls
}

/**
 * Files a call wrote among `names` (matched as path suffixes), by channel.
 * @param {ReturnType<typeof toolCalls>[number]} call
 * @param {RegExp} pattern - global regex over file names worth reporting.
 */
export function writesMatching(call, pattern) {
  let target = ''
  if (call.name === 'write' || call.name === 'edit') target = String(call.args.file_path ?? call.args.path ?? '')
  else if (call.name === 'bash' && SHELL_WRITE.test(call.command)) target = call.command
  return [...new Set(target.match(pattern) ?? [])]
}

/**
 * Behavior summary for one run: where calls went, gate loops, failures and model errors.
 * @param {ReturnType<typeof readSessions>} sessions
 */
export function behavior(sessions) {
  const calls = toolCalls(sessions)
  const count = (predicate) => calls.filter(predicate).length
  const gateRuns = {}
  const layoutRounds = {}, reviewRounds = {}
  for (const call of calls) {
    const script = call.kind.startsWith('studio:') ? call.kind.slice(7) : ''
    if (/^(?:validate-|check-|agent-gate|review-)/.test(script)) gateRuns[script] = (gateRuns[script] ?? 0) + 1
    if (script === 'check-layout') {
      const scene = /--scene-id(?:=|\s+)['"]?([\w-]+)/.exec(call.command)?.[1] ?? /(?:^|\/)([\w-]+)\.mjs\b/.exec(call.command.replace(/.*check-layout\.mjs/, ''))?.[1] ?? 'unknown'
      layoutRounds[scene] = (layoutRounds[scene] ?? 0) + 1
    }
    if (/^(?:agent-gate|review-)/.test(script)) {
      const gate = /--gate(?:=|\s+)['"]?([\w-]+)/.exec(call.command)?.[1] ?? script
      reviewRounds[gate] = (reviewRounds[gate] ?? 0) + 1
    }
  }
  for (const gate of GATES) gateRuns[gate] ??= 0
  const stopReasons = {}, retries = {}
  for (const session of sessions) {
    if (session.header.origin !== 'subagent' && !session.header.delegationDepth) continue
    const end = session.events.filter(event => event.type === 'turn/end').at(-1)
    const reason = end?.data?.reason
    if (reason) { const code = reason.error?.code ?? reason.failure?.code ?? reason.kind ?? 'unknown'; stopReasons[code] = (stopReasons[code] ?? 0) + 1 }
  }
  for (const session of sessions) for (const event of session.events) if (event.type === 'llm/retry') {
    const code = event.data?.failure?.code ?? 'unknown'
    retries[code] = (retries[code] ?? 0) + 1
  }
  const turnEnds = {}, modelErrors = {}
  let steps = 0, inputTokens = 0, outputTokens = 0, first = Infinity, last = 0
  const seen = new Set()
  for (const session of sessions) {
    for (const event of session.events) {
      const key = `${event.type}:${event.seq}:${event.time}`
      if (seen.has(key)) continue
      seen.add(key)
      if (Number.isFinite(event.time)) { first = Math.min(first, event.time); last = Math.max(last, event.time) }
      if (event.type === 'step/start') steps++
      else if (event.type === 'turn/end') { const kind = event.data?.reason?.kind ?? 'unknown'; turnEnds[kind] = (turnEnds[kind] ?? 0) + 1 }
      else if (event.type === 'assistant/message') {
        inputTokens += (event.data?.usage?.inputTokens ?? 0) + (event.data?.usage?.cacheReadTokens ?? 0)
        outputTokens += event.data?.usage?.outputTokens ?? 0
      } else if (event.type === 'assistant/attempt') {
        for (const item of event.data?.stream ?? []) {
          const reason = item.chunk?.type === 'finish' ? item.chunk.reason : null
          if (reason?.kind === 'error') { const code = reason.failure?.code ?? 'UNKNOWN'; modelErrors[code] = (modelErrors[code] ?? 0) + 1 }
        }
      }
    }
  }
  return {
    sessions: sessions.length,
    routes: [...new Set(calls.map((call) => call.route).filter(Boolean))],
    presets: [...new Set(calls.map((call) => call.preset ?? 'none'))],
    steps,
    calls: calls.length,
    hardFailures: count((call) => call.failed),
    studioCalls: count((call) => call.kind.startsWith('studio:')),
    inlineScripts: count((call) => call.kind === 'inline-script'),
    gateRuns,
    sourceReads: count((call) => call.kind === 'read-source' || (call.name === 'read' && /(?:^|\/)(?:scripts|lib)\/.*\.(?:mjs|js|py)(?::|$)/.test(String(call.args.path ?? call.args.file_path ?? '')))),
    inlineDataProbes: count((call) => call.kind === 'inline-script' && /(?:\.json\b|JSON\.parse|json\.load)/i.test(call.command)),
    inlineProbeShare: calls.length ? count((call) => call.kind === 'inline-script' && /(?:\.json\b|JSON\.parse|json\.load)/i.test(call.command)) / calls.length : 0,
    pathGuessFailures: count((call) => ['read', 'read_image'].includes(call.name) && (call.failed || /(?:no such file|not found|does not exist|ENOENT)/i.test(call.output))),
    layoutRounds,
    reviewRounds,
    stopReasons,
    retries,
    waitAgentPolls: count((call) => call.name === 'wait_agent'),
    subagentCalls: count((call) => call.name === 'scene_worker' || call.name === 'subagent'),
    listAgentPolls: count((call) => call.name === 'list_agents'),
    turnEnds,
    modelErrors,
    inputTokens,
    outputTokens,
    durationSec: last > first ? Math.round((last - first) / 1000) : 0,
  }
}
