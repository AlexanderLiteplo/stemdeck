import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { camelot, deckKey, keyName, type KeyMatch, type MusicalKey } from '../camelot'
import { useStore } from '../state/store'

export const MATCH_TEXT: Record<KeyMatch, string> = {
  same: 'same key as',
  relative: 'relative key of',
  adjacent: 'one step on the Camelot wheel from'
}

/** A Camelot code ("8A") tinted by its place on the wheel, so neighbouring
 *  keys get neighbouring colours, as on the wheel DJs use. */
export function KeyBadge({ musicalKey, title }: { musicalKey: MusicalKey; title?: string }) {
  const code = camelot(musicalKey)
  const hue = (parseInt(code, 10) - 1) * 30
  return (
    <span
      className={`key-badge ${musicalKey.scale}`}
      style={{ '--key-hue': hue } as React.CSSProperties}
      title={title ?? keyName(musicalKey)}
    >
      {code}
    </span>
  )
}

export interface DeckKeyInfo {
  trackId: string | null
  /** The key the deck is playing now, after its key shift or tempo bend. */
  key: MusicalKey | null
}

/** Both decks' current keys. Subscribes to the few fields that change them,
 *  as primitives, so position updates don't re-render the caller. */
export function useDeckKeys(): DeckKeyInfo[] {
  const flat = useStore(
    useShallow((s) =>
      s.decks.flatMap((d) => {
        const t = d.trackId ? s.library.find((x) => x.id === d.trackId) : undefined
        return [d.trackId, t?.musicalKey ?? null, t?.musicalScale ?? null, d.keylock, d.pitch, d.tempo] as const
      })
    )
  )
  return useMemo(() => {
    const out: DeckKeyInfo[] = []
    for (let i = 0; i < flat.length; i += 6) {
      const [trackId, key, scale, keylock, pitch, tempo] = flat.slice(i, i + 6) as [
        string | null,
        number | null,
        'major' | 'minor' | null,
        boolean,
        number,
        number
      ]
      const base = key !== null && scale !== null ? { key, scale } : null
      out.push({ trackId, key: deckKey(base, { keylock, pitch, tempo }) })
    }
    return out
  }, [flat])
}
