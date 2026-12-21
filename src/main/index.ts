import {
  app,
  BrowserWindow,
  desktopCapturer,
  dialog,
  ipcMain,
  session,
  shell,
  systemPreferences
} from 'electron'
import { promises as fs, existsSync } from 'fs'
import path from 'path'
import { DEFAULT_STEM_MODEL, findSeparatorBin, getCachedStems, separateStems, STEM_MODELS } from './stems'
import { subprocessEnv } from './env'
import { checkYoutube, downloadYoutubeAudio, findFfmpeg } from './youtube'
import { execFile } from 'child_process'
import { tmpdir } from 'os'
import { saveReel } from './video'
import {
  deleteDiskSong,
  getDiskSong,
  listDiskSongs,
  renameDiskSong,
  safeFilename,
  saveDiskSong,
  type SongDiskRecord
} from './songs-store'

const isDev = !app.isPackaged && !!process.env.ELECTRON_RENDERER_URL
let mainWindow: BrowserWindow | null = null

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 1180,
    minHeight: 760,
    title: 'StemDeck',
    backgroundColor: '#0b0d12',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: false,
      // Reel capture composites on a rAF loop; throttling it when the window
      // is occluded would drop frames out of the recording.
      backgroundThrottling: false
    }
  })

  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  if (isDev) {
    win.loadURL(process.env.ELECTRON_RENDERER_URL as string)
  } else {
    win.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
  return win
}

const AUDIO_EXTENSIONS = ['mp3', 'wav', 'flac', 'm4a', 'aac', 'ogg', 'aiff']

