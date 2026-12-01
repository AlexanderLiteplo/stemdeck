/**
 * Deck playback processor. One instance per deck.
 *
 * Two playback paths:
 *  - Direct: linear-interpolation resampling. The tempo fader changes speed
 *    AND pitch together, like a turntable. Also used under keylock while
 *    tempo is 0% and key shift 0, where it plays the track bit for bit.
 *  - Stretch (keylock with tempo or key changed): Signalsmith Stretch, so
 *    tempo and pitch are independent. The read heads run ahead of what's
 *    heard by the stretcher's latency, so timing stays sample-accurate.
 * Switching between them crossfades over one block.
 *
 * A "track" is 1–9 stems. Stems are mixed with per-stem gains before hitting
 * the output, so stem toggles work identically in both paths.
 */
import factory from 'virtual:signalsmith-core'
import { KeylockStretch } from './keylock-stretch'

interface Stem {
  l: Float32Array
  r: Float32Array
}

interface LoadMessage {
  type: 'load'
  stems: { l: Float32Array; r: Float32Array }[]
}

type InMessage =
  | LoadMessage
  | { type: 'unload' }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'seek'; frames: number }
  | { type: 'jumpBy'; frames: number }
  | {
      /**
       * Phase-locked section jump: land at `target` plus however far the
       * audible position is into its current phrase (measured from `anchor`,
       * `phrase` frames long). Resolved here against the sample-accurate
       * position so the groove never slips. Optional loop is applied in the
       * same step so it can't wrap the read head mid-jump.
       */
      type: 'jumpSection'
      target: number
      anchor: number
      phrase: number
      loop: { enabled: boolean; start: number; end: number } | null
    }
  | { type: 'tempo'; value: number }
  | { type: 'pitch'; semitones: number }
  | { type: 'keylock'; enabled: boolean }
  | { type: 'vocalRoute'; enabled: boolean; leadSamples: number }
  | { type: 'stemGain'; index: number; value: number }
  | { type: 'loop'; enabled: boolean; start: number; end: number }

const GAIN_SMOOTHING = 0.0015 // per-frame one-pole coefficient toward target
const POSITION_POST_INTERVAL = 8 // process() blocks between position updates

class DeckProcessor extends AudioWorkletProcessor {
  private stems: Stem[] = []
  private length = 0
  private playing = false
  /** Source read head. While stretching it runs AHEAD of the audio by the stretch latency. */
  private position = 0
  /** Read head for the vocal stretch pipeline (vocal routed to autotune). */
  private positionVocal = 0
  /** Source time of the audio actually being emitted — what the UI should show. */
  private reportPos = 0
  private tempo = 1
  private pitchSemitones = 0
  private keylock = false
  private vocalRoute = false
  private vocalLeadSamples = 0
  /** One entry per loaded stem; sized on load (a track can have up to 9). */
  private stemGains: number[] = []
  private smoothedGains: number[] = []
  private loopEnabled = false
  private loopStart = 0
  private loopEnd = 0

  /** Null until the WASM loads; keylock plays direct until then. */
  private stretch: KeylockStretch | null = null
  private stretchVocal: KeylockStretch | null = null
  /** Whether the last block went through the stretcher. */
  private stretching = false
  /** The read heads must be re-placed ahead of the audible position. */
  private needsPrime = true
  /** Source samples owed to each read head: fractional tempo steps, plus the
   *  lead change when tempo moves (the lead is part input, part output latency). */
  private owed = 0
  private owedVocal = 0
  private fade = [new Float32Array(128), new Float32Array(128), new Float32Array(128), new Float32Array(128)]
  private blockCounter = 0
  /** Resolves once the stretcher is loaded (or failed to; keylock then plays direct). */
  readonly ready: Promise<void>

  constructor() {
    super()
    this.port.onmessage = (e: MessageEvent<InMessage>) => this.handleMessage(e.data)
    this.ready = Promise.all([factory(), factory()])
      .then(([main, vocal]) => {
        this.stretch = new KeylockStretch(main, sampleRate)
        this.stretchVocal = new KeylockStretch(vocal, sampleRate)
      })
      .catch(() => undefined)
  }

