/**
 * Run with `npm test`. Plain assertions, no test framework: the file is bundled
 * with esbuild and executed by node, and throws on the first failure.
 */
import { registered } from './worklet-test-env'
import './deck-processor'

let checks = 0
function near(actual: number, expected: number, what: string): void {
  checks += 1
  if (!Number.isFinite(actual) || Math.abs(actual - expected) > 0.05) {
    throw new Error(`check ${checks} failed (${what}): got ${actual}, expected ${expected}`)
  }
}

/** Play `gains.length` stems, where stem s is a constant (s + 1), and return
 *  the settled mix, so the output shows exactly which gains were applied. */
function mix(gains: number[]): number {
  const proc = new registered.processor!()
  const send = (data: unknown) => proc.port.onmessage!({ data })
  const length = 44100
  send({
    type: 'load',
    stems: gains.map((_, s) => ({ l: new Float32Array(length).fill(s + 1), r: new Float32Array(length).fill(s + 1) }))
  })
  gains.forEach((value, index) => send({ type: 'stemGain', index, value }))
  send({ type: 'play' })
  const out = [
    [new Float32Array(128), new Float32Array(128)],
    [new Float32Array(128), new Float32Array(128)]
  ]
  for (let i = 0; i < 200; i++) proc.process([], out)
  return out[0][0][127]
}

near(mix([1, 0, 1, 1]), 1 + 3 + 4, '4 stems, second muted')
// lead, backing, drums, bass, guitar, piano, other: more than the old fixed 4
near(mix([1, 1, 1, 1, 1, 1, 0]), 1 + 2 + 3 + 4 + 5 + 6, '7 stems, last muted')
near(mix([0, 1, 1, 1, 1, 1, 1, 1, 0.5]), 2 + 3 + 4 + 5 + 6 + 7 + 8 + 4.5, '9 stems')
near(mix([1]), 1, 'mix only')

console.log(`deck-processor: ${checks} checks passed`)

// ---------- Keylock ----------

const SR = 44100

/** Run a processor over `source` (mono, used for both channels) with the
 *  given settings, returning the left output. `steps` changes settings at
 *  given output frames. */
async function render(
  source: Float32Array,
  frames: number,
  settings: Record<string, unknown>[],
  steps: { at: number; msgs: Record<string, unknown>[] }[] = []
): Promise<Float32Array> {
  const proc = new registered.processor!()
  await proc.ready
  const send = (data: unknown) => proc.port.onmessage!({ data })
  send({ type: 'load', stems: [{ l: source, r: source }] })
  settings.forEach(send)
  send({ type: 'play' })
  const out = new Float32Array(frames)
  const o = [
    [new Float32Array(128), new Float32Array(128)],
    [new Float32Array(128), new Float32Array(128)]
  ]
  for (let f = 0; f < frames; f += 128) {
    for (const step of steps) if (step.at === f) step.msgs.forEach(send)
    proc.process([], o)
    out.set(o[0][0].subarray(0, Math.min(128, frames - f)), f)
  }
  return out
}

function check(ok: boolean, what: string): void {
  checks += 1
  if (!ok) throw new Error(`check ${checks} failed: ${what}`)
}

// Music-like test signal: a few partials with a slow envelope.
const music = new Float32Array(SR * 4)
for (let i = 0; i < music.length; i++) {
  const t = i / SR
  music[i] = 0.3 * Math.sin(2 * Math.PI * 220 * t) + 0.2 * Math.sin(2 * Math.PI * 331 * t) * Math.sin(Math.PI * t)
}

// Keylock with nothing changed plays the track bit for bit: it used to run
// every sample through the stretcher (SNR ~1 dB on real songs).
{
  const off = await render(music, SR, [{ type: 'keylock', enabled: false }])
  const on = await render(music, SR, [{ type: 'keylock', enabled: true }])
  check(on.every((v, i) => v === off[i]), 'keylock at 0% / 0 st is identical to keylock off')
}

// Stretched audio stays in time: clicks every 0.25 s, played at +5% tempo,
// must come out every 0.25 / 1.05 s, with no added latency.
{
  const clicks = new Float32Array(SR * 4)
  const every = SR / 4
  for (let k = 1; k * every < clicks.length; k++) for (let j = 0; j < 32; j++) clicks[k * every + j] = 0.8 * Math.sin((Math.PI * j) / 32)
  const tempo = 1.05
  const out = await render(clicks, Math.floor(SR * 3), [{ type: 'keylock', enabled: true }, { type: 'tempo', value: tempo }])
  check(out.every(Number.isFinite), 'stretched output is finite')
  for (let k = 2; k <= 10; k++) {
    const expected = (k * every) / tempo
    let peak = 0
    let at = -1
    for (let i = Math.floor(expected - SR * 0.03); i < expected + SR * 0.03; i++) {
      if (Math.abs(out[i]) > peak) {
        peak = Math.abs(out[i])
        at = i
      }
    }
    check(peak > 0.2 && Math.abs(at - expected) < SR * 0.004, `click ${k} at ${at}, expected ${expected.toFixed(0)} (±4 ms), peak ${peak.toFixed(2)}`)
  }
}

// Key shift: +12 semitones under keylock doubles a tone's frequency.
{
  const tone = new Float32Array(SR * 3)
  for (let i = 0; i < tone.length; i++) tone[i] = 0.5 * Math.sin((2 * Math.PI * 300 * i) / SR)
  const out = await render(tone, SR * 2, [{ type: 'keylock', enabled: true }, { type: 'pitch', semitones: 12 }])
  let crossings = 0
  for (let i = SR / 2 + 1; i < SR * 1.5; i++) if (out[i - 1] < 0 && out[i] >= 0) crossings++
  check(Math.abs(crossings - 600) < 12, `+12 st turns 300 Hz into ~600 Hz (got ${crossings})`)
}

// Moving in and out of the stretcher mid-play never clicks: the largest
// sample-to-sample step stays near what the smooth source itself has.
{
  const at = (s: number) => Math.round((s * SR) / 128) * 128
  const out = await render(music, SR * 3, [{ type: 'keylock', enabled: true }], [
    { at: at(0.5), msgs: [{ type: 'tempo', value: 1.03 }] },
    { at: at(1.2), msgs: [{ type: 'tempo', value: 1 }] },
    { at: at(1.9), msgs: [{ type: 'pitch', semitones: 2 }] },
    { at: at(2.4), msgs: [{ type: 'pitch', semitones: 0 }] }
  ])
  let sourceStep = 0
  for (let i = 1; i < music.length; i++) sourceStep = Math.max(sourceStep, Math.abs(music[i] - music[i - 1]))
  let worst = 0
  for (let i = 1; i < out.length; i++) worst = Math.max(worst, Math.abs(out[i] - out[i - 1]))
  check(out.every(Number.isFinite), 'switching output is finite')
  check(worst < sourceStep * 3, `largest step ${worst.toFixed(4)} vs source ${sourceStep.toFixed(4)}`)
}

console.log(`deck-processor keylock: ${checks} checks passed`)
