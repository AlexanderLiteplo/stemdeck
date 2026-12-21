import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { tip } from '../../components/TooltipLayer'
import {
  deleteSong,
  duplicateSong,
  exportSongProject,
  importSongProject,
  newSong,
  openSong,
  openSongsFolder,
  renameSong,
  saveSong,
  saveSongAsCopy,
  setExportModalOpen
} from '../actions'
import { songEnd, useStudio } from '../store'
import { SONG_TEMPLATES } from '../templates'
import { STEPS_PER_BAR } from '../types'

function ago(time: number): string {
  const seconds = (Date.now() - time) / 1000
  if (seconds < 45) return 'just now'
  if (seconds < 3600) return `${Math.round(seconds / 60)}m ago`
  if (seconds < 86400) return `${Math.round(seconds / 3600)}h ago`
  return new Date(time).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function fmtDur(seconds?: number): string | null {
  if (!seconds || seconds <= 0) return null
  const s = Math.round(seconds)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
}

type SortKey = 'recent' | 'name' | 'length'

/**
 * Song selector dropdown, autosave badge, SAVE, and EXPORT button.
 */
export function SongMenu() {
  const songName = useStudio((s) => s.songName)
  const dirty = useStudio((s) => s.songDirty)
  const exporting = useStudio((s) => s.exporting)
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  const close = useCallback(() => setOpen(false), [])

  return (
    <div className="song-menu">
      <button
        ref={anchor}
        className={`song-button ${open ? 'open' : ''}`}
        onClick={() => setOpen((v) => !v)}
        {...tip('Your songs', 'Open, search, create from templates, rename, copy, import/export or delete songs. All songs autosave to disk.')}
      >
        <span className="song-button-icon">♫</span>
        <span className="song-button-name">{songName}</span>
        <span className="song-button-caret">▾</span>
      </button>
      <span
        className={`save-state ${dirty ? 'saving' : ''}`}
        {...tip('Disk autosave', 'Every edit saves automatically to disk — no browser storage limit.')}
      >
        {dirty ? 'Saving…' : '✓ Saved'}
      </span>
      <button
        className="mini-btn"
        onClick={saveSong}
        {...tip('Save · ⌘S', 'Saves immediately (⇧⌘S saves a new copy).')}
      >
        SAVE
      </button>
      <button
        className="mini-btn export-btn"
        disabled={exporting}
        onClick={() => setExportModalOpen(true)}
        {...tip('Export audio or project', 'Bounce the full song (or cycle range) to lossless WAV / MP3 faster than real time, or export/import .stemdeck project files.')}
      >
        {exporting ? 'RENDERING…' : '⬇ EXPORT'}
      </button>
      {open && <SongList anchor={anchor.current} onClose={close} />}
    </div>
  )
}

function SongList({ anchor, onClose }: { anchor: HTMLElement | null; onClose: () => void }) {
  const songId = useStudio((s) => s.songId)
  const songName = useStudio((s) => s.songName)
  const songs = useStudio((s) => s.songs)
  const dirty = useStudio((s) => s.songDirty)
  const liveBpm = useStudio((s) => s.bpm)
  const liveEnd = useStudio((s) => songEnd(s.clips))
  const liveTracks = useStudio((s) => s.tracks.length)
  const liveSections = useStudio((s) => s.sections.length)

  const panel = useRef<HTMLDivElement>(null)
  const [renaming, setRenaming] = useState<{ id: string; draft: string } | null>(null)
  const [query, setQuery] = useState('')
  const [sortBy, setSortBy] = useState<SortKey>('recent')
  const [, setTick] = useState(0)

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node
      if (!panel.current?.contains(target) && !anchor?.contains(target)) onClose()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isTyping(e.target)) onClose()
    }
    const timer = setInterval(() => setTick((t) => t + 1), 60_000)
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey)
    return () => {
      clearInterval(timer)
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [anchor, onClose])

  const liveBars = Math.ceil(liveEnd / STEPS_PER_BAR)
  const liveDuration = Math.round((liveEnd * 60) / Math.max(1, liveBpm) / 4)

  const rows = useMemo(() => {
    const currentRow = {
      id: songId,
      name: songName,
      bpm: liveBpm,
      bars: liveBars,
      durationSec: liveDuration,
      trackCount: liveTracks,
      sectionCount: liveSections,
      savedAt: Date.now()
    }
    const all = [currentRow, ...songs.filter((song) => song.id !== songId)]
    const q = query.trim().toLowerCase()
    const filtered = q ? all.filter((s) => s.name.toLowerCase().includes(q)) : all
    return [...filtered].sort((a, b) => {
      if (a.id === songId) return -1
      if (b.id === songId) return 1
      if (sortBy === 'name') return a.name.localeCompare(b.name)
      if (sortBy === 'length') return (b.bars ?? 0) - (a.bars ?? 0)
      return b.savedAt - a.savedAt
    })
  }, [songId, songName, liveBpm, liveBars, liveDuration, liveTracks, liveSections, songs, query, sortBy])

  const rect = anchor?.getBoundingClientRect()
  const left = Math.min(rect?.left ?? 12, Math.max(12, window.innerWidth - 560))

  const commitRename = () => {
    if (renaming) renameSong(renaming.id, renaming.draft)
    setRenaming(null)
  }

  return createPortal(
    <div ref={panel} className="song-list" style={{ top: (rect?.bottom ?? 0) + 6, left }}>
      <div className="song-list-head">
        <span className="song-list-title">SONG LIBRARY · {songs.length || 1}</span>
        <span className="spacer" />
        <button
          className="mini-btn"
          onClick={() => {
            const id = saveSongAsCopy()
            if (id) setRenaming({ id, draft: useStudio.getState().songName })
          }}
          {...tip('Save copy · ⇧⌘S', 'Saves a duplicate of the open song and switches to it.')}
        >
          SAVE COPY
        </button>
        <button
          className="mini-btn"
          onClick={() =>
            void importSongProject().then((ok) => {
              if (ok) onClose()
            })
          }
          {...tip('Import .stemdeck', 'Open a .stemdeck song file from anywhere on your computer.')}
        >
          ⬆ IMPORT
        </button>
        <button
          className="mini-btn"
          onClick={() => void openSongsFolder()}
          {...tip('Open folder', 'Reveal your saved songs folder in Finder / File Explorer.')}
        >
          FOLDER
        </button>
      </div>

      <div className="song-templates-strip">
        <span className="song-templates-label">NEW:</span>
        {SONG_TEMPLATES.map((template) => (
          <button
            key={template.id}
            className="mini-btn new-song"
            onClick={() => {
              const id = newSong(template.id)
              setRenaming({ id, draft: useStudio.getState().songName })
            }}
            {...tip(template.label, 'Start a new song from this template. Your current song stays saved.')}
          >
            ＋{' '}
            {template.id === 'blank'
              ? 'BLANK'
              : template.id === 'blueprint'
                ? '64-BAR BLUEPRINT'
                : template.id === 'house'
                  ? 'HOUSE (64)'
                  : 'JUNGLE (36)'}
          </button>
        ))}
      </div>

      <div className="song-filter-bar">
        <input
          type="text"
          className="song-search"
          placeholder="Filter songs…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="song-sort">
          {(['recent', 'name', 'length'] as const).map((key) => (
            <button
              key={key}
              className={`mini-btn ${sortBy === key ? 'active' : ''}`}
              onClick={() => setSortBy(key)}
            >
              {key === 'recent' ? 'RECENT' : key === 'name' ? 'A–Z' : 'LENGTH'}
            </button>
          ))}
        </div>
      </div>

      <div className="song-rows">
        {rows.length === 0 && <div className="song-empty">No songs match “{query}”.</div>}
        {rows.map((song) => {
          const current = song.id === songId
          const dur = fmtDur(song.durationSec)
          const meta = [
            song.bars === 0 ? 'empty' : song.bars ? `${song.bars} bars${dur ? ` (${dur})` : ''}` : null,
            song.bpm ? `${Math.round(song.bpm)} BPM` : null,
            song.trackCount ? `${song.trackCount} tracks` : null,
            song.sectionCount ? `${song.sectionCount} sections` : null,
            current ? (dirty ? 'saving…' : 'open now') : ago(song.savedAt)
          ].filter(Boolean)
          return (
            <div key={song.id} className={`song-row ${current ? 'current' : ''}`}>
              {renaming?.id === song.id ? (
                <form
                  className="song-rename"
                  onSubmit={(e) => {
                    e.preventDefault()
                    commitRename()
                  }}
                >
                  <input
                    autoFocus
                    maxLength={60}
                    value={renaming.draft}
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => setRenaming({ id: song.id, draft: e.target.value })}
                    onKeyDown={(e) => e.key === 'Escape' && setRenaming(null)}
                    onBlur={commitRename}
                  />
                </form>
              ) : (
                <button
                  className="song-open"
                  onClick={() => {
                    if (!current) void openSong(song.id)
                    onClose()
                  }}
                  {...tip(song.name, current ? 'Currently open.' : 'Open this song.')}
                >
                  <span className="song-row-name">
                    {current && <span className="song-row-dot">●</span>}
                    {song.name}
                  </span>
                  <span className="song-row-meta">{meta.join(' · ')}</span>
                </button>
              )}
              <div className="song-row-actions">
                <button
                  className="mini-btn"
                  onClick={() => setRenaming({ id: song.id, draft: song.name })}
                  {...tip('Rename')}
                >
                  RENAME
                </button>
                <button
                  className="mini-btn"
                  onClick={() => void duplicateSong(song.id)}
                  {...tip('Copy', `Duplicate “${song.name}”.`)}
                >
                  COPY
                </button>
                <button
                  className="mini-btn"
                  onClick={() => void exportSongProject(song.id)}
                  {...tip('Export .stemdeck', 'Save a portable .stemdeck backup file.')}
                >
                  ⬇
                </button>
                <button
                  className="mini-btn danger"
                  onClick={() => {
                    if (window.confirm(`Delete “${song.name}” for good?\n\nThis can't be undone.`)) {
                      void deleteSong(song.id)
                    }
                  }}
                  {...tip('Delete', 'Deletes this song permanently.')}
                >
                  ✕
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </div>,
    document.body
  )
}
