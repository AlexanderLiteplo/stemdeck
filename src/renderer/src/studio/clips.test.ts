/**
 * Run with `npm test`. Plain assertions, no test framework: the file is bundled
 * with esbuild and executed by node, and throws on the first failure.
 */
import {
  carve,
  clampShift,
  duplicateRange,
  fitPatternBars,
  insertTime,
  mergeClips,
  removeTime,
  splitClip,
  trimStart
} from './clips'
import { newPattern } from './presets'
import type { DrumPattern, NotePattern, Pattern, SongSection } from './types'

const clip = (id: string, start: number, length: number, offset = 0, trackId = 't', patternId = 'p') => ({
  id,
  trackId,
  patternId,
  start,
  length,
  offset
})
const sec = (id: string, name: string, start: number, length: number, color = '#7c5cff'): SongSection => ({
  id,
  name,
  start,
  length,
  color
})

let n = 0
const newId = () => `n${++n}`

let checks = 0
const assert = {
  deepEqual(actual: unknown, expected: unknown): void {
    checks += 1
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new Error(`check ${checks} failed:\n  actual   ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`)
    }
  },
  equal(actual: unknown, expected: unknown): void {
    assert.deepEqual(actual, expected)
  }
}

// split
assert.equal(splitClip(clip('a', 0, 64), 0, 'r'), null)
assert.equal(splitClip(clip('a', 0, 64), 64, 'r'), null)
assert.deepEqual(splitClip(clip('a', 16, 64, 8), 48, 'r'), [clip('a', 16, 32, 8), clip('r', 48, 32, 40)])
// offsets wrap at 128 so they stay valid for 1/2/4/8-bar patterns
assert.equal(splitClip(clip('a', 0, 256, 112), 32, 'r')![1].offset, 16)

// trimStart keeps content in place on the timeline
assert.deepEqual(trimStart(clip('a', 16, 64, 0), 16), clip('a', 32, 48, 16))
assert.deepEqual(trimStart(clip('a', 16, 64, 0), -16), clip('a', 0, 80, 112))

// carve: placed clip punches a hole in a longer one
let out = carve([clip('long', 0, 128)], [clip('new', 32, 32)], newId)
assert.deepEqual(out.sort((a, b) => a.start - b.start), [clip('long', 0, 32), clip('new', 32, 32), clip('n1', 64, 64, 64)])
// carve: trims the tail / the head, removes fully covered, ignores other tracks
out = carve(
  [clip('a', 0, 32), clip('b', 32, 32), clip('c', 64, 32), clip('x', 0, 96, 0, 'other')],
  [clip('new', 16, 64)],
  newId
)
assert.deepEqual(
  out.sort((a, b) => a.trackId.localeCompare(b.trackId) || a.start - b.start),
  [clip('x', 0, 96, 0, 'other'), clip('a', 0, 16), clip('new', 16, 64), clip('c', 80, 16, 16)]
)
// carve: moving a clip replaces its old self, no self-collision
out = carve([clip('a', 0, 32), clip('b', 64, 32)], [clip('a', 16, 32)], newId)
assert.deepEqual(out.sort((a, b) => a.start - b.start), [clip('a', 16, 32), clip('b', 64, 32)])

// clampShift never pushes a clip before step 0
assert.equal(clampShift([clip('a', 16, 32), clip('b', 48, 32)], -64), -16)
assert.equal(clampShift([clip('a', 16, 32)], 32), 32)
assert.equal(clampShift([], -5), 0)

// insertTime splits crossing clips and ripples downstream clips & sections
n = 0
const inserted = insertTime(
  [clip('a', 0, 64), clip('b', 64, 32)],
  [sec('s1', 'Intro', 0, 64), sec('s2', 'Verse', 64, 64)],
  32,
  64,
  newId
)
assert.deepEqual(
  inserted.clips.sort((a, b) => a.start - b.start),
  [clip('a', 0, 32), clip('n1', 96, 32, 32), clip('b', 128, 32)]
)
assert.deepEqual(inserted.sections, [sec('s1', 'Intro', 0, 128), sec('s2', 'Verse', 128, 64)])

// removeTime trims crossing clips and closes gap across tracks & sections
n = 0
const removed = removeTime(
  [clip('a', 0, 128), clip('b', 128, 32)],
  [sec('s1', 'Intro', 0, 64), sec('s2', 'Verse', 64, 64), sec('s3', 'Chorus', 128, 64)],
  64,
  128,
  newId
)
assert.deepEqual(
  removed.clips.sort((a, b) => a.start - b.start),
  [clip('a', 0, 64), clip('b', 64, 32)]
)
assert.deepEqual(removed.sections, [sec('s1', 'Intro', 0, 64), sec('s3', 'Chorus', 64, 64)])

// duplicateRange clones an entire section across multiple tracks & shifts later sections
n = 0
const duped = duplicateRange(
  [clip('d1', 0, 128, 0, 'drums', 'pd'), clip('s1', 64, 64, 0, 'synth', 'ps'), clip('s2', 128, 64, 0, 'synth', 'ps')],
  [sec('sec1', 'Intro', 0, 64), sec('sec2', 'Chorus', 64, 64), sec('sec3', 'Outro', 128, 64)],
  64,
  128,
  newId,
  () => 'sec-copy',
  'Chorus 2'
)
assert.equal(duped.sections.length, 4)
assert.deepEqual(
  duped.sections.map((s) => [s.name, s.start, s.length]),
  [
    ['Intro', 0, 64],
    ['Chorus', 64, 64],
    ['Chorus 2', 128, 64],
    ['Outro', 192, 64]
  ]
)
// Outro synth clip shifted from 128 → 192
assert.equal(duped.clips.some((c) => c.id === 's2' && c.start === 192), true)
// Cloned Chorus clips landed at 128..192 on both drums and synth
assert.equal(duped.clips.filter((c) => c.start === 128 && c.length === 64).length, 2)

// fitPatternBars & mergeClips (up to 8 bars)
assert.equal(fitPatternBars(16), 1)
assert.equal(fitPatternBars(32), 2)
assert.equal(fitPatternBars(48), 4)
assert.equal(fitPatternBars(96), 8)

const pA = newPattern('synth', 'synth1', 'A', 2, 'pa') as NotePattern
pA.notes = [{ step: 0, note: 60, length: 4, velocity: 0.9 }]
const pB = newPattern('synth', 'synth1', 'B', 2, 'pb') as NotePattern
pB.notes = [{ step: 4, note: 64, length: 4, velocity: 0.8 }]
const patternsMap: Record<string, Pattern> = { pa: pA, pb: pB }
const merged = mergeClips(
  [clip('c1', 0, 32, 0, 'synth1', 'pa'), clip('c2', 32, 32, 0, 'synth1', 'pb')],
  patternsMap,
  'p-merged',
  'C',
  'c-merged'
)
assert.equal(merged !== null, true)
assert.equal(merged!.pattern.bars, 4)
assert.deepEqual((merged!.pattern as NotePattern).notes, [
  { step: 0, note: 60, length: 4, velocity: 0.9 },
  { step: 36, note: 64, length: 4, velocity: 0.8 }
])

// mergeClips rejects clips spanning > 8 bars
const pDrum = newPattern('drums', 'drums', 'A', 4, 'pd1') as DrumPattern
assert.equal(
  mergeClips(
    [clip('c1', 0, 64, 0, 'drums', 'pd1'), clip('c2', 128, 64, 0, 'drums', 'pd1')],
    { pd1: pDrum },
    'pm',
    'B',
    'cm'
  ),
  null
)

console.log(`clips: ${checks} checks passed`)
