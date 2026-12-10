import { app, BrowserWindow, dialog, ipcMain, Notification, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { EnvInfo, LaunchOptions, NewSession, Question, RunInfo, SessionInfo } from '../shared/types'
import { findClaude, findCodex, launch, openSetupConsole, readScreen, sessionBelow, setWindow, stop, type as typeInto, windowOf } from './launcher'
import { codexBusy, filesOf, HOME, listAll, readHistory, recOf, renameStopped, runningClaude, searchHistory } from './sessions'
import { descendants, processes } from './win'
import { setupChecks } from './setup'
import { parseQuestion } from './questions'

const isDev = !!process.env.VITE_DEV_SERVER_URL
// Test runs on the server (reached over RDP, no visible windows): SESSION_HUB_HIDDEN=1 keeps the window hidden,
// SESSION_HUB_TEST=<file.js> runs that script with (win, app) once the page has loaded. Never in an installed app.
const HIDDEN = !app.isPackaged && process.env.SESSION_HUB_HIDDEN === '1'
const TEST_SCRIPT = !app.isPackaged ? process.env.SESSION_HUB_TEST : undefined

// a hidden test run uses its own profile, so it can run while the owner has the real app open
if (HIDDEN) app.setPath('userData', path.join(app.getPath('temp'), 'session-hub-test-profile'))

let win: BrowserWindow | null = null
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const START_WAIT = 45_000       // how long a session may take to come up
const ASK_WAIT = 600_000        // ...and how long when it shows a question the app can pass on
const ASKING = 'is asking something in its window before it can start (for example whether to trust the folder). The window is shown now: answer it there, then try again.'

// ---- Codex sessions this app started. Codex keeps no list of running sessions, so the app remembers the console
// it opened for each one (the pid of its conhost) and checks that a codex process still lives below it.
interface CodexRun { host: number; started: number }
const codexRuns = new Map<string, CodexRun>()
const stateFile = () => path.join(app.getPath('userData'), 'codex-running.json')
// ---- sessions ticked "Reopen after restart": the page opens them when the app starts and they are not running
const reopen = new Set<string>()
const reopenFile = () => path.join(app.getPath('userData'), 'reopen.json')
const saveReopen = () => { try { fs.writeFileSync(reopenFile(), JSON.stringify([...reopen])) } catch { /* not fatal */ } }

function loadState(): void {
  try { for (const k of JSON.parse(fs.readFileSync(reopenFile(), 'utf8'))) reopen.add(String(k)) } catch { /* first run */ }
  try { for (const [id, r] of Object.entries(JSON.parse(fs.readFileSync(stateFile(), 'utf8')))) codexRuns.set(id, r as CodexRun) } catch { /* first run */ }
}
function saveState(): void {
  try { fs.writeFileSync(stateFile(), JSON.stringify(Object.fromEntries(codexRuns))) } catch { /* not fatal */ }
}
function codexPid(id: string): number | null {
  const r = codexRuns.get(id)
  if (!r) return null
  const pid = sessionBelow(r.host, 'codex')
  if (pid === null && Date.now() - r.started > 20_000) { codexRuns.delete(id); saveState() }
  return pid
}

// ---- the list
const statusOf = (s: string): RunInfo['status'] => (s === 'busy' ? 'busy' : s === 'waiting' ? 'waiting' : 'idle')
async function sessions(): Promise<SessionInfo[]> {
  const [recs, claude] = await Promise.all([listAll(), runningClaude()])
  const procs = processes()
  const info = (pid: number, status: RunInfo['status'], rc: boolean): RunInfo => {
    const w = windowOf(pid, procs)
    return { pid, status, rc, ownWindow: w.own, hidden: w.hidden, host: w.host, canType: w.shell !== null }
  }
  const rows: SessionInfo[] = []
  for (const r of recs) {
    let run: RunInfo | null = null
    if (r.tool === 'claude') {
      const c = claude.get(r.id)
      if (c) run = info(c.pid, statusOf(c.status), c.rc)
    } else {
      const pid = codexPid(r.id)
      if (pid) run = info(pid, (await codexBusy(r.file)) ? 'busy' : 'idle', false)
    }
    rows.push({ key: r.key, tool: r.tool, id: r.id, title: r.title, cwd: r.cwd, mtime: r.mtime, size: r.size, run, reopen: reopen.has(r.key) })
  }
  const have = new Set(rows.map((r) => r.key))
  for (const [id, c] of claude) {          // started but nothing typed yet: no history file to list
    if (!have.has('claude:' + id)) {
      rows.push({ key: 'claude:' + id, tool: 'claude', id, title: c.name || '(new session, no messages yet)', cwd: c.cwd, mtime: c.started, size: 0,
        run: info(c.pid, statusOf(c.status), c.rc), reopen: reopen.has('claude:' + id) })
    }
  }
  return rows.sort((a, b) => b.mtime - a.mtime)
}

const split = (key: string) => ({ tool: key.startsWith('codex:') ? 'codex' as const : 'claude' as const, id: key.slice(key.indexOf(':') + 1) })

// ---- starting sessions
const starting = new Map<string, Promise<number>>()      // key -> the start in progress (never start one session twice)
const startingShell = new Map<string, number>()          // key -> the console of a Claude session that has not come up yet

/**
 * Waits until a starting Claude session has registered itself as running (it does once it is past its start-up
 * questions). A question on its screen is passed to the page under `key` and the wait goes on while it is open.
 */
async function waitRegistered(key: string, host: number, registered: () => Promise<number | null>): Promise<number> {
  const first = await waitBelow(host, 'claude')
  const shell = windowOf(first).shell
  if (shell) startingShell.set(key, shell)
  try {
    const t = Date.now()
    let until = t + START_WAIT
    let looked = 0
    while (Date.now() < until) {
      await sleep(700)
      const pid = await registered()
      if (pid) { await sleep(1500); return pid }
      if (sessionBelow(host, 'claude') === null) {
        await stop(host).catch(() => {})
        throw new Error('Claude closed before the session started (for example because the folder was not trusted).')
      }
      if (shell && Date.now() - looked > 2000) {
        looked = Date.now()
        const q = await readScreen(shell).then(parseQuestion, () => null)
        if (q) until = Math.min(t + ASK_WAIT, Date.now() + START_WAIT)
      }
    }
    setWindow(first, true)
    throw new Error(`Claude ${ASKING}`)
  } finally {
    startingShell.delete(key)
  }
}

/** The running Claude session's pid; resumes the session first when it is not running. */
function ensureClaude(id: string, cwd: string, title: string, o: LaunchOptions): Promise<number> {
  const key = 'claude:' + id
  const busy = starting.get(key)
  if (busy) return busy
  const p = (async () => {
    const now = (await runningClaude()).get(id)
    if (now) return now.pid
    const host = await launch({ tool: 'claude', cwd, resume: id, name: title }, o)
    return waitRegistered(key, host, async () => (await runningClaude()).get(id)?.pid ?? null)
  })().finally(() => starting.delete(key))
  starting.set(key, p)
  return p
}

function ensureCodex(id: string, cwd: string, o: LaunchOptions): Promise<number> {
  const key = 'codex:' + id
  const busy = starting.get(key)
  if (busy) return busy
  const p = (async () => {
    const now = codexPid(id)
    if (now) return now
    const host = await launch({ tool: 'codex', cwd, resume: id }, o)
    codexRuns.set(id, { host, started: Date.now() })
    saveState()
    const pid = await waitBelow(host, 'codex')
    await codexReady(pid)
    return pid
  })().finally(() => starting.delete(key))
  starting.set(key, p)
  return p
}

/** Codex has no "ready" signal: wait until its screen shows the input line (it starts with » or ›), at most 40 seconds. */
async function codexReady(pid: number): Promise<void> {
  const shell = windowOf(pid).shell
  const t = Date.now()
  while (shell && Date.now() - t < 40_000) {
    await sleep(1000)
    const screen = await readScreen(shell).catch(() => '')
    if (screen.split('\n').some((l) => /^[»›] /.test(l))) { await sleep(1200); return }
  }
  await sleep(shell ? 0 : 7000)
}

async function waitBelow(host: number, tool: 'claude' | 'codex'): Promise<number> {
  const t = Date.now()
  while (Date.now() - t < 30_000) {
    const pid = sessionBelow(host, tool)
    if (pid) return pid
    await sleep(500)
  }
  throw new Error('The session did not start.')
}

async function typeTo(pid: number, text: string, tool: 'claude' | 'codex' = 'claude'): Promise<void> {
  const w = windowOf(pid)
  if (!w.shell) throw new Error(`This session runs inside ${w.host || 'another program'}; the app cannot type into it.`)
  await typeInto(w.shell, !text.includes('\n') ? 'line' : tool === 'codex' ? 'lines' : 'paste', text)
  if (tool !== 'codex') return
  // Codex can miss the Enter while it turns a picture's path into an attachment: the message then still sits in its
  // input box (the line that starts with »). Press Enter again until it is gone.
  const first = text.split('\n')[0].trim().slice(0, 30)
  for (let i = 0; i < 3 && first; i++) {
    await sleep(1500)
    const screen = await readScreen(w.shell).catch(() => '')
    if (!screen.split('\n').some((l) => l.startsWith('» ') && l.includes(first))) return
    await typeInto(w.shell, 'keys', 'enter')
  }
}

async function pidOf(key: string): Promise<number | null> {
  const { tool, id } = split(key)
  return tool === 'claude' ? (await runningClaude()).get(id)?.pid ?? null : codexPid(id)
}

/** One spelling per folder: short names (ADMINI~1) and letter case resolved */
const samePath = (p: string) => { try { return fs.realpathSync.native(p).toLowerCase() } catch { return path.resolve(p || '.').toLowerCase() } }
const cleanName = (s: string) => String(s ?? '').replace(/["\r\n]/g, ' ').trim().slice(0, 60)
const options = (o: LaunchOptions): LaunchOptions => ({ fullAccess: !!o?.fullAccess, remoteControl: !!o?.remoteControl, hidden: !!o?.hidden })

// ---- what the page can ask for
ipcMain.handle('hub:env', async (): Promise<EnvInfo> => ({ claude: await findClaude(), codex: await findCodex(), home: HOME, version: app.getVersion() }))
ipcMain.handle('hub:setup', () => setupChecks())
ipcMain.handle('hub:setup-fix', (_e, fix: string) => {
  if (fix !== 'login-claude' && fix !== 'accept-full' && fix !== 'login-codex') throw new Error('Unknown setup step.')
  if (HIDDEN) throw new Error('Not during a hidden test run: this opens a visible window.')
  return openSetupConsole(fix)
})
ipcMain.handle('hub:list', () => sessions())
ipcMain.handle('hub:history', (_e, key: string, range?: { before?: number; after?: number }) => readHistory(String(key), range ?? {}))

ipcMain.handle('hub:send', async (_e, key: string, text: string, o: LaunchOptions) => {
  if (typeof text !== 'string' || !text.trim()) return
  const { tool, id } = split(key)
  const rec = recOf(key)
  const running = tool === 'claude' ? (await runningClaude()).get(id) : undefined
  if (!rec && !running) throw new Error('This session no longer exists.')
  const cwd = rec?.cwd || running?.cwd || HOME
  const pid = tool === 'claude' ? await ensureClaude(id, cwd, rec?.title ?? '', options(o)) : await ensureCodex(id, cwd, options(o))
  await typeTo(pid, text, tool)
})

ipcMain.handle('hub:new', async (_e, what: NewSession, text: string, o: LaunchOptions, draftKey?: string): Promise<string> => {
  if (!what?.cwd || !fs.existsSync(what.cwd)) throw new Error(`The folder does not exist: ${what?.cwd || '(none)'}`)
  const tool = what.tool === 'codex' ? 'codex' : 'claude'
  const started = Date.now()
  const host = await launch({ tool, cwd: what.cwd, name: cleanName(what.name) }, options(o))
  if (tool === 'claude') {
    let id = ''
    const pid = await waitRegistered(String(draftKey || 'new'), host, async () => {
      const below = descendants(host, processes())
      for (const [sid, r] of await runningClaude()) if (below.has(r.pid)) { id = sid; return r.pid }
      return null
    })
    if (text.trim()) await typeTo(pid, text, tool)
    return 'claude:' + id
  }
  const pid = await waitBelow(host, tool)
  await codexReady(pid)
  await typeTo(pid, text, tool)
  // Codex writes the session's file with the first message: find it by folder and time
  const want = samePath(what.cwd)
  while (Date.now() - started < START_WAIT + 30_000) {
    await sleep(1000)
    const rec = (await listAll()).find((r) => r.tool === 'codex' && r.born >= started - 2000 && samePath(r.cwd) === want)
    if (rec) {
      codexRuns.set(rec.id, { host, started })
      saveState()
      if (what.name.trim()) await renameStopped(rec, cleanName(what.name))
      return rec.key
    }
  }
  setWindow(pid, true)
  throw new Error(`Codex ${ASKING}`)
})

/** The console to read a question from: of a session still starting, else of the running session */
async function shellOf(key: string): Promise<number | null> {
  const early = startingShell.get(key)
  if (early) return early
  const pid = await pidOf(key)
  return pid ? windowOf(pid).shell : null
}
ipcMain.handle('hub:question', async (_e, key: string): Promise<Question | null> => {
  const shell = await shellOf(String(key))
  if (!shell) return null
  const q = await readScreen(shell).then(parseQuestion, () => null)
  return q ? { text: q.text, options: q.options } : null
})
ipcMain.handle('hub:answer', async (_e, key: string, index: number) => {
  const shell = await shellOf(String(key))
  const q = shell ? parseQuestion(await readScreen(shell)) : null     // read again: the cursor decides which keys to press
  if (!shell || !q) throw new Error('The question is no longer open.')
  if (!Number.isInteger(index) || index < 0 || index >= q.count) throw new Error('That choice is not on the list.')
  const move = index - q.cursor
  await typeInto(shell, 'keys', [...Array(Math.abs(move)).fill(move > 0 ? 'down' : 'up'), 'enter'].join(' '))
})

ipcMain.handle('hub:open', async (_e, keys: string[], o: LaunchOptions): Promise<string[]> => {
  const failed: string[] = []
  for (const key of Array.isArray(keys) ? keys : []) {
    const rec = recOf(key)
    if (!rec || (await pidOf(key))) continue            // a running session is never opened twice
    try {
      const host = await launch({ tool: rec.tool, cwd: rec.cwd, resume: rec.id, name: rec.title }, options(o))
      if (rec.tool === 'codex') { codexRuns.set(rec.id, { host, started: Date.now() }); saveState() }
      await sleep(400)
    } catch (e: any) {
      failed.push(`${rec.title}: ${e?.message || e}`)
    }
  }
  return failed
})

ipcMain.handle('hub:interrupt', async (_e, key: string) => {
  const pid = await pidOf(key)
  const w = pid ? windowOf(pid) : null
  if (w?.shell) await typeInto(w.shell, split(key).tool === 'claude' ? 'stop' : 'esc')
})
ipcMain.handle('hub:window', async (_e, key: string, show: boolean) => {
  const pid = await pidOf(key)
  return pid ? setWindow(pid, !!show) : false
})
ipcMain.handle('hub:stop', async (_e, key: string) => {
  const pid = await pidOf(key)
  if (pid) await stop(pid)
  const { tool, id } = split(key)
  if (tool === 'codex') { codexRuns.delete(id); saveState() }
})
ipcMain.handle('hub:rename', async (_e, key: string, raw: string) => {
  const name = cleanName(raw)
  if (!name) throw new Error('Type a name.')
  const { tool, id } = split(key)
  const rec = recOf(key)
  const run = tool === 'claude' ? (await runningClaude()).get(id) : undefined
  if (run) {
    // a running Claude session is renamed by Claude itself, so its window, Remote Control and history agree
    if (run.status === 'busy') throw new Error('Claude is working in this session. Rename it when the turn has finished.')
    await typeTo(run.pid, `/rename ${name}`)
  } else if (rec) await renameStopped(rec, name)
  else throw new Error('This session no longer exists.')
})
ipcMain.handle('hub:remove', async (_e, key: string) => {
  const rec = recOf(key)
  if (!rec) throw new Error('This session no longer exists.')
  if (await pidOf(key)) throw new Error('This session is running. Stop it first, then delete it.')
  for (const f of await filesOf(rec)) await shell.trashItem(f)       // Recycle Bin: it can be restored from there
  if (reopen.delete(key)) saveReopen()
})
ipcMain.handle('hub:reopen', (_e, key: string, on: boolean) => {
  if (on) reopen.add(String(key)); else reopen.delete(String(key))
  saveReopen()
})
// The app in Windows' own list of programs that start at sign-in (for this user). Only the owner's click changes it.
const signIn = () => ({ path: process.execPath, args: app.isPackaged ? [] : [app.getAppPath()] })
ipcMain.handle('hub:sign-in-start', (_e, set?: boolean) => {
  if (typeof set === 'boolean') {
    if (HIDDEN) throw new Error('Not during a hidden test run: this changes a Windows setting.')
    app.setLoginItemSettings({ openAtLogin: set, ...signIn() })
  }
  return app.getLoginItemSettings(signIn()).openAtLogin
})
ipcMain.handle('hub:pick-folder', async (_e, start?: string) => {
  if (!win) return null
  const r = await dialog.showOpenDialog(win, { title: 'Folder for the new session', properties: ['openDirectory', 'createDirectory'],
    defaultPath: start && fs.existsSync(start) ? start : HOME })
  return r.canceled || !r.filePaths.length ? null : r.filePaths[0]
})

// ---- telling the owner while the window is not in front
ipcMain.handle('hub:notify', (_e, title: string, body: string, key: string) => {
  if (HIDDEN) { console.log('notify:', String(title), '|', String(body)); return }
  if (!win || win.isFocused()) return
  win.flashFrame(true)                                   // the taskbar button lights up until the window is opened
  win.once('focus', () => win?.flashFrame(false))
  if (!Notification.isSupported()) return
  const n = new Notification({ title: String(title).slice(0, 80), body: String(body).slice(0, 200), silent: false })
  n.on('click', () => {
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.show(); win.focus()
    win.webContents.send('hub:show-session', String(key))
  })
  n.show()
})

ipcMain.handle('hub:search', (_e, key: string, query: string) => searchHistory(String(key), String(query ?? '')))

// ---- files in a message: the session gets the path and reads the file itself
const IMAGE = /\.(png|jpe?g|gif|webp|bmp)$/i
ipcMain.handle('hub:pick-files', async () => {
  if (!win) return []
  const r = await dialog.showOpenDialog(win, { title: 'Files for this message', properties: ['openFile', 'multiSelections'] })
  return r.canceled ? [] : r.filePaths
})
ipcMain.handle('hub:attach-save', async (_e, name: string, data: ArrayBuffer) => {
  const buf = Buffer.from(data)
  if (!buf.length || buf.length > 30 * 1024 * 1024) throw new Error('That file is empty or larger than 30 MB.')
  const dir = path.join(app.getPath('userData'), 'attachments')
  await fs.promises.mkdir(dir, { recursive: true })
  const safe = (path.basename(String(name || 'pasted.png')).replace(/[^\w.\- ]+/g, '_').slice(-80)) || 'pasted.png'
  const file = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}-${safe}`)
  await fs.promises.writeFile(file, buf)
  return file
})
ipcMain.handle('hub:image', async (_e, p: string) => {
  try {
    const file = String(p)
    if (!IMAGE.test(file) || (await fs.promises.stat(file)).size > 12 * 1024 * 1024) return null
    const ext = path.extname(file).slice(1).toLowerCase().replace('jpg', 'jpeg')
    return `data:image/${ext};base64,` + (await fs.promises.readFile(file)).toString('base64')
  } catch { return null }
})

function createWindow(): void {
  win = new BrowserWindow({
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    width: 1360,
    height: 840,
    minWidth: 940,
    minHeight: 560,
    show: !HIDDEN,
    backgroundColor: '#0a0a0a',
    title: 'Session Hub',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0a0a0a', symbolColor: '#9ca3af', height: 40 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      devTools: !app.isPackaged,
    },
  })
  win.setMenuBarVisibility(false)
  // links in a reply open in the real browser, never inside the app
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win?.webContents.getURL()) {
      e.preventDefault()
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    }
  })
  if (process.env.VITE_DEV_SERVER_URL) void win.loadURL(process.env.VITE_DEV_SERVER_URL)
  else void win.loadFile(path.join(__dirname, '../dist/index.html'))
  win.on('closed', () => { win = null })
  if (TEST_SCRIPT) {
    win.webContents.once('did-finish-load', () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      Promise.resolve(require(TEST_SCRIPT)(win, app)).catch((e: unknown) => { console.error('TEST FAILED', e); app.exit(1) })
    })
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus() }
  })
  app.setAppUserModelId(app.isPackaged ? 'com.dashmirz.sessionhub' : 'SessionHub')                     // Windows shows notifications under this name
  void app.whenReady().then(() => { loadState(); createWindow() })
  // closing the app leaves every session running, exactly as closing the launcher does
  app.on('window-all-closed', () => app.quit())
}
void isDev
