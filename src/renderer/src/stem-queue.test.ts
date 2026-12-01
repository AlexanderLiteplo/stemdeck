/**
 * Run with `npm test`. Plain assertions, no test framework: the file is bundled
 * with esbuild and executed by node, and throws on the first failure.
 */
import { enqueue } from './stem-queue'

let checks = 0
function equal(actual: unknown, expected: unknown): void {
  checks += 1
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`check ${checks} failed:\n  actual   ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`)
  }
}

// Background work (auto-stems for the whole library) goes to the back
equal(enqueue([], 'a', false), ['a'])
equal(enqueue(['a', 'b'], 'c', false), ['a', 'b', 'c'])
// ...and never jumps ahead when it's already waiting
equal(enqueue(['a', 'b', 'c'], 'b', false), ['a', 'b', 'c'])

// A click is urgent: it goes to the front, ahead of the backlog
equal(enqueue(['a', 'b'], 'c', true), ['c', 'a', 'b'])
// The bug: a click on a track the startup backlog had already queued was
// dropped, leaving it behind dozens of others. It must move to the front.
equal(enqueue(['a', 'b', 'c', 'd'], 'd', true), ['d', 'a', 'b', 'c'])
// The newest click wins over an earlier click
equal(enqueue(['d', 'a', 'b'], 'b', true), ['b', 'd', 'a'])

// Never mutates the queue it was given (it's React state)
const q = ['a', 'b']
enqueue(q, 'b', true)
equal(q, ['a', 'b'])

console.log(`stem-queue: ${checks} checks passed`)
