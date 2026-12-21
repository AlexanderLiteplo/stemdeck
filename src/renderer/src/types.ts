/** Paths to a track's stem files. Lead and backing exist when the vocal stem
 *  was split; guitar and piano come from the 6-stem model. */
export interface StemPaths {
  lead?: string
  vocals?: string
  backing?: string
  drums?: string
  bass?: string
  guitar?: string
  piano?: string
  other?: string
  instrumental?: string
}

export interface StemModelInfo {
  label: string
  stems: number
}

export interface StemModelList {
  models: Record<string, StemModelInfo>
  defaultModel: string
}

export interface SeparationOutcome {
  stems: StemPaths
  warning?: string
}

export interface StemProgressEvent {
  trackPath: string
  line: string
}

export interface StemDeckApi {
  openAudioDialog(): Promise<string[]>
  readFile(filePath: string): Promise<ArrayBuffer>
  getPathForFile(file: File): string
  stemModels(): Promise<StemModelList>
  checkStemEngine(): Promise<{ available: boolean; bin: string | null }>
  getCachedStems(trackPath: string, model: string): Promise<StemPaths | null>
  separateStems(trackPath: string, model: string, splitVocals: boolean): Promise<SeparationOutcome>
  onStemProgress(callback: (event: StemProgressEvent) => void): () => void
  saveRecording(data: ArrayBuffer): Promise<string | null>
  saveReel(data: ArrayBuffer): Promise<string | null>
  mediaAccess(): Promise<{ camera: string; microphone: string; screen: string }>
  requestMediaAccess(kind: 'camera' | 'microphone'): Promise<boolean>
  openPrivacySettings(kind: 'camera' | 'microphone' | 'screen'): Promise<void>
  listRecordings(): Promise<RecordingInfo[]>
  openRecordingsFolder(): Promise<void>
  revealPath(filePath: string): Promise<void>
  loadLibrary(): Promise<unknown>
  saveLibrary(data: unknown): Promise<void>
  checkYoutube(): Promise<{ ytdlp: string | null; ffmpeg: string | null }>
  downloadYoutube(url: string): Promise<string[]>
  onYoutubeProgress(callback: (event: { url: string; line: string }) => void): () => void
  listDiskSongs(): Promise<
    {
      id: string
      name: string
      savedAt: number
      bpm?: number
      bars?: number
      durationSec?: number
      trackCount?: number
      sectionCount?: number
    }[]
  >
  getDiskSong(id: string): Promise<{ name: string; data: unknown } | null>
  saveDiskSong(record: {
    id: string
    name: string
    savedAt: number
    bpm?: number
    bars?: number
    durationSec?: number
    trackCount?: number
    sectionCount?: number
    data: unknown
  }): Promise<boolean>
  renameDiskSong(id: string, name: string): Promise<boolean>
  deleteDiskSong(id: string): Promise<void>
  openSongsFolder(): Promise<void>
  exportSongFile(name: string, data: unknown): Promise<{ path: string } | null>
  importSongFile(): Promise<{ name: string; data: unknown } | null>
  hasFfmpeg(): Promise<boolean>
  saveSongAudio(opts: {
    name: string
    wavData: ArrayBuffer
    format: 'wav' | 'mp3'
    destination: 'dialog' | 'recordings'
  }): Promise<{ path: string; format: 'wav' | 'mp3'; note?: string } | null>
}

export interface RecordingInfo {
  path: string
  name: string
  size: number
  mtime: number
}

export interface PersistedTrack {
  path: string
  name: string
  duration: number
  bpm: number
  firstBeat: number
  bpmConfidence?: number
  musicalKey?: number | null
  musicalScale?: 'major' | 'minor' | null
  keyStrength?: number
  /** Analysis pipeline version; older tracks are re-analyzed on startup. */
  v?: number
  /** Base64-encoded Float32Array of waveform min/max pairs. */
  peaks: string | null
  stems: StemPaths | null
  /** Crate this track belongs to, or null/undefined for uncategorized. */
  folderId?: string | null
  /** Keyboard section markers (seconds) per number-key slot. */
  sections?: (number | null)[]
}

export interface PersistedFolder {
  id: string
  name: string
}

export interface PersistedLibrary {
  version: 1
  selectedModel: string
  /** 2 once the saved model was moved off the old Demucs default. */
  stemModelV?: number
  autoStems?: boolean
  splitVocals?: boolean
  tracks: PersistedTrack[]
  folders?: PersistedFolder[]
}

declare global {
  interface Window {
    stemdeck: StemDeckApi
  }
}
