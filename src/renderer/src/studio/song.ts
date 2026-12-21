/**
 * A song is everything that makes one track of music: its instruments,
 * patterns, timeline clips, arrangement sections, plus tempo, kit, sample and key.
 * It is the unit that undo snapshots, the song library and templates all pass around.
 */
import type { SongScale } from './chords'
import { normalizePatch } from './patch'
import { normalizeKit } from './kit'
import { DRUM_KITS, cloneKit, defaultChopSettings, demoProject, type Project } from './presets'
import {
  CHOP_PADS,
  DRUM_VOICES,
  MAX_STEPS,
  STEPS_PER_BAR,
  type ChopSettings,
  type CycleRange,
  type DrumKit,
  type Pattern,
  type PatternBars,
  type SongSection
} from './types'

export interface SongData extends Project {
  bpm: number
  swing: number
  kit: DrumKit
  chop: ChopSettings
  chopTitle: string
  /** Song key root for chord pads, 0 = C .. 11 = B. */
  songKey: number
  songScale: SongScale
  /** Stretch of the song that repeats while `cycleOn`. */
  cycle: CycleRange | null
  cycleOn: boolean
  /** Named arrangement sections along the top of the timeline (Intro, Verse, Chorus…). */
  sections: SongSection[]
}

export const SONG_KEYS = [
  'tracks',
  'patterns',
  'clips',
  'bpm',
  'swing',
  'kit',
  'chop',
  'chopTitle',
  'songKey',
  'songScale',
  'cycle',
  'cycleOn',
  'sections'
] as const satisfies readonly (keyof SongData)[]

/** Just the song fields of a larger object (the store state), by reference. */
export function pickSong(source: SongData): SongData {
  return Object.fromEntries(SONG_KEYS.map((key) => [key, source[key]])) as unknown as SongData
}

function padRow(row: number[] | undefined): number[] {
  if (Array.isArray(row) && row.length >= MAX_STEPS) return row.slice(0, MAX_STEPS)
  const out = Array<number>(MAX_STEPS).fill(0)
  if (Array.isArray(row)) {
    for (let i = 0; i < Math.min(row.length, MAX_STEPS); i++) out[i] = Number(row[i]) || 0
  }
  return out
}

function normalizeBars(bars: unknown): PatternBars {
  return bars === 1 || bars === 2 || bars === 4 || bars === 8 ? bars : 2
}

/** Upgrade saved patterns (e.g. legacy 64-step arrays → 128 steps for 8-bar support). */
function normalizePattern(pattern: Pattern): Pattern {
  const bars = normalizeBars(pattern.bars)
  if (pattern.kind === 'drums') {
    const drums = Object.fromEntries(
      DRUM_VOICES.map((v) => [v, padRow(pattern.drums?.[v])])
    ) as typeof pattern.drums
    const rolls = pattern.rolls
      ? Object.fromEntries(
          Object.entries(pattern.rolls).map(([v, row]) => [v, padRow(row)])
        )
      : undefined
    return { ...pattern, bars, drums, ...(rolls ? { rolls } : {}) }
  }
  if (pattern.kind === 'chops') {
    const chops = Array.from({ length: CHOP_PADS }, (_, i) => padRow(pattern.chops?.[i]))
    return { ...pattern, bars, chops }
  }
  return { ...pattern, bars }
}

function sanitizeSections(raw: unknown): SongSection[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(
      (s): s is SongSection =>
        typeof s === 'object' &&
        s !== null &&
        typeof (s as SongSection).id === 'string' &&
        typeof (s as SongSection).name === 'string' &&
        Number.isFinite((s as SongSection).start) &&
        Number.isFinite((s as SongSection).length) &&
        (s as SongSection).length >= STEPS_PER_BAR
    )
    .map((s) => ({
      id: s.id,
      name: s.name.trim().slice(0, 24) || 'Section',
      start: Math.max(0, Math.round(s.start / STEPS_PER_BAR) * STEPS_PER_BAR),
      length: Math.max(STEPS_PER_BAR, Math.round(s.length / STEPS_PER_BAR) * STEPS_PER_BAR),
      color: typeof s.color === 'string' && s.color ? s.color : '#7c5cff'
    }))
    .sort((a, b) => a.start - b.start)
}

/** A project is only usable when every track and clip points at a pattern of the right kind. */
function validProject(value: Partial<Project>): value is Project {
  const { tracks, patterns, clips } = value
  if (!Array.isArray(tracks) || tracks.length === 0 || !patterns || !Array.isArray(clips)) return false
  const kinds = new Map(tracks.map((t) => [t.id, t.kind]))
  return (
    tracks.every((t) => patterns[t.patternId]?.kind === t.kind) &&
    clips.every((c) => kinds.has(c.trackId) && patterns[c.patternId]?.kind === kinds.get(c.trackId))
  )
}

/**
 * Turn stored JSON back into a song. Missing settings get defaults and sounds
 * saved by older versions are normalized (newer synth modules switched off).
 * When the tracks/patterns/clips are unusable the `fallback` project is used
 * instead — or, without one, the whole thing is rejected with null.
 */
export function sanitizeSong(value: unknown, fallback?: () => Project): SongData | null {
  const saved = (typeof value === 'object' && value !== null ? value : {}) as Partial<SongData>
  const settings: Partial<SongData> = saved
  let project: Project
  if (validProject(saved)) {
    const patterns = Object.fromEntries(
      Object.entries(saved.patterns).map(([id, pat]) => [id, normalizePattern(pat)])
    )
    project = {
      tracks: saved.tracks.map((t) => ({
        ...t,
        solo: t.solo ?? false,
        pan: typeof t.pan === 'number' && Number.isFinite(t.pan) ? Math.max(-1, Math.min(1, t.pan)) : 0,
        ...(t.kind === 'synth' ? { patch: normalizePatch(t.patch) } : {})
      })),
      patterns,
      clips: saved.clips
    }
  } else if (fallback) {
    project = fallback()
  } else {
    return null
  }
  return {
    ...project,
    bpm: settings.bpm ?? 140,
    swing: settings.swing ?? 0,
    kit: settings.kit ? normalizeKit(settings.kit, DRUM_KITS) : cloneKit(DRUM_KITS[0]),
    chop: { ...defaultChopSettings(), ...settings.chop },
    chopTitle: settings.chopTitle ?? '',
    songKey: settings.songKey ?? 0,
    songScale: settings.songScale ?? 'minor',
    cycle: settings.cycle ?? null,
    cycleOn: settings.cycleOn ?? false,
    sections: sanitizeSections(settings.sections)
  }
}

/** What a brand-new install opens with. */
export function starterSong(): SongData {
  return sanitizeSong({}, demoProject) as SongData
}
