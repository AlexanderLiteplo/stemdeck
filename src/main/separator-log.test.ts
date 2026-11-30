/**
 * Run with `npm test`. Plain assertions, no test framework: the file is bundled
 * with esbuild and executed by node, and throws on the first failure.
 */
import { corruptModelFile, separatorErrors } from './separator-log'

let checks = 0
function equal(actual: unknown, expected: unknown): void {
  checks += 1
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`check ${checks} failed:\n  actual   ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`)
  }
}

// Real output from audio-separator 0.44.2 when a model download was truncated.
// It still exits 0, so the log is the only place the failure shows up.
const checksumFailure = [
  '2026-11-30 15:44:57.866 - INFO - common_separator - Detected input bit depth: 16-bit',
  '2026-11-30 15:44:59.547 - ERROR - separator - Failed to process file /Users/a/Music/Could I Be Falling in Love.mp3: Invalid checksum for file /tmp/audio-separator-models/04573f0d-f3cf25b2.th, expected f3cf25b2 but got 7d90cef3',
  '2026-11-30 15:44:59.547 - INFO - cli - Separation complete! Output file(s):'
]

equal(corruptModelFile(checksumFailure), '/tmp/audio-separator-models/04573f0d-f3cf25b2.th')
equal(corruptModelFile(['INFO - all good']), null)
// model dirs with spaces (Electron's userData lives in "Application Support")
equal(
  corruptModelFile(['ERROR - x: Invalid checksum for file /Users/a/Library/Application Support/StemDeck/models/abc.th, expected 1 but got 2']),
  '/Users/a/Library/Application Support/StemDeck/models/abc.th'
)

equal(separatorErrors(checksumFailure), [
  'Failed to process file /Users/a/Music/Could I Be Falling in Love.mp3: Invalid checksum for file /tmp/audio-separator-models/04573f0d-f3cf25b2.th, expected f3cf25b2 but got 7d90cef3'
])
equal(separatorErrors(['INFO - fine', 'WARNING - meh']), [])

console.log(`separator-log: ${checks} checks passed`)
