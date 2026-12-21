import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  exportSongAudio,
  exportSongProject,
  importSongProject,
  openSongsFolder,
  setExportModalOpen
} from '../actions'
import { songEnd, useStudio } from '../store'
import { STEPS_PER_BAR } from '../types'

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function ExportModal() {
  const open = useStudio((s) => s.exportModalOpen)
  const songName = useStudio((s) => s.songName)
  const bpm = useStudio((s) => s.bpm)
  const clips = useStudio((s) => s.clips)
  const cycle = useStudio((s) => s.cycle)
  const exporting = useStudio((s) => s.exporting)

  const [format, setFormat] = useState<'wav' | 'mp3'>('wav')
  const [range, setRange] = useState<'full' | 'cycle'>('full')
  const [destination, setDestination] = useState<'dialog' | 'recordings'>('dialog')
  const [addToLibrary, setAddToLibrary] = useState(true)
  const [hasFfmpeg, setHasFfmpeg] = useState(false)
  const [lastExport, setLastExport] = useState<{ path: string; format: string; durationSec: number } | null>(null)

  useEffect(() => {
    if (!open) return
    setLastExport(null)
    void window.stemdeck?.hasFfmpeg?.().then(setHasFfmpeg).catch(() => setHasFfmpeg(false))
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !exporting) setExportModalOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, exporting])

  if (!open) return null

  const endSteps = songEnd(clips)
  const fullBars = Math.ceil(endSteps / STEPS_PER_BAR)
  const fullSec = (endSteps * 60) / bpm / 4
  const hasCycle = !!cycle && cycle.end > cycle.start
  const cycleBars = hasCycle ? Math.ceil((cycle.end - cycle.start) / STEPS_PER_BAR) : 0
  const cycleSec = hasCycle ? ((cycle.end - cycle.start) * 60) / bpm / 4 : 0
  const canBounce = range === 'cycle' ? hasCycle : endSteps > 0

  const handleBounce = async () => {
    const res = await exportSongAudio({ format, range, destination, addToLibrary })
    if (res) setLastExport({ path: res.path, format: res.format, durationSec: res.durationSec })
  }

  return createPortal(
    <div
      className="modal-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget && !exporting) setExportModalOpen(false)
      }}
    >
      <div className="export-modal" role="dialog" aria-label="Export song">
        <div className="export-head">
          <div>
            <h3>EXPORT &amp; SHARE</h3>
            <span className="export-sub">{songName}</span>
          </div>
          <button
            className="mini-btn"
            disabled={exporting}
            onClick={() => setExportModalOpen(false)}
          >
            ✕
          </button>
        </div>

        <div className="export-section">
          <div className="export-section-title">BOUNCE AUDIO (FASTER THAN REAL TIME)</div>
          <div className="export-row">
            <label>Range</label>
            <div className="export-choices">
              <button
                className={`export-pill ${range === 'full' ? 'active' : ''}`}
                onClick={() => setRange('full')}
              >
                Full song ({fullBars} bars · {formatDuration(fullSec)})
              </button>
              <button
                className={`export-pill ${range === 'cycle' ? 'active' : ''}`}
                disabled={!hasCycle}
                onClick={() => setRange('cycle')}
              >
                Cycle range {hasCycle ? `(${cycleBars} bars · ${formatDuration(cycleSec)})` : '(not set)'}
              </button>
            </div>
          </div>

          <div className="export-row">
            <label>Format</label>
            <div className="export-choices">
              <button
                className={`export-pill ${format === 'wav' ? 'active' : ''}`}
                onClick={() => setFormat('wav')}
              >
                WAV · 16-bit Lossless
              </button>
              <button
                className={`export-pill ${format === 'mp3' ? 'active' : ''}`}
                disabled={!hasFfmpeg}
                title={hasFfmpeg ? 'Encode 320 kbps MP3 via ffmpeg' : 'Install ffmpeg to export MP3 directly'}
                onClick={() => setFormat('mp3')}
              >
                MP3 · 320 kbps {!hasFfmpeg && '(needs ffmpeg)'}
              </button>
            </div>
          </div>

          <div className="export-row">
            <label>Destination</label>
            <div className="export-choices">
              <button
                className={`export-pill ${destination === 'dialog' ? 'active' : ''}`}
                onClick={() => setDestination('dialog')}
              >
                Choose folder…
              </button>
              <button
                className={`export-pill ${destination === 'recordings' ? 'active' : ''}`}
                onClick={() => setDestination('recordings')}
              >
                StemDeck Recordings
              </button>
            </div>
          </div>

          <label className="export-check">
            <input
              type="checkbox"
              checked={addToLibrary}
              onChange={(e) => setAddToLibrary(e.target.checked)}
            />
            <span>Also add exported track to the DJ Library (load it onto Deck A / B)</span>
          </label>

          <div className="export-actions">
            <button
              className="export-primary"
              disabled={!canBounce || exporting}
              onClick={() => void handleBounce()}
            >
              {exporting ? 'RENDERING AUDIO…' : `⬇ EXPORT ${format.toUpperCase()}`}
            </button>
            {lastExport && (
              <button
                className="mini-btn"
                onClick={() => void window.stemdeck.revealPath(lastExport.path)}
              >
                REVEAL FILE
              </button>
            )}
          </div>
          {!canBounce && (
            <p className="export-note">Add at least one clip to the timeline before bouncing audio.</p>
          )}
          {lastExport && (
            <p className="export-done">
              ✓ Saved {lastExport.path.split(/[\\/]/).pop()} ({formatDuration(lastExport.durationSec)})
            </p>
          )}
        </div>

        <div className="export-section">
          <div className="export-section-title">PROJECT FILE (.STEMDECK)</div>
          <p className="export-note">
            Songs autosave to disk automatically. Export a portable <code>.stemdeck</code> file to back up or share a song with all tracks, patterns, sections, and synth patches.
          </p>
          <div className="export-actions">
            <button className="mini-btn" onClick={() => void exportSongProject()}>
              ⬇ EXPORT .STEMDECK…
            </button>
            <button
              className="mini-btn"
              onClick={() =>
                void importSongProject().then((ok) => {
                  if (ok) setExportModalOpen(false)
                })
              }
            >
              ⬆ IMPORT .STEMDECK…
            </button>
            <button className="mini-btn" onClick={() => void openSongsFolder()}>
              OPEN SONGS FOLDER
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}
