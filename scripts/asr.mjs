#!/usr/bin/env node
/**
 * Transcribe audio with Whisper inside the saved speech environment, so an
 * agent can check what a voice sample or narration clip actually says.
 *
 * Usage:
 *   node scripts/asr.mjs <audio>... [--language <language>] [--model <repo|dir>]
 *        [--timeout-ms <n>] [--data-root <dir>] [--json]
 *
 * Uses the interpreter, environment and device of `<dataRoot>/tts.config.json`
 * (written by setup-tts.mjs); the model must already be in that environment's
 * Hugging Face cache. With a CUDA config it fails instead of falling back to the
 * CPU. One audio file without --json prints only the transcript, which fits
 * `qa-audio.mjs --asr-command node --asr-arg <this file> --asr-arg {audio}`.
 * The selected language pack supplies the transcription prompt. ASR output is
 * evidence, never truth; it can mishear names and numbers.
 */
import { loadLanguagePack } from './lib/language.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { resolveDataRoot } from './studio-paths.mjs'
import { runBounded } from './lib/bounded.mjs'
import { readTtsConfig } from './lib/tts-config.mjs'

const USAGE = "Usage: node scripts/asr.mjs <audio>... [--language <language>] [--model <repo|dir>] [--prompt <text>|''] [--word-timestamps] [--timeout-ms <n>] [--data-root <dir>] [--json]"
const DEFAULT_MODEL = 'openai/whisper-large-v3-turbo'
const PROGRAM = `
import json, sys, torch
from transformers import pipeline
request = json.loads(sys.stdin.read())
cuda = request["device"] == "cuda"
if cuda and not torch.cuda.is_available():
    sys.exit("CUDA requested but torch sees no GPU")
asr = pipeline("automatic-speech-recognition", model=request["model"], device="cuda" if cuda else "cpu",
               torch_dtype=torch.float16 if cuda else torch.float32)
# Whisper computes word timestamps from cross-attention. Its postprocessor also
# copies unused encoder/decoder attention and KV cache to host, consuming gigabytes.
if request.get("wordTimestamps") and hasattr(asr.model, "_postprocess_outputs"):
    postprocess = asr.model._postprocess_outputs
    def lean_postprocess(seek_outputs, *args, **kwargs):
        if not isinstance(seek_outputs, torch.Tensor):
            seek_outputs = type(seek_outputs)(**{key: value for key, value in seek_outputs.items() if key not in ("encoder_attentions", "decoder_attentions", "past_key_values")})
        return postprocess(seek_outputs, *args, **kwargs)
    asr.model._postprocess_outputs = lean_postprocess
rows = []
kwargs = {"task": "transcribe"}
if request["language"]:
    kwargs["language"] = request["language"]
if request["prompt"]:
    kwargs["prompt_ids"] = asr.tokenizer.get_prompt_ids(request["prompt"], return_tensors="pt").to(asr.device)
for audio in request["files"]:
    result = asr(audio, return_timestamps="word" if request.get("wordTimestamps") else True, generate_kwargs=kwargs)
    row = {"audio": audio, "text": result["text"].strip()}
    if request.get("wordTimestamps"):
        row["words"] = [{"text": chunk.get("text"), "startSec": (chunk.get("timestamp") or [None, None])[0], "endSec": (chunk.get("timestamp") or [None, None])[1]} for chunk in result.get("chunks", [])]
    rows.append(row)
print(json.dumps(rows, ensure_ascii=False))
`

/**
 * @param {string[]} files - audio paths.
 * @param {{ language?: string, model?: string, prompt?: string, timeoutMs?: number, dataRoot?: string, wordTimestamps?: boolean }} [options]
 * @returns {{ audio: string, text: string, words?: {text:string,startSec:number,endSec:number}[] }[]} one transcript per file, in order.
 */
export function transcribe(files, options = {}) {
  if (files.length === 0) throw new Error('give at least one audio file')
  const dataRoot = path.resolve(options.dataRoot ?? resolveDataRoot().dataRoot)
  const config = readTtsConfig(dataRoot)
  if (config?.python === undefined) throw new Error(`no speech environment saved in ${dataRoot}/tts.config.json; run scripts/setup-tts.mjs first`)
  const absolute = files.map((file) => path.resolve(file))
  for (const file of absolute) if (!fs.existsSync(file)) throw new Error(`audio not found: ${file}`)
  const result = runBounded(config.python, ['-c', PROGRAM], {
    timeoutMs: options.timeoutMs ?? 600_000,
    env: { ...process.env, ...config.env },
    input: JSON.stringify({
      files: absolute,
      language: loadLanguagePack(options.language).asr.language ?? options.language ?? null,
      prompt: options.prompt ?? loadLanguagePack(options.language).asr.prompt,
      model: options.model ?? DEFAULT_MODEL,
      device: config.device === 'cuda' || config.requireGpu === true ? 'cuda' : 'cpu',
      wordTimestamps: options.wordTimestamps === true,
    }),
  })
  if (!result.ok) {
    if (!result.timedOut && result.signal === 'SIGKILL') throw new Error('ASR process was killed (SIGKILL) — likely out of memory; close other apps or retry')
    const reason = result.timedOut ? 'timed out' : (result.stderr ?? '').trim().split('\n').at(-1) || `exit ${result.status}`
    throw new Error(`ASR failed: ${reason}`)
  }
  return JSON.parse(result.stdout.trim().split('\n').at(-1))
}

function parseArgs(argv) {
  const args = { files: [], json: false }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    const need = () => {
      const next = argv[index + 1]
      if (next === undefined) throw new Error(`${value} needs a value`)
      index += 1
      return next
    }
    if (value === '--json') args.json = true
    else if (value === '--word-timestamps') args.wordTimestamps = true
    else if (value === '--language') args.language = need()
    else if (value === '--model') args.model = need()
    else if (value === '--prompt') args.prompt = need()
    else if (value === '--data-root') args.dataRoot = need()
    else if (value === '--timeout-ms') args.timeoutMs = Number(need())
    else if (value.startsWith('--')) throw new Error(`unexpected argument: ${value}`)
    else args.files.push(value)
  }
  return args
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const args = parseArgs(process.argv.slice(2))
    const rows = transcribe(args.files, args)
    if (args.json) console.log(JSON.stringify(rows, null, 2))
    else if (rows.length === 1) console.log(rows[0].text)
    else for (const row of rows) console.log(`${row.audio}\t${row.text}`)
  } catch (error) {
    console.error(`asr: ${error.message}\n${USAGE}`)
    process.exitCode = 1
  }
}
