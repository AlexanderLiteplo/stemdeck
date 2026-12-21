/**
 * Offline audio bounce for Studio songs.
 * Renders the full song (or a selected cycle range) faster than real time using
 * OfflineAudioContext and encodes stereo 16-bit PCM WAV.
 */
import { renderDrum } from './drumsynth'
import { DEFAULT_PATCH } from './patch'
import type { SongData } from './song'
import { SynthInstrument } from './synth'
import {
  CHOP_TRACK,
  DRUM_MODELS,
  DRUM_TRACK,
  DRUM_VOICES,
  STEPS_PER_BAR,
  type CycleRange,
  type DrumVoiceId,
  type Pattern
} from './types'

const EPSILON = 0.0001
const TAIL_SECONDS = 2.5

function clamp(value: number, min: number, max: number): number {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : min
}

/**
 * Pure 16-bit PCM WAV encoder (works in Node tests and browser renderer).
 */
export function encodeWav(channels: readonly Float32Array[], sampleRate: number): ArrayBuffer {
  const numChannels = Math.max(1, Math.min(2, channels.length))
  const length = channels[0]?.length ?? 0
  const bytesPerSample = 2
  const blockAlign = numChannels * bytesPerSample
  const dataSize = length * blockAlign
  const buffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(buffer)

  const writeStr = (offset: number, text: string): void => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i))
  }

  writeStr(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeStr(8, 'WAVE')
  writeStr(12, 'fmt ')
  view.setUint32(16, 16, true) // PCM chunk size
  view.setUint16(20, 1, true) // PCM format
  view.setUint16(22, numChannels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * blockAlign, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, 16, true) // bits per sample
  writeStr(36, 'data')
  view.setUint32(40, dataSize, true)

  let offset = 44
  for (let i = 0; i < length; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = clamp(channels[ch]?.[i] ?? 0, -1, 1)
      view.setInt16(offset, sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff), true)
      offset += 2
    }
  }
  return buffer
}

function makeReverbImpulse(ctx: BaseAudioContext): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * 2.5)
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate)
  let state = 0x13579bdf
  const rand = (): number => {
    state = (state + 0x6d2b79f5) | 0
    let v = Math.imul(state ^ (state >>> 15), 1 | state)
    v = (v + Math.imul(v ^ (v >>> 7), 61 | v)) ^ v
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296
  }
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch)
    for (let i = 0; i < length; i++) {
      data[i] = (rand() * 2 - 1) * (1 - i / length) ** 3.2
    }
  }
  return impulse
}

function makeDrumRoomImpulse(ctx: BaseAudioContext): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * 0.45)
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate)
  let state = 0x4d595df4
  const random = (): number => {
    state = (state + 0x6d2b79f5) | 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
  const pole = Math.exp((-2 * Math.PI * 7000) / ctx.sampleRate)
  const reflectionTimes = [0.007, 0.012, 0.019, 0.027, 0.034, 0.041]
  for (let channel = 0; channel < 2; channel++) {
    const data = impulse.getChannelData(channel)
    let filtered = 0
    for (let i = 0; i < length; i++) {
      const t = i / ctx.sampleRate
      const input = random() * 2 - 1
      filtered = (1 - pole) * input + pole * filtered
      data[i] = filtered * Math.exp(-t / 0.08) * 0.3
    }
    for (let i = 0; i < reflectionTimes.length; i++) {
      const offset = channel === 0 ? (i % 2) * 0.0007 : ((i + 1) % 2) * 0.0009
      const index = Math.min(length - 1, Math.round((reflectionTimes[i] + offset) * ctx.sampleRate))
      data[index] += (i % 2 === channel ? 1 : -1) * (0.7 / (i + 1))
    }
  }
  return impulse
}

function makeNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * 2)
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  let state = 0x2468ace1
  for (let i = 0; i < length; i++) {
    state = (state + 0x6d2b79f5) | 0
    let v = Math.imul(state ^ (state >>> 15), 1 | state)
    v = (v + Math.imul(v ^ (v >>> 7), 61 | v)) ^ v
    data[i] = (((v ^ (v >>> 14)) >>> 0) / 4294967296) * 2 - 1
  }
  return buffer
}

