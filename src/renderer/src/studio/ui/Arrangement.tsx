import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Fader } from '../../components/Fader'
import { tip } from '../../components/TooltipLayer'
import { showToast } from '../../state/store'
import {
  SECTION_PRESETS,
  TRACK_COLORS,
  addClip,
  addSection,
  addSynthTrack,
  copyClips,
  copySelectedClips,
  cutSelectedClips,
  cycleSection,
  deleteClips,
  deleteSection,
  duplicateClips,
  duplicateSection,
  duplicateSynthTrack,
  insertBarsAtPlayhead,
  joinSelectedClips,
  makeClipsUnique,
  moveTrack,
  nudgeClips,
  openEditorForTrack,
  pasteClips,
  placeClips,
  removeTrack,
  renamePatternLabel,
  renameSection,
  renameTrack,
  seekSong,
  selectClips,
  selectTrack,
  setCycle,
  setFocus,
  setSnap,
  setTool,
  setTrackColor,
  setTrackMixer,
  setZoom,
  splitClipsAt,
  toggleArrangementTrack,
  toggleFollowPlayhead,
  transportPosition,
  updateSectionBounds
} from '../actions'
import { clampShift, clipEnd, trimStart } from '../clips'
import { ZOOM_MAX, ZOOM_MIN, patternSteps, songEnd, useStudio } from '../store'
import {
  CHOP_PADS,
  DRUM_VOICES,
  STEPS_PER_BAR,
  type Clip,
  type CycleRange,
  type Pattern,
  type SongSection,
  type StudioTrack
} from '../types'
import { patternColor } from './colors'
import { Seg } from './Param'
import { SongMenu } from './SongMenu'
import { usePatternDrag, type PatternDrag } from './patternDrag'

const HEAD_WIDTH = 228
const TRACK_ROW_H = 56
const EDGE_PX = 7
const DRAG_PX = 4
const SPARE_BARS = 16
const MIN_BARS = 64

const TRACK_ICONS = { drums: '◉', chops: '✂', synth: '♪' } as const
const DEFAULT_TRACK_COLORS = { drums: '#39c5ff', chops: '#ff7a39', synth: '#7c5cff' } as const

const stepsToPx = (steps: number, zoom: number) => (steps / STEPS_PER_BAR) * zoom
const pxToSteps = (px: number, zoom: number) => (px / zoom) * STEPS_PER_BAR
const snapTo = (steps: number, snap: number, round: (n: number) => number = Math.round) => round(steps / snap) * snap

function trackAccent(track: StudioTrack, index: number): string {
  if (track.color) return track.color
  if (track.kind === 'drums') return DEFAULT_TRACK_COLORS.drums
  if (track.kind === 'chops') return DEFAULT_TRACK_COLORS.chops
  return TRACK_COLORS[(index + 2) % TRACK_COLORS.length]
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
}

function playheadStep(): number {
  const { songPos, snap, mode } = useStudio.getState()
  const live = mode === 'song' ? transportPosition() : -1
  return snapTo(live >= 0 ? live : songPos, snap)
}

