import { useEffect, useRef } from 'react'
import { tip } from '../../components/TooltipLayer'
import {
  editorPosition,
  jumpSection,
  matchDeckBpm,
  redo,
  rewindToStart,
  setArrangeHeight,
  setBpm,
  setFocus,
  setMode,
  setSongKey,
  setSwing,
  tapTempo,
  toggleCycle,
  toggleEditor,
  toggleLibraryDrawer,
  toggleMetronome,
  togglePlay,
  toggleRecordArm,
  toggleSmartControls,
  transportPosition,
  undo
} from '../actions'
import type { SongScale } from '../chords'
import { useHistory } from '../history'
import { selTrack, songEnd, useStudio } from '../store'
import { STEPS_PER_BAR } from '../types'
import { Arrangement } from './Arrangement'
import { ChopEditor, NumberInput } from './ChopEditor'
import { DrumEditor } from './DrumEditor'
import { ExportModal } from './ExportModal'
import { Param, Seg, fmt } from './Param'
import { Sequencer } from './Sequencer'
import { SynthEditor } from './SynthEditor'

const KEY_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const

export function Studio() {
  const showSmartControls = useStudio((s) => s.showSmartControls)
  const showEditor = useStudio((s) => s.showEditor)
  const arrangeHeight = useStudio((s) => s.arrangeHeight)
  const studioRef = useRef<HTMLDivElement>(null)
  const hasBottom = showSmartControls || showEditor

  const beginSplitDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    const startY = e.clientY
    const startH = useStudio.getState().arrangeHeight
    const maxH = Math.max(240, (studioRef.current?.clientHeight ?? 760) - 180)
    const onMove = (ev: PointerEvent) => {
      setArrangeHeight(Math.max(180, Math.min(maxH, startH + (ev.clientY - startY))))
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  return (
    <div className="studio" ref={studioRef}>
      <Transport />
      <Arrangement fillHeight={!hasBottom} height={hasBottom ? arrangeHeight : undefined} />
      {hasBottom && (
        <>
          <div
            className="studio-splitter"
            onPointerDown={beginSplitDrag}
            {...tip('Resize timeline', 'Drag up or down to give more vertical room to the multi-track arrangement or the bottom editor.')}
          >
            <span className="splitter-grip" />
          </div>
          <div className="studio-editor" onPointerDownCapture={() => setFocus('editor')}>
            {showSmartControls && <Editor />}
            {showEditor && <Sequencer />}
          </div>
        </>
      )}
      <ExportModal />
    </div>
  )
}

function Editor() {
  const kind = useStudio((s) => selTrack(s).kind)
  if (kind === 'drums') return <DrumEditor />
  if (kind === 'chops') return <ChopEditor />
  return <SynthEditor />
}

const barBeat = (step: number) =>
  `${Math.floor(step / 16) + 1}.${Math.floor((step % 16) / 4) + 1}.${(step % 4) + 1}`

const fmtClock = (seconds: number) => {
  const s = Math.max(0, seconds)
  const mins = Math.floor(s / 60)
  const secs = Math.floor(s % 60)
  const tenths = Math.floor((s % 1) * 10)
  return `${mins}:${String(secs).padStart(2, '0')}.${tenths}`
}

/** GarageBand-style LCD position readout: BAR.BEAT.16TH + MM:SS.t */
function LcdPosition() {
  const barRef = useRef<HTMLSpanElement>(null)
  const timeRef = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let raf = 0
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const { mode, songPos, bpm } = useStudio.getState()
      const live = mode === 'song' ? transportPosition() : editorPosition()
      const step = live >= 0 ? live : mode === 'song' ? songPos : 0
      const barText = barBeat(Math.floor(step))
      const secText = fmtClock((step * 60) / Math.max(1, bpm) / 4)
      if (barRef.current && barRef.current.textContent !== barText) barRef.current.textContent = barText
      if (timeRef.current && timeRef.current.textContent !== secText) timeRef.current.textContent = secText
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])
  return (
    <div
      className="lcd-block lcd-pos"
      {...tip('Position', 'Bar . beat . 16th and elapsed MM:SS — of the song in SONG mode, or the open pattern in LOOP mode.')}
    >
      <span className="lcd-value mono" ref={barRef}>1.1.1</span>
      <span className="lcd-sub mono" ref={timeRef}>0:00.0</span>
    </div>
  )
}