  private handleMessage(msg: InMessage): void {
    switch (msg.type) {
      case 'load':
        this.stems = msg.stems
        this.length = msg.stems.length > 0 ? msg.stems[0].l.length : 0
        this.position = 0
        this.reportPos = 0
        this.playing = false
        // A new track starts with every stem audible — otherwise stems muted
        // on the previous track stay silent while the UI shows them active.
        this.resetStemGains()
        this.resetStretch()
        this.postPosition(true)
        break
      case 'unload':
        this.stems = []
        this.length = 0
        this.playing = false
        this.position = 0
        this.reportPos = 0
        this.resetStemGains()
        this.resetStretch()
        break
      case 'play':
        this.playing = true
        break
      case 'pause':
        this.playing = false
        this.postPosition(true)
        break
      case 'seek':
        this.position = Math.max(0, Math.min(msg.frames, this.length - 1))
        this.reportPos = this.position
        this.resetStretch()
        this.postPosition(true)
        break
      // Relative jump computed against the worklet's own sample-accurate
      // position — avoids the stale round-trip through the UI thread.
      // Based on the AUDIBLE position, which in keylock lags the read head.
      case 'jumpBy':
        this.position = Math.max(0, Math.min(this.reportPos + msg.frames, this.length - 1))
        this.reportPos = this.position
        this.resetStretch()
        this.postPosition(true)
        break
      case 'jumpSection': {
        const into = msg.phrase > 0 ? (((this.reportPos - msg.anchor) % msg.phrase) + msg.phrase) % msg.phrase : 0
        if (msg.loop) {
          this.loopEnabled = msg.loop.enabled
          this.loopStart = msg.loop.start
          this.loopEnd = msg.loop.end
        }
        this.position = Math.max(0, Math.min(msg.target + into, this.length - 1))
        this.reportPos = this.position
        this.resetStretch()
        this.postPosition(true)
        break
      }
      case 'tempo':
        if (this.stretching && this.stretch) {
          // The lead grows with tempo; feed the difference over the next block
          // rather than jumping the read heads.
          const change = this.stretch.lead(msg.value) - this.stretch.lead(this.tempo)
          this.owed += change
          this.owedVocal += change + this.vocalLeadSamples * (msg.value - this.tempo)
        }
        this.tempo = msg.value
        break
      case 'pitch':
        this.pitchSemitones = msg.semitones
        break
      case 'keylock':
        this.keylock = msg.enabled
        // Continue from what the listener is hearing, not the read head
        this.position = this.reportPos
        this.resetStretch()
        break
      case 'vocalRoute':
        {
          const routeChanged = this.vocalRoute !== msg.enabled
          const nextLeadSamples = Number.isFinite(msg.leadSamples)
            ? Math.max(0, msg.leadSamples)
            : 0
          const leadChanged = this.vocalLeadSamples !== nextLeadSamples
          this.vocalRoute = msg.enabled
          this.vocalLeadSamples = nextLeadSamples
          if (!routeChanged && !leadChanged) break
          // The stretcher may hold audio from the old routing: rebuild from
          // the audible point so both pipelines start aligned. (The direct
          // path reads the vocal ahead on the fly.)
          if (this.stretching) {
            this.position = this.reportPos
            this.resetStretch()
          }
        }
        break
      case 'stemGain':
        if (msg.index >= 0 && msg.index < this.stemGains.length) this.stemGains[msg.index] = msg.value
        break
      case 'loop':
        this.loopEnabled = msg.enabled
        this.loopStart = msg.start
        this.loopEnd = msg.end
        break
    }
  }

  /** Snap every loaded stem back to unity — no ramp, the deck is silent at this point. */
  private resetStemGains(): void {
    this.stemGains = new Array<number>(this.stems.length).fill(1)
    this.smoothedGains = new Array<number>(this.stems.length).fill(1)
  }

  /** Re-place the read heads from the audible position before the next stretched block. */
  private resetStretch(): void {
    this.needsPrime = true
  }

  /** Keylock needs the stretcher only when tempo or key actually differ. */
  private wantsStretch(): boolean {
    return this.keylock && this.stretch !== null && (Math.abs(this.tempo - 1) > 1e-9 || this.pitchSemitones !== 0)
  }

  private wrapLoop(pos: number): number {
    if (this.loopEnabled && this.loopEnd > this.loopStart) {
      while (pos >= this.loopEnd) pos = this.loopStart + (pos - this.loopEnd)
    }
    return pos
  }

  /**
   * Mix `count` consecutive source samples from `pos` into dst, wrapping with
   * the loop when `advance` (priming reads history straight). `which` picks
   * the vocal stem, the rest, or every stem. Returns the position after.
   */
  private readMix(
    dstL: Float32Array,
    dstR: Float32Array,
    count: number,
    pos: number,
    which: 'all' | 'rest' | 'vocal',
    advance: boolean
  ): number {
    const first = which === 'rest' ? 1 : 0
    const last = which === 'vocal' ? 0 : this.stems.length - 1
    for (let i = 0; i < count; i++) {
      if (advance) pos = this.wrapLoop(pos)
      const p = Math.floor(pos)
      let l = 0
      let r = 0
      if (p >= 0 && p < this.length) {
        for (let s = first; s <= last; s++) {
          const g = advance ? this.smoothGain(s) : this.smoothedGains[s]
          l += this.stems[s].l[p] * g
          r += this.stems[s].r[p] * g
        }
      }
      dstL[i] = l
      dstR[i] = r
      pos += 1
    }
    return pos
  }