function formatSecShort(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function dropPatternOnTimeline(drag: PatternDrag): void {
  const lane = document.elementFromPoint(drag.x, drag.y)?.closest<HTMLElement>('.lane')
  if (!lane) return
  const { zoom, snap, tracks } = useStudio.getState()
  if (lane.dataset.track !== drag.trackId) {
    const owner = tracks.find((t) => t.id === drag.trackId)?.name ?? 'its own'
    showToast(`Pattern ${drag.name} belongs to the ${owner} track — drop it on that lane`)
    return
  }
  const x = drag.x - lane.getBoundingClientRect().left
  addClip(drag.trackId, snapTo(pxToSteps(x, zoom), snap, Math.floor), drag.patternId)
}

type ClipDrag =
  | { kind: 'move'; id: string; originX: number; copy: boolean; delta: number; collapse: boolean }
  | { kind: 'trim-start' | 'trim-end'; id: string; originX: number; delta: number }

interface MarqueeBox {
  x0: number
  y0: number
  x1: number
  y1: number
  additive: boolean
  baseIds: string[]
}

type ContextMenuState =
  | { kind: 'clip'; x: number; y: number; clipId: string; patternId: string }
  | { kind: 'lane'; x: number; y: number; trackId: string; step: number }
  | { kind: 'section'; x: number; y: number; section: SongSection }

/**
 * GarageBand-style multi-track song arrangement workspace:
 * - Song Overview minimap for instant navigation across long 100+ bar songs
 * - Arrangement Track with named/colored sections (Intro, Verse, Chorus, Drop…)
 * - Track headers with color stripe, Mute/Solo, Volume, Stereo Pan, Reorder & Duplicate
 * - Marquee box selection, clip splitting/joining/looping, and right-click context menus
 */
export function Arrangement({ fillHeight, height }: { fillHeight: boolean; height?: number }) {
  const tracks = useStudio((s) => s.tracks)
  const clips = useStudio((s) => s.clips)
  const patterns = useStudio((s) => s.patterns)
  const sections = useStudio((s) => s.sections)
  const selected = useStudio((s) => s.selectedClips)
  const selectedTrack = useStudio((s) => s.selectedTrack)
  const zoom = useStudio((s) => s.zoom)
  const snap = useStudio((s) => s.snap)
  const tool = useStudio((s) => s.tool)
  const bpm = useStudio((s) => s.bpm)
  const showArrangementTrack = useStudio((s) => s.showArrangementTrack)
  const focused = useStudio((s) => s.focus === 'arrange')
  const dropTrack = usePatternDrag((s) => s.drag?.trackId)

  const [drag, setDrag] = useState<ClipDrag | null>(null)
  const [marquee, setMarquee] = useState<MarqueeBox | null>(null)
  const [ctxMenu, setCtxMenu] = useState<ContextMenuState | null>(null)
  const [scrollState, setScrollState] = useState({ left: 0, width: 900 })

  const scroller = useRef<HTMLDivElement>(null)
  const lanesWrap = useRef<HTMLDivElement>(null)

  const loneClip = selected.length === 1 ? selected[0] : null
  useEffect(() => {
    const view = scroller.current
    const clip = useStudio.getState().clips.find((c) => c.id === loneClip)
    if (!view || !clip) return
    const { zoom } = useStudio.getState()
    const left = stepsToPx(clip.start, zoom)
    const right = stepsToPx(clip.start + clip.length, zoom)
    const visible = view.clientWidth - HEAD_WIDTH
    if (left < view.scrollLeft || right > view.scrollLeft + visible) view.scrollLeft = Math.max(0, left - 80)
  }, [loneClip])

  const syncScrollMetrics = useCallback(() => {
    const el = scroller.current
    if (!el) return
    setScrollState({ left: el.scrollLeft, width: Math.max(120, el.clientWidth - HEAD_WIDTH) })
  }, [])

  useEffect(() => {
    syncScrollMetrics()
    window.addEventListener('resize', syncScrollMetrics)
    return () => window.removeEventListener('resize', syncScrollMetrics)
  }, [syncScrollMetrics])

  const clipEndSteps = songEnd(clips)
  const secEndSteps = sections.reduce((max, s) => Math.max(max, s.start + s.length), 0)
  const end = Math.max(clipEndSteps, secEndSteps)
  const bars = Math.max(MIN_BARS, Math.ceil(end / STEPS_PER_BAR) + SPARE_BARS)
  const width = bars * zoom

  const preview = useMemo(() => previewDrag(clips, selected, drag, snap), [clips, selected, drag, snap])

  useArrangeKeys()

  const fitSongToView = useCallback(() => {
    const view = scroller.current
    if (!view) return
    const available = Math.max(240, view.clientWidth - HEAD_WIDTH - 24)
    const songBars = Math.max(8, Math.ceil(Math.max(clipEndSteps, secEndSteps) / STEPS_PER_BAR) + 2)
    setZoom(available / songBars)
    view.scrollLeft = 0
  }, [clipEndSteps, secEndSteps])

  // Ctrl/Cmd+Wheel horizontal zoom around cursor, Shift+Wheel horizontal scroll.
  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && !e.metaKey) return
    e.preventDefault()
    const view = scroller.current
    if (!view) return
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15
    const nextZoom = Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom * factor)))
    if (nextZoom === zoom) return
    const rect = view.getBoundingClientRect()
    const cursorPx = e.clientX - rect.left - HEAD_WIDTH + view.scrollLeft
    const cursorBar = cursorPx / zoom
    setZoom(nextZoom)
    requestAnimationFrame(() => {
      if (scroller.current) {
        scroller.current.scrollLeft = Math.max(0, cursorBar * nextZoom - (e.clientX - rect.left - HEAD_WIDTH))
      }
    })
  }

  const beginDrag = (clip: Clip, e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation()
    if (e.button !== 0) return
    const rect = e.currentTarget.getBoundingClientRect()
    if (tool === 'split') {
      const at = snapTo(clip.start + pxToSteps(e.clientX - rect.left, zoom), snap)
      splitClipsAt(at, [clip.id])
      selectClips([])
      return
    }
    const already = selected.includes(clip.id)
    if (e.shiftKey) {
      selectClips(already ? selected.filter((id) => id !== clip.id) : [...selected, clip.id])
      return
    }
    if (!already) selectClips([clip.id])
    e.currentTarget.setPointerCapture(e.pointerId)
    const x = e.clientX - rect.left
    const kind = x < EDGE_PX ? 'trim-start' : x > rect.width - EDGE_PX ? 'trim-end' : 'move'
    setDrag(
      kind === 'move'
        ? { kind, id: clip.id, originX: e.clientX, copy: e.altKey, delta: 0, collapse: already && selected.length > 1 }
        : { kind, id: clip.id, originX: e.clientX, delta: 0 }
    )
  }

  const moveDrag = (e: React.PointerEvent) => {
    if (!drag) return
    const delta = snapTo(pxToSteps(e.clientX - drag.originX, zoom), snap)
    if (delta !== drag.delta) setDrag({ ...drag, delta })
  }

  const endDrag = () => {
    if (!drag) return
    setDrag(null)
    if (preview.changed.length === 0) {
      if (drag.kind === 'move' && drag.collapse) selectClips([drag.id])
      return
    }
    if (drag.kind === 'move' && drag.copy) copyClips(preview.changed)
    else placeClips(preview.changed)
  }

  // Marquee box selection across lanes for effortless multi-track editing of long songs.
  const beginMarquee = (trackId: string, e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !lanesWrap.current) return
    const wrapRect = lanesWrap.current.getBoundingClientRect()
    const x0 = e.clientX - wrapRect.left
    const y0 = e.clientY - wrapRect.top
    const additive = e.shiftKey || e.metaKey || e.ctrlKey
    const baseIds = additive ? [...useStudio.getState().selectedClips] : []
    selectTrack(trackId)
    if (!additive) selectClips([])

    let active = false
    const onMove = (ev: PointerEvent) => {
      const x1 = ev.clientX - wrapRect.left
      const y1 = ev.clientY - wrapRect.top
      if (!active && Math.hypot(x1 - x0, y1 - y0) < DRAG_PX) return
      active = true
      setMarquee({ x0, y0, x1, y1, additive, baseIds })
      const leftPx = Math.min(x0, x1) - HEAD_WIDTH
      const rightPx = Math.max(x0, x1) - HEAD_WIDTH
      const topRow = Math.floor(Math.min(y0, y1) / TRACK_ROW_H)
      const botRow = Math.floor(Math.max(y0, y1) / TRACK_ROW_H)
      const s = useStudio.getState()
      const hitIds = new Set(baseIds)
      s.tracks.forEach((tr, rowIdx) => {
        if (rowIdx < topRow || rowIdx > botRow) return
        for (const c of s.clips) {
          if (c.trackId !== tr.id) continue
          const cLeft = stepsToPx(c.start, s.zoom)
          const cRight = stepsToPx(clipEnd(c), s.zoom)
          if (cRight > leftPx && cLeft < rightPx) hitIds.add(c.id)
        }
      })
      selectClips([...hitIds])
    }
    const onUp = () => {
      setMarquee(null)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  return (
    <section
      className={`arrange ${focused ? 'focused' : ''} ${fillHeight ? 'fill' : ''}`}
      style={!fillHeight && height ? { height } : undefined}
      onPointerDownCapture={() => setFocus('arrange')}
    >
      <Toolbar onFit={fitSongToView} />
      <OverviewMinimap
        bars={bars}
        zoom={zoom}
        scrollLeft={scrollState.left}
        viewportWidth={scrollState.width}
        onScrollTo={(left) => {
          if (scroller.current) scroller.current.scrollLeft = left
        }}
      />
      <div
        className="arrange-body"
        ref={scroller}
        onScroll={syncScrollMetrics}
        onWheel={onWheel}
      >
        <div className="arrange-grid" style={{ width: HEAD_WIDTH + width }}>
          <div className="arrange-sticky-top">
            {showArrangementTrack && (
              <div className="arrange-row section-row">
                <div className="arrange-corner section-corner">
                  <span className="section-track-label">SECTIONS</span>
                  <button
                    className="mini-btn"
                    onClick={() => addSection()}
                    {...tip('Add arrangement section', 'Adds a named section marker (Intro, Verse, Chorus, Drop…) so you can jump, cycle, or duplicate entire multi-track sections at once.')}
                  >
                    ＋ SEC
                  </button>
                </div>
                <SectionsTrack
                  bars={bars}
                  zoom={zoom}
                  onContextMenu={(e, section) => {
                    e.preventDefault()
                    setCtxMenu({ kind: 'section', x: e.clientX, y: e.clientY, section })
                  }}
                />
              </div>
            )}
            <div className="arrange-row ruler-row">
              <div className="arrange-corner">
                <button
                  className="mini-btn add-track-btn"
                  onClick={addSynthTrack}
                  {...tip('Add synth track', 'Adds another software instrument track with its own sound, pan, volume, and piano roll (up to 16 synth tracks).')}
                >
                  ＋ TRACK
                </button>
                <button
                  className={`mini-btn ${showArrangementTrack ? 'active' : ''}`}
                  onClick={toggleArrangementTrack}
                  {...tip('Arrangement Track', 'Show or hide the GarageBand-style Arrangement Sections row above the bar ruler.')}
                >
                  SEC
                </button>
              </div>
              <Ruler bars={bars} zoom={zoom} snap={snap} bpm={bpm} />
            </div>
          </div>

          <div className="arrange-lanes-wrap" ref={lanesWrap}>
            {tracks.map((track, idx) => {
              const color = trackAccent(track, idx)
              return (
                <div className={`arrange-row ${track.id === selectedTrack ? 'selected' : ''}`} key={track.id}>
                  <TrackHead
                    track={track}
                    index={idx}
                    totalTracks={tracks.length}
                    color={color}
                    selected={track.id === selectedTrack}
                    canRemove={track.kind === 'synth' && tracks.filter((t) => t.kind === 'synth').length > 1}
                  />
                  <div
                    className={`lane ${tool === 'split' ? 'cutting' : ''} ${dropTrack === undefined ? '' : dropTrack === track.id ? 'drop-ok' : 'drop-no'}`}
                    data-track={track.id}
                    style={{ width, backgroundSize: `${zoom * 4}px 100%, ${zoom}px 100%, ${zoom / 4}px 100%` }}
                    onPointerDown={(e) => beginMarquee(track.id, e)}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      const x = e.clientX - e.currentTarget.getBoundingClientRect().left
                      const step = snapTo(pxToSteps(x, zoom), snap, Math.floor)
                      setCtxMenu({ kind: 'lane', x: e.clientX, y: e.clientY, trackId: track.id, step })
                    }}
                    onDoubleClick={(e) => {
                      const x = e.clientX - e.currentTarget.getBoundingClientRect().left
                      addClip(track.id, snapTo(pxToSteps(x, zoom), snap, Math.floor))
                    }}
                  >
                    {preview.clips
                      .filter((c) => c.trackId === track.id)
                      .map((clip) => (
                        <ClipView
                          key={clip.id}
                          clip={clip}
                          pattern={patterns[clip.patternId]}
                          trackColor={color}
                          zoom={zoom}
                          selected={selected.includes(clip.id)}
                          onPointerDown={(e) => beginDrag(clips.find((c) => c.id === clip.id) ?? clip, e)}
                          onPointerMove={moveDrag}
                          onPointerUp={endDrag}
                          onDoubleClick={(e) => {
                            e.stopPropagation()
                            selectClips([clip.id])
                            openEditorForTrack(track.id)
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault()
                            e.stopPropagation()
                            if (!selected.includes(clip.id)) selectClips([clip.id])
                            setCtxMenu({
                              kind: 'clip',
                              x: e.clientX,
                              y: e.clientY,
                              clipId: clip.id,
                              patternId: clip.patternId
                            })
                          }}
                        />
                      ))}
                    {preview.ghosts
                      .filter((c) => c.trackId === track.id)
                      .map((clip) => (
                        <ClipView
                          key={`ghost-${clip.id}`}
                          clip={clip}
                          pattern={patterns[clip.patternId]}
                          trackColor={color}
                          zoom={zoom}
                          selected
                          ghost
                        />
                      ))}
                    {!clips.some((c) => c.trackId === track.id) && (
                      <span className="lane-hint">
                        Double-click to place pattern {patterns[track.patternId]?.name} · drag across lanes to box-select
                      </span>
                    )}
                  </div>
                </div>
              )
            })}
            {marquee && (
              <div
                className="marquee-box"
                style={{
                  left: Math.max(HEAD_WIDTH, Math.min(marquee.x0, marquee.x1)),
                  top: Math.min(marquee.y0, marquee.y1),
                  width: Math.abs(marquee.x1 - marquee.x0),
                  height: Math.abs(marquee.y1 - marquee.y0)
                }}
              />
            )}
          </div>
          <SongPlayhead zoom={zoom} scroller={scroller} />
        </div>
      </div>
      {ctxMenu && <TimelineContextMenu menu={ctxMenu} onClose={() => setCtxMenu(null)} />}
    </section>
  )
}

