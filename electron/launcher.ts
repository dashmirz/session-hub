// Starts, shows, hides and stops sessions the way the Session Launcher does: every session is the normal Claude Code
// (or Codex) program in its own classic console window, visible or hidden.
import { spawn, execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { LaunchOptions, SetupFix } from '../shared/types'
import { consoleWindows, createConsole, descendants, processes, sessionTree, showWindow, windowVisible, type Proc } from './win'

const HOME = os.homedir()
const psQuote = (s: string) => "'" + s.replace(/'/g, "''") + "'"
const isFile = async (p: string) => { try { return (await fs.stat(p)).isFile() } catch { return false } }

async function onPath(names: string[]): Promise<string | null> {
  for (const dir of (process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
    for (const n of names) if (await isFile(path.join(dir, n))) return path.join(dir, n)
  }
  return null
}

/** Claude Code: the native installer's claude.exe, else PATH, else npm's claude.cmd (never claude.ps1). */
export async function findClaude(): Promise<string | null> {
  const native = path.join(HOME, '.local', 'bin', 'claude.exe')
  if (await isFile(native)) return native
  const found = await onPath(['claude.exe', 'claude.cmd'])
  if (found) return found
  const npm = path.join(process.env.APPDATA || '', 'npm', 'claude.cmd')
  return (await isFile(npm)) ? npm : null
}

/** Codex: PATH, else the newest codex.exe that comes with the VS Code ChatGPT/Codex extension. */
export async function findCodex(): Promise<string | null> {
  const found = await onPath(['codex.exe', 'codex.cmd'])
  if (found) return found
  const ext = path.join(HOME, '.vscode', 'extensions')
  let best: { file: string; mtime: number } | null = null
  try {
    for (const d of await fs.readdir(ext)) {
      if (!d.startsWith('openai.chatgpt-')) continue
      const bin = path.join(ext, d, 'bin')
      for (const arch of await fs.readdir(bin).catch(() => [] as string[])) {
        const file = path.join(bin, arch, 'codex.exe')
        try { const st = await fs.stat(file); if (!best || st.mtimeMs > best.mtime) best = { file, mtime: st.mtimeMs } } catch { /* no exe here */ }
      }
    }
  } catch { /* no VS Code */ }
  return best?.file ?? null
}

/**
 * conhost.exe = always the classic console, also on Windows 11 where new consoles otherwise open in Windows Terminal
 * (whose tabs can't be hidden or shown one by one). Returns the pid of conhost; the session lives below it and keeps
 * running when this app closes.
 */
function startConsole(title: string, cwd: string, cmd: string, hidden: boolean): number {
  const script = `$Host.UI.RawUI.WindowTitle = ${psQuote(title)}; Set-Location -LiteralPath ${psQuote(cwd)}; ${cmd}`
  const pid = createConsole(['conhost.exe', 'powershell.exe', '-NoExit', '-NoProfile', '-Command', script], cwd, hidden)
  if (!pid) throw new Error('Could not start a console window (conhost.exe).')
  return pid
}

const cleanName = (s: string) => s.replace(/["\r\n]/g, ' ').trim().slice(0, 60)

export async function launch(what: { tool: 'claude' | 'codex'; cwd: string; resume?: string; name?: string }, o: LaunchOptions): Promise<number> {
  const cwd = what.cwd && (await fs.stat(what.cwd).then((s) => s.isDirectory(), () => false)) ? what.cwd : HOME
  const name = cleanName(what.name || '')
  let cmd: string
  if (what.tool === 'claude') {
    const exe = await findClaude()
    if (!exe) throw new Error('Claude Code was not found on this computer.')
    cmd = `& ${psQuote(exe)}`
    if (what.resume) cmd += ` --resume ${what.resume}`
    if (o.fullAccess) cmd += ' --dangerously-skip-permissions'
    if (!what.resume && name) cmd += ` -n ${psQuote(name)}`
    // last: without a name the flag must not swallow the next argument
    if (o.remoteControl) cmd += ' --remote-control' + (name ? ` ${psQuote(name)}` : '')
  } else {
    const exe = await findCodex()
    if (!exe) throw new Error('Codex was not found (not on PATH, not in the VS Code extension).')
    cmd = `& ${psQuote(exe)}` + (what.resume ? ` resume ${what.resume}` : '')
    if (o.fullAccess) cmd += ' --dangerously-bypass-approvals-and-sandbox'
  }
  const label = name || path.basename(cwd.replace(/[\\/]+$/, '')) || cwd
  return startConsole(`${what.tool === 'claude' ? 'Claude' : 'Codex'}: ${label.slice(0, 50)}`, cwd, cmd, o.hidden)
}

/** A visible window in the home folder for the one-time steps only a person can do: sign in, accept the warning. */
export async function openSetupConsole(fix: SetupFix): Promise<void> {
  const codex = fix === 'login-codex'
  const exe = codex ? await findCodex() : await findClaude()
  if (!exe) throw new Error(`${codex ? 'Codex' : 'Claude Code'} was not found on this computer.`)
  const args = codex ? ' login' : fix === 'accept-full' ? ' --dangerously-skip-permissions' : ''
  startConsole(codex ? 'Codex: sign in' : fix === 'accept-full' ? 'Claude: accept Full access' : 'Claude: sign in', HOME, `& ${psQuote(exe)}${args}`, false)
}

export interface WindowState { own: boolean; hidden: boolean; host: string; shell: number | null; top: number | null }

/** Where a running session's window is. `own` false = it runs inside VS Code or another program. */
export function windowOf(pid: number, procs: Map<number, Proc> = processes()): WindowState & { wins: number[] } {
  const t = sessionTree(pid, procs)
  const wins = t.top ? consoleWindows(t.pids) : []
  return { own: !!t.top && wins.length > 0, hidden: wins.length > 0 && !wins.some(windowVisible), host: t.host, shell: t.shell, top: t.top, wins }
}

export function setWindow(pid: number, show: boolean): boolean {
  const w = windowOf(pid)
  for (const h of w.wins) showWindow(h, show)
  return w.wins.length > 0
}

/** Closes the session and its console window; inside VS Code only the session's own process. History is kept. */
export function stop(pid: number): Promise<void> {
  const t = sessionTree(pid, processes())
  return new Promise((resolve) => execFile('taskkill', ['/PID', String(t.top ?? pid), '/T', '/F'], { windowsHide: true }, () => resolve()))
}

/** The session process (claude.exe / codex.exe / node.exe) below a console this app started, once it exists */
export function sessionBelow(conhostPid: number, tool: 'claude' | 'codex'): number | null {
  const procs = processes()
  const want = tool === 'claude' ? ['claude.exe', 'node.exe'] : ['codex.exe', 'node.exe']
  for (const pid of descendants(conhostPid, procs)) if (want.includes(procs.get(pid)!.exe)) return pid
  return null
}

/** Types into a session's console. mode line = text + Enter, paste = text with line breaks + Enter, esc = Escape. */
export function type(shellPid: number, mode: 'line' | 'paste' | 'lines' | 'esc' | 'stop' | 'keys', text = ''): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, 'typer.js'), String(shellPid), mode],
      { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] })
    child.on('error', reject)
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(code === 2 ? "Could not reach the session's window." : 'Could not type into the session.'))))
    child.stdin.end(text, 'utf8')
  })
}

/** What is on a session's console screen right now (works for a hidden window too). */
export function readScreen(shellPid: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, 'typer.js'), String(shellPid), 'read'],
      { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    let out = ''
    child.stdout.on('data', (d) => { out += d.toString('utf8') })
    child.on('error', reject)
    child.on('exit', (code) => (code === 0 ? resolve(out) : reject(new Error("Could not read the session's window."))))
  })
}
