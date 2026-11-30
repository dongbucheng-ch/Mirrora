import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const fakeScript = `#!/usr/bin/env node
const rl = require('node:readline').createInterface({ input: process.stdin })
rl.once('line', () => {
  process.stdout.write(JSON.stringify({ type: 'status', phase: 'starting' }) + '\\n')
  process.stdout.write(JSON.stringify({ type: 'ready', locale: 'zh_CN', format: 'int16@16000', sampleRate: 16000 }) + '\\n')
  setTimeout(() => {
    process.stdout.write(JSON.stringify({ type: 'transcript', text: 'hello', isFinal: true }) + '\\n')
  }, 30)
})
`

let fakePath = ''
let asr: typeof import('../../src/main/voice/asr')

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mirrora-asr-'))
  fakePath = join(dir, 'fake-asr')
  writeFileSync(fakePath, fakeScript)
  chmodSync(fakePath, 0o755)

  process.env['ELECTRON_RENDERER_URL'] = 'http://localhost:5173'
  process.env['MIRRORA_ASR_PATH'] = join(dir, 'missing-binary')
  asr = await import('../../src/main/voice/asr')
})

afterAll(async () => {
  await asr?.shutdown()
})

describe('asr.start callback merge', () => {
  it('keeps callbacks registered by an earlier failed start', async () => {
    const onPhase = vi.fn()
    const onTranscript = vi.fn()

    await expect(asr.start('zh_CN', { onPhase })).rejects.toThrow()

    process.env['MIRRORA_ASR_PATH'] = fakePath
    await asr.start('zh_CN', { onTranscript })

    await new Promise((r) => setTimeout(r, 120))

    expect(onPhase).toHaveBeenCalledWith('ready')
    expect(onTranscript).toHaveBeenCalledWith('hello', true)
  })
})