/** Full-song minimap strip so 100+ bar songs can be scanned and jumped across in one click. */
function OverviewMinimap({
  bars,
  zoom,
  scrollLeft,
  viewportWidth,
  onScrollTo
}: {
  bars: number
  zoom: number
  scrollLeft: number
  viewportWidth: number
  onScrollTo: (left: number) => void
}) {
  const tracks = useStudio((s) => s.tracks)
  const clips = useStudio((s) => s.clips)
  const sections = useStudio((s) => s.sections)
  const barRef = useRef<HTMLDivElement>(null)
  const playheadRef = useRef<HTMLDivElement>(null)

  const totalSteps = bars * STEPS_PER_BAR
  const totalPx = bars * zoom
  const vpLeftPct = Math.max(0, Math.min(100, (scrollLeft / Math.max(1, totalPx)) * 100))
  const vpWidthPct = Math.max(3, Math.min(100 - vpLeftPct, (viewportWidth / Math.max(1, totalPx)) * 100))

  useEffect(() => {
    let raf = 0
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const el = playheadRef.current
      if (!el) return
      const { mode, songPos, playing } = useStudio.getState()
      const live = playing && mode === 'song' ? transportPosition() : -1
      const pos = live >= 0 ? live : songPos
      el.style.left = `${Math.min(100, Math.max(0, (pos / totalSteps) * 100))}%`
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [totalSteps])

  const jumpToClientX = (clientX: number) => {
    const rect = barRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0) return
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    const targetLeft = ratio * totalPx - viewportWidth / 2
    onScrollTo(Math.max(0, Math.min(Math.max(0, totalPx - viewportWidth), targetLeft)))
  }

  return (
    <div
      className="overview-minimap"
      ref={barRef}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        jumpToClientX(e.clientX)
        const onMove = (ev: PointerEvent) => jumpToClientX(ev.clientX)
        const onUp = () => {
          window.removeEventListener('pointermove', onMove)
          window.removeEventListener('pointerup', onUp)
        }
        window.addEventListener('pointermove', onMove)
        window.addEventListener('pointerup', onUp)
      }}
      {...tip('Song overview', 'Minimap of your entire song. Click or drag to jump anywhere in a long arrangement.')}
    >
      <div className="overview-sections">
        {sections.map((sec) => (
          <div
            key={sec.id}
            className="overview-sec"
            style={{
              left: `${(sec.start / totalSteps) * 100}%`,
              width: `${(sec.length / totalSteps) * 100}%`,
              background: sec.color
            }}
            title={sec.name}
          />
        ))}
      </div>
      <div className="overview-clips">
        {tracks.map((track, idx) => {
          const color = trackAccent(track, idx)
          const topPct = (idx / Math.max(1, tracks.length)) * 100
          const hPct = 100 / Math.max(1, tracks.length)
          return clips
            .filter((c) => c.trackId === track.id)
            .map((c) => (
              <div
                key={c.id}
                className="overview-clip"
                style={{
                  left: `${(c.start / totalSteps) * 100}%`,
                  width: `${Math.max(0.3, (c.length / totalSteps) * 100)}%`,
                  top: `${topPct}%`,
                  height: `${Math.max(12, hPct - 4)}%`,
                  background: color
                }}
              />
            ))
        })}
      </div>
      <div
        className="overview-viewport"
        style={{ left: `${vpLeftPct}%`, width: `${vpWidthPct}%` }}
      />
      <div className="overview-playhead" ref={playheadRef} />
    </div>
  )
}

