import { createHash } from 'node:crypto'

export function agentName(prefix, id, suffix = '') {
  const raw = [prefix, id, suffix].filter(Boolean).join('-')
  let name = raw.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')
  if (!/^[a-z]/.test(name)) name = `a-${name}`
  if (name === 'lead') name = 'agent-lead'
  if (name.length <= 32 && name === raw) return name
  const hash = createHash('sha256').update(raw).digest('hex').slice(0, 4)
  const head = name.length <= 27 ? name : (name.slice(0, 27).replace(/-[^-]*$/, '') || name.slice(0, 27))
  return `${head.replace(/-+$/, '')}-${hash}`
}
