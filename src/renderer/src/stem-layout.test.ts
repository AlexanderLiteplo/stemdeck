/**
 * Run with `npm test`. Plain assertions, no test framework: the file is bundled
 * with esbuild and executed by node, and throws on the first failure.
 */
import { deckStems, stemsOutdated } from './stem-layout'

let checks = 0
function equal(actual: unknown, expected: unknown): void {
  checks += 1
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`check ${checks} failed:\n  actual   ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`)
  }
}

const names = (stems: Parameters<typeof deckStems>[0]) => deckStems(stems).map((s) => s.name)

const demucs = { vocals: 'v', drums: 'd', bass: 'b', other: 'o' }
const sixStem = { ...demucs, guitar: 'g', piano: 'p' }
const sixStemSplit = { ...sixStem, lead: 'l', backing: 'bk' }

equal(names(demucs), ['Vocals', 'Drums', 'Bass', 'Other'])
equal(names(sixStem), ['Vocals', 'Drums', 'Bass', 'Guitar', 'Piano', 'Other'])
// lead + backing replace the vocal they came from; lead is first for autotune
equal(names(sixStemSplit), ['Lead', 'Backing', 'Drums', 'Bass', 'Guitar', 'Piano', 'Other'])
equal(deckStems(sixStemSplit)[0].path, 'l')
// half a split never hides the full vocal
equal(names({ vocals: 'v', lead: 'l', instrumental: 'i' }), ['Lead', 'Vocals', 'Instrumental'])

// a Demucs track is outdated once the 6-stem model is selected
equal(stemsOutdated(demucs, 6, false), true)
equal(stemsOutdated(demucs, 4, false), false)
// ...or when lead/backing is on and the vocal hasn't been split
equal(stemsOutdated(sixStem, 6, true), true)
equal(stemsOutdated(sixStem, 6, false), false)
equal(stemsOutdated(sixStemSplit, 6, true), false)
// a 2-stem split with the 2-stem model selected only needs the vocal split
equal(stemsOutdated({ vocals: 'v', instrumental: 'i' }, 2, true), true)
equal(stemsOutdated({ vocals: 'v', instrumental: 'i', lead: 'l', backing: 'b' }, 2, true), false)

console.log(`stem-layout: ${checks} checks passed`)
