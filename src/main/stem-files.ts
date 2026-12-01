/**
 * Which stem each audio-separator output file holds. Files are named
 * "<track>_(<Stem>)_<model>.wav"; models differ in the stem names and case.
 */

/** Every stem a track can have, in the order decks load them. Lead vocals come
 *  first, then plain vocals: the deck routes stem 0 through autotune. */
export const STEM_KEYS = [
  'lead',
  'vocals',
  'backing',
  'drums',
  'bass',
  'guitar',
  'piano',
  'other',
  'instrumental'
] as const

export type StemKey = (typeof STEM_KEYS)[number]
export type StemResult = Partial<Record<StemKey, string>>

/** Stems the main separation can produce, by the name in the file. */
const MAIN_STEMS: Record<string, StemKey> = {
  vocals: 'vocals',
  drums: 'drums',
  bass: 'bass',
  guitar: 'guitar',
  piano: 'piano',
  other: 'other',
  instrumental: 'instrumental'
}

/** The karaoke model splits a vocal stem into the lead ("Vocals") and
 *  everything else, which on a vocal stem is the backing vocals. */
const VOCAL_SPLIT_STEMS: Record<string, StemKey> = {
  vocals: 'lead',
  instrumental: 'backing',
  karaoke: 'backing'
}

/** The last "_(Stem)_" group: a vocal-split file keeps the first pass's group too. */
const STEM_NAME_RE = /_\(([^()]+)\)_[^()/]*\.(?:wav|flac|mp3)$/i

export function stemKeyForFile(file: string, pass: 'main' | 'vocal-split'): StemKey | null {
  const match = STEM_NAME_RE.exec(file)
  if (!match) return null
  const name = match[1].toLowerCase()
  const table = pass === 'main' ? MAIN_STEMS : VOCAL_SPLIT_STEMS
  return Object.hasOwn(table, name) ? table[name] : null
}

export function hasAnyStem(result: StemResult): boolean {
  return STEM_KEYS.some((key) => Boolean(result[key]))
}
