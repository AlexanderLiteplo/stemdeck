/** Pure timeline maths for clips, sections, and long-song arrangement operations. Positions are 16th-note steps. */
import {
  CHOP_PADS,
  DRUM_VOICES,
  LOOP_STEPS,
  MAX_STEPS,
  STEPS_PER_BAR,
  type ChopPattern,
  type Clip,
  type DrumPattern,
  type NotePattern,
  type Pattern,
  type PatternBars,
  type SongSection,
  type SynthNote
} from './types'

export const clipEnd = (clip: Clip): number => clip.start + clip.length

/**
 * Pattern offsets only matter modulo the pattern length, and every pattern
 * length (1, 2, 4 or 8 bars) divides LOOP_STEPS, so offsets wrap cleanly there.
 */
const wrapOffset = (offset: number): number => ((offset % LOOP_STEPS) + LOOP_STEPS) % LOOP_STEPS

/** Cut `clip` at timeline step `at`. Returns null unless `at` falls strictly inside it. */
export function splitClip(clip: Clip, at: number, rightId: string): [Clip, Clip] | null {
  if (at <= clip.start || at >= clipEnd(clip)) return null
  const cut = at - clip.start
  return [
    { ...clip, length: cut },
    { ...clip, id: rightId, start: at, length: clip.length - cut, offset: wrapOffset(clip.offset + cut) }
  ]
}

/** Move a clip's left edge by `delta` steps, keeping its content where it was on the timeline. */
export function trimStart(clip: Clip, delta: number): Clip {
  return { ...clip, start: clip.start + delta, length: clip.length - delta, offset: wrapOffset(clip.offset + delta) }
}

/**
 * Put `placed` on the timeline, last one wins: anything else on the same track
 * that they cover is trimmed, split around them, or removed. Clips already in
 * `clips` with the same id as a placed clip are replaced by it.
 */
export function carve(clips: Clip[], placed: Clip[], newId: () => string): Clip[] {
  const placedIds = new Set(placed.map((c) => c.id))
  let rest = clips.filter((c) => !placedIds.has(c.id))
  for (const p of placed) {
    rest = rest.flatMap((c) => {
      if (c.trackId !== p.trackId || clipEnd(c) <= p.start || c.start >= clipEnd(p)) return [c]
      const parts: Clip[] = []
      if (c.start < p.start) parts.push({ ...c, length: p.start - c.start })
      if (clipEnd(c) > clipEnd(p)) {
        parts.push({
          ...c,
          id: parts.length ? newId() : c.id,
          start: clipEnd(p),
          length: clipEnd(c) - clipEnd(p),
          offset: wrapOffset(c.offset + clipEnd(p) - c.start)
        })
      }
      return parts
    })
  }
  return [...rest, ...placed]
}

/** Largest shift toward `delta` that keeps every clip at or after step 0. */
export function clampShift(clips: Clip[], delta: number): number {
  const earliest = clips.reduce((min, c) => Math.min(min, c.start), Infinity)
  return Number.isFinite(earliest) ? Math.max(delta, -earliest) : 0
}

/** Slice a clip down to the portion overlapping `[start, end)`, preserving its pattern phase. */
export function sliceClipToRange(clip: Clip, start: number, end: number, id: string): Clip | null {
  const s = Math.max(clip.start, start)
  const e = Math.min(clipEnd(clip), end)
  if (e <= s) return null
  return {
    ...clip,
    id,
    start: s,
    length: e - s,
    offset: wrapOffset(clip.offset + (s - clip.start))
  }
}

/**
 * Ripple-insert `delta` empty steps at `at`: clips crossing `at` are split, and
 * everything at or after `at` shifts right by `delta`. Sections starting at or
 * after `at` shift right; a section spanning `at` grows by `delta`.
 */
export function insertTime(
  clips: Clip[],
  sections: SongSection[],
  at: number,
  delta: number,
  newClipId: () => string
): { clips: Clip[]; sections: SongSection[] } {
  if (delta <= 0) return { clips, sections }
  const nextClips: Clip[] = []
  for (const clip of clips) {
    if (clipEnd(clip) <= at) {
      nextClips.push(clip)
    } else if (clip.start >= at) {
      nextClips.push({ ...clip, start: clip.start + delta })
    } else {
      const halves = splitClip(clip, at, newClipId())
      if (halves) {
        nextClips.push(halves[0], { ...halves[1], start: halves[1].start + delta })
      } else {
        nextClips.push(clip)
      }
    }
  }
  const nextSections = sections.map((sec) => {
    const secEnd = sec.start + sec.length
    if (secEnd <= at) return sec
    if (sec.start >= at) return { ...sec, start: sec.start + delta }
    return { ...sec, length: sec.length + delta }
  })
  return { clips: nextClips, sections: nextSections }
}

