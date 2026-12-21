# 🎧 StemDeck

**Open-source desktop DJ app with AI stem separation — powered entirely by the music files on your computer.**

Two decks, a full mixer, beat sync, keylock pitch/tempo control, and one-click AI stem isolation (vocals / drums / bass / other) so you can mix like it's four turntables per deck. No cloud, no subscription, no uploads: your MP3s never leave your machine.

## Features

- **Two decks + mixer** — 3-band EQ with kill, trim, combined LP/HP filter knob, channel faders, equal-power crossfader, master limiter and VU meter
- **AI stem isolation** — split any track into vocals/drums/bass/other locally, then mute/ride each stem live (acapella over another track's beat, instant instrumentals, drum swaps…)
- **Pitch & tempo** — ±8% pitch fader (vinyl mode: pitch follows tempo, like a turntable), **keylock** mode (SoundTouch time-stretch: tempo changes without chipmunking), and semitone key shift up/down
- **BPM detection + SYNC** — automatic BPM/beat-phase analysis, one-button tempo match and beat-phase alignment to the other deck, pitch-bend nudge buttons for manual beatmatching
- **Performance tools** — 4 hot cues per deck, CDJ-style cue point, manual loops (in/out/exit) and beat-snapped 1/2/4/8-beat loops
- **Waveforms** — seekable overview waveform with playhead, cue markers, and loop region
- **Record your mix** — one-button master recording, auto-saved to `~/Music/StemDeck Recordings` and browsable in-app (reveal in Finder, or re-import a mix as a track)
- **Library with crates** — add or drag-and-drop local audio files (MP3, WAV, FLAC, M4A, AAC, OGG, AIFF); organize them into folders (crates) with a two-pane browser: crates on the left, tracks on the right. Drag any track onto a crate to file it.

## Song keys (play a song like a piano)

Each deck has 10 **section keys**: `1`–`0` for deck A, `Q`–`P` for deck B. Press an empty key to save the current bar; press a saved key to jump there. Jumps are resolved sample-accurately inside the audio worklet and keep your position in the bar: hit `1` on beat 3 and you land on beat 3 of section 1, so the groove never breaks. **Phrase lock** (1/2/4/8 bars) also keeps which bar of the phrase you're in, and **LOOP** holds each section like a sampler pad. Shift+key re-saves, Alt+key clears.

## Studio (GarageBand-style DAW → full songs)

Switch to **STUDIO** in the top bar for a GarageBand-style multi-track song workspace. Its audio runs through the master, and you can also bounce finished songs offline to WAV/MP3 faster than real time.

- **GarageBand control bar & workspace**: top LCD readout (bar.beat.16th + MM:SS timer, BPM, musical key/scale, song length), transport (`|◀`, `◀◀`, `▶/■`, `▶▶`, `● REC`, `⟳ CYCLE`), and collapsible drawers (**⊞ CONTROLS** `⌘1`, **▤ EDITOR** `⌘2`, **☰ LIBRARY** `⌘3`) plus a draggable splitter so you can expand the multi-track arrangement to fill the whole window.
- **Song timeline & long-song composition**: instruments down the left (with color badges, Mute/Solo, Volume, Stereo Pan, reorder and duplicate — up to 16 synth tracks), bars + MM:SS timecodes across the top, and a **Song Overview minimap** for jumping across 100+ bar tracks.
  - **Arrangement Track (Sections)**: mark named, colored song sections (`Intro`, `Verse`, `Pre-Chorus`, `Chorus`, `Drop`, `Breakdown`, `Bridge`, `Outro`). Click a section to jump, double-click to cycle-loop it, drag its right edge to resize, or **Duplicate Section** to clone every clip across all tracks and shift later bars automatically. Use **＋4 BARS** to ripple-insert space anywhere mid-song.
  - **Clips & patterns**: drag across empty lanes to box-select multi-track regions; Alt-drag copies; drag edges to loop or trim; use **✂ CUT** / **SPLIT** (`⌘T`), **JOIN** (`⌘J`, merges selected clips up to 8 bars into one new pattern), **UNIQUE**, or right-click any clip/lane for quick actions. Patterns support **1, 2, 4, or 8 bars** and optional nicknames (double-click a pattern chip).
  - **Zoom & navigation**: zoom from 8px/bar (fit an entire 3-minute song on screen with **FIT**) up to 160px/bar via the zoom slider or `Ctrl/⌘ + scroll`.
- **Disk-backed songs & Export**: songs autosave as individual JSON files in app data (no browser storage limit) with search, sort, and 4 starter templates (Blank, **64-bar Song Blueprint**, **Melodic House 64 bars**, **Jungle starter 36 bars**). Click **⬇ EXPORT** to bounce the full song or cycle range to **lossless 16-bit WAV** or **320k MP3** (with one-click **Add to DJ Library**), or export/import portable `.stemdeck` project files. **SAVE** (`⌘S`) saves now; `⇧⌘S` saves a copy.
- **Undo and shortcuts**: `⌘Z` / `⇧⌘Z` undo and redo any song edit (100 steps). Timeline: `⌘C` / `⌘X` / `⌘V`, `⌘D`, `⌘T`, `⌘J`, `⌘A`, `⌫`, `← →`. Drawers: `⌘1` Controls, `⌘2` Editor, `⌘3` Library.
- **Chopper**: drag any library track (including YouTube downloads) in. It's sliced on its detected beat grid into 16 pads (⅛ note to 2 bars each). You can fix the sample BPM, nudge the grid, page through the song, chop a single stem, and turn on fit-to-tempo, choke, pitch and fade.
- **Drums**: 8 pads (kick, snare, clap, hats, perc, cymbal, 808). Pads play real recordings — a TR-808 sampled in 1994 and the uzu analog kit, 82 sounds to pick from per pad under **SOUND** — or one of several synthesized styles (808, 909, boom-bap, breakbeat, techno…) with tune/decay/tone/drive/pan/reverb/level, or plays your own sample: drop any audio file from Finder or a track from the library onto a pad. **PUNCH**, **CRUNCH** and **ROOM** compress, saturate and place the whole kit. 15 kits (Real 808, Real 808 Trap, uzu Analog, uzu Punch, then synthesized ones); save your own. **GROOVES** loads a classic pattern per style (boom bap, trap, drill, house, techno, jungle, dembow, funk), and right-clicking a step makes it a 2/3/4-hit roll.
- **Synth**: 2 oscillators with FM and ring-mod, sub/noise/unison, a 12/24 dB filter with drive, filter FM and its own envelope, amp ADSR, a pitch-sweep envelope, an LFO with tempo sync and a random shape, and mono/glide. **DESTROY** adds soft/hard/fold/fuzz distortion and a bitcrusher; FX add a phaser, a beat-synced sidechain **PUMP**, reverb and delay. 23 presets, from gospel organ to acid screech and jungle reese bass; **⚡ CHAOS** rolls a random one and the **MAYHEM PAD** sweeps the filter plus one more knob while you play. Save your own.
- **Sequencer**: step grid for drums and chops, piano roll for the synth, swing, metronome and live **● REC**, which quantizes what you play into the open pattern.
- **Keyboard**: Space = play/stop, Tab = switch track. On a synth track the A–; row plays notes (Z/X = octave). On drums/chops, 1234 / QWER / ASDF / ZXCV play the pads.
- Hover anything for a tooltip explaining what it does.

## The stem engine

StemDeck shells out to [python-audio-separator](https://github.com/nomadkaraoke/python-audio-separator), which runs the best open pre-trained source-separation models available:

| Model | Stems | Why |
|---|---|---|
| **Demucs v4 FT** (`htdemucs_ft`) — default | vocals / drums / bass / other | The proven default for clean 4-stem DJ splits |
| **BS-Roformer** (SDR 12.98) | vocals / instrumental | State-of-the-art vocal isolation (ByteDance's Band-Split RoFormer architecture, top of the SDX leaderboards) |

Models are downloaded automatically on first use and run 100% locally. Separated stems are cached, so each track only needs to be split once.

### Installing the stem engine

```bash
# recommended (isolated env):
pipx install "audio-separator[cpu]"

# or with pip:
pip install "audio-separator[cpu]"

# Apple Silicon / NVIDIA users: install the GPU flavor for much faster separation
pip install "audio-separator[gpu]"
```

The app looks for `audio-separator` on your PATH (plus `~/.local/bin`, `/opt/homebrew/bin`, `/usr/local/bin`). You can point it somewhere else with the `STEMDECK_AUDIO_SEPARATOR` env var. Everything else in StemDeck works without it — you just won't be able to split new stems.

> Note: `audio-separator` needs Python ≤3.13 (PyTorch requirement). If your system Python is newer: `pipx install --python python3.12 "audio-separator[cpu]"`.

## Running StemDeck

```bash
git clone https://github.com/AlexanderLiteplo/stemdeck.git
cd stemdeck
npm install
npm run dev     # development (hot reload)
npm start       # build + run the production bundle
```

## How to DJ with it

1. **Add tracks** (button or drag-and-drop). BPM and beat phase are detected automatically. Make **crates** with **+ NEW CRATE** and drag tracks onto them to organize your library.
2. **Load** tracks by dragging them from the library onto a deck (or with the A / B buttons).
3. Hit **SYNC** on the incoming deck to match tempo and beat phase — or beatmatch by hand with the pitch fader and ◀ ▶ nudge buttons.
4. Enable **KEYLOCK** to change tempo without changing pitch, then use **− / + st** to shift the musical key so tracks blend harmonically.
5. Stems split automatically for new tracks (toggleable). Once split, tracks load with stem controls, so you can kill the vocals, solo the drums, or ride each stem's volume live.
6. Blend with the EQs, filter, and crossfader. Hit **● REC MIX** to record the set.

## Architecture

- **Electron + React + TypeScript** (electron-vite)
- **Web Audio API** graph: per-deck AudioWorklet → trim → 3-band EQ → HP/LP filter → fader → crossfader → master limiter
- **Custom AudioWorklet deck processor** — sample-accurate playback with two paths: direct interpolation (vinyl mode) and [SoundTouchJS](https://github.com/cutterbl/SoundTouchJS) time-stretch (keylock mode); stems are mixed with click-free smoothed gains inside the worklet
- **BPM analysis** — onset-energy autocorrelation with harmonic reinforcement + comb-filter beat phase estimation, in a Web Worker
- **Stem separation** — spawned `audio-separator` CLI (Demucs / BS-Roformer models), cached per track+model in the app's data dir

## Roadmap

- Headphone cue / pre-listen on a second audio device
- Scratch/jog wheel and slip mode
- Musical key detection + harmonic mixing hints
- FX section (delay, reverb, echo-out)
- Beatgrid editing
- MIDI controller mapping
- Packaged installers (dmg/exe)

PRs welcome!

## License

[MIT](LICENSE) — the SoundTouch audio processing library used for keylock is [LGPL-2.1](https://gitlab.com/soundtouch/soundtouch) via SoundTouchJS.

## Credits

Built-in drum samples (see `src/renderer/public/samples/CREDITS.md`):

- **TR-808** recordings by Michael Fischer (Technopolis, 1994), via [tidalcycles/sounds-tr808-fischer](https://github.com/tidalcycles/sounds-tr808-fischer), CC0 1.0.
- **uzu** drum kit by Mot4i, Switch Angel and Ludens, via [tidalcycles/uzu-drumkit](https://github.com/tidalcycles/uzu-drumkit), public domain (Unlicense).
