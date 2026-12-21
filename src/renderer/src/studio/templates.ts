/** Ready-made songs to start from. Each call builds a fresh copy with its own ids. */
import { DRUM_KITS, SYNTH_PRESETS, blankProject, cloneKit, clonePatch, defaultChopSettings, newPattern, uid } from './presets'
import { writeDrumRows, type DrumRows } from './drumtext'
import type { SongData } from './song'
import {
  DRUM_TRACK,
  STEPS_PER_BAR,
  type Clip,
  type DrumPattern,
  type NotePattern,
  type Pattern,
  type PatternBars,
  type SongSection,
  type StudioTrack,
  type SynthNote
} from './types'

const preset = (name: string) => clonePatch(SYNTH_PRESETS.find((p) => p.name === name) ?? SYNTH_PRESETS[0])
const kit = (name: string) => cloneKit(DRUM_KITS.find((k) => k.name === name) ?? DRUM_KITS[0])

const makeSection = (name: string, startBar: number, bars: number, color: string): SongSection => ({
  id: uid('sec'),
  name,
  start: startBar * STEPS_PER_BAR,
  length: bars * STEPS_PER_BAR,
  color
})

/** Three empty tracks at 140 BPM. */
export function blankSong(): SongData {
  return {
    ...blankProject(),
    bpm: 140,
    swing: 0,
    kit: kit(DRUM_KITS[0].name),
    chop: defaultChopSettings(),
    chopTitle: '',
    songKey: 0,
    songScale: 'minor',
    cycle: null,
    cycleOn: false,
    sections: []
  }
}

/** Empty tracks pre-marked with a full 64-bar GarageBand-style song structure. */
export function blueprintSong(): SongData {
  return {
    ...blankSong(),
    bpm: 124,
    sections: [
      makeSection('Intro', 0, 8, '#39c5ff'),
      makeSection('Verse 1', 8, 16, '#7c5cff'),
      makeSection('Chorus 1', 24, 8, '#2ee66b'),
      makeSection('Verse 2', 32, 8, '#7c5cff'),
      makeSection('Bridge', 40, 8, '#ffd23c'),
      makeSection('Chorus 2', 48, 8, '#2ee66b'),
      makeSection('Outro', 56, 8, '#ff7a39')
    ]
  }
}

function drumPattern(id: string, name: string, bars: PatternBars, rows: DrumRows, label?: string): DrumPattern {
  const p = writeDrumRows(newPattern('drums', DRUM_TRACK, name, bars, id) as DrumPattern, rows)
  if (label) p.label = label
  return p
}

function notePattern(
  id: string,
  trackId: string,
  name: string,
  bars: PatternBars,
  notes: [step: number, note: number, length: number, velocity?: number][],
  label?: string
): NotePattern {
  const pattern = newPattern('synth', trackId, name, bars, id) as NotePattern
  pattern.notes = notes.map(([step, note, length, velocity = 0.8]): SynthNote => ({ step, note, length, velocity }))
  if (label) pattern.label = label
  return pattern
}

const synthTrack = (
  id: string,
  name: string,
  patch: string,
  volume: number,
  patternId: string,
  pan = 0,
  color?: string
): StudioTrack => ({
  id,
  kind: 'synth',
  name,
  volume,
  pan,
  mute: false,
  solo: false,
  color,
  patternId,
  patch: preset(patch)
})

const makeClip = (trackId: string, patternId: string, bar: number, bars: number, steps = bars * STEPS_PER_BAR): Clip => ({
  id: uid('clip'),
  trackId,
  patternId,
  start: bar * STEPS_PER_BAR,
  length: steps,
  offset: 0
})

/**
 * A 36-bar jungle sketch at 165 BPM in F minor: pad intro, a drop built on the
 * Amen-break rhythm with a chopped fill every fourth bar, a breakdown with a
 * beat of silence before the second drop.
 */