function prepareDrumSample(ctx: BaseAudioContext, source: AudioBuffer): AudioBuffer {
  const channels = Math.min(2, Math.max(1, source.numberOfChannels))
  let first = source.length
  for (let i = 0; i < source.length; i++) {
    for (let ch = 0; ch < channels; ch++) {
      const value = Math.abs(source.getChannelData(ch)[i] ?? 0)
      if (first === source.length && value > 0.001) first = i
    }
  }
  const trim = Math.max(0, first === source.length ? 0 : first - Math.round(source.sampleRate * 0.001))
  const length = Math.max(1, Math.min(source.length - trim, Math.floor(source.sampleRate * 4)))
  const prepared = ctx.createBuffer(channels, length, source.sampleRate)
  let peak = 0
  for (let ch = 0; ch < channels; ch++) {
    const input = source.getChannelData(ch)
    const output = prepared.getChannelData(ch)
    for (let i = 0; i < length; i++) {
      output[i] = input[trim + i] ?? 0
      peak = Math.max(peak, Math.abs(output[i]))
    }
  }
  const scale = peak > 0 ? 0.9 / peak : 1
  const fade = Math.min(length, Math.ceil(source.sampleRate * 0.005))
  for (let ch = 0; ch < channels; ch++) {
    const output = prepared.getChannelData(ch)
    for (let i = 0; i < length; i++) output[i] *= scale
    for (let i = 0; i < fade; i++) output[length - fade + i] *= 1 - i / Math.max(1, fade - 1)
  }
  return prepared
}

function makeDriveCurve(driveGain: number): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(1024)
  const norm = Math.tanh(driveGain)
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1
    curve[i] = Math.tanh(x * driveGain) / norm
  }
  return curve
}

export interface BounceOptions {
  /** Export only a cycle range, or omit / null for the full song. */
  range?: CycleRange | null
  chopBuffer?: AudioBuffer | null
  drumSamples?: ReadonlyMap<string, AudioBuffer>
  sampleRate?: number
}

export interface BounceResult {
  wav: ArrayBuffer
  durationSec: number
  peakDb: number
}

