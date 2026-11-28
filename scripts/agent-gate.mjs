#!/usr/bin/env node
import fs from 'node:fs'
import { recordGate } from './lib/agent-gates.mjs'

try {
  const [root, action, ...args] = process.argv.slice(2)
  if (!root || action !== 'record') throw new Error('usage: agent-gate.mjs <episode> record --gate <gate> [options]')
  const options = { findings: [] }
  for (let i = 0; i < args.length; i++) {
    const key = args[i], value = args[++i]
    if (value === undefined) throw new Error(`missing value for ${key}`)
    if (key === '--finding') {
      const parts = value.split('|')
      if (parts.length !== 6) throw new Error('finding must be id|severity|criterion|evidence|impact|fix')
      const [id, severity, criterion, evidence, impact, fix] = parts
      options.findings.push({ id, severity, criterion, evidence, impact, fix, status: 'open' })
    } else if (key === '--section') {
      const [sectionId, followed, lostAt, cuttable] = value.split('|')
      ;(options.sections ??= []).push({ sectionId, followed, ...(lostAt ? { lostAt } : {}), ...(cuttable ? { cuttable } : {}) })
    } else if (key === '--from-json') {
      const result = JSON.parse(fs.readFileSync(value, 'utf8'))
      const objectWithKeys = (item, allowed) => item && !Array.isArray(item) && typeof item === 'object' && Object.keys(item).every(k => allowed.includes(k))
      if (!objectWithKeys(result, ['status', 'retelling', 'sections', 'findings']) || !['status', 'retelling', 'sections', 'findings'].every(k => Object.hasOwn(result, k)) || !Array.isArray(result.sections) || !Array.isArray(result.findings) || !result.sections.every(s => objectWithKeys(s, ['sectionId', 'followed', 'lostAt', 'cuttable'])) || !result.findings.every(f => objectWithKeys(f, ['id', 'severity', 'criterion', 'evidence', 'impact', 'fix', 'status']))) throw new Error('invalid student JSON result')
      Object.assign(options, result)
    } else if (['--gate', '--reviewer', '--status', '--retelling'].includes(key)) options[key.slice(2)] = value
    else throw new Error(`unknown option ${key}`)
  }
  console.log(JSON.stringify(recordGate(root, options), null, 2))
} catch (error) { console.error(error.message); process.exitCode = 1 }
