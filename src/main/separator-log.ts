/**
 * Reading audio-separator's log. It exits 0 even when separation fails, so
 * these lines are the only signal of what went wrong.
 */

const CHECKSUM_RE = /Invalid checksum for file (.+?), expected \S+ but got \S+/
const ERROR_RE = / - ERROR - [^-]+ - (.*)$/

/** The model file a truncated or corrupted download left behind, if the log names one. */
export function corruptModelFile(lines: readonly string[]): string | null {
  for (const line of lines) {
    const match = CHECKSUM_RE.exec(line)
    if (match) return match[1]
  }
  return null
}

/** The message part of every ERROR line, in order. */
export function separatorErrors(lines: readonly string[]): string[] {
  const errors: string[] = []
  for (const line of lines) {
    const match = ERROR_RE.exec(line)
    if (match) errors.push(match[1].trim())
  }
  return errors
}