/** GarageBand-style Arrangement Track with named/colored sections that can be jumped, cycled, resized, or duplicated across all tracks. */
function SectionsTrack({
  bars,
  zoom,
  onContextMenu
}: {
  bars: number
  zoom: number
  onContextMenu: (e: React.MouseEvent, section: SongSection) => void
}) {
  const sections = useStudio((s) => s.sections)
  const [renaming, setRenaming] = useState<{ id: string; draft: string } | null>(null)
  const [resizing, setResizing] = useState<{ id: string; start: number; length: number } | null>(null)

  const beginResize = (sec: SongSection, e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    const originX = e.clientX
    const startLen = sec.length
    const onMove = (ev: PointerEvent) => {
      const deltaBars = Math.round((ev.clientX - originX) / zoom)
      const nextLen = Math.max(STEPS_PER_BAR, startLen + deltaBars * STEPS_PER_BAR)
      setResizing({ id: sec.id, start: sec.start, length: nextLen })
    }
    const onUp = (ev: PointerEvent) => {
      const deltaBars = Math.round((ev.clientX - originX) / zoom)
      const nextLen = Math.max(STEPS_PER_BAR, startLen + deltaBars * STEPS_PER_BAR)
      setResizing(null)
      if (nextLen !== startLen) updateSectionBounds(sec.id, sec.start, nextLen)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  return (
    <div
      className="sections-lane"
      style={{ width: bars * zoom, backgroundSize: `${zoom * 4}px 100%, ${zoom}px 100%` }}
      onDoubleClick={(e) => {
        const x = e.clientX - e.currentTarget.getBoundingClientRect().left
        const bar = Math.max(0, Math.floor(x / zoom))
        addSection(undefined, bar * STEPS_PER_BAR, 8)
      }}
    >
      {sections.length === 0 && (
        <span className="sections-empty-hint">
          Double-click here or click ＋ SEC to mark Intro / Verse / Chorus / Drop sections
        </span>
      )}
      {sections.map((sec) => {
        const activeLen = resizing?.id === sec.id ? resizing.length : sec.length
        const secBars = Math.round(activeLen / STEPS_PER_BAR)
        return (
          <div
            key={sec.id}
            className="section-banner"
            style={{
              left: stepsToPx(sec.start, zoom),
              width: stepsToPx(activeLen, zoom),
              borderColor: sec.color,
              background: `color-mix(in srgb, ${sec.color} 26%, #141824)`
            }}
            onClick={() => seekSong(sec.start)}
            onDoubleClick={(e) => {
              e.stopPropagation()
              cycleSection(sec.id)
            }}
            onContextMenu={(e) => onContextMenu(e, sec)}
            {...tip(
              `${sec.name} (${secBars} bars)`,
              'Click to jump here · Double-click to cycle-loop this section · Right-click to duplicate across ALL tracks, rename, or ripple-delete · Drag right edge to resize.'
            )}
          >
            {renaming?.id === sec.id ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  renameSection(sec.id, renaming.draft)
                  setRenaming(null)
                }}
              >
                <input
                  className="section-rename-input"
                  autoFocus
                  maxLength={24}
                  value={renaming.draft}
                  onClick={(e) => e.stopPropagation()}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => setRenaming({ id: sec.id, draft: e.target.value })}
                  onKeyDown={(e) => e.key === 'Escape' && setRenaming(null)}
                  onBlur={() => {
                    renameSection(sec.id, renaming.draft)
                    setRenaming(null)
                  }}
                />
              </form>
            ) : (
              <span className="section-banner-title">
                <span className="section-dot" style={{ background: sec.color }} />
                <span className="section-name">{sec.name}</span>
                <span className="section-bars">{secBars}b</span>
              </span>
            )}
            <span className="section-banner-actions" onClick={(e) => e.stopPropagation()}>
              <button
                className="sec-act-btn"
                title="Duplicate this section (all tracks)"
                onClick={() => duplicateSection(sec.id)}
              >
                ⧉
              </button>
              <button
                className="sec-act-btn"
                title="Rename section"
                onClick={() => setRenaming({ id: sec.id, draft: sec.name })}
              >
                ✎
              </button>
              <button
                className="sec-act-btn"
                title="Remove section marker (Shift+click removes clips & closes gap)"
                onClick={(e) => deleteSection(sec.id, e.shiftKey)}
              >
                ✕
              </button>
            </span>
            <div className="section-resize-handle" onPointerDown={(e) => beginResize(sec, e)} />
          </div>
        )
      })}
    </div>
  )
}

