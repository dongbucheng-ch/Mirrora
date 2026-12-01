import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(__dirname, '../..')
const mainSrc = readFileSync(join(root, 'src/main/index.ts'), 'utf8')

function beforeQuitBody(): string {
  const start = mainSrc.indexOf("app.on('before-quit'")
  expect(start).toBeGreaterThan(-1)
  return mainSrc.slice(start, start + 900)
}

describe('quit cleanup', () => {
  it('closes TTS on quit', () => {
    expect(beforeQuitBody()).toMatch(/tts\.shutdown\(\)/)
  })

  it('closes ASR on quit', () => {
    expect(beforeQuitBody()).toMatch(/asr\.shutdown\(\)/)
  })

  it('stops the engine on quit', () => {
    expect(beforeQuitBody()).toMatch(/engine\.stop\(\)/)
  })

  it('flushes pending persistence before quitting', () => {
    expect(beforeQuitBody()).toMatch(/flushPersistence\(\)/)
  })

  it('guards against re-entrant quit handling', () => {
    expect(mainSrc).toMatch(/let quitting = false/)
    expect(beforeQuitBody()).toMatch(/if \(quitting\) return/)
  })

  it('has a single before-quit registration', () => {
    const count = (mainSrc.match(/app\.on\('before-quit'/g) ?? []).length
    expect(count).toBe(1)
  })
})

describe('leaving the interview page', () => {
  const pageSrc = readFileSync(join(root, 'src/renderer/src/pages/InterviewPage.vue'), 'utf8')

  it('does not end the session on unmount', () => {
    const unmount = pageSrc.slice(pageSrc.indexOf('onBeforeUnmount('))
    const body = unmount.slice(0, unmount.indexOf('})') + 2)
    expect(body).not.toMatch(/sessionEnd/)
  })

  it('closing requires an explicit confirmation', () => {
    expect(pageSrc).toMatch(/window\.confirm\(/)
    expect(pageSrc).toMatch(/sessionClose\(/)
  })
})