/**
 * Ripple-delete `[start, end)`: removes everything inside the range across all
 * tracks, trimming clips that cross the edges, and pulls everything after `end`
 * left by `end - start`.
 */
export function removeTime(
  clips: Clip[],
  sections: SongSection[],
  start: number,
  end: number,
  newClipId: () => string
): { clips: Clip[]; sections: SongSection[] } {
  const span = end - start
  if (span <= 0) return { clips, sections }
  const nextClips: Clip[] = []
  for (const clip of clips) {
    const cEnd = clipEnd(clip)
    if (cEnd <= start) {
      nextClips.push(clip)
    } else if (clip.start >= end) {
      nextClips.push({ ...clip, start: clip.start - span })
    } else {
      if (clip.start < start) {
        nextClips.push({ ...clip, length: start - clip.start })
      }
      if (cEnd > end) {
        nextClips.push({
          ...clip,
          id: clip.start < start ? newClipId() : clip.id,
          start,
          length: cEnd - end,
          offset: wrapOffset(clip.offset + (end - clip.start))
        })
      }
    }
  }
  const nextSections: SongSection[] = []
  for (const sec of sections) {
    const sEnd = sec.start + sec.length
    if (sEnd <= start) {
      nextSections.push(sec)
    } else if (sec.start >= end) {
      nextSections.push({ ...sec, start: sec.start - span })
    } else if (sec.start < start && sEnd > end) {
      nextSections.push({ ...sec, length: sec.length - span })
    } else if (sec.start < start) {
      const len = start - sec.start
      if (len >= STEPS_PER_BAR) nextSections.push({ ...sec, length: len })
    } else if (sEnd > end) {
      const len = sEnd - end
      if (len >= STEPS_PER_BAR) nextSections.push({ ...sec, start, length: len })
    }
  }
  return { clips: nextClips, sections: nextSections }
}

/**
 * Duplicate an entire time range `[start, end)` across all tracks right after `end`,
 * shifting everything downstream to make room. Ideal for duplicating a Verse or Chorus.
 */
export function duplicateRange(
  clips: Clip[],
  sections: SongSection[],
  start: number,
  end: number,
  newClipId: () => string,
  newSectionId: () => string,
  duplicatedSectionName?: string
): { clips: Clip[]; sections: SongSection[]; insertedClipIds: string[] } {
  const span = end - start
  if (span <= 0) return { clips, sections, insertedClipIds: [] }

  // 1. Collect copies of all clip slices inside [start, end) shifted by +span.
  const clones: Clip[] = []
  for (const clip of clips) {
    const sliced = sliceClipToRange(clip, start, end, newClipId())
    if (sliced) clones.push({ ...sliced, start: sliced.start + span })
  }

  // 2. Make room at `end` by shifting downstream clips/sections right by `span`.
  const opened = insertTime(clips, sections, end, span, newClipId)

  // 3. Also clone matching section marker if one covers [start, end).
  const sourceSection = sections.find((s) => s.start === start && s.start + s.length === end)
  const nextSections = [...opened.sections]
  if (sourceSection) {
    nextSections.push({
      id: newSectionId(),
      name: duplicatedSectionName ?? sourceSection.name,
      start: end,
      length: span,
      color: sourceSection.color
    })
    nextSections.sort((a, b) => a.start - b.start)
  }

  return {
    clips: carve(opened.clips, clones, newClipId),
    sections: nextSections,
    insertedClipIds: clones.map((c) => c.id)
  }
}

/** Nearest allowed pattern bar length (1, 2, 4, or 8) that fits `steps`. */
export function fitPatternBars(steps: number): PatternBars {
  const bars = Math.ceil(Math.max(1, steps) / STEPS_PER_BAR)
  if (bars <= 1) return 1
  if (bars <= 2) return 2
  if (bars <= 4) return 4
  return 8
}

/**
 * Join multiple clips on the same track into one new pattern (up to 8 bars)
 * and a single clip spanning them. Returns null if clips span > 8 bars or
 * belong to multiple tracks.
 */