  /** Start a stretcher with the history up to `head`, so its output is valid
   *  straight away. Returns the read head. */
  private primeAt(stretch: KeylockStretch, head: number, which: 'all' | 'rest' | 'vocal'): number {
    const [inL, inR] = stretch.inputs()
    this.readMix(inL, inR, stretch.primeLength, head - stretch.primeLength, which, false)
    stretch.prime(this.tempo, this.pitchSemitones)
    return this.wrapLoop(head)
  }

  private prime(): void {
    const audible = this.reportPos
    const routeVocals = this.vocalRoute && this.stems.length > 1
    const main = this.stretch!
    this.position = this.primeAt(main, audible + main.lead(this.tempo), routeVocals ? 'rest' : 'all')
    if (routeVocals) {
      const vocal = this.stretchVocal!
      const head = audible + this.vocalLeadSamples * this.tempo + vocal.lead(this.tempo)
      this.positionVocal = this.primeAt(vocal, head, 'vocal')
    }
    this.owed = 0
    this.owedVocal = 0
    this.needsPrime = false
  }

  /** Whole source samples to feed a stretcher this block, and what's still owed. */
  private takeInput(owed: number, frames: number, max: number): [number, number] {
    const due = owed + frames * this.tempo
    const take = Math.max(0, Math.min(max, Math.floor(due)))
    return [take, due - take]
  }

  /** Stretched block. Returns false when the track ended. `probe` renders a
   *  block for a crossfade without ending the track. */
  private renderStretch(
    left: Float32Array,
    right: Float32Array,
    vocalLeft: Float32Array,
    vocalRight: Float32Array,
    frames: number,
    probe: boolean
  ): boolean {
    if (this.needsPrime) this.prime()
    const routeVocals = this.vocalRoute && this.stems.length > 1
    const main = this.stretch!
    let take: number
    ;[take, this.owed] = this.takeInput(this.owed, frames, main.maxInput)
    const [inL, inR] = main.inputs()
    this.position = this.readMix(inL, inR, take, this.position, routeVocals ? 'rest' : 'all', true)
    main.process(take, frames, this.pitchSemitones, left, right)
    if (routeVocals) {
      const vocal = this.stretchVocal!
      ;[take, this.owedVocal] = this.takeInput(this.owedVocal, frames, vocal.maxInput)
      const [vL, vR] = vocal.inputs()
      this.positionVocal = this.readMix(vL, vR, take, this.positionVocal, 'vocal', true)
      vocal.process(take, frames, this.pitchSemitones, vocalLeft, vocalRight)
    }
    const advanced = this.wrapLoop(this.reportPos + frames * this.tempo)
    if (advanced >= this.length - 1) {
      left.fill(0)
      right.fill(0)
      vocalLeft.fill(0)
      vocalRight.fill(0)
      if (!probe) this.ended()
      return false
    }
    this.reportPos = advanced
    return true
  }

  private smoothGain(stemIndex: number): number {
    const target = this.stemGains[stemIndex]
    const current = this.smoothedGains[stemIndex]
    const next = current + (target - current) * GAIN_SMOOTHING
    this.smoothedGains[stemIndex] = Math.abs(next - target) < 1e-4 ? target : next
    return this.smoothedGains[stemIndex]
  }

  private postPosition(force = false): void {
    this.blockCounter++
    if (force || this.blockCounter >= POSITION_POST_INTERVAL) {
      this.blockCounter = 0
      this.port.postMessage({ type: 'position', frames: this.reportPos, playing: this.playing })
    }
  }

  private ended(): void {
    this.playing = false
    this.position = this.length > 0 ? this.length - 1 : 0
    this.reportPos = this.position
    this.port.postMessage({ type: 'ended' })
    this.postPosition(true)
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0]
    const left = out[0]
    const right = out.length > 1 ? out[1] : out[0]
    const vocalOut = outputs[1]
    const vocalLeft = vocalOut[0]
    const vocalRight = vocalOut.length > 1 ? vocalOut[1] : vocalOut[0]
    const numFrames = left.length