export function jungleSong(): SongData {
  const base = blankProject()
  const chops = base.tracks[1]
  const bass = uid('synth')
  const pad = uid('synth')
  const stab = uid('synth')
  const id = { amen: uid('pat'), fill: uid('pat'), intro: uid('pat'), bass: uid('pat'), pad: uid('pat'), stab: uid('pat') }

  const patterns: Pattern[] = [
    drumPattern(id.amen, 'A', 4, {
      kick: 'x.x.......xx.... x.x.......xx.... x.x.......x..... ..xx......x.....',
      snare: '....x..o.o..x..o ....x..o.o..x..o ....x..o.o....x. .o..x..o.o....x.',
      hat: 'x.x.x.x.x.x.x.x. x.x.x.x.x.x.x.x. x.x.x.x.x.x.x.x. x.x.x.x.x.x.x.x.',
      crash: '................ ................ ................ ..........m.....'
    }, 'Amen Break'),
    drumPattern(id.fill, 'B', 2, {
      kick: 'x.x.....x.x..... x.x...x...x.....',
      snare: '....x..o....x.oo ....x..o.o..omxx',
      hat: 'x.x.x.x.x.x.x.x. x.x.x.x.x.x.....',
      perc: '......o...o..... ................',
      openhat: '..............m. ................'
    }, 'Snare Fill'),
    drumPattern(id.intro, 'C', 2, {
      kick: 'x............... x.........x.....',
      hat: 'x.x.x.x.x.x.x.x. x.x.x.x.x.x.x.x.',
      perc: '....o.......o... ....o.......o.o.',
      openhat: '......m.......m. ......m.......m.'
    }, 'Intro Hats'),
    notePattern(id.bass, bass, 'A', 4, [
      [0, 29, 10], [10, 29, 2], [12, 32, 4],
      [16, 29, 12], [28, 27, 4],
      [32, 29, 10], [42, 29, 2], [44, 36, 4],
      [48, 34, 8], [56, 32, 8]
    ], 'Reese Line'),
    notePattern(id.pad, pad, 'A', 4, [
      ...[53, 56, 60, 63, 67].map((note): [number, number, number, number] => [0, note, 32, 0.6]),
      ...[49, 53, 56, 60].map((note): [number, number, number, number] => [32, note, 32, 0.6])
    ], 'Fm9 Pad'),
    notePattern(id.stab, stab, 'A', 2, [6, 14, 22, 27].flatMap((step, i) =>
      [65, 68, 72].map((note): [number, number, number, number] => [step, note, i % 2 === 0 ? 2 : 1, 0.8])
    ), 'Rave Stabs')
  ]
  patterns.push(base.patterns[chops.patternId])

  return {
    tracks: [
      { ...base.tracks[0], patternId: id.amen, volume: 0.62, pan: 0 },
      { ...chops, pan: 0 },
      synthTrack(bass, 'BASS', 'Reese Sub', 0.5, id.bass, 0, '#2ee66b'),
      synthTrack(pad, 'PAD', 'Rollers Pad', 0.9, id.pad, -0.18, '#7c5cff'),
      synthTrack(stab, 'STAB', 'Hoover Stab', 0.55, id.stab, 0.2, '#ff7a39')
    ],
    patterns: Object.fromEntries(patterns.map((p) => [p.id, p])),
    clips: [
      makeClip(pad, id.pad, 0, 36),
      makeClip(DRUM_TRACK, id.intro, 4, 4),
      makeClip(DRUM_TRACK, id.amen, 8, 6),
      makeClip(DRUM_TRACK, id.fill, 14, 2),
      makeClip(DRUM_TRACK, id.amen, 16, 6),
      makeClip(DRUM_TRACK, id.fill, 22, 2),
      makeClip(bass, id.bass, 8, 16),
      makeClip(stab, id.stab, 16, 8),
      makeClip(DRUM_TRACK, id.intro, 24, 4, 4 * STEPS_PER_BAR - 4),
      makeClip(DRUM_TRACK, id.amen, 28, 6),
      makeClip(DRUM_TRACK, id.fill, 34, 2),
      makeClip(bass, id.bass, 28, 8),
      makeClip(stab, id.stab, 28, 8)
    ],
    bpm: 165,
    swing: 0,
    kit: kit('Jungle Break'),
    chop: defaultChopSettings(),
    chopTitle: '',
    songKey: 5,
    songScale: 'minor',
    cycle: null,
    cycleOn: false,
    sections: [
      makeSection('Intro', 0, 8, '#39c5ff'),
      makeSection('Drop 1', 8, 16, '#2ee66b'),
      makeSection('Breakdown', 24, 4, '#ffd23c'),
      makeSection('Drop 2', 28, 8, '#ff4d6d')
    ]
  }
}

