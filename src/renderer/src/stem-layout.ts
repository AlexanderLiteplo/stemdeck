import type { StemPaths } from './types'

/** Deck order. The deck routes stem 0 through autotune, so the lead vocal
 *  (or the whole vocal when it wasn't split) comes first. */
const DECK_ORDER: { key: keyof StemPaths; label: string }[] = [
  { key: 'lead', label: 'Lead' },
  { key: 'vocals', label: 'Vocals' },
  { key: 'backing', label: 'Backing' },
  { key: 'drums', label: 'Drums' },
  { key: 'bass', label: 'Bass' },
  { key: 'guitar', label: 'Guitar' },
  { key: 'piano', label: 'Piano' },
  { key: 'other', label: 'Other' },
  { key: 'instrumental', label: 'Instrumental' }
]

/** The stems a deck plays. Lead + backing replace the full vocal they were
 *  split from, so the vocals aren't heard twice. */
export function deckStems(stems: StemPaths): { name: string; path: string }[] {
  const split = Boolean(stems.lead && stems.backing)
  return DECK_ORDER.filter(({ key }) => stems[key] && !(split && key === 'vocals')).map(({ key, label }) => ({
    name: label,
    path: stems[key]!
  }))
}

/** True when splitting again with the current settings would give this track
 *  stems it lacks: the 6-stem model's guitar and piano, or lead/backing vocals. */
export function stemsOutdated(stems: StemPaths, modelStemCount: number, splitVocals: boolean): boolean {
  if (modelStemCount >= 6 && !stems.guitar && !stems.piano) return true
  return splitVocals && Boolean(stems.vocals) && !stems.lead
}