interface DragPreview {
  clips: Clip[]
  ghosts: Clip[]
  changed: Clip[]
}

function previewDrag(clips: Clip[], selected: string[], drag: ClipDrag | null, snap: number): DragPreview {
  if (!drag) return { clips, ghosts: [], changed: [] }
  if (drag.kind === 'move') {
    const picked = clips.filter((c) => selected.includes(c.id))
    const shift = clampShift(picked, drag.delta)
    if (shift === 0) return { clips, ghosts: [], changed: [] }
    const moved = picked.map((c) => ({ ...c, start: c.start + shift }))
    if (drag.copy) return { clips, ghosts: moved, changed: moved }
    const byId = new Map(moved.map((c) => [c.id, c]))
    return { clips: clips.map((c) => byId.get(c.id) ?? c), ghosts: [], changed: moved }
  }
  const clip = clips.find((c) => c.id === drag.id)
  if (!clip) return { clips, ghosts: [], changed: [] }
  const edited =
    drag.kind === 'trim-end'
      ? { ...clip, length: Math.max(snap, clip.length + drag.delta) }
      : trimStart(clip, Math.min(clip.length - snap, Math.max(-clip.start, drag.delta)))
  if (edited.start === clip.start && edited.length === clip.length) return { clips, ghosts: [], changed: [] }
  return { clips: clips.map((c) => (c.id === clip.id ? edited : c)), ghosts: [], changed: [edited] }
}

