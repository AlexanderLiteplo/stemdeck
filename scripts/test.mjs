/**
 * `npm test`: bundle each *.test.ts with esbuild and run it with node. Tests are
 * plain assertion scripts that throw on the first failure.
 */
import { build } from 'esbuild'
import { execFileSync } from 'child_process'
import { signalsmithCore } from './signalsmith-core.mjs'

const TESTS = [
  'src/renderer/src/studio/clips.test.ts',
  'src/renderer/src/studio/templates.test.ts',
  'src/renderer/src/studio/drumsynth.test.ts',
  'src/renderer/src/studio/bounce.test.ts',
  'src/main/songs-store.test.ts',
  'src/main/separator-log.test.ts',
  'src/main/stem-files.test.ts',
  'src/renderer/src/stem-layout.test.ts',
  'src/worklet/deck-processor.test.ts',
  'src/renderer/src/camelot.test.ts',
  'src/renderer/src/stem-queue.test.ts'
]

await build({
  entryPoints: TESTS,
  bundle: true,
  platform: 'node',
  format: 'esm',
  outdir: 'out/test',
  entryNames: '[name]',
  outExtension: { '.js': '.mjs' },
  plugins: [signalsmithCore],
  logLevel: 'warning'
})

for (const test of TESTS) {
  const name = test.split('/').pop().replace(/\.ts$/, '.mjs')
  execFileSync(process.execPath, [`out/test/${name}`], { stdio: 'inherit' })
}
execFileSync(process.execPath, ['scripts/check-samples.mjs'], { stdio: 'inherit' })
