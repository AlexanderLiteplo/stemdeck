/**
 * Run with `npm test`. Verifies pure 16-bit PCM WAV encoding used by offline song bounce.
 */
import { encodeWav } from './bounce'

let checks = 0
function check(ok: boolean, message: string): void {
  checks += 1
  if (!ok) throw new Error(`bounce: ${message}`)
}

const left = new Float32Array([0, 0.5, -0.5, 1.5, -1.5])
const right = new Float32Array([0, -0.25, 0.25, 1, -1])
const wav = encodeWav([left, right], 44100)
const view = new DataView(wav)

const str = (offset: number, len: number) =>
  Array.from({ length: len }, (_, i) => String.fromCharCode(view.getUint8(offset + i))).join('')

check(wav.byteLength === 44 + 5 * 2 * 2, `unexpected byteLength ${wav.byteLength}`)
check(str(0, 4) === 'RIFF', 'missing RIFF header')
check(str(8, 4) === 'WAVE', 'missing WAVE header')
check(str(12, 4) === 'fmt ', 'missing fmt chunk')
check(view.getUint16(20, true) === 1, 'format should be PCM (1)')
check(view.getUint16(22, true) === 2, 'channel count should be 2')
check(view.getUint32(24, true) === 44100, 'sampleRate should be 44100')
check(view.getUint16(34, true) === 16, 'bit depth should be 16')
check(str(36, 4) === 'data', 'missing data chunk')
check(view.getUint32(40, true) === 5 * 2 * 2, 'data byte size mismatch')

// Sample checks (clamped + signed 16-bit LE)
check(view.getInt16(44, true) === 0, 'frame 0 L')
check(view.getInt16(46, true) === 0, 'frame 0 R')
check(view.getInt16(48, true) === Math.round(0.5 * 0x7fff), 'frame 1 L')
check(view.getInt16(50, true) === Math.round(-0.25 * 0x8000), 'frame 1 R')
check(view.getInt16(56, true) === 0x7fff, 'frame 3 L clamped to +1')
check(view.getInt16(60, true) === -0x8000, 'frame 4 L clamped to -1')

console.log(`bounce: ${checks} checks passed`)
