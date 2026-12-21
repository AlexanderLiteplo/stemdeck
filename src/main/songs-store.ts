import { promises as fs } from 'fs'
import path from 'path'

export interface SongDiskMeta {
  id: string
  name: string
  savedAt: number
  bpm?: number
  bars?: number
  durationSec?: number
  trackCount?: number
  sectionCount?: number
}

export interface SongDiskRecord extends SongDiskMeta {
  data: unknown
}

export function safeSongId(id: string): string {
  const cleaned = id.replace(/[^a-zA-Z0-9_-]/g, '')
  return cleaned || 'song'
}

export function safeFilename(name: string, fallback = 'Untitled'): string {
  const cleaned = name
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 80)
  return cleaned || fallback
}

function songPath(dir: string, id: string): string {
  return path.join(dir, `${safeSongId(id)}.json`)
}

export async function listDiskSongs(dir: string): Promise<SongDiskMeta[]> {
  try {
    await fs.mkdir(dir, { recursive: true })
    const entries = await fs.readdir(dir)
    const metas: SongDiskMeta[] = []
    for (const file of entries) {
      if (!file.endsWith('.json')) continue
      try {
        const raw = await fs.readFile(path.join(dir, file), 'utf8')
        const parsed = JSON.parse(raw) as Partial<SongDiskRecord>
        if (typeof parsed.id !== 'string' || typeof parsed.name !== 'string') continue
        metas.push({
          id: parsed.id,
          name: parsed.name,
          savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
          bpm: typeof parsed.bpm === 'number' ? parsed.bpm : undefined,
          bars: typeof parsed.bars === 'number' ? parsed.bars : undefined,
          durationSec: typeof parsed.durationSec === 'number' ? parsed.durationSec : undefined,
          trackCount: typeof parsed.trackCount === 'number' ? parsed.trackCount : undefined,
          sectionCount: typeof parsed.sectionCount === 'number' ? parsed.sectionCount : undefined
        })
      } catch {
        // Ignore unreadable/corrupt individual files rather than breaking the whole list.
      }
    }
    return metas.sort((a, b) => b.savedAt - a.savedAt)
  } catch {
    return []
  }
}

export async function getDiskSong(dir: string, id: string): Promise<{ name: string; data: unknown } | null> {
  try {
    const raw = await fs.readFile(songPath(dir, id), 'utf8')
    const parsed = JSON.parse(raw) as Partial<SongDiskRecord>
    if (typeof parsed.name !== 'string' || !parsed.data) return null
    return { name: parsed.name, data: parsed.data }
  } catch {
    return null
  }
}

/** Atomic write (temp file + rename) so a crash mid-save never truncates an existing song. */
export async function saveDiskSong(dir: string, record: SongDiskRecord): Promise<void> {
  await fs.mkdir(dir, { recursive: true })
  const target = songPath(dir, record.id)
  const tmp = `${target}.${process.pid}.${Date.now()}.tmp`
  await fs.writeFile(tmp, JSON.stringify(record), 'utf8')
  await fs.rename(tmp, target)
}

export async function renameDiskSong(dir: string, id: string, name: string): Promise<boolean> {
  try {
    const target = songPath(dir, id)
    const raw = await fs.readFile(target, 'utf8')
    const parsed = JSON.parse(raw) as SongDiskRecord
    parsed.name = name
    await saveDiskSong(dir, parsed)
    return true
  } catch {
    return false
  }
}

export async function deleteDiskSong(dir: string, id: string): Promise<void> {
  await fs.rm(songPath(dir, id), { force: true })
}
