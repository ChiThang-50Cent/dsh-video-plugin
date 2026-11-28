import { fileURLToPath } from 'node:url'
const engine = { id: 'vieneu', helper: fileURLToPath(new URL('./vieneu_batch.py', import.meta.url)), package: 'vieneu', model: 'pnnbao-ump/VieNeu-TTS-v3-Turbo', tempo: 1, defaultVoice: 'Hải Đăng', defaultDevice: 'cuda', python: true, requireGpu: true }
engine.preflight = {
    command: 'python',
    versionArgs: ['-c', "import importlib.metadata as m; print('vieneu ' + m.version('vieneu'))"],
    device: 'unknown',
    outputExtension: '.wav',
    synthesize: ({ output, text, voice, voiceReference, requireGpu, model, refText, tempo }) => ({
      args: [engine.helper, '--model', model ?? engine.model, '--device', requireGpu ? 'cuda' : 'auto',
        ...(voiceReference && !voice ? ['--voice-reference', voiceReference, '--ref-text', refText ?? ''] : ['--voice', voice ?? engine.defaultVoice])],
      input: `${JSON.stringify({ id: 'sample', text, output, tempo: tempo ?? engine.tempo })}\n`,
    }),
}
engine.preflight.deviceProbeArgs = ['-c', 'import torch; assert torch.cuda.is_available(), "CUDA unavailable"; print("CUDA: " + torch.cuda.get_device_name(0))']
export default engine
