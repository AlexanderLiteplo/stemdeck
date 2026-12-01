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
