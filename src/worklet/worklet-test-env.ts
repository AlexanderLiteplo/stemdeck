/**
 * The AudioWorkletGlobalScope pieces deck-processor needs, so tests can run it
 * in node. Import this before the processor: it captures the registered class.
 */
type ProcessorClass = new () => {
  port: { onmessage: ((e: { data: unknown }) => void) | null }
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean
  /** deck-processor: resolves once its stretcher has loaded */
  ready?: Promise<void>
}

export const registered: { processor?: ProcessorClass } = {}

const scope = globalThis as Record<string, unknown>
scope.sampleRate = 44100
scope.currentTime = 0
scope.AudioWorkletProcessor = class {
  port = { postMessage: () => undefined, onmessage: null }
}
scope.registerProcessor = (_name: string, processor: ProcessorClass) => {
  registered.processor = processor
}