export function mergeClips(
  selected: Clip[],
  patterns: Record<string, Pattern>,
  newPatternId: string,
  newPatternName: string,
  newClipId: string
): { pattern: Pattern; clip: Clip } | null {
  if (selected.length < 2) return null
  const trackId = selected[0].trackId
  if (!selected.every((c) => c.trackId === trackId)) return null
  const firstPattern = patterns[selected[0].patternId]
  if (!firstPattern) return null

  const sorted = [...selected].sort((a, b) => a.start - b.start)
  const rangeStart = sorted[0].start
  const rangeEnd = Math.max(...sorted.map(clipEnd))
  const totalSteps = rangeEnd - rangeStart
  if (totalSteps <= 0 || totalSteps > MAX_STEPS) return null

  const bars = fitPatternBars(totalSteps)

  if (firstPattern.kind === 'drums') {
    const drums = Object.fromEntries(
      DRUM_VOICES.map((v) => [v, Array<number>(MAX_STEPS).fill(0)])
    ) as Record<(typeof DRUM_VOICES)[number], number[]>
    const rolls: Partial<Record<(typeof DRUM_VOICES)[number], number[]>> = {}
    for (const clip of sorted) {
      const pat = patterns[clip.patternId]
      if (!pat || pat.kind !== 'drums') continue
      const patLen = pat.bars * STEPS_PER_BAR
      for (let i = 0; i < clip.length; i++) {
        const dest = clip.start - rangeStart + i
        if (dest < 0 || dest >= MAX_STEPS) continue
        const local = ((clip.offset + i) % patLen + patLen) % patLen
        for (const v of DRUM_VOICES) {
          const vel = pat.drums[v][local] ?? 0
          if (vel > 0) drums[v][dest] = vel
          const roll = pat.rolls?.[v]?.[local] ?? 0
          if (roll >= 2) {
            rolls[v] ??= Array<number>(MAX_STEPS).fill(0)
            rolls[v]![dest] = roll
          }
        }
      }
    }
    const pattern: DrumPattern = {
      id: newPatternId,
      name: newPatternName,
      trackId,
      bars,
      kind: 'drums',
      drums,
      ...(Object.keys(rolls).length ? { rolls } : {})
    }
    return {
      pattern,
      clip: { id: newClipId, trackId, patternId: newPatternId, start: rangeStart, length: totalSteps, offset: 0 }
    }
  }

  if (firstPattern.kind === 'chops') {
    const chops = Array.from({ length: CHOP_PADS }, () => Array<number>(MAX_STEPS).fill(0))
    for (const clip of sorted) {
      const pat = patterns[clip.patternId]
      if (!pat || pat.kind !== 'chops') continue
      const patLen = pat.bars * STEPS_PER_BAR
      for (let i = 0; i < clip.length; i++) {
        const dest = clip.start - rangeStart + i
        if (dest < 0 || dest >= MAX_STEPS) continue
        const local = ((clip.offset + i) % patLen + patLen) % patLen
        for (let pad = 0; pad < CHOP_PADS; pad++) {
          const vel = pat.chops[pad]?.[local] ?? 0
          if (vel > 0) chops[pad][dest] = vel
        }
      }
    }
    const pattern: ChopPattern = {
      id: newPatternId,
      name: newPatternName,
      trackId,
      bars,
      kind: 'chops',
      chops
    }
    return {
      pattern,
      clip: { id: newClipId, trackId, patternId: newPatternId, start: rangeStart, length: totalSteps, offset: 0 }
    }
  }

  const notes: SynthNote[] = []
  for (const clip of sorted) {
    const pat = patterns[clip.patternId]
    if (!pat || pat.kind !== 'synth') continue
    const patLen = pat.bars * STEPS_PER_BAR
    for (let i = 0; i < clip.length; i++) {
      const dest = clip.start - rangeStart + i
      if (dest < 0 || dest >= MAX_STEPS) continue
      const local = ((clip.offset + i) % patLen + patLen) % patLen
      const remaining = clip.length - i
      for (const n of pat.notes) {
        if (n.step !== local) continue
        const len = Math.min(n.length, remaining, MAX_STEPS - dest)
        if (len >= 1) notes.push({ step: dest, note: n.note, length: len, velocity: n.velocity })
      }
    }
  }
  const pattern: NotePattern = {
    id: newPatternId,
    name: newPatternName,
    trackId,
    bars,
    kind: 'synth',
    notes
  }
  return {
    pattern,
    clip: { id: newClipId, trackId, patternId: newPatternId, start: rangeStart, length: totalSteps, offset: 0 }
  }
}
