/**
 * Run with `npm test`. Plain assertions, no test framework: the file is bundled
 * with esbuild and executed by node, and throws on the first failure.
 */
import { camelot, deckKeyShift, keyMatch, keyName, keySyncShift, shiftKey, type MusicalKey } from './camelot'

let checks = 0
function equal(actual: unknown, expected: unknown): void {
  checks += 1
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`check ${checks} failed:\n  actual   ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`)
  }
}

const k = (key: number, scale: 'major' | 'minor'): MusicalKey => ({ key, scale })
const C = 0, Db = 1, D = 2, Eb = 3, E = 4, F = 5, Gb = 6, G = 7, Ab = 8, A = 9, Bb = 10, B = 11

// The whole wheel, checked against the published Camelot chart
equal(
  [Ab, Eb, Bb, F, C, G, D, A, E, B, Gb, Db].map((n) => camelot(k(n, 'minor'))),
  ['1A', '2A', '3A', '4A', '5A', '6A', '7A', '8A', '9A', '10A', '11A', '12A']
)
equal(
  [B, Gb, Db, Ab, Eb, Bb, F, C, G, D, A, E].map((n) => camelot(k(n, 'major'))),
  ['1B', '2B', '3B', '4B', '5B', '6B', '7B', '8B', '9B', '10B', '11B', '12B']
)

equal(keyName(k(A, 'minor')), 'A min')
equal(keyName(k(Gb, 'major')), 'F# maj')
equal(keyName(k(Eb, 'minor')), 'Eb min')
equal(keyName(k(Db, 'minor')), 'C# min')
equal(keyName(k(Db, 'major')), 'Db maj')
equal(keyName(k(Ab, 'minor')), 'G# min')

equal(shiftKey(k(A, 'minor'), 2), k(B, 'minor'))
equal(shiftKey(k(C, 'major'), -1), k(B, 'major'))
equal(shiftKey(k(C, 'major'), 13), k(Db, 'major'))

// Harmonic-mixing rules
equal(keyMatch(k(A, 'minor'), k(A, 'minor')), 'same') // 8A → 8A
equal(keyMatch(k(A, 'minor'), k(C, 'major')), 'relative') // 8A → 8B
equal(keyMatch(k(A, 'minor'), k(E, 'minor')), 'adjacent') // 8A → 9A
equal(keyMatch(k(A, 'minor'), k(D, 'minor')), 'adjacent') // 8A → 7A
equal(keyMatch(k(Ab, 'minor'), k(Db, 'minor')), 'adjacent') // 1A → 12A wraps
equal(keyMatch(k(A, 'minor'), k(A, 'major')), null) // parallel keys clash
equal(keyMatch(k(A, 'minor'), k(Bb, 'minor')), null) // a semitone apart clash

// What a deck is actually playing: keylock shifts by semitones; without
// keylock the tempo fader shifts pitch like a record (+6% ≈ +1 semitone).
equal(deckKeyShift({ keylock: true, pitch: 2, tempo: 1.3 }), 2)
equal(deckKeyShift({ keylock: false, pitch: 0, tempo: 1 }), 0)
equal(deckKeyShift({ keylock: false, pitch: 0, tempo: Math.pow(2, 1 / 12) }), 1)
equal(deckKeyShift({ keylock: false, pitch: 0, tempo: 0.97 }), -1) // -0.53 st rounds to -1
equal(deckKeyShift({ keylock: false, pitch: 0, tempo: 1.02 }), 0)

// Key sync: the smallest shift that makes this track mix with the target,
// preferring the same key, then relative, then adjacent at equal distance.
equal(keySyncShift(k(A, 'minor'), k(A, 'minor')), 0)
equal(keySyncShift(k(Bb, 'minor'), k(A, 'minor')), -1) // 3A → down a semitone to 8A
// F# minor → A minor target: 0 is not compatible; −2 gives E minor (9A, adjacent), +3 gives A minor (same).
// The smaller move wins.
equal(keySyncShift(k(Gb, 'minor'), k(A, 'minor')), -2)
// Already compatible (relative): no shift
equal(keySyncShift(k(C, 'major'), k(A, 'minor')), 0)
// Never more than ±6
for (let n = 0; n < 12; n++) {
  for (const scale of ['major', 'minor'] as const) {
    const s = keySyncShift(k(n, scale), k(A, 'minor'))
    if (s === null || Math.abs(s) > 6 || keyMatch(shiftKey(k(n, scale), s), k(A, 'minor')) === null) {
      throw new Error(`key sync failed for ${n} ${scale}: ${s}`)
    }
    checks += 1
  }
}

console.log(`camelot: ${checks} checks passed`)
