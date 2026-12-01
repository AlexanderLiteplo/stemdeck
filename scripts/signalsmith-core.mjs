/**
 * esbuild plugin: `import factory from 'virtual:signalsmith-core'` gives the
 * Signalsmith Stretch WASM module factory, so the deck worklet can run the
 * stretcher itself instead of through the package's own AudioWorkletNode.
 *
 * The package ships the factory and its node wrapper in one file and exports
 * only the wrapper, so this takes the factory out of the file. It checks the
 * layout and fails the build if a new package version changes it.
 */
import { readFileSync } from 'fs'
import { createRequire } from 'module'
import path from 'path'

const require = createRequire(import.meta.url)
const START = 'var SignalsmithStretch = (() => {'
const END = '\n})();\n'

export function signalsmithCoreSource() {
  const file = require.resolve('signalsmith-stretch').replace(/\.js$/, '.mjs')
  const text = readFileSync(file, 'utf8')
  const start = text.indexOf(START)
  const end = text.indexOf(END, start)
  if (start < 0 || end < 0 || !text.includes('Module["_seek"]')) {
    throw new Error(`signalsmith-stretch layout changed (${file}); update scripts/signalsmith-core.mjs`)
  }
  return {
    contents: `${text.slice(0, end + END.length)}export default SignalsmithStretch\n`,
    resolveDir: path.dirname(file)
  }
}

export const signalsmithCore = {
  name: 'signalsmith-core',
  setup(build) {
    build.onResolve({ filter: /^virtual:signalsmith-core$/ }, () => ({ path: 'signalsmith-core', namespace: 'signalsmith-core' }))
    build.onLoad({ filter: /.*/, namespace: 'signalsmith-core' }, () => ({ ...signalsmithCoreSource(), loader: 'js' }))
  }
}
