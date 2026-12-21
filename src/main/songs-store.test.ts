/**
 * Run with `npm test`. Verifies atomic disk persistence for Studio songs.
 */
import { promises as fs } from 'fs'
import os from 'os'
import path from 'path'
import {
  deleteDiskSong,
  getDiskSong,
  listDiskSongs,
  renameDiskSong,
  safeFilename,
  safeSongId,
  saveDiskSong
} from './songs-store'

let checks = 0
function check(ok: boolean, message: string): void {
  checks += 1
  if (!ok) throw new Error(`songs-store: ${message}`)
}

const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'stemdeck-songs-test-'))
try {
  check(safeSongId('../../evil/id!@#') === 'evilid', 'safeSongId strips path traversal')
  check(safeFilename('My / Cool: Song?') === 'My Cool Song', 'safeFilename strips invalid path chars')

  await saveDiskSong(dir, {
    id: 'song-1',
    name: 'Midnight Track',
    savedAt: 1000,
    bpm: 124,
    bars: 64,
    durationSec: 124,
    trackCount: 5,
    sectionCount: 7,
    data: { bpm: 124, clips: [] }
  })
  await saveDiskSong(dir, {
    id: 'song-2',
    name: 'Jungle Sketch',
    savedAt: 2000,
    bpm: 165,
    bars: 36,
    durationSec: 52,
    trackCount: 5,
    sectionCount: 4,
    data: { bpm: 165, clips: [] }
  })
  // Corrupt file in directory must not crash listing.
  await fs.writeFile(path.join(dir, 'corrupt.json'), '{not-json', 'utf8')

  const list = await listDiskSongs(dir)
  check(list.length === 2, `expected 2 songs, got ${list.length}`)
  check(list[0].id === 'song-2' && list[1].id === 'song-1', 'sorted newest-first')
  check(list[1].bars === 64 && list[1].sectionCount === 7, 'metadata preserved')

  const loaded = await getDiskSong(dir, 'song-1')
  check(loaded !== null && loaded.name === 'Midnight Track', 'loaded song by id')

  const renamed = await renameDiskSong(dir, 'song-1', 'Midnight Final')
  check(renamed === true, 'rename succeeded')
  const afterRename = await getDiskSong(dir, 'song-1')
  check(afterRename?.name === 'Midnight Final', 'rename persisted on disk')

  await deleteDiskSong(dir, 'song-2')
  const afterDelete = await listDiskSongs(dir)
  check(afterDelete.length === 1 && afterDelete[0].id === 'song-1', 'delete removed song')
} finally {
  await fs.rm(dir, { recursive: true, force: true })
}

console.log(`songs-store: ${checks} checks passed`)
