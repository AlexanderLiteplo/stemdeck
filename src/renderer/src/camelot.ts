/**
 * Harmonic mixing on the Camelot wheel. Keys are a tonic (0 = C … 11 = B)
 * plus major/minor. Two tracks mix cleanly when their Camelot codes are the
 * same, one step apart on the wheel, or the same number with the other letter.
 */

export interface MusicalKey {
  key: number
  scale: 'major' | 'minor'
}

/** How two keys relate for mixing; null when they clash. */
export type KeyMatch = 'same' | 'relative' | 'adjacent'

/** Spelled the way the keys are usually written: C# minor, but Db major. */
const MAJOR_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
const MINOR_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B']

const mod12 = (n: number): number => ((n % 12) + 12) % 12

/** Position on the wheel, 1–12. Each step clockwise is a fifth up (7 semitones). */
function camelotNumber({ key, scale }: MusicalKey): number {
  return mod12(key * 7 + (scale === 'minor' ? 4 : 7)) + 1
}

/** The Camelot code DJs use, e.g. "8A" for A minor. */
export function camelot(k: MusicalKey): string {
  return `${camelotNumber(k)}${k.scale === 'minor' ? 'A' : 'B'}`
}

/** A track's detected key, or null when detection hasn't run or failed. */
export function trackKey(track: { musicalKey: number | null; musicalScale: 'major' | 'minor' | null }): MusicalKey | null {
  return track.musicalKey !== null && track.musicalScale !== null ? { key: track.musicalKey, scale: track.musicalScale } : null
}

/** The key a deck is playing right now, after its key shift or tempo bend. */
export function deckKey(
  track: MusicalKey | null,
  deck: { keylock: boolean; pitch: number; tempo: number }
): MusicalKey | null {
  return track ? shiftKey(track, deckKeyShift(deck)) : null
}

export function keyName({ key, scale }: MusicalKey): string {
  return scale === 'minor' ? `${MINOR_NAMES[mod12(key)]} min` : `${MAJOR_NAMES[mod12(key)]} maj`
}

export function shiftKey({ key, scale }: MusicalKey, semitones: number): MusicalKey {
  return { key: mod12(key + semitones), scale }
}

export function keyMatch(a: MusicalKey, b: MusicalKey): KeyMatch | null {
  const na = camelotNumber(a)
  const nb = camelotNumber(b)
  if (a.scale !== b.scale) return na === nb ? 'relative' : null
  if (na === nb) return 'same'
  return mod12(na - nb) === 1 || mod12(nb - na) === 1 ? 'adjacent' : null
}

/** Semitones a deck shifts its track's key by: the key-shift control under
 *  keylock, otherwise the tempo fader, which bends pitch like a record. */
export function deckKeyShift(deck: { keylock: boolean; pitch: number; tempo: number }): number {
  if (deck.keylock) return deck.pitch
  return Math.round(12 * Math.log2(deck.tempo)) || 0
}

const MATCH_RANK: Record<KeyMatch, number> = { same: 0, relative: 1, adjacent: 2 }

/** The smallest key shift (−6…+6 semitones) that makes `track` mix with
 *  `target`, preferring a closer match when two shifts are equally far. */
export function keySyncShift(track: MusicalKey, target: MusicalKey): number | null {
  let best: { shift: number; rank: number } | null = null
  for (let distance = 0; distance <= 6; distance++) {
    for (const shift of distance === 0 ? [0] : [-distance, distance]) {
      const match = keyMatch(shiftKey(track, shift), target)
      if (match === null) continue
      const rank = MATCH_RANK[match]
      if (!best || rank < best.rank) best = { shift, rank }
    }
    if (best) return best.shift
  }
  return null
}
