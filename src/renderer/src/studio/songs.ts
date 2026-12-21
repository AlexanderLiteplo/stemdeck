/**
 * The song library: every song you have made.
 *
 * Primary storage is individual JSON files in Electron's userData/songs folder
 * (via window.stemdeck), so large multi-minute songs never hit the 5 MB browser
 * localStorage limit. A lightweight in-memory map + localStorage fallback keeps
 * synchronous UI reads instant and migrates any legacy localStorage songs to
 * disk automatically on first launch.
 */
import { sanitizeSong, type SongData } from './song'
import { STEPS_PER_BAR } from './types'

export interface SongMeta {
  id: string
  name: string
  savedAt: number
  bpm?: number
  bars?: number
  durationSec?: number
  trackCount?: number
  sectionCount?: number
}

interface SavedSong extends SongMeta {
  data: SongData
}

const STORAGE_KEY = 'stemdeck.studio.songs.v1'

function hasDiskApi(): boolean {
  return typeof window !== 'undefined' && typeof window.stemdeck?.listDiskSongs === 'function'
}

function readLocal(): Record<string, SavedSong> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, SavedSong>) : {}
  } catch {
    return {}
  }
}

const localLibrary: Record<string, SavedSong> = readLocal()
const diskMetas = new Map<string, SongMeta>()
const songCache = new Map<string, { name: string; data: SongData }>()

function writeLocal(): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(localLibrary))
    return true
  } catch {
    return false
  }
}

export function computeSongStats(data: SongData): Pick<SongMeta, 'bpm' | 'bars' | 'durationSec' | 'trackCount' | 'sectionCount'> {
  const endSteps = data.clips.reduce((max, c) => Math.max(max, c.start + c.length), 0)
  const bars = Math.ceil(endSteps / STEPS_PER_BAR)
  const durationSec = Math.round((endSteps * 60) / Math.max(1, data.bpm) / 4)
  return {
    bpm: data.bpm,
    bars,
    durationSec,
    trackCount: data.tracks.length,
    sectionCount: data.sections?.length ?? 0
  }
}

/**
 * Sync the disk songs directory and migrate any legacy localStorage songs to
 * disk. Called once during initStudio().
 */
export async function hydrateDiskSongs(): Promise<SongMeta[]> {
  if (!hasDiskApi()) return listSongs()
  try {
    const existing = await window.stemdeck.listDiskSongs()
    diskMetas.clear()
    for (const meta of existing) diskMetas.set(meta.id, meta)

    // Migrate any localStorage-only songs to disk once so no user work is left behind.
    const toMigrate = Object.values(localLibrary).filter((s) => !diskMetas.has(s.id))
    for (const saved of toMigrate) {
      const clean = sanitizeSong(saved.data)
      if (!clean) continue
      const record: SavedSong = {
        id: saved.id,
        name: saved.name,
        savedAt: saved.savedAt || Date.now(),
        ...computeSongStats(clean),
        data: clean
      }
      await window.stemdeck.saveDiskSong(record)
      const { data: _data, ...meta } = record
      diskMetas.set(meta.id, meta)
      songCache.set(saved.id, { name: saved.name, data: clean })
    }
  } catch {
    // Fall back gracefully to localLibrary if disk IPC fails.
  }
  return listSongs()
}

/** Saved songs, most recently saved first. */
export function listSongs(): SongMeta[] {
  const merged = new Map<string, SongMeta>()
  for (const s of Object.values(localLibrary)) {
    merged.set(s.id, {
      id: s.id,
      name: s.name,
      savedAt: s.savedAt,
      bpm: s.bpm,
      bars: s.bars,
      durationSec: s.durationSec,
      trackCount: s.trackCount,
      sectionCount: s.sectionCount
    })
  }
  for (const [id, meta] of diskMetas) merged.set(id, meta)
  return [...merged.values()].sort((a, b) => b.savedAt - a.savedAt)
}

export function putSong(id: string, name: string, data: SongData): boolean {
  const savedAt = Date.now()
  const stats = computeSongStats(data)
  const meta: SongMeta = { id, name, savedAt, ...stats }
  const snapshot = structuredClone(data)
  songCache.set(id, { name, data: snapshot })
  diskMetas.set(id, meta)

  if (hasDiskApi()) {
    void window.stemdeck.saveDiskSong({ ...meta, data: snapshot }).catch(() => {
      // Best-effort mirror to localStorage below if disk fails.
    })
    // Also mirror lightweight/recent copy to localStorage if it fits (never fails the save if quota exceeded).
    localLibrary[id] = { ...meta, data: snapshot }
    writeLocal()
    return true
  }

  localLibrary[id] = { ...meta, data: snapshot }
  return writeLocal()
}

export function renameSaved(id: string, name: string): void {
  const cached = songCache.get(id)
  if (cached) cached.name = name
  const meta = diskMetas.get(id)
  if (meta) meta.name = name
  const local = localLibrary[id]
  if (local) {
    local.name = name
    writeLocal()
  }
  if (hasDiskApi()) {
    void window.stemdeck.renameDiskSong(id, name).catch(() => {})
  }
}

/** Synchronous lookup from memory/localStorage cache. */
export function getSong(id: string): { name: string; data: SongData } | null {
  const cached = songCache.get(id)
  if (cached) {
    const data = sanitizeSong(structuredClone(cached.data))
    if (data) return { name: cached.name, data }
  }
  const saved = localLibrary[id]
  const data = saved ? sanitizeSong(structuredClone(saved.data)) : null
  return saved && data ? { name: saved.name, data } : null
}

/** Disk-first async loader for opening any song (including large songs not cached in localStorage). */
export async function loadSongById(id: string): Promise<{ name: string; data: SongData } | null> {
  if (hasDiskApi()) {
    try {
      const fromDisk = await window.stemdeck.getDiskSong(id)
      if (fromDisk) {
        const clean = sanitizeSong(fromDisk.data)
        if (clean) {
          songCache.set(id, { name: fromDisk.name, data: structuredClone(clean) })
          return { name: fromDisk.name, data: clean }
        }
      }
    } catch {
      // Fall back to cache/localStorage.
    }
  }
  return getSong(id)
}

export function dropSong(id: string): void {
  songCache.delete(id)
  diskMetas.delete(id)
  delete localLibrary[id]
  writeLocal()
  if (hasDiskApi()) {
    void window.stemdeck.deleteDiskSong(id).catch(() => {})
  }
}