function Transport() {
  const playing = useStudio((s) => s.playing)
  const recordArm = useStudio((s) => s.recordArm)
  const bpm = useStudio((s) => s.bpm)
  const swing = useStudio((s) => s.swing)
  const metronome = useStudio((s) => s.metronome)
  const mode = useStudio((s) => s.mode)
  const cycleOn = useStudio((s) => s.cycleOn)
  const songKey = useStudio((s) => s.songKey)
  const songScale = useStudio((s) => s.songScale)
  const clips = useStudio((s) => s.clips)
  const showSmartControls = useStudio((s) => s.showSmartControls)
  const showEditor = useStudio((s) => s.showEditor)
  const showLibraryDrawer = useStudio((s) => s.showLibraryDrawer)
  const history = useHistory()

  const endSteps = songEnd(clips)
  const totalBars = Math.ceil(endSteps / STEPS_PER_BAR)
  const totalSec = (endSteps * 60) / Math.max(1, bpm) / 4
  const totalTime = `${Math.floor(totalSec / 60)}:${String(Math.floor(totalSec % 60)).padStart(2, '0')}`

  return (
    <div className="transport-bar gb-control-bar">
      <div className="gb-drawer-toggles">
        <button
          className={`gb-tool-btn ${showSmartControls ? 'active' : ''}`}
          onClick={toggleSmartControls}
          {...tip('Smart Controls · ⌘1', 'Show or hide the instrument sound editor (Synth knobs, Drum kit designer, or Sample Chopper). Hide it to get more room for arranging long songs.')}
        >
          ⊞ CONTROLS
        </button>
        <button
          className={`gb-tool-btn ${showEditor ? 'active' : ''}`}
          onClick={toggleEditor}
          {...tip('Editor · ⌘2', 'Show or hide the bottom Piano Roll / Step Sequencer editor. Double-clicking any clip also opens it.')}
        >
          ▤ EDITOR
        </button>
        <button
          className={`gb-tool-btn ${showLibraryDrawer ? 'active' : ''}`}
          onClick={toggleLibraryDrawer}
          {...tip('DJ Library Drawer · ⌘3', 'Show or hide the local audio library at the bottom to drag tracks or stems into the Chopper or Drum pads.')}
        >
          ☰ LIBRARY
        </button>
      </div>

      <div className="gb-transport-cluster">
        <button
          className="gb-trans-btn"
          onClick={rewindToStart}
          {...tip('Rewind · Home', 'Return playhead to bar 1 (or cycle start when cycling).')}
        >
          |◀
        </button>
        <button
          className="gb-trans-btn"
          onClick={() => jumpSection(-1)}
          {...tip('Previous section', 'Jump playhead to the previous section marker (or back 4 bars).')}
        >
          ◀◀
        </button>
        <button
          className={`big-btn play ${playing ? 'playing' : ''}`}
          onClick={togglePlay}
          {...tip('Play / stop · Space', 'SONG mode plays the multi-track timeline. LOOP mode repeats the open pattern of each track while you sketch.')}
        >
          {playing ? '■' : '▶'}
        </button>
        <button
          className="gb-trans-btn"
          onClick={() => jumpSection(1)}
          {...tip('Next section', 'Jump playhead to the next section marker (or forward 4 bars).')}
        >
          ▶▶
        </button>
        <button
          className={`toggle record ${recordArm ? 'active' : ''}`}
          onClick={toggleRecordArm}
          {...tip('Record', 'While playing, notes or pads you play are quantized into the open pattern.')}
        >
          ●
        </button>
        <button
          className={`toggle cycle-btn ${cycleOn ? 'active' : ''}`}
          onClick={toggleCycle}
          {...tip('Cycle', 'Repeat the yellow cycle region in SONG mode. Drag across the ruler or double-click any section banner to set it.')}
        >
          ⟳
        </button>
      </div>

      <Seg
        options={['song', 'loop'] as const}
        labels={{ song: '▶ SONG', loop: '⟳ LOOP' }}
        value={mode}
        title="Play mode"
        help="SONG plays your full arrangement timeline. LOOP repeats the open patterns while writing a beat."
        onChange={setMode}
      />

      <div className="gb-lcd">
        <LcdPosition />
        <div className="lcd-sep" />
        <div className="lcd-block" {...tip('Project tempo', 'One project BPM drives every track, delay, synced LFO, and tempo-fitted chop.')}>
          <span className="lcd-label">TEMPO</span>
          <div className="lcd-tempo-row">
            <NumberInput value={bpm} step={0.5} min={40} max={240} onChange={setBpm} />
            <button className="lcd-mini" onClick={tapTempo} {...tip('Tap tempo')}>TAP</button>
            <button className="lcd-mini" onClick={() => matchDeckBpm(0)} {...tip('Match Deck A BPM')}>=A</button>
            <button className="lcd-mini" onClick={() => matchDeckBpm(1)} {...tip('Match Deck B BPM')}>=B</button>
          </div>
        </div>
        <div className="lcd-sep" />
        <div className="lcd-block" {...tip('Song key', 'Musical key & scale used by the chord pads and harmonic reference.')}>
          <span className="lcd-label">KEY</span>
          <div className="lcd-key-row">
            <select
              className="lcd-select"
              value={songKey}
              onChange={(e) => setSongKey(Number(e.target.value), songScale)}
            >
              {KEY_NAMES.map((name, i) => (
                <option key={name} value={i}>{name}</option>
              ))}
            </select>
            <select
              className="lcd-select"
              value={songScale}
              onChange={(e) => setSongKey(songKey, e.target.value as SongScale)}
            >
              <option value="minor">min</option>
              <option value="major">maj</option>
            </select>
          </div>
        </div>
        <div className="lcd-sep" />
        <div className="lcd-block lcd-length" {...tip('Song length', 'Total bars and runtime of the arrangement at the current BPM.')}>
          <span className="lcd-label">LENGTH</span>
          <span className="lcd-len-val mono">{totalBars}b · {totalTime}</span>
        </div>
      </div>

      <span className="spacer" />

      <Param
        label="SWING"
        help="Delays odd 16th notes for a shuffled groove."
        value={swing}
        min={0}
        max={0.6}
        defaultValue={0}
        format={fmt.pct}
        onChange={setSwing}
        size={26}
      />
      <button
        className={`toggle ${metronome ? 'active' : ''}`}
        onClick={toggleMetronome}
        {...tip('Metronome', 'Click on every beat (accented on beat 1).')}
      >
        CLICK
      </button>
      <div className="gb-undo-group">
        <button
          className="mini-btn"
          disabled={history.undo === 0}
          onClick={undo}
          {...tip('Undo · ⌘Z', 'Undo the last change (up to 100 steps).')}
        >
          ↶
        </button>
        <button
          className="mini-btn"
          disabled={history.redo === 0}
          onClick={redo}
          {...tip('Redo · ⇧⌘Z', 'Redo the last undone change.')}
        >
          ↷
        </button>
      </div>
      <span
        className="kbd-hint"
        {...tip(
          'Shortcuts',
          'Space play/stop · Home bar 1 · Tab next track · ⌘1 Controls · ⌘2 Editor · ⌘3 Library · ⌘S Save · ⇧⌘S Save Copy · ⌘Z/⇧⌘Z Undo/Redo · Timeline: drag empty space to box-select · ⌘C/X/V Copy/Cut/Paste · ⌘D Duplicate · ⌘T Split · ⌘J Join clips · Ctrl+Wheel zoom.'
        )}
      >
        ⌨
      </span>
    </div>
  )
}
