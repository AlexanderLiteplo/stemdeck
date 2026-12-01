import { spawn, execFile } from 'child_process'
import { app } from 'electron'
import { subprocessEnv } from './env'
import { createHash } from 'crypto'
import { promises as fs, existsSync } from 'fs'
import { homedir } from 'os'
import path from 'path'
import { corruptModelFile, separatorErrors } from './separator-log'
import { hasAnyStem, stemKeyForFile, type StemResult } from './stem-files'

export type { StemResult }

export interface SeparationOptions {
  model: string
  /** Also split the vocal stem into lead and backing vocals. */
  splitVocals: boolean
  onProgress: (line: string) => void
}

export interface SeparationOutcome {
  stems: StemResult
  /** Set when the main stems worked but the lead/backing split did not. */
  warning?: string
}

/** Models exposed in the UI, best first. BS-Roformer-SW gives six clean stems;
 *  Demucs is faster; the 2-stem BS-Roformer is for vocal/instrumental only. */
export const STEM_MODELS = {
  'BS-Roformer-SW.ckpt': { label: 'BS-Roformer SW (6 stems: vocals/drums/bass/guitar/piano/other)', stems: 6 },
  'htdemucs_ft.yaml': { label: 'Demucs v4 FT, faster (4 stems: vocals/drums/bass/other)', stems: 4 },
  'model_bs_roformer_ep_317_sdr_12.9755.ckpt': { label: 'BS-Roformer (vocals + instrumental)', stems: 2 }
} as const

export const DEFAULT_STEM_MODEL = 'BS-Roformer-SW.ckpt'

/** Splits a vocal stem into lead and backing vocals. */
const VOCAL_SPLIT_MODEL = 'mel_band_roformer_karaoke_becruily.ckpt'
const VOCAL_SPLIT_DIR = 'lead-backing'

const BIN_CANDIDATES = [
  'audio-separator',
  path.join(homedir(), '.local/bin/audio-separator'),
  '/opt/homebrew/bin/audio-separator',
  '/usr/local/bin/audio-separator'
]

let resolvedBin: string | null = null

/** Spawned separators, killed on app quit so they don't run orphaned. */
const liveProcesses = new Set<import('child_process').ChildProcess>()

app.on('will-quit', () => {
  for (const proc of liveProcesses) proc.kill()
})

export async function findSeparatorBin(): Promise<string | null> {
  if (resolvedBin) return resolvedBin
  const override = process.env.STEMDECK_AUDIO_SEPARATOR
  const candidates = override ? [override, ...BIN_CANDIDATES] : BIN_CANDIDATES
  for (const bin of candidates) {
    const ok = await new Promise<boolean>((resolve) => {
      execFile(bin, ['--version'], { timeout: 15000, env: subprocessEnv() }, (err) =>
        resolve(!err)
      )
    })
    if (ok) {
      resolvedBin = bin
      return bin
    }
  }
  return null
}

function cacheDirFor(trackPath: string, model: string): string {
  const hash = createHash('sha1').update(`${trackPath}::${model}`).digest('hex').slice(0, 16)
  return path.join(app.getPath('userData'), 'stems', hash)
}

async function collectStems(dir: string, pass: 'main' | 'vocal-split'): Promise<StemResult> {
  const result: StemResult = {}
  if (!existsSync(dir)) return result
  for (const file of await fs.readdir(dir)) {
    const key = stemKeyForFile(file, pass)
    if (key) result[key] = path.join(dir, file)
  }
  return result
}

/** The main stems plus the lead/backing split when it has been made. */
export async function getCachedStems(trackPath: string, model: string): Promise<StemResult | null> {
  const dir = cacheDirFor(trackPath, model)
  const stems = await collectStems(dir, 'main')
  if (!hasAnyStem(stems)) return null
  return { ...stems, ...(await collectStems(path.join(dir, VOCAL_SPLIT_DIR), 'vocal-split')) }
}