    vocalLeft.fill(0)
    vocalRight.fill(0)

    if (!this.playing || this.stems.length === 0 || this.length === 0) {
      left.fill(0)
      right.fill(0)
      return true
    }

    const wants = this.wantsStretch()
    if (wants === this.stretching) {
      if (wants) this.renderStretch(left, right, vocalLeft, vocalRight, numFrames, false)
      else this.renderDirect(left, right, vocalLeft, vocalRight, numFrames, false)
    } else {
      this.switchPath(wants, left, right, vocalLeft, vocalRight, numFrames)
    }
    this.postPosition()
    return true
  }

  /**
   * Change between direct and stretched playback without a click: render the
   * old path one block ahead (then undo its effect on the play position),
   * render the new path from the same point, and crossfade between them.
   */
  private switchPath(
    stretch: boolean,
    left: Float32Array,
    right: Float32Array,
    vocalLeft: Float32Array,
    vocalRight: Float32Array,
    frames: number
  ): void {
    if (this.fade[0].length < frames) this.fade = this.fade.map(() => new Float32Array(frames))
    const [oldL, oldR, oldVL, oldVR] = this.fade.map((b) => b.subarray(0, frames))
    oldVL.fill(0)
    oldVR.fill(0)
    const audible = this.reportPos
    const gains = this.smoothedGains.slice()
    if (this.stretching) this.renderStretch(oldL, oldR, oldVL, oldVR, frames, true)
    else this.renderDirect(oldL, oldR, oldVL, oldVR, frames, true)
    this.reportPos = audible
    this.position = audible
    this.smoothedGains = gains

    this.stretching = stretch
    if (stretch) this.needsPrime = true
    const playing = stretch
      ? this.renderStretch(left, right, vocalLeft, vocalRight, frames, false)
      : this.renderDirect(left, right, vocalLeft, vocalRight, frames, false)
    if (!playing) return
    for (let i = 0; i < frames; i++) {
      const t = (i + 1) / frames
      left[i] = oldL[i] + (left[i] - oldL[i]) * t
      right[i] = oldR[i] + (right[i] - oldR[i]) * t
      vocalLeft[i] = oldVL[i] + (vocalLeft[i] - oldVL[i]) * t
      vocalRight[i] = oldVR[i] + (vocalRight[i] - oldVR[i]) * t
    }
  }

  /** Direct (turntable-style) block. Returns false when the track ended.
   *  `probe` renders a block for a crossfade without ending the track. */
  private renderDirect(
    left: Float32Array,
    right: Float32Array,
    vocalLeft: Float32Array,
    vocalRight: Float32Array,
    numFrames: number,
    probe: boolean
  ): boolean {
    const routeVocals = this.vocalRoute && this.stems.length > 1
    const rate = this.tempo
    for (let i = 0; i < numFrames; i++) {
      if (this.loopEnabled && this.position >= this.loopEnd && this.loopEnd > this.loopStart) {
        this.position = this.loopStart + (this.position - this.loopEnd)
      }
      if (this.position >= this.length - 1) {
        for (let j = i; j < numFrames; j++) {
          left[j] = 0
          right[j] = 0
        }
        if (!probe) this.ended()
        return false
      }
      const pos = Math.floor(this.position)
      const frac = this.position - pos
      let l = 0
      let r = 0
      for (let s = 0; s < this.stems.length; s++) {
        const g = this.smoothGain(s)
        const sl = this.stems[s].l
        const sr = this.stems[s].r
        if (routeVocals && s === 0) {
          // Read the vocal ahead by the autotune latency so the corrected
          // vocal comes back out in time with the rest of the mix.
          let vp = this.position + this.vocalLeadSamples * rate
          if (this.loopEnabled && this.loopEnd > this.loopStart) {
            while (vp >= this.loopEnd) vp -= this.loopEnd - this.loopStart
          }
          if (vp < this.length - 1) {
            const vpi = Math.floor(vp)
            const vfrac = vp - vpi
            vocalLeft[i] = (sl[vpi] + (sl[vpi + 1] - sl[vpi]) * vfrac) * g
            vocalRight[i] = (sr[vpi] + (sr[vpi + 1] - sr[vpi]) * vfrac) * g
          }
        } else {
          l += (sl[pos] + (sl[pos + 1] - sl[pos]) * frac) * g
          r += (sr[pos] + (sr[pos + 1] - sr[pos]) * frac) * g
        }
      }
      left[i] = l
      right[i] = r
      this.position += rate
    }
    this.reportPos = this.position
    return true
  }
}

registerProcessor('deck-processor', DeckProcessor)