function useArrangeKeys(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useStudio.getState()
      if (s.view !== 'studio' || s.focus !== 'arrange' || isTyping(e.target)) return
      const mod = e.metaKey || e.ctrlKey
      const handled = (): void => e.preventDefault()
      if (mod && e.code === 'KeyD') return handled(), duplicateClips()
      if (mod && e.code === 'KeyC') return handled(), copySelectedClips()
      if (mod && e.code === 'KeyX') return handled(), cutSelectedClips()
      if (mod && e.code === 'KeyV') return handled(), pasteClips(playheadStep())
      if (mod && (e.code === 'KeyT' || e.code === 'KeyE')) return handled(), splitClipsAt(playheadStep())
      if (mod && e.code === 'KeyJ') return handled(), joinSelectedClips()
      if (mod && e.code === 'KeyA') return handled(), selectClips(s.clips.map((c) => c.id))
      if (mod || s.selectedClips.length === 0) return
      if (e.code === 'Delete' || e.code === 'Backspace') return handled(), deleteClips()
      if (e.code === 'Escape') return selectClips([])
      if (e.code === 'ArrowLeft') return handled(), nudgeClips(-s.snap)
      if (e.code === 'ArrowRight') return handled(), nudgeClips(s.snap)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

function Toolbar({ onFit }: { onFit: () => void }) {
  const tool = useStudio((s) => s.tool)
  const snap = useStudio((s) => s.snap)
  const zoom = useStudio((s) => s.zoom)
  const follow = useStudio((s) => s.followPlayhead)
  const count = useStudio((s) => s.selectedClips.length)
  const none = count === 0
  const [secPicker, setSecPicker] = useState(false)

  return (
    <div className="arrange-bar">
      <SongMenu />
      <Seg
        options={['select', 'split'] as const}
        labels={{ select: '↖ MOVE', split: '✂ CUT' }}
        value={tool}
        title="Tool"
        help="MOVE: drag clips or box-select across lanes. CUT: click any clip to slice it in two."
        onChange={setTool}
      />
      <Seg
        options={[STEPS_PER_BAR, 4] as const}
        labels={{ [STEPS_PER_BAR]: 'BAR', 4: 'BEAT' }}
        value={snap}
        title="Snap"
        help="Snap timeline moves, trims and cuts to whole bars or individual beats."
        onChange={setSnap}
      />
      <span className="arrange-actions">
        <button className="mini-btn" onClick={() => splitClipsAt(playheadStep())} {...tip('Split · ⌘T', 'Cuts selected clips (or all clips) at the playhead.')}>
          SPLIT
        </button>
        <button className="mini-btn" disabled={none} onClick={copySelectedClips} {...tip('Copy · ⌘C')}>
          COPY
        </button>
        <button className="mini-btn" onClick={() => pasteClips(playheadStep())} {...tip('Paste · ⌘V')}>
          PASTE
        </button>
        <button className="mini-btn" disabled={none} onClick={duplicateClips} {...tip('Duplicate · ⌘D')}>
          DUP
        </button>
        <button className="mini-btn" disabled={count < 2} onClick={joinSelectedClips} {...tip('Join clips · ⌘J', 'Merges 2+ selected clips on the same track (up to 8 bars) into one new editable pattern.')}>
          JOIN
        </button>
        <button className="mini-btn" disabled={none} onClick={makeClipsUnique} {...tip('Make unique', 'Gives selected clips their own unlinked pattern copy so editing them won’t affect other clips.')}>
          UNIQUE
        </button>
        <button className="mini-btn" disabled={none} onClick={() => deleteClips()} {...tip('Delete · ⌫')}>
          DEL
        </button>
      </span>
      <span className="arrange-actions arrange-structure-actions">
        <span className="sec-menu-wrap">
          <button
            className="mini-btn"
            onClick={() => setSecPicker((v) => !v)}
            {...tip('Add song section', 'Drop a named section marker (Intro, Verse, Chorus, Bridge, Drop, Outro) onto the Arrangement Track.')}
          >
            ＋ SECTION ▾
          </button>
          {secPicker && (
            <div className="sec-preset-pop" onMouseLeave={() => setSecPicker(false)}>
              {SECTION_PRESETS.map((p) => (
                <button
                  key={p.name}
                  className="sec-preset-item"
                  onClick={() => {
                    addSection(p.name, undefined, p.bars, p.color)
                    setSecPicker(false)
                  }}
                >
                  <span className="section-dot" style={{ background: p.color }} />
                  <span>{p.name}</span>
                  <span className="sec-preset-bars">{p.bars}b</span>
                </button>
              ))}
            </div>
          )}
        </span>
        <button
          className="mini-btn"
          onClick={() => insertBarsAtPlayhead(4)}
          {...tip('Insert 4 blank bars', 'Opens 4 bars of space at the playhead and shifts every downstream clip and section right — great for adding a bridge or breakdown mid-song.')}
        >
          ＋4 BARS
        </button>
      </span>
      <span className="spacer" />
      <button
        className={`mini-btn ${follow ? 'active' : ''}`}
        onClick={toggleFollowPlayhead}
        {...tip('Follow playhead', 'Automatically scroll the timeline to keep the playhead in view during playback.')}
      >
        FOLLOW
      </button>
      <span className="arrange-zoom" {...tip('Timeline zoom', 'Fit the whole song on screen, or zoom from 8px/bar (whole 3-minute song) up to 160px/bar. Ctrl/⌘ + scroll wheel also zooms.')}>
        <button className="mini-btn" onClick={onFit}>FIT</button>
        <button className="mini-btn" onClick={() => setZoom(zoom / 1.3)}>−</button>
        <input
          type="range"
          className="zoom-slider"
          min={ZOOM_MIN}
          max={ZOOM_MAX}
          value={zoom}
          onChange={(e) => setZoom(Number(e.target.value))}
        />
        <button className="mini-btn" onClick={() => setZoom(zoom * 1.3)}>＋</button>
      </span>
    </div>
  )
}

function TrackHead({
  track,
  index,
  totalTracks,
  color,
  selected,
  canRemove
}: {
  track: StudioTrack
  index: number
  totalTracks: number
  color: string
  selected: boolean
  canRemove: boolean
}) {
  const [naming, setNaming] = useState<string | null>(null)
  const kitName = useStudio((s) => s.kit.name)
  const sample = useStudio((s) => s.chopTitle)
  const sound = track.kind === 'drums' ? kitName : track.kind === 'chops' ? sample || 'no sample yet' : track.patch?.name
  const label = track.name.toLowerCase()
  const pan = track.pan ?? 0

  const cycleColor = (e: React.MouseEvent) => {
    e.stopPropagation()
    const i = TRACK_COLORS.indexOf(color as (typeof TRACK_COLORS)[number])
    setTrackColor(track.id, TRACK_COLORS[(i + 1) % TRACK_COLORS.length])
  }

  return (
    <div
      className={`arrange-head ${selected ? 'selected' : ''} ${track.mute ? 'muted' : ''}`}
      style={{ borderLeftColor: color }}
      onClick={() => selectTrack(track.id)}
      {...tip(track.name, 'Click to select this track. Double-click the name to rename it. Click the color badge to change track color.')}
    >
      <button
        className="track-icon-badge"
        style={{ background: `color-mix(in srgb, ${color} 22%, #131724)`, color, borderColor: color }}
        onClick={cycleColor}
        title="Click to cycle track color"
      >
        {TRACK_ICONS[track.kind]}
      </button>
      <div className="head-main">
        <div className="head-top-row">
          <div className="head-names">
            {naming === null ? (
              <span
                className="head-name"
                onDoubleClick={(e) => {
                  e.stopPropagation()
                  setNaming(track.name)
                }}
              >
                {track.name}
              </span>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  renameTrack(track.id, naming)
                  setNaming(null)
                }}
              >
                <input
                  className="head-rename"
                  autoFocus
                  maxLength={20}
                  value={naming}
                  onClick={(e) => e.stopPropagation()}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => setNaming(e.target.value)}
                  onKeyDown={(e) => e.key === 'Escape' && setNaming(null)}
                  onBlur={() => {
                    renameTrack(track.id, naming)
                    setNaming(null)
                  }}
                />
              </form>
            )}
            <span className="head-sound">{sound}</span>
          </div>
          <div className="head-buttons" onClick={(e) => e.stopPropagation()}>
            <button
              className={`mute-btn ${track.mute ? 'active' : ''}`}
              onClick={() => setTrackMixer(track.id, { mute: !track.mute })}
              {...tip('Mute', `Silence ${label}.`)}
            >
              M
            </button>
            <button
              className={`mute-btn solo ${track.solo ? 'active' : ''}`}
              onClick={() => setTrackMixer(track.id, { solo: !track.solo })}
              {...tip('Solo', `Solo ${label}.`)}
            >
              S
            </button>
            <button
              className="mute-btn subtle"
              disabled={index === 0}
              onClick={() => moveTrack(track.id, -1)}
              {...tip('Move up')}
            >
              ▲
            </button>
            <button
              className="mute-btn subtle"
              disabled={index === totalTracks - 1}
              onClick={() => moveTrack(track.id, 1)}
              {...tip('Move down')}
            >
              ▼
            </button>
            {track.kind === 'synth' && (
              <button
                className="mute-btn subtle"
                onClick={() => duplicateSynthTrack(track.id)}
                {...tip('Duplicate track', `Copies ${track.name} with its synth sound and clips.`)}
              >
                ⧉
              </button>
            )}
            {canRemove && (
              <button
                className="mute-btn subtle danger"
                onClick={() => removeTrack(track.id)}
                {...tip('Delete track', `Removes ${track.name} with its patterns and clips.`)}
              >
                ✕
              </button>
            )}
          </div>
        </div>
        <div className="head-mix-row" onClick={(e) => e.stopPropagation()}>
          <div className="head-vol" {...tip('Volume', `${Math.round(track.volume * 100)}%`)}>
            <Fader
              orientation="horizontal"
              length={98}
              min={0}
              max={1}
              value={track.volume}
              onChange={(v) => setTrackMixer(track.id, { volume: v })}
              className="mini"
            />
          </div>
          <div
            className="head-pan"
            {...tip(
              'Stereo Pan',
              `Pan ${pan === 0 ? 'Center' : pan < 0 ? `${Math.round(-pan * 100)}% Left` : `${Math.round(pan * 100)}% Right`}. Double-click to center.`
            )}
          >
            <input
              type="range"
              className="pan-slider"
              min={-1}
              max={1}
              step={0.05}
              value={pan}
              onDoubleClick={() => setTrackMixer(track.id, { pan: 0 })}
              onChange={(e) => setTrackMixer(track.id, { pan: Number(e.target.value) })}
            />
            <span className="pan-val mono">
              {Math.abs(pan) < 0.04 ? 'C' : pan < 0 ? `L${Math.round(-pan * 100)}` : `R${Math.round(pan * 100)}`}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}