function registerIpc(): void {
  ipcMain.handle('dialog:open-audio', async () => {
    const result = await dialog.showOpenDialog({
      title: 'Add tracks',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Audio', extensions: AUDIO_EXTENSIONS }]
    })
    return result.canceled ? [] : result.filePaths
  })

  ipcMain.handle('file:read', async (_event, filePath: string) => {
    const buf = await fs.readFile(filePath)
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
  })

  ipcMain.handle('stems:models', () => ({ models: STEM_MODELS, defaultModel: DEFAULT_STEM_MODEL }))

  ipcMain.handle('stems:check', async () => {
    const bin = await findSeparatorBin()
    return { available: bin !== null, bin }
  })

  ipcMain.handle('stems:cached', (_event, trackPath: string, model: string) =>
    getCachedStems(trackPath, model)
  )

  ipcMain.handle('stems:separate', (event, trackPath: string, model: string, splitVocals: boolean) =>
    separateStems(trackPath, {
      model,
      splitVocals,
      onProgress: (line) => {
        if (!event.sender.isDestroyed()) {
          event.sender.send('stems:progress', { trackPath, line })
        }
      }
    })
  )

  ipcMain.handle('youtube:check', () => checkYoutube())

  ipcMain.handle('youtube:download', (event, url: string) =>
    downloadYoutubeAudio(url, (line) => {
      if (!event.sender.isDestroyed()) {
        event.sender.send('youtube:progress', { url, line })
      }
    })
  )

  const libraryFile = (): string => path.join(app.getPath('userData'), 'library.json')

  ipcMain.handle('library:load', async () => {
    try {
      const raw = await fs.readFile(libraryFile(), 'utf8')
      const data = JSON.parse(raw)
      if (Array.isArray(data.tracks)) {
        data.tracks = data.tracks.filter(
          (t: { path?: string }) => typeof t.path === 'string' && existsSync(t.path)
        )
      }
      return data
    } catch {
      return null
    }
  })

  ipcMain.handle('library:save', async (_event, data: unknown) => {
    await fs.writeFile(libraryFile(), JSON.stringify(data), 'utf8')
  })

  // Recordings live in one predictable place so the app can list them.
  const recordingsDir = (): string => path.join(app.getPath('music'), 'StemDeck Recordings')

  ipcMain.handle('recording:save', async (_event, data: ArrayBuffer) => {
    const dir = recordingsDir()
    await fs.mkdir(dir, { recursive: true })
    // The recorder produces webm/opus; transcode to mp3 when ffmpeg exists
    const ffmpeg = await findFfmpeg()
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)

    if (ffmpeg) {
      const outFile = path.join(dir, `stemdeck-mix-${stamp}.mp3`)
      const tmpFile = path.join(tmpdir(), `stemdeck-rec-${Date.now()}.webm`)
      await fs.writeFile(tmpFile, Buffer.from(data))
      try {
        await new Promise<void>((resolve, reject) => {
          execFile(
            ffmpeg,
            ['-y', '-i', tmpFile, '-codec:a', 'libmp3lame', '-b:a', '320k', outFile],
            { timeout: 10 * 60 * 1000, env: subprocessEnv() },
            (err) => (err ? reject(err) : resolve())
          )
        })
      } finally {
        await fs.rm(tmpFile, { force: true })
      }
      return outFile
    }

    const outFile = path.join(dir, `stemdeck-mix-${stamp}.webm`)
    await fs.writeFile(outFile, Buffer.from(data))
    return outFile
  })

  ipcMain.handle('reel:save', (_event, data: ArrayBuffer) => saveReel(data))

  ipcMain.handle('media:access', () => {
    if (process.platform !== 'darwin') {
      return { camera: 'granted', microphone: 'granted', screen: 'granted' }
    }
    return {
      camera: systemPreferences.getMediaAccessStatus('camera'),
      microphone: systemPreferences.getMediaAccessStatus('microphone'),
      screen: systemPreferences.getMediaAccessStatus('screen')
    }
  })

  ipcMain.handle('media:request', async (_event, kind: 'camera' | 'microphone') => {
    if (process.platform !== 'darwin') return true
    return systemPreferences.askForMediaAccess(kind)
  })

  // macOS only ever raises each privacy prompt once, so a dismissed prompt can
  // only be undone in System Settings — take the user straight there.
  ipcMain.handle('media:settings', async (_event, kind: 'camera' | 'microphone' | 'screen') => {
    if (process.platform !== 'darwin') return
    const pane =
      kind === 'screen'
        ? 'Privacy_ScreenCapture'
        : kind === 'camera'
          ? 'Privacy_Camera'
          : 'Privacy_Microphone'
    await shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?${pane}`)
  })

  ipcMain.handle('recordings:list', async () => {
    const dir = recordingsDir()
    try {
      const names = await fs.readdir(dir)
      const items = await Promise.all(
        names
          // Reels are video and live in the same folder — keep them out of the
          // audio crate, where they would be offered as loadable tracks.
          .filter((n) => /\.(mp3|webm|wav)$/i.test(n) && !n.startsWith('stemdeck-reel-'))
          .map(async (name) => {
            const full = path.join(dir, name)
            const stat = await fs.stat(full)
            return { path: full, name, size: stat.size, mtime: stat.mtimeMs }
          })
      )
      return items.sort((a, b) => b.mtime - a.mtime)
    } catch {
      return []
    }
  })

  ipcMain.handle('recordings:open-folder', async () => {
    const dir = recordingsDir()
    await fs.mkdir(dir, { recursive: true })
    await shell.openPath(dir)
  })

  ipcMain.handle('path:reveal', (_event, filePath: string) => {
    shell.showItemInFolder(filePath)
  })

  // Studio songs live as individual JSON files in userData/songs (no 5MB localStorage ceiling).
  const songsDir = (): string => path.join(app.getPath('userData'), 'songs')

  ipcMain.handle('songs:list', () => listDiskSongs(songsDir()))

  ipcMain.handle('songs:get', (_event, id: string) => getDiskSong(songsDir(), id))

  ipcMain.handle('songs:save', async (_event, record: SongDiskRecord) => {
    await saveDiskSong(songsDir(), record)
    return true
  })

  ipcMain.handle('songs:rename', (_event, id: string, name: string) =>
    renameDiskSong(songsDir(), id, name)
  )

  ipcMain.handle('songs:delete', (_event, id: string) => deleteDiskSong(songsDir(), id))

  ipcMain.handle('songs:open-folder', async () => {
    const dir = songsDir()
    await fs.mkdir(dir, { recursive: true })
    await shell.openPath(dir)
  })

  ipcMain.handle('songs:export-file', async (_event, name: string, data: unknown) => {
    const result = await dialog.showSaveDialog({
      title: 'Export StemDeck song',
      defaultPath: path.join(app.getPath('music'), `${safeFilename(name)}.stemdeck`),
      filters: [
        { name: 'StemDeck Song', extensions: ['stemdeck', 'json'] },
        { name: 'All Files', extensions: ['*'] }
      ]
    })
    if (result.canceled || !result.filePath) return null
    const payload = {
      format: 'stemdeck-song',
      version: 1,
      name,
      exportedAt: new Date().toISOString(),
      data
    }
    await fs.writeFile(result.filePath, JSON.stringify(payload, null, 2), 'utf8')
    return { path: result.filePath }
  })

  ipcMain.handle('songs:import-file', async () => {
    const result = await dialog.showOpenDialog({
      title: 'Import StemDeck song',
      properties: ['openFile'],
      filters: [{ name: 'StemDeck Song', extensions: ['stemdeck', 'json'] }]
    })
    if (result.canceled || !result.filePaths[0]) return null
    const filePath = result.filePaths[0]
    const raw = await fs.readFile(filePath, 'utf8')
    const parsed = JSON.parse(raw) as { name?: string; data?: unknown }
    const fallbackName = path.basename(filePath).replace(/\.(stemdeck|json)$/i, '') || 'Imported song'
    if (parsed && typeof parsed === 'object' && parsed.data) {
      return { name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name : fallbackName, data: parsed.data }
    }
    return { name: fallbackName, data: parsed }
  })

  ipcMain.handle('songs:has-ffmpeg', async () => (await findFfmpeg()) !== null)

  ipcMain.handle(
    'songs:save-audio',
    async (
      _event,
      opts: {
        name: string
        wavData: ArrayBuffer
        format: 'wav' | 'mp3'
        destination: 'dialog' | 'recordings'
      }
    ) => {
      const base = safeFilename(opts.name, 'stemdeck-song')
      const ffmpeg = opts.format === 'mp3' ? await findFfmpeg() : null
      const actualFormat: 'wav' | 'mp3' = opts.format === 'mp3' && ffmpeg ? 'mp3' : 'wav'
      let outFile: string

      if (opts.destination === 'recordings') {
        const dir = recordingsDir()
        await fs.mkdir(dir, { recursive: true })
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
        outFile = path.join(dir, `${base}-${stamp}.${actualFormat}`)
      } else {
        const result = await dialog.showSaveDialog({
          title: 'Export song audio',
          defaultPath: path.join(app.getPath('music'), `${base}.${actualFormat}`),
          filters:
            actualFormat === 'mp3'
              ? [{ name: 'MP3 Audio', extensions: ['mp3'] }]
              : [{ name: 'WAV Audio (Lossless)', extensions: ['wav'] }]
        })
        if (result.canceled || !result.filePath) return null
        outFile = result.filePath
      }

      if (actualFormat === 'mp3' && ffmpeg) {
        const tmpWav = path.join(tmpdir(), `stemdeck-bounce-${Date.now()}.wav`)
        await fs.writeFile(tmpWav, Buffer.from(opts.wavData))
        try {
          await new Promise<void>((resolve, reject) => {
            execFile(
              ffmpeg,
              ['-y', '-i', tmpWav, '-codec:a', 'libmp3lame', '-b:a', '320k', outFile],
              { timeout: 10 * 60 * 1000, env: subprocessEnv() },
              (err) => (err ? reject(err) : resolve())
            )
          })
        } finally {
          await fs.rm(tmpWav, { force: true })
        }
        return { path: outFile, format: 'mp3' as const }
      }

      await fs.writeFile(outFile, Buffer.from(opts.wavData))
      return {
        path: outFile,
        format: 'wav' as const,
        note: opts.format === 'mp3' ? 'ffmpeg not installed — saved as lossless WAV' : undefined
      }
    }
  )
}

app.whenReady().then(() => {
  registerIpc()
  mainWindow = createWindow()
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ['window', 'screen'] })
      const mediaSourceId =
        mainWindow && !mainWindow.isDestroyed() ? mainWindow.getMediaSourceId() : null
      const source = sources.find(({ id }) => id === mediaSourceId)
      if (source) {
        callback({ video: source })
        return
      }

      const screen = sources.find(({ id }) => id.startsWith('screen:'))
      callback(screen ? { video: screen } : {})
    } catch (error) {
      console.error('Failed to select a display media source:', error)
      callback({})
    }
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createWindow()
      mainWindow.on('closed', () => {
        mainWindow = null
      })
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
