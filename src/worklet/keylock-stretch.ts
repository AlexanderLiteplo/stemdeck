/**
 * One keylock pipeline: Signalsmith Stretch time-stretching a stereo source
 * with zero latency. The stretcher delays its output by inputLatency source
 * samples plus outputLatency output samples; a deck has the whole track in
 * memory, so it reads that far ahead of the audible position instead.
 */
import type { StretchWasm } from 'virtual:signalsmith-core'

/** Largest number of source samples fed per call (128 output frames at the
 *  fastest tempo, plus one tempo change's worth of lead adjustment). */
const MAX_INPUT = 8192

/** Partials above this aren't transposed; keeps cymbals and air natural. */
const TONALITY_HZ = 8000

export class KeylockStretch {
  private readonly inputLatency: number
  private readonly outputLatency: number
  private readonly bufferPtr: number

  constructor(
    private readonly wasm: StretchWasm,
    private readonly sampleRate: number
  ) {
    wasm._presetDefault(2, sampleRate)
    this.inputLatency = wasm._inputLatency()
    this.outputLatency = wasm._outputLatency()
    this.bufferPtr = wasm._setBuffers(2, MAX_INPUT)
  }

  /** How far (in source samples) the read head runs ahead of what's heard. */
  lead(tempo: number): number {
    return this.inputLatency + this.outputLatency * tempo
  }

  /** Samples of history `prime` needs before the read head. */
  get primeLength(): number {
    return this.inputLatency + this.outputLatency
  }

  get maxInput(): number {
    return MAX_INPUT
  }

  /** Input buffers to fill before `prime` or `process` (left, right). The
   *  views are re-created each call: WASM memory can be replaced if it grows. */
  inputs(): [Float32Array, Float32Array] {
    const memory = this.wasm.HEAP8.buffer
    return [
      new Float32Array(memory, this.bufferPtr, MAX_INPUT),
      new Float32Array(memory, this.bufferPtr + MAX_INPUT * 4, MAX_INPUT)
    ]
  }

  private outputs(): [Float32Array, Float32Array] {
    const memory = this.wasm.HEAP8.buffer
    return [
      new Float32Array(memory, this.bufferPtr + MAX_INPUT * 8, MAX_INPUT),
      new Float32Array(memory, this.bufferPtr + MAX_INPUT * 12, MAX_INPUT)
    ]
  }

  /** Restart from new audio: the first `primeLength` input samples are the
   *  history up to the read head. Output is valid from the next `process`. */
  prime(tempo: number, semitones: number): void {
    this.wasm._setTransposeSemitones(semitones, TONALITY_HZ / this.sampleRate)
    this.wasm._seek(this.primeLength, tempo)
  }

  /** Stretch `inputCount` fed samples into `frames` output frames. */
  process(inputCount: number, frames: number, semitones: number, outL: Float32Array, outR: Float32Array): void {
    this.wasm._setTransposeSemitones(semitones, TONALITY_HZ / this.sampleRate)
    this.wasm._process(inputCount, frames)
    const [l, r] = this.outputs()
    outL.set(l.subarray(0, frames))
    outR.set(r.subarray(0, frames))
  }
}
