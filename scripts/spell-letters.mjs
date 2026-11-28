#!/usr/bin/env node
/** Apply the episode language pack's standalone letter readings to segment overrides. */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { loadLanguagePack, episodeLanguage } from './lib/language.mjs'

const USAGE = 'Usage: node scripts/spell-letters.mjs <episode-dir> [--segments audio/segments.json] [--map n=name,...] [--dry-run] [--json]'

export function spellLetters(document, names, language) {
  const pack = loadLanguagePack(language)
  return pack.spellLetters(document, names ?? pack.letterNames)
}

function parseArgs(argv) {
  const args = { segments: 'audio/segments.json', dryRun: false, json: false, map: {} }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    const need = () => {
      const next = argv[index + 1]
      if (next === undefined) throw new Error(`${value} needs a value`)
      index += 1
      return next
    }
    if (value === '--json') args.json = true
    else if (value === '--dry-run') args.dryRun = true
    else if (value === '--segments') args.segments = need()
    else if (value === '--map') {
      for (const pair of need().split(',')) {
        const [letter, name] = pair.split('=').map((part) => part.trim())
        if (!/^[a-z]$/i.test(letter ?? '') || !name) throw new Error(`--map expects letter=name pairs, got ${pair}`)
        args.map[letter.toLowerCase()] = name
      }
    } else if (value.startsWith('--') || args.episode) throw new Error(`unexpected argument: ${value}`)
    else args.episode = value
  }
  if (!args.episode) throw new Error('give the episode directory')
  return args
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const args = parseArgs(process.argv.slice(2))
    const file = path.resolve(args.episode, args.segments)
    const { document, changed } = spellLetters(JSON.parse(fs.readFileSync(file, 'utf8')), { ...loadLanguagePack(episodeLanguage(path.resolve(args.episode))).letterNames, ...args.map }, episodeLanguage(path.resolve(args.episode)))
    if (!args.dryRun) fs.writeFileSync(file, `${JSON.stringify(document, null, 2)}\n`)
    if (args.json) console.log(JSON.stringify({ file, dryRun: args.dryRun, changed }, null, 2))
    else {
      console.log(`${args.dryRun ? 'would change' : 'changed'} ${changed.length} segments in ${file}`)
      for (const row of changed) console.log(`  ${row.id}: ${row.letters.join(', ')}`)
    }
  } catch (error) {
    console.error(`spell-letters: ${error.message}\n${USAGE}`)
    process.exitCode = 1
  }
}