/** Bar numbers + MM:SS timecodes, yellow cycle strip, and click-to-seek. */
function Ruler({ bars, zoom, snap, bpm }: { bars: number; zoom: number; snap: number; bpm: number }) {
  const cycle = useStudio((s) => s.cycle)
  const cycleOn = useStudio((s) => s.cycleOn)
  const [range, setRange] = useState<CycleRange | null>(null)
  const press = useRef<{ x: number; step: number } | null>(null)
  const every = zoom >= 42 ? 1 : zoom >= 22 ? 2 : zoom >= 12 ? 4 : 8
  const timeEvery = zoom >= 42 ? 4 : zoom >= 20 ? 8 : 16
  const shown = range ?? cycle

  const stepAt = (e: React.PointerEvent<HTMLDivElement>) =>
    Math.max(0, pxToSteps(e.clientX - e.currentTarget.getBoundingClientRect().left, zoom))

  return (
    <div
      className="ruler"
      style={{ width: bars * zoom }}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        press.current = { x: e.clientX, step: stepAt(e) }
      }}
      onPointerMove={(e) => {
        const from = press.current
        if (!from || (!range && Math.abs(e.clientX - from.x) < DRAG_PX)) return
        const to = stepAt(e)
        const start = snapTo(Math.min(from.step, to), snap, Math.floor)
        setRange({ start, end: Math.max(start + snap, snapTo(Math.max(from.step, to), snap, Math.ceil)) })
      }}
      onPointerUp={() => {
        const from = press.current
        press.current = null
        if (range) setCycle(range)
        else if (from) seekSong(snapTo(from.step, snap))
        setRange(null)
      }}
      onPointerCancel={() => {
        press.current = null
        setRange(null)
      }}
      {...tip('Timeline ruler', 'Click to jump playhead (switches to SONG mode). Drag across bars to mark a yellow Cycle loop.')}
    >
      {shown && (
        <div
          className={`cycle-strip ${range || cycleOn ? 'on' : ''}`}
          style={{ left: stepsToPx(shown.start, zoom), width: stepsToPx(shown.end - shown.start, zoom) }}
        />
      )}
      {Array.from({ length: Math.ceil(bars / every) }, (_, i) => {
        const barIdx = i * every
        const showTime = barIdx % timeEvery === 0
        const sec = (barIdx * STEPS_PER_BAR * 60) / Math.max(1, bpm) / 4
        return (
          <span className="ruler-bar" key={i} style={{ left: barIdx * zoom }}>
            <span>{barIdx + 1}</span>
            {showTime && <span className="ruler-time">{formatSecShort(sec)}</span>}
          </span>
        )
      })}
    </div>
  )
}

function SongPlayhead({ zoom, scroller }: { zoom: number; scroller: React.RefObject<HTMLDivElement | null> }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let raf = 0
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const el = ref.current
      if (!el) return
      const { mode, songPos, playing, followPlayhead } = useStudio.getState()
      el.classList.toggle('idle', mode !== 'song')
      const live = playing && mode === 'song' ? transportPosition() : -1
      const x = stepsToPx(live >= 0 ? live : songPos, zoom)
      el.style.display = 'block'
      el.style.transform = `translateX(${HEAD_WIDTH + x}px)`
      const view = scroller.current
      if (!view || live < 0 || !followPlayhead) return
      const visible = view.clientWidth - HEAD_WIDTH
      if (x < view.scrollLeft || x > view.scrollLeft + visible - 16) {
        view.scrollLeft = Math.max(0, x - 32)
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [zoom, scroller])
  return (
    <div ref={ref} className="song-playhead">
      <span className="playhead-cap" />
    </div>
  )
}

interface Mark {
  x: number
  w: number
  y: number
  h: number
}

const marksCache = new WeakMap<Pattern, Mark[]>()

function patternMarks(pattern: Pattern): Mark[] {
  const cached = marksCache.get(pattern)
  if (cached) return cached
  const steps = patternSteps(pattern)
  const marks: Mark[] = []
  const grid = (rows: number[][]) => {
    rows.forEach((row, r) => {
      for (let step = 0; step < steps; step++) {
        if ((row[step] ?? 0) > 0) marks.push({ x: step, w: 0.8, y: r / rows.length, h: 0.8 / rows.length })
      }
    })
  }
  if (pattern.kind === 'drums') {
    grid(DRUM_VOICES.map((voice) => pattern.drums[voice]))
  } else if (pattern.kind === 'chops') {
    grid(pattern.chops.slice(0, CHOP_PADS))
  } else {
    const notes = pattern.notes.filter((n) => n.step < steps)
    const low = Math.min(...notes.map((n) => n.note))
    const high = Math.max(...notes.map((n) => n.note))
    const range = Math.max(12, high - low + 1)
    for (const n of notes) {
      marks.push({
        x: n.step,
        w: Math.max(0.6, Math.min(n.length, steps - n.step) - 0.25),
        y: 1 - (n.note - low + 1) / range,
        h: 1 / range
      })
    }
  }
  marksCache.set(pattern, marks)
  return marks
}

