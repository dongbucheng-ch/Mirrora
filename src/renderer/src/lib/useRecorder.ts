const TARGET_RATE = 16000

export interface RecorderHandle {
  readonly sentBytes: number
  stop: () => Promise<{
    pcm: ArrayBuffer
    sampleRate: number
    avgAmp: number
    peak: number
    sentBytes: number
  }>
  level: () => number
}

export interface RecorderOptions {
  deviceId?: string

  onChunk?: (pcm: ArrayBuffer) => void
}

function toInt16At16k(chunks: Float32Array[], sourceRate: number): ArrayBuffer {
  let total = 0
  for (const c of chunks) total += c.length
  if (total === 0) return new ArrayBuffer(0)

  const merged = new Float32Array(total)
  let off = 0
  for (const c of chunks) {
    merged.set(c, off)
    off += c.length
  }

  const ratio = sourceRate / TARGET_RATE
  const outLen = Math.floor(merged.length / ratio)
  const out = new Int16Array(outLen)
  for (let i = 0; i < outLen; i++) {
    const v = merged[Math.floor(i * ratio)]
    out[i] = Math.max(-1, Math.min(1, v)) * 0x7fff
  }
  return out.buffer
}

export async function startRecording(opts: RecorderOptions = {}): Promise<RecorderHandle> {
  const audioConstraints: MediaTrackConstraints = {
    channelCount: 1,
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: true
  }

  const deviceId = opts.deviceId
  if (deviceId && deviceId !== 'default') {
    audioConstraints.deviceId = { exact: deviceId }
  }

  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints })
  } catch (err) {
    const e = err as Error
    if (e.name === 'OverconstrainedError' || e.name === 'NotFoundError') {
      console.warn('[rec] 指定设备不可用，回退到系统默认:', deviceId)
      delete audioConstraints.deviceId
      stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints })
    } else {
      throw err
    }
  }

  const ctx = new AudioContext()
  if (ctx.state === 'suspended') await ctx.resume()

  const sourceRate = ctx.sampleRate
  const source = ctx.createMediaStreamSource(stream)

  const chunks: Float32Array[] = []

  let sendBuf: number[] = []
  let sentBytes = 0
  const send = (buf: ArrayBuffer): void => {
    sentBytes += buf.byteLength
    opts.onChunk!(buf)
  }
  let resamplePos = 0

  const proc = ctx.createScriptProcessor(4096, 1, 1)
  proc.onaudioprocess = (e) => {
    const fresh = new Float32Array(e.inputBuffer.getChannelData(0))
    chunks.push(fresh)
    totalSamples += fresh.length
    for (let k = 0; k < fresh.length; k++) {
      const v = Math.abs(fresh[k])
      absSum += v
      if (v > peakAbs) peakAbs = v
    }

    if (!opts.onChunk) return

    const ratio = sourceRate / TARGET_RATE
    let pos = resamplePos
    while (pos < fresh.length) {
      sendBuf.push(Math.max(-1, Math.min(1, fresh[Math.floor(pos)])) * 0x7fff)
      pos += ratio
    }
    resamplePos = pos - fresh.length

    if (sendBuf.length >= TARGET_RATE / 10) {
      const i16 = new Int16Array(sendBuf)
      sendBuf = []
      send(i16.buffer)
    }
  }

  if (opts.onChunk) {
    const lead = new Int16Array(Math.round((TARGET_RATE * 200) / 1000))
    send(lead.buffer)
  }

  source.connect(proc)
  proc.connect(ctx.destination)

  const analyser = ctx.createAnalyser()
  analyser.fftSize = 256
  source.connect(analyser)
  const arr = new Uint8Array(analyser.frequencyBinCount)

  let stopped = false
  let totalSamples = 0
  let absSum = 0
  let peakAbs = 0

  return {
    get sentBytes() {
      return sentBytes
    },
    async stop() {
      if (stopped) {
        return { pcm: new ArrayBuffer(0), sampleRate: TARGET_RATE, avgAmp: 0, peak: 0, sentBytes }
      }
      stopped = true

      await new Promise((r) => setTimeout(r, 120))
      proc.onaudioprocess = null

      console.log(
        '[rec] stop: 残留 sendBuf=' + sendBuf.length + ' 样本, 已流式送出 ' + sentBytes + 'B'
      )
      if (opts.onChunk) {
        if (sendBuf.length > 0) {
          const tail = new Int16Array(sendBuf)
          sendBuf = []
          send(tail.buffer)
        }

        const SILENCE_MS = 500
        const silenceSamples = Math.round((TARGET_RATE * SILENCE_MS) / 1000)
        send(new Int16Array(silenceSamples).buffer)
      }
      console.log('[rec] stop: 累计送出 ' + sentBytes + 'B（含首尾静音）')
      try {
        source.disconnect()
      } catch {}
      try {
        proc.disconnect()
      } catch {}
      stream.getTracks().forEach((t) => t.stop())

      const pcm = toInt16At16k(chunks, sourceRate)
      chunks.length = 0

      const avgAmp = totalSamples ? Math.round((absSum / totalSamples) * 0x7fff) : 0
      const peak = Math.round(peakAbs * 0x7fff)

      try {
        await ctx.close()
      } catch {}
      return { pcm, sampleRate: TARGET_RATE, avgAmp, peak, sentBytes }
    },

    level() {
      analyser.getByteTimeDomainData(arr)
      let sum = 0
      for (let i = 0; i < arr.length; i++) {
        const v = (arr[i] - 128) / 128
        sum += v * v
      }
      return Math.min(1, Math.sqrt(sum / arr.length) * 3)
    }
  }
}
