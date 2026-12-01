/**
 * Run with `npm test`. Plain assertions, no test framework: the file is bundled
 * with esbuild and executed by node, and throws on the first failure.
 */
import { hasAnyStem, stemKeyForFile } from './stem-files'

let checks = 0
function equal(actual: unknown, expected: unknown): void {
  checks += 1
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`check ${checks} failed:\n  actual   ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`)
  }
}

// Demucs names stems in title case
equal(stemKeyForFile('Will You Love Me Tomorrow？_(Vocals)_htdemucs_ft.wav', 'main'), 'vocals')
equal(stemKeyForFile('Song_(Other)_htdemucs_ft.wav', 'main'), 'other')
// BS-Roformer-SW names its six stems in lower case
equal(stemKeyForFile('Could I Be Falling in Love_(guitar)_BS-Roformer-SW.wav', 'main'), 'guitar')
equal(stemKeyForFile('Could I Be Falling in Love_(piano)_BS-Roformer-SW.wav', 'main'), 'piano')
equal(stemKeyForFile('Could I Be Falling in Love_(drums)_BS-Roformer-SW.wav', 'main'), 'drums')
equal(stemKeyForFile('Song_(Instrumental)_model_bs_roformer_ep_317_sdr_12.9755.wav', 'main'), 'instrumental')
// a title that itself contains brackets
equal(stemKeyForFile('Hey (Live)_(Bass)_htdemucs_ft.wav', 'main'), 'bass')
// the karaoke pass turns a vocal stem into lead + backing
equal(stemKeyForFile('Song_(vocals)_BS-Roformer-SW_(Vocals)_mel_band_roformer_karaoke_becruily.wav', 'vocal-split'), 'lead')
equal(stemKeyForFile('Song_(vocals)_BS-Roformer-SW_(Instrumental)_mel_band_roformer_karaoke_becruily.wav', 'vocal-split'), 'backing')
// not audio, or not a stem
equal(stemKeyForFile('Song_(Vocals)_htdemucs_ft.txt', 'main'), null)
equal(stemKeyForFile('Song_(constructor)_x.wav', 'main'), null)
equal(stemKeyForFile('notes.wav', 'main'), null)

equal(hasAnyStem({}), false)
equal(hasAnyStem({ guitar: '/x.wav' }), true)

console.log(`stem-files: ${checks} checks passed`)