export async function bounceSongToWav(song: SongData, opts: BounceOptions = {}): Promise<BounceResult> {
  const songEndStep = song.clips.reduce((max, c) => Math.max(max, c.start + c.length), 0)
  const startStep = opts.range && opts.range.end > opts.range.start ? Math.max(0, Math.floor(opts.range.start)) : 0
  const endStep = opts.range && opts.range.end > opts.range.start ? Math.floor(opts.range.end) : songEndStep
  if (endStep <= startStep) {
    throw new Error('This song has no clips to export yet — add some clips to the timeline first.')
  }

  const bpm = clamp(song.bpm, 40, 240)
  const swing = clamp(song.swing, 0, 0.6)
  const stepDuration = 60 / bpm / 4
  const musicSeconds = (endStep - startStep) * stepDuration
  const totalSeconds = musicSeconds + TAIL_SECONDS
  const sampleRate = opts.sampleRate ?? 44100
  const frameCount = Math.ceil(totalSeconds * sampleRate)

  const ctx = new OfflineAudioContext(2, frameCount, sampleRate)
  const noiseBuffer = makeNoiseBuffer(ctx)

  // Master bus with gentle transparent limiter so long dense arrangements never clip.
  const studioMaster = ctx.createGain()
  studioMaster.gain.value = 0.85
  const limiter = ctx.createDynamicsCompressor()
  limiter.threshold.value = -1.5
  limiter.knee.value = 3
  limiter.ratio.value = 12
  limiter.attack.value = 0.002
  limiter.release.value = 0.08
  studioMaster.connect(limiter).connect(ctx.destination)

  // Shared studio reverb & tempo-synced stereo ping-pong delay.
  const reverbInput = ctx.createGain()
  const convolver = ctx.createConvolver()
  convolver.buffer = makeReverbImpulse(ctx)
  const reverbReturn = ctx.createGain()
  reverbReturn.gain.value = 0.62
  reverbInput.connect(convolver).connect(reverbReturn).connect(studioMaster)

  const delayInput = ctx.createGain()
  const delayLeft = ctx.createDelay(4)
  const delayRight = ctx.createDelay(4)
  const dottedEighth = (60 / bpm) * 0.75
  delayLeft.delayTime.value = dottedEighth * 0.99
  delayRight.delayTime.value = dottedEighth * 1.01
  const leftPan = ctx.createStereoPanner()
  const rightPan = ctx.createStereoPanner()
  leftPan.pan.value = -0.65
  rightPan.pan.value = 0.65
  const delayReturn = ctx.createGain()
  delayReturn.gain.value = 0.56
  const feedbackLeft = ctx.createGain()
  const feedbackRight = ctx.createGain()
  feedbackLeft.gain.value = 0.35
  feedbackRight.gain.value = 0.35
  const lpL = ctx.createBiquadFilter()
  const lpR = ctx.createBiquadFilter()
  lpL.type = 'lowpass'
  lpR.type = 'lowpass'
  lpL.frequency.value = 4000
  lpR.frequency.value = 4000
  delayInput.connect(delayLeft)
  delayInput.connect(delayRight)
  delayLeft.connect(leftPan).connect(delayReturn)
  delayRight.connect(rightPan).connect(delayReturn)
  delayLeft.connect(lpL).connect(feedbackLeft).connect(delayRight)
  delayRight.connect(lpR).connect(feedbackRight).connect(delayLeft)
  delayReturn.connect(studioMaster)

  const soloing = song.tracks.some((t) => t.solo)
  const createBus = (volume: number, muted: boolean, panVal: number) => {
    const gain = muted ? 0 : clamp(volume, 0, 1)
    const dry = ctx.createGain()
    const pan = ctx.createStereoPanner()
    const reverb = ctx.createGain()
    const delay = ctx.createGain()
    dry.gain.value = gain
    pan.pan.value = clamp(panVal, -1, 1)
    reverb.gain.value = gain
    delay.gain.value = gain
    dry.connect(pan).connect(studioMaster)
    reverb.connect(reverbInput)
    delay.connect(delayInput)
    return { dry, pan, reverb, delay }
  }

  const drumTrack = song.tracks.find((t) => t.id === DRUM_TRACK)
  const chopTrack = song.tracks.find((t) => t.id === CHOP_TRACK)
  const drumBus = createBus(
    drumTrack?.volume ?? 0.9,
    drumTrack ? drumTrack.mute || (soloing && !drumTrack.solo) : true,
    drumTrack?.pan ?? 0
  )
  const chopBus = createBus(
    chopTrack?.volume ?? 0.9,
    chopTrack ? chopTrack.mute || (soloing && !chopTrack.solo) : true,
    chopTrack?.pan ?? 0
  )

  // Drum mix bus (punch + crunch + room).
  const drumInput = ctx.createGain()
  const drumComp = ctx.createDynamicsCompressor()
  const punch = clamp(song.kit.punch, 0, 1)
  const crunch = clamp(song.kit.crunch, 0, 1)
  drumComp.threshold.value = -4 - 26 * punch
  drumComp.ratio.value = 1 + 5 * punch
  drumComp.knee.value = 6
  drumComp.attack.value = 0.012
  drumComp.release.value = 0.09 + 0.1 * (1 - punch)
  const drumCrunch = ctx.createWaveShaper()
  drumCrunch.oversample = '2x'
  if (crunch >= 0.01) drumCrunch.curve = makeDriveCurve(1 + 5 * crunch)
  const drumMakeup = ctx.createGain()
  drumMakeup.gain.value = (1 + 0.9 * punch) / (1 + 0.6 * crunch)
  drumInput.connect(drumComp).connect(drumCrunch).connect(drumMakeup).connect(drumBus.dry)

  const drumRoomInput = ctx.createGain()
  const roomConv = ctx.createConvolver()
  roomConv.buffer = makeDrumRoomImpulse(ctx)
  const roomReturn = ctx.createGain()
  roomReturn.gain.value = 0.8
  drumRoomInput.connect(roomConv).connect(roomReturn).connect(drumBus.dry)

  // Prepare drum buffers (samples or synthesized).
  const drumBuffers = new Map<DrumVoiceId, { buffer: AudioBuffer; isSample: boolean }>()
  for (const id of DRUM_VOICES) {
    const voice = song.kit.voices[id]
    const sampleBuf = voice?.sample?.path ? opts.drumSamples?.get(voice.sample.path) : undefined
    if (sampleBuf) {
      drumBuffers.set(id, { buffer: prepareDrumSample(ctx, sampleBuf), isSample: true })
    } else {
      const rendered = renderDrum(id, voice ?? {
        model: DRUM_MODELS[id][0],
        sample: null,
        tune: 0,
        decay: 1,
        tone: 0.5,
        drive: 0,
        level: 0.8,
        pan: 0,
        reverb: 0.1
      }, sampleRate)
      const buf = ctx.createBuffer(1, rendered.length, sampleRate)
      buf.getChannelData(0).set(rendered)
      drumBuffers.set(id, { buffer: buf, isSample: false })
    }
  }

  // Prepare synth instruments.
  const synths = new Map<string, SynthInstrument>()
  for (const track of song.tracks) {
    if (track.kind !== 'synth') continue
    const muted = track.mute || (soloing && !track.solo)
    const bus = createBus(track.volume, muted, track.pan ?? 0)
    const synth = new SynthInstrument(ctx, bus, noiseBuffer)
    synth.setPatch(track.patch ?? DEFAULT_PATCH)
    synth.setBpm(bpm)
    synths.set(track.id, synth)
  }

  let openHatEnd: { gain: GainNode; source: AudioBufferSourceNode } | null = null
  let active808End: { gain: GainNode; source: AudioBufferSourceNode } | null = null
  let activeChop: { gain: GainNode; source: AudioBufferSourceNode } | null = null

  const triggerDrum = (id: DrumVoiceId, velocity: number, when: number) => {
    const entry = drumBuffers.get(id)
    if (!entry) return
    const voice = song.kit.voices[id]
    if (!voice) return
    if (id === 'hat' && openHatEnd) {
      openHatEnd.gain.gain.setValueAtTime(Math.max(EPSILON, openHatEnd.gain.gain.value), when)
      openHatEnd.gain.gain.exponentialRampToValueAtTime(EPSILON, when + 0.015)
      try { openHatEnd.source.stop(when + 0.02) } catch { /* noop */ }
      openHatEnd = null
    }
    if (id === 'bass808' && active808End) {
      active808End.gain.gain.setValueAtTime(Math.max(EPSILON, active808End.gain.gain.value), when)
      active808End.gain.gain.exponentialRampToValueAtTime(EPSILON, when + 0.02)
      try { active808End.source.stop(when + 0.025) } catch { /* noop */ }
      active808End = null
    }

    const source = ctx.createBufferSource()
    source.buffer = entry.buffer
    const output = ctx.createGain()
    output.gain.value = clamp(voice.level, 0, 1) * clamp(velocity, 0, 1)
    const panner = ctx.createStereoPanner()
    panner.pan.value = clamp(voice.pan, -1, 1)
    let tail: AudioNode = source
    let playbackRate = 1
    if (entry.isSample) {
      playbackRate = 2 ** (clamp(voice.tune, -24, 24) / 12)
      source.playbackRate.value = playbackRate
      const tone = clamp(voice.tone, 0, 1)
      if (tone < 0.48 || tone > 0.52) {
        const filter = ctx.createBiquadFilter()
        if (tone < 0.5) {
          filter.type = 'lowpass'
          filter.frequency.value = clamp(400 * 2 ** ((tone / 0.5) * 5.6), 20, sampleRate * 0.45)
        } else {
          filter.type = 'highshelf'
          filter.frequency.value = 3000
          filter.gain.value = ((tone - 0.5) / 0.5) * 9
        }
        tail.connect(filter)
        tail = filter
      }
      if (voice.drive >= 0.01) {
        const shaper = ctx.createWaveShaper()
        shaper.curve = makeDriveCurve(1 + voice.drive * 7)
        shaper.oversample = '2x'
        tail.connect(shaper)
        tail = shaper
      }
    }
    tail.connect(output).connect(panner)
    panner.connect(drumInput)
    const revSend = ctx.createGain()
    revSend.gain.value = clamp(voice.reverb, 0, 1)
    panner.connect(revSend).connect(drumBus.reverb)
    const roomSend = ctx.createGain()
    roomSend.gain.value = clamp(song.kit.room, 0, 1) * (id === 'kick' || id === 'bass808' ? 0.35 : 1)
    panner.connect(roomSend).connect(drumRoomInput)
    source.start(when)
    if (entry.isSample && voice.decay < 1) {
      const playedLength = entry.buffer.duration / playbackRate
      const end = when + clamp(voice.decay, 0.1, 1) * playedLength
      const hold = when + 0.7 * clamp(voice.decay, 0.1, 1) * playedLength
      output.gain.setValueAtTime(output.gain.value, hold)
      output.gain.linearRampToValueAtTime(0, end)
      source.stop(end)
    }
    if (id === 'openhat') openHatEnd = { gain: output, source }
    if (id === 'bass808') active808End = { gain: output, source }
  }

  const triggerChop = (pad: number, velocity: number, when: number) => {
    const buffer = opts.chopBuffer
    if (!buffer) return
    const beatLength = 60 / Math.max(1, song.chop.bpm)
    const rawStart = song.chop.offset + (song.chop.startBeat + pad * song.chop.sliceBeats) * beatLength
    const rawEnd = rawStart + song.chop.sliceBeats * beatLength
    const start = clamp(rawStart, 0, buffer.duration)
    const end = clamp(rawEnd, 0, buffer.duration)
    if (rawStart >= buffer.duration || end <= start) return

    if (song.chop.choke && activeChop) {
      activeChop.gain.gain.setValueAtTime(Math.max(EPSILON, activeChop.gain.gain.value), when)
      activeChop.gain.gain.exponentialRampToValueAtTime(EPSILON, when + 0.005)
      try { activeChop.source.stop(when + 0.01) } catch { /* noop */ }
      activeChop = null
    }

    const source = ctx.createBufferSource()
    source.buffer = buffer
    const tempoRate = song.chop.fitToTempo ? bpm / Math.max(1, song.chop.bpm) : 1
    const playbackRate = Math.max(0.01, tempoRate * 2 ** (song.chop.pitch / 12))
    source.playbackRate.value = playbackRate
    const gain = ctx.createGain()
    const send = ctx.createGain()
    send.gain.value = clamp(song.chop.reverb, 0, 1)
    source.connect(gain)
    gain.connect(chopBus.dry)
    gain.connect(send).connect(chopBus.reverb)
    const realDuration = (end - start) / playbackRate
    const fade = Math.min(Math.max(0.001, song.chop.fade), realDuration / 2)
    const level = Math.max(EPSILON, clamp(velocity, 0, 1))
    gain.gain.setValueAtTime(EPSILON, when)
    gain.gain.exponentialRampToValueAtTime(level, when + fade)
    gain.gain.setValueAtTime(level, Math.max(when + fade, when + realDuration - fade))
    gain.gain.exponentialRampToValueAtTime(EPSILON, when + realDuration)
    source.start(when, start, end - start)
    source.stop(when + realDuration + 0.01)
    activeChop = { gain, source }
  }

  // Schedule every step in [startStep, endStep).
  const trackById = new Map(song.tracks.map((t) => [t.id, t]))
  for (let step = startStep; step < endStep; step++) {
    const baseTime = (step - startStep) * stepDuration
    const when = baseTime + (step % 2 === 1 ? swing * stepDuration : 0)
    if (step % 4 === 0) {
      for (const synth of synths.values()) synth.pump(when, 60 / bpm)
    }
    for (const clip of song.clips) {
      if (clip.length <= 0 || step < clip.start || step >= clip.start + clip.length) continue
      const track = trackById.get(clip.trackId)
      const pattern: Pattern | undefined = song.patterns[clip.patternId]
      if (!track || !pattern || pattern.kind !== track.kind) continue
      const patLen = pattern.bars * STEPS_PER_BAR
      if (patLen <= 0) continue
      const local = (((step - clip.start + clip.offset) % patLen) + patLen) % patLen
      const remaining = clip.start + clip.length - step

      if (pattern.kind === 'drums') {
        for (const id of DRUM_VOICES) {
          const velocity = pattern.drums[id]?.[local] ?? 0
          if (velocity <= 0) continue
          const req = pattern.rolls?.[id]?.[local] ?? 1
          const roll = Number.isInteger(req) && req >= 2 ? Math.min(4, req) : 1
          for (let hit = 0; hit < roll; hit++) {
            const offsetSteps = hit / roll
            if (offsetSteps >= remaining) break
            triggerDrum(id, hit === 0 ? velocity : velocity * 0.85, when + offsetSteps * stepDuration)
          }
        }
      } else if (pattern.kind === 'chops') {
        for (let pad = 0; pad < pattern.chops.length; pad++) {
          const velocity = pattern.chops[pad]?.[local] ?? 0
          if (velocity > 0) triggerChop(pad, velocity, when)
        }
      } else {
        const synth = synths.get(track.id)
        if (!synth) continue
        for (const n of pattern.notes) {
          if (n.step !== local) continue
          const noteSteps = Math.min(Math.max(1, n.length), remaining)
          synth.playNote(n.note, n.velocity, when, noteSteps * stepDuration * 0.98)
        }
      }
    }
  }

  const rendered = await ctx.startRendering()
  const left = rendered.getChannelData(0)
  const right = rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : left
  let peak = 0
  for (let i = 0; i < left.length; i++) {
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]))
  }
  const peakDb = peak > 0 ? Math.round(20 * Math.log10(peak) * 10) / 10 : -Infinity
  return {
    wav: encodeWav([left, right], rendered.sampleRate),
    durationSec: rendered.duration,
    peakDb
  }
}