export async function separateStems(trackPath: string, opts: SeparationOptions): Promise<SeparationOutcome> {
  const bin = await findSeparatorBin()
  if (!bin) {
    throw new Error(
      'audio-separator not found. Install it with: pipx install "audio-separator[cpu]" (see README)'
    )
  }
  const outDir = cacheDirFor(trackPath, opts.model)
  const stems = (await getCachedStems(trackPath, opts.model)) ?? (await separate(bin, trackPath, opts.model, outDir, 'main', opts.onProgress))
  if (!opts.splitVocals || !stems.vocals || stems.lead) return { stems }

  opts.onProgress('Splitting lead and backing vocals…')
  try {
    const split = await separate(bin, stems.vocals, VOCAL_SPLIT_MODEL, path.join(outDir, VOCAL_SPLIT_DIR), 'vocal-split', opts.onProgress)
    return { stems: { ...stems, ...split } }
  } catch (err) {
    return { stems, warning: `Lead/backing vocal split failed: ${(err as Error).message}` }
  }
}

/** One audio-separator run on `input`, writing its stems into `outDir`. */
async function separate(
  bin: string,
  input: string,
  model: string,
  outDir: string,
  pass: 'main' | 'vocal-split',
  onProgress: (line: string) => void
): Promise<StemResult> {
  await fs.mkdir(outDir, { recursive: true })
  const modelDir = await ensureModelDir()
  const args = [
    input,
    '--model_filename',
    model,
    '--model_file_dir',
    modelDir,
    '--output_dir',
    outDir,
    '--output_format',
    'wav',
    '--log_level',
    'info'
  ]

  let run = await runSeparator(bin, args, onProgress)
  // A download cut off mid-way leaves a model that fails its checksum on every
  // run. Delete it so audio-separator downloads it again, then retry once.
  const corrupt = corruptModelFile(run.errorLines)
  if (corrupt && path.dirname(path.resolve(corrupt)) === path.resolve(modelDir)) {
    onProgress(`Model file ${path.basename(corrupt)} is corrupt, downloading it again`)
    await fs.rm(corrupt, { force: true })
    run = await runSeparator(bin, args, onProgress)
  }

  const stems = await collectStems(outDir, pass)
  if (!hasAnyStem(stems)) {
    // audio-separator exits 0 even when it fails, so its ERROR lines carry the reason.
    const reason = separatorErrors(run.errorLines).join('\n') || run.lastLines.join('\n')
    throw new Error(`Stem separation failed:\n${reason}`)
  }
  return stems
}

/** audio-separator's default model folder; macOS clears /tmp on reboot. */
const LEGACY_MODEL_DIR = '/tmp/audio-separator-models'

/** Models live in userData so they survive reboots. The first time, copy over
 *  what earlier versions downloaded into /tmp rather than fetching it all again. */
async function ensureModelDir(): Promise<string> {
  const modelDir = path.join(app.getPath('userData'), 'models')
  if (!existsSync(modelDir)) {
    await fs.mkdir(modelDir, { recursive: true })
    if (existsSync(LEGACY_MODEL_DIR)) {
      await fs.cp(LEGACY_MODEL_DIR, modelDir, { recursive: true }).catch(() => undefined)
    }
  }
  return modelDir
}

interface SeparatorRun {
  /** Every ERROR line, kept in full: tqdm noise would push them out of a short tail. */
  errorLines: string[]
  lastLines: string[]
}

function runSeparator(bin: string, args: string[], onProgress: (line: string) => void): Promise<SeparatorRun> {
  return new Promise<SeparatorRun>((resolve, reject) => {
    const proc = spawn(bin, args, { env: subprocessEnv() })
    liveProcesses.add(proc)
    const errorLines: string[] = []
    let lastLines: string[] = []
    const onData = (data: Buffer) => {
      // tqdm progress bars update via \r without newlines
      for (const raw of data.toString().split(/[\r\n]+/)) {
        const line = raw.trim()
        if (!line) continue
        if (line.includes(' - ERROR - ')) errorLines.push(line)
        lastLines.push(line)
        if (lastLines.length > 20) lastLines = lastLines.slice(-20)
        onProgress(line)
      }
    }
    proc.stdout.on('data', onData)
    proc.stderr.on('data', onData)
    proc.on('error', reject)
    proc.on('close', (code) => {
      liveProcesses.delete(proc)
      if (code === 0) resolve({ errorLines, lastLines })
      else reject(new Error(`audio-separator exited with code ${code}:\n${lastLines.join('\n')}`))
    })
  })
}
