#!/usr/bin/env python3
"""Persistent VieNeu-TTS (v3 Turbo) worker; stdout is reserved for the JSON-lines protocol.

Started with the speaker: a built-in preset (--voice) or a cloned reference recording
(--voice-reference; VieNeu clones from the audio alone, so --ref-text is accepted and
unused). It answers {"type": "ready", "device", "version", "voice"}, then reads one JSON
request per line, {"id", "text", "output", "tempo", "sentenceSec"}, and answers {"type": "result", "id",
"ok", "durationSec"}. A whole segment is one text: VieNeu chunks long input itself
without dropping clauses. `tempo` speeds speech up without changing pitch (ffmpeg atempo);
VieNeu itself has no speed control.

With `sentenceSec`, every sentence becomes its own VieNeu chunk and VieNeu pads the join to
that much total silence (its measured tail + head + zeros), scaled so it holds after the tempo
change. Without it, sentences packed into one chunk get only the model's own short pause.
"""
import argparse
import contextlib
import json
import os
import subprocess
import sys

protocol = os.fdopen(os.dup(1), 'w', buffering=1)
os.dup2(2, 1)


def send(value):
    print(json.dumps(value, ensure_ascii=False), file=protocol, flush=True)


parser = argparse.ArgumentParser()
parser.add_argument('--model', required=True)
parser.add_argument('--device', required=True)
speaker = parser.add_mutually_exclusive_group(required=True)
speaker.add_argument('--voice')
speaker.add_argument('--voice-reference')
parser.add_argument('--ref-text')
args = parser.parse_args()

import numpy as np
import soundfile as sf
import torch
from importlib.metadata import PackageNotFoundError, version
from vieneu import Vieneu
from vieneu_utils import core_utils as vieneu_core

if not isinstance(getattr(vieneu_core, 'V3_GAP_SILENCE', None), dict) or not callable(getattr(vieneu_core, 'split_into_sentences', None)):
    raise RuntimeError('this VieNeu version has no V3_GAP_SILENCE / split_into_sentences; sentence pauses need VieNeu 3.8')

if args.device.startswith('cuda') and not torch.cuda.is_available():
    raise RuntimeError('CUDA unavailable; refusing CPU fallback')
cuda = args.device.startswith('cuda')
tts = Vieneu(mode='v3turbo', backbone_repo=args.model, device=args.device, backend='pytorch' if cuda else 'auto')
actual_device = str(getattr(getattr(tts, 'engine', None), 'device', None) or ('cpu' if getattr(tts, 'backend', '') == 'onnx' else 'unknown'))
if cuda and not actual_device.startswith('cuda'):
    raise RuntimeError(f'CUDA requested but VieNeu runs on {actual_device}; refusing CPU fallback')
if args.voice is not None:
    presets = [name for _, name in tts.list_preset_voices()]
    if args.voice not in presets:
        raise RuntimeError(f'unknown VieNeu voice {args.voice!r}; built-in voices: {", ".join(presets)}')
    VOICE = tts.get_preset_voice(args.voice)
else:
    tts.add_voice('reference', args.voice_reference)
    VOICE = 'reference'
SAMPLE_RATE = tts.sample_rate
try:
    package_version = version('vieneu')
except PackageNotFoundError:
    package_version = 'unknown'
send({'type': 'ready', 'device': actual_device, 'version': package_version, 'voice': args.voice or 'reference'})


PEAK = 10 ** (-1 / 20)  # -1 dBFS: VieNeu peaks near full scale and atempo can overshoot it


def write(audio, output, tempo):
    if tempo != 1:
        raw = f'{output}.raw.wav'
        stretched = f'{output}.stretched.wav'
        sf.write(raw, audio, SAMPLE_RATE, format='WAV', subtype='FLOAT')
        try:
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', raw, '-af', f'atempo={tempo}', '-ar', str(SAMPLE_RATE), '-c:a', 'pcm_f32le', '-f', 'wav', stretched], check=True, timeout=120)
            audio, _ = sf.read(stretched, dtype='float32')
        finally:
            for path in (raw, stretched):
                if os.path.exists(path):
                    os.remove(path)
    peak = float(np.max(np.abs(audio))) if len(audio) else 0.0
    if peak > PEAK:
        audio = audio * (PEAK / peak)
    sf.write(output, audio, SAMPLE_RATE, format='WAV')
    return len(audio) / SAMPLE_RATE


def synthesize(text, tempo, sentence_sec):
    if sentence_sec is None:
        return tts.infer(text, voice=VOICE)
    # A newline is a VieNeu paragraph boundary: each sentence gets its own chunk, joined by the "para" pause.
    gaps = vieneu_core.V3_GAP_SILENCE
    saved = dict(gaps)
    gaps['para'] = float(sentence_sec) * tempo
    try:
        return tts.infer('\n'.join(vieneu_core.split_into_sentences(text)), voice=VOICE)
    finally:
        gaps.clear()
        gaps.update(saved)


for line in sys.stdin:
    request = json.loads(line)
    try:
        tempo = float(request.get('tempo', 1))
        if not 0.5 <= tempo <= 2:
            raise ValueError(f'tempo {tempo} is outside 0.5..2')
        with contextlib.redirect_stdout(sys.stderr):
            audio = np.asarray(synthesize(request['text'], tempo, request.get('sentenceSec')), dtype=np.float32).reshape(-1)
            duration = write(audio, request['output'], tempo)
        send({'type': 'result', 'id': request['id'], 'ok': True, 'durationSec': duration})
    except Exception as error:
        send({'type': 'result', 'id': request.get('id'), 'ok': False, 'error': str(error)})
        break