function ClipView({
  clip,
  pattern,
  trackColor,
  zoom,
  selected,
  ghost = false,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onDoubleClick,
  onContextMenu
}: {
  clip: Clip
  pattern: Pattern | undefined
  trackColor: string
  zoom: number
  selected: boolean
  ghost?: boolean
  onPointerDown?: (e: React.PointerEvent<HTMLDivElement>) => void
  onPointerMove?: (e: React.PointerEvent<HTMLDivElement>) => void
  onPointerUp?: () => void
  onDoubleClick?: (e: React.MouseEvent<HTMLDivElement>) => void
  onContextMenu?: (e: React.MouseEvent<HTMLDivElement>) => void
}) {
  if (!pattern) return null
  const steps = patternSteps(pattern)
  const offset = ((clip.offset % steps) + steps) % steps
  const marks = patternMarks(pattern)
  const passes = Math.ceil((offset + clip.length) / steps)
  const patColor = patternColor(pattern.name)
  const color = pattern.name === 'A' ? trackColor : patColor
  const pxWidth = stepsToPx(clip.length, zoom)
  const title = pattern.label ? `${pattern.name} · ${pattern.label}` : pattern.name

  return (
    <div
      className={`clip gb-region ${selected ? 'selected' : ''} ${ghost ? 'ghost' : ''}`}
      style={{
        left: stepsToPx(clip.start, zoom),
        width: pxWidth,
        background: `color-mix(in srgb, ${color} 28%, #101420)`,
        borderColor: color
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
    >
      <div className="clip-header" style={{ background: `color-mix(in srgb, ${color} 78%, #0b0d12)` }}>
        <span className="clip-header-title">{title}</span>
        {passes > 1 && pxWidth > 54 && <span className="clip-loop-badge">⟳{passes}</span>}
      </div>
      <svg className="clip-art" viewBox={`0 0 ${clip.length} 1`} preserveAspectRatio="none">
        {Array.from({ length: passes }, (_, pass) => {
          const shift = pass * steps - offset
          return (
            <g key={pass}>
              {pass > 0 && shift > 0 && <line className="clip-loop" x1={shift} x2={shift} y1={0} y2={1} />}
              {marks.map((m, i) =>
                m.x + shift + m.w <= 0 || m.x + shift >= clip.length ? null : (
                  <rect key={i} x={m.x + shift} y={m.y} width={m.w} height={m.h} />
                )
              )}
            </g>
          )
        })}
      </svg>
    </div>
  )
}

function TimelineContextMenu({ menu, onClose }: { menu: ContextMenuState; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const selectedCount = useStudio((s) => s.selectedClips.length)
  const patterns = useStudio((s) => s.patterns)

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  const left = Math.min(menu.x, window.innerWidth - 220)
  const top = Math.min(menu.y, window.innerHeight - 240)

  const act = (fn: () => void) => {
    fn()
    onClose()
  }

  return createPortal(
    <div ref={ref} className="timeline-ctx-menu" style={{ left, top }}>
      {menu.kind === 'clip' && (
        <>
          <button onClick={() => act(() => openEditorForTrack())}>Open in Editor</button>
          <button onClick={() => act(() => splitClipsAt(playheadStep()))}>Split at Playhead (⌘T)</button>
          <button onClick={() => act(duplicateClips)}>Duplicate (⌘D)</button>
          <button onClick={() => act(makeClipsUnique)}>Make Pattern Unique</button>
          {selectedCount >= 2 && (
            <button onClick={() => act(joinSelectedClips)}>Join Selected Clips (⌘J)</button>
          )}
          <button
            onClick={() =>
              act(() => {
                const pat = patterns[menu.patternId]
                const next = window.prompt('Pattern nickname (optional):', pat?.label ?? '')
                if (next !== null) renamePatternLabel(menu.patternId, next)
              })
            }
          >
            Rename Pattern…
          </button>
          <div className="ctx-sep" />
          <button className="danger" onClick={() => act(() => deleteClips())}>
            Delete Clip (⌫)
          </button>
        </>
      )}
      {menu.kind === 'lane' && (
        <>
          <button onClick={() => act(() => addClip(menu.trackId, menu.step))}>
            Place Open Pattern at Bar {Math.floor(menu.step / STEPS_PER_BAR) + 1}
          </button>
          <button onClick={() => act(() => pasteClips(menu.step))}>Paste Clips Here</button>
          <button
            onClick={() =>
              act(() => addSection(undefined, Math.floor(menu.step / STEPS_PER_BAR) * STEPS_PER_BAR, 8))
            }
          >
            Add 8-Bar Section Here
          </button>
          <button
            onClick={() =>
              act(() => {
                seekSong(Math.floor(menu.step / STEPS_PER_BAR) * STEPS_PER_BAR)
                insertBarsAtPlayhead(4)
              })
            }
          >
            Insert 4 Blank Bars Here
          </button>
        </>
      )}
      {menu.kind === 'section' && (
        <>
          <button onClick={() => act(() => cycleSection(menu.section.id))}>
            Cycle-Loop “{menu.section.name}”
          </button>
          <button onClick={() => act(() => duplicateSection(menu.section.id))}>
            Duplicate Section (All Tracks)
          </button>
          <button
            onClick={() =>
              act(() => {
                const next = window.prompt('Rename section:', menu.section.name)
                if (next) renameSection(menu.section.id, next)
              })
            }
          >
            Rename Section…
          </button>
          <div className="ctx-sep" />
          <button onClick={() => act(() => deleteSection(menu.section.id, false))}>
            Delete Marker Only
          </button>
          <button className="danger" onClick={() => act(() => deleteSection(menu.section.id, true))}>
            Delete Section &amp; Close Gap
          </button>
        </>
      )}
    </div>,
    document.body
  )
}