/**
 * A full 64-bar (~2:04) melodic house arrangement at 124 BPM in A minor:
 * Intro → Verse → Build → Chorus → Breakdown → Final Chorus → Outro.
 */
export function houseSong(): SongData {
  const base = blankProject()
  const chops = base.tracks[1]
  const bass = uid('synth')
  const keys = uid('synth')
  const lead = uid('synth')
  const id = {
    introBeat: uid('pat'),
    mainBeat: uid('pat'),
    buildBeat: uid('pat'),
    bassA: uid('pat'),
    bassB: uid('pat'),
    chords: uid('pat'),
    lead: uid('pat')
  }

  const patterns: Pattern[] = [
    drumPattern(id.introBeat, 'A', 2, {
      kick: 'x...x...x...x... x...x...x...x...',
      hat: '..o...o...o...o. ..o...o...o...o.',
      clap: '................ ............o...'
    }, 'Pulse Intro'),
    drumPattern(id.mainBeat, 'B', 2, {
      kick: 'x...x...x...x... x...x...x...x...',
      clap: '....x.......x... ....x.......x...',
      hat: '..m...m...m...m. ..m...m...m...m.',
      openhat: '..o.......o..... ..o.......o.....',
      perc: '.......o........ ......o....o....'
    }, 'Main Groove'),
    drumPattern(id.buildBeat, 'C', 2, {
      kick: 'x...x...x...x... x.x.x.x.xxxxxxxx',
      snare: '....o.......o... o.o.m.m.mmxxxxxx',
      openhat: '..m...m...m...m. ................'
    }, 'Riser Build'),
    notePattern(id.bassA, bass, 'A', 4, [
      [0, 33, 3], [6, 33, 2], [10, 36, 2], [12, 33, 4],
      [16, 29, 3], [22, 29, 2], [26, 31, 2], [28, 33, 4],
      [32, 36, 3], [38, 36, 2], [42, 38, 2], [44, 36, 4],
      [48, 31, 3], [54, 31, 2], [58, 33, 2], [60, 31, 4]
    ], 'Verse Bass'),
    notePattern(id.bassB, bass, 'B', 4, [
      [0, 33, 2], [3, 33, 2], [6, 40, 2], [10, 36, 2], [12, 33, 4],
      [16, 29, 2], [19, 29, 2], [22, 36, 2], [26, 33, 2], [28, 29, 4],
      [32, 36, 2], [35, 36, 2], [38, 43, 2], [42, 40, 2], [44, 36, 4],
      [48, 31, 2], [51, 31, 2], [54, 38, 2], [58, 36, 2], [60, 31, 4]
    ], 'Chorus Bass'),
    // Am7 → Fmaj7 → Cmaj7 → G6 over 4 bars
    notePattern(id.chords, keys, 'A', 4, [
      ...[57, 60, 64, 67].map((n): [number, number, number, number] => [0, n, 14, 0.72]),
      ...[53, 57, 60, 64].map((n): [number, number, number, number] => [16, n, 14, 0.72]),
      ...[48, 52, 55, 59].map((n): [number, number, number, number] => [32, n, 14, 0.72]),
      ...[55, 59, 62, 64].map((n): [number, number, number, number] => [48, n, 14, 0.72])
    ], 'Am7 Progression'),
    notePattern(id.lead, lead, 'A', 4, [
      [0, 76, 3, 0.85], [4, 79, 2, 0.8], [8, 81, 4, 0.9], [14, 79, 2, 0.75],
      [16, 76, 6, 0.85], [24, 72, 4, 0.8], [28, 74, 4, 0.8],
      [32, 76, 3, 0.85], [36, 79, 2, 0.85], [40, 84, 6, 0.92],
      [48, 83, 4, 0.85], [52, 79, 4, 0.8], [56, 76, 6, 0.82]
    ], 'Chorus Hook')
  ]
  patterns.push(base.patterns[chops.patternId])

  return {
    tracks: [
      { ...base.tracks[0], patternId: id.mainBeat, volume: 0.78, pan: 0 },
      { ...chops, pan: 0 },
      synthTrack(bass, 'BASS', 'Off The Grid 808', 0.68, id.bassA, 0, '#2ee66b'),
      synthTrack(keys, 'KEYS', 'Hurricane Keys', 0.72, id.chords, -0.15, '#7c5cff'),
      synthTrack(lead, 'LEAD', 'Moon Bells', 0.58, id.lead, 0.18, '#ffd23c')
    ],
    patterns: Object.fromEntries(patterns.map((p) => [p.id, p])),
    clips: [
      // Intro (bars 0–8)
      makeClip(DRUM_TRACK, id.introBeat, 0, 8),
      makeClip(keys, id.chords, 0, 8),
      // Verse 1 (bars 8–20)
      makeClip(DRUM_TRACK, id.mainBeat, 8, 12),
      makeClip(bass, id.bassA, 8, 12),
      makeClip(keys, id.chords, 8, 12),
      // Build (bars 20–24)
      makeClip(DRUM_TRACK, id.buildBeat, 20, 4),
      makeClip(keys, id.chords, 20, 4),
      // Chorus 1 (bars 24–40)
      makeClip(DRUM_TRACK, id.mainBeat, 24, 16),
      makeClip(bass, id.bassB, 24, 16),
      makeClip(keys, id.chords, 24, 16),
      makeClip(lead, id.lead, 24, 16),
      // Breakdown (bars 40–48)
      makeClip(keys, id.chords, 40, 8),
      makeClip(DRUM_TRACK, id.buildBeat, 46, 2),
      // Chorus 2 (bars 48–56)
      makeClip(DRUM_TRACK, id.mainBeat, 48, 8),
      makeClip(bass, id.bassB, 48, 8),
      makeClip(keys, id.chords, 48, 8),
      makeClip(lead, id.lead, 48, 8),
      // Outro (bars 56–64)
      makeClip(DRUM_TRACK, id.introBeat, 56, 8),
      makeClip(keys, id.chords, 56, 4)
    ],
    bpm: 124,
    swing: 0.08,
    kit: kit('Real 808'),
    chop: defaultChopSettings(),
    chopTitle: '',
    songKey: 9,
    songScale: 'minor',
    cycle: null,
    cycleOn: false,
    sections: [
      makeSection('Intro', 0, 8, '#39c5ff'),
      makeSection('Verse 1', 8, 12, '#7c5cff'),
      makeSection('Build', 20, 4, '#ffd23c'),
      makeSection('Chorus 1', 24, 16, '#2ee66b'),
      makeSection('Breakdown', 40, 8, '#c084fc'),
      makeSection('Chorus 2', 48, 8, '#2ee66b'),
      makeSection('Outro', 56, 8, '#ff7a39')
    ]
  }
}

export const SONG_TEMPLATES = [
  { id: 'blank', label: 'Blank song', name: 'Untitled', build: blankSong },
  { id: 'blueprint', label: '64-bar song blueprint (sections ready)', name: 'Song blueprint', build: blueprintSong },
  { id: 'house', label: 'Melodic House (64 bars · 124 BPM)', name: 'Melodic House', build: houseSong },
  { id: 'jungle', label: 'Jungle starter (36 bars · 165 BPM)', name: 'Jungle starter', build: jungleSong }
] as const

export type TemplateId = (typeof SONG_TEMPLATES)[number]['id']
