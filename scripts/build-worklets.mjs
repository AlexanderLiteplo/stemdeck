/** Bundle the AudioWorklet processors into src/renderer/public/worklets. */
import { build } from 'esbuild'
import { signalsmithCore } from './signalsmith-core.mjs'

for (const name of ['deck-processor', 'autotune-processor', 'crush-processor']) {
  await build({
    entryPoints: [`src/worklet/${name}.ts`],
    bundle: true,
    format: 'iife',
    outfile: `src/renderer/public/worklets/${name}.js`,
    plugins: [signalsmithCore],
    logLevel: 'warning'
  })
}
