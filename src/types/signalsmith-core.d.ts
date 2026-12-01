/** The Signalsmith Stretch WASM module (see scripts/signalsmith-core.mjs). One
 *  module holds one stretcher, so each pipeline instantiates its own. */
declare module 'virtual:signalsmith-core' {
  export interface StretchWasm {
    HEAP8: Int8Array
    _presetDefault(channels: number, sampleRate: number): void
    /** Allocates `channels` input then `channels` output buffers of `length`
     *  samples each, contiguous, and returns the byte offset of the first. */
    _setBuffers(channels: number, length: number): number
    _inputLatency(): number
    _outputLatency(): number
    _setTransposeSemitones(semitones: number, tonalityLimit: number): void
    /** Prime with `inputSamples` of history from the input buffers, so output is valid at once. */
    _seek(inputSamples: number, playbackRate: number): void
    _process(inputSamples: number, outputSamples: number): void
  }
  const factory: () => Promise<StretchWasm>
  export default factory
}
