import { contextBridge, ipcRenderer, webUtils } from 'electron'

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

const api = {
  openAudioDialog: (): Promise<string[]> => ipcRenderer.invoke('dialog:open-audio'),
  readFile: (filePath: string): Promise<ArrayBuffer> => ipcRenderer.invoke('file:read', filePath),
  getPathForFile: (file: File): string => webUtils.getPathForFile(file),
  stemModels: (): Promise<StemModelList> =>
    ipcRenderer.invoke('stems:models'),
  checkStemEngine: (): Promise<{ available: boolean; bin: string | null }> =>
    ipcRenderer.invoke('stems:check'),
  getCachedStems: (trackPath: string, model: string): Promise<StemPaths | null> =>
    ipcRenderer.invoke('stems:cached', trackPath, model),
  separateStems: (trackPath: string, model: string, splitVocals: boolean): Promise<SeparationOutcome> =>
    ipcRenderer.invoke('stems:separate', trackPath, model, splitVocals),
  onStemProgress: (callback: (event: StemProgressEvent) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, payload: StemProgressEvent): void =>
      callback(payload)
    ipcRenderer.on('stems:progress', listener)
    return () => ipcRenderer.removeListener('stems:progress', listener)
  },
  saveRecording: (data: ArrayBuffer): Promise<string | null> =>
    ipcRenderer.invoke('recording:save', data),
  saveReel: (data: ArrayBuffer): Promise<string | null> => ipcRenderer.invoke('reel:save', data),
  mediaAccess: (): Promise<{ camera: string; microphone: string; screen: string }> =>
    ipcRenderer.invoke('media:access'),
  requestMediaAccess: (kind: 'camera' | 'microphone'): Promise<boolean> =>
    ipcRenderer.invoke('media:request', kind),
  openPrivacySettings: (kind: 'camera' | 'microphone' | 'screen'): Promise<void> =>
    ipcRenderer.invoke('media:settings', kind),
  listRecordings: (): Promise<{ path: string; name: string; size: number; mtime: number }[]> =>
    ipcRenderer.invoke('recordings:list'),
  openRecordingsFolder: (): Promise<void> => ipcRenderer.invoke('recordings:open-folder'),
  revealPath: (filePath: string): Promise<void> => ipcRenderer.invoke('path:reveal', filePath),
  loadLibrary: (): Promise<unknown> => ipcRenderer.invoke('library:load'),
  saveLibrary: (data: unknown): Promise<void> => ipcRenderer.invoke('library:save', data),
  checkYoutube: (): Promise<{ ytdlp: string | null; ffmpeg: string | null }> =>
    ipcRenderer.invoke('youtube:check'),
  downloadYoutube: (url: string): Promise<string[]> => ipcRenderer.invoke('youtube:download', url),
  onYoutubeProgress: (callback: (event: { url: string; line: string }) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, payload: { url: string; line: string }): void =>
      callback(payload)
    ipcRenderer.on('youtube:progress', listener)
    return () => ipcRenderer.removeListener('youtube:progress', listener)
  },
  listDiskSongs: (): Promise<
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
  > => ipcRenderer.invoke('songs:list'),
  getDiskSong: (id: string): Promise<{ name: string; data: unknown } | null> =>
    ipcRenderer.invoke('songs:get', id),
  saveDiskSong: (record: {
    id: string
    name: string
    savedAt: number
    bpm?: number
    bars?: number
    durationSec?: number
    trackCount?: number
    sectionCount?: number
    data: unknown
  }): Promise<boolean> => ipcRenderer.invoke('songs:save', record),
  renameDiskSong: (id: string, name: string): Promise<boolean> =>
    ipcRenderer.invoke('songs:rename', id, name),
  deleteDiskSong: (id: string): Promise<void> => ipcRenderer.invoke('songs:delete', id),
  openSongsFolder: (): Promise<void> => ipcRenderer.invoke('songs:open-folder'),
  exportSongFile: (name: string, data: unknown): Promise<{ path: string } | null> =>
    ipcRenderer.invoke('songs:export-file', name, data),
  importSongFile: (): Promise<{ name: string; data: unknown } | null> =>
    ipcRenderer.invoke('songs:import-file'),
  hasFfmpeg: (): Promise<boolean> => ipcRenderer.invoke('songs:has-ffmpeg'),
  saveSongAudio: (opts: {
    name: string
    wavData: ArrayBuffer
    format: 'wav' | 'mp3'
    destination: 'dialog' | 'recordings'
  }): Promise<{ path: string; format: 'wav' | 'mp3'; note?: string } | null> =>
    ipcRenderer.invoke('songs:save-audio', opts)
}

export type StemDeckApi = typeof api

contextBridge.exposeInMainWorld('stemdeck', api)
