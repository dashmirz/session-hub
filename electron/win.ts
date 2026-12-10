// The Windows calls the app needs, through koffi (no compiler needed): process tree, console windows, show / hide.
import koffi from 'koffi'

const k32 = koffi.load('kernel32.dll')
const u32 = koffi.load('user32.dll')

const PROCESSENTRY32W = koffi.struct('PROCESSENTRY32W', {
  dwSize: 'uint32', cntUsage: 'uint32', th32ProcessID: 'uint32', th32DefaultHeapID: 'uintptr_t', th32ModuleID: 'uint32',
  cntThreads: 'uint32', th32ParentProcessID: 'uint32', pcPriClassBase: 'int32', dwFlags: 'uint32',
  szExeFile: koffi.array('char16_t', 260, 'String'),
})
const CreateToolhelp32Snapshot = k32.func('intptr_t __stdcall CreateToolhelp32Snapshot(uint32 flags, uint32 pid)')
const Process32FirstW = k32.func('bool __stdcall Process32FirstW(intptr_t snap, _Inout_ PROCESSENTRY32W *e)')
const Process32NextW = k32.func('bool __stdcall Process32NextW(intptr_t snap, _Inout_ PROCESSENTRY32W *e)')
const CloseHandle = k32.func('bool __stdcall CloseHandle(intptr_t h)')

koffi.proto('bool __stdcall EnumWindowsProc(intptr_t hwnd, intptr_t lParam)')
const EnumWindows = u32.func('bool __stdcall EnumWindows(EnumWindowsProc *cb, intptr_t lParam)')
const GetWindowThreadProcessId = u32.func('uint32 __stdcall GetWindowThreadProcessId(intptr_t hwnd, _Out_ uint32 *pid)')
const GetClassNameW = u32.func('int __stdcall GetClassNameW(intptr_t hwnd, void *buf, int max)')
const IsWindowVisible = u32.func('bool __stdcall IsWindowVisible(intptr_t hwnd)')
const ShowWindow = u32.func('bool __stdcall ShowWindow(intptr_t hwnd, int cmd)')
const SetForegroundWindow = u32.func('bool __stdcall SetForegroundWindow(intptr_t hwnd)')

export interface Proc { parent: number; exe: string }

/** pid -> parent pid and exe name (lower case) of every process */
export function processes(): Map<number, Proc> {
  const out = new Map<number, Proc>()
  const snap = CreateToolhelp32Snapshot(2, 0)
  const e: any = { dwSize: koffi.sizeof(PROCESSENTRY32W) }
  let ok = Process32FirstW(snap, e)
  while (ok) {
    out.set(e.th32ProcessID, { parent: e.th32ParentProcessID, exe: String(e.szExeFile).toLowerCase() })
    ok = Process32NextW(snap, e)
  }
  CloseHandle(snap)
  return out
}

/** The console windows that belong to any of these processes (hidden ones too) */
export function consoleWindows(pids: Set<number>): number[] {
  const found: number[] = []
  const cls = Buffer.alloc(128)
  EnumWindows((hwnd: number) => {
    const pid = [0]
    GetWindowThreadProcessId(hwnd, pid)
    if (pids.has(pid[0])) {
      const n = GetClassNameW(hwnd, cls, 64)
      if (cls.toString('utf16le', 0, n * 2) === 'ConsoleWindowClass') found.push(hwnd)
    }
    return true
  }, 0)
  return found
}

export const windowVisible = (hwnd: number): boolean => IsWindowVisible(hwnd)

export function showWindow(hwnd: number, show: boolean): void {
  ShowWindow(hwnd, show ? 5 : 0)          // SW_SHOW / SW_HIDE
  if (show) SetForegroundWindow(hwnd)
}

const CHAIN = new Set(['powershell.exe', 'pwsh.exe', 'cmd.exe', 'conhost.exe', 'node.exe', 'claude.exe', 'codex.exe'])
const SHELLS = new Set(['powershell.exe', 'pwsh.exe', 'cmd.exe', 'conhost.exe'])

/**
 * A session's process plus the console chain above it (native: claude.exe <- powershell <- conhost; npm: node <- cmd
 * <- powershell <- conhost). `top` = the topmost shell, null when it runs inside VS Code or another program.
 * `shell` = the powershell that owns the console (the process to attach to for typing).
 */
export function sessionTree(pid: number, procs: Map<number, Proc>): { pids: Set<number>; top: number | null; shell: number | null; host: string } {
  const pids = new Set([pid])
  let top: number | null = null
  let shell: number | null = null
  let cur = pid
  let host = ''
  for (let i = 0; i < 6; i++) {
    const parent = procs.get(cur)?.parent
    const exe = parent ? procs.get(parent)?.exe ?? '' : ''
    if (!parent || !CHAIN.has(exe)) { host = exe; break }
    pids.add(parent)
    if (SHELLS.has(exe)) { top = parent; if (exe !== 'conhost.exe' && shell === null) shell = parent }
    cur = parent
  }
  return { pids, top, shell, host: host.replace(/\.exe$/, '') }
}

/** Every process below `root` (children, their children, ...) */
export function descendants(root: number, procs: Map<number, Proc>): Set<number> {
  const out = new Set<number>()
  let grew = true
  while (grew) {
    grew = false
    for (const [pid, p] of procs) if (!out.has(pid) && (p.parent === root || out.has(p.parent))) { out.add(pid); grew = true }
  }
  return out
}

const STARTUPINFOW = koffi.struct('STARTUPINFOW', {
  cb: 'uint32_t', lpReserved: 'void *', lpDesktop: 'void *', lpTitle: 'void *',
  dwX: 'uint32_t', dwY: 'uint32_t', dwXSize: 'uint32_t', dwYSize: 'uint32_t',
  dwXCountChars: 'uint32_t', dwYCountChars: 'uint32_t', dwFillAttribute: 'uint32_t', dwFlags: 'uint32_t',
  wShowWindow: 'uint16_t', cbReserved2: 'uint16_t', lpReserved2: 'void *',
  hStdInput: 'void *', hStdOutput: 'void *', hStdError: 'void *',
})
koffi.struct('PROCESS_INFORMATION', { hProcess: 'void *', hThread: 'void *', dwProcessId: 'uint32_t', dwThreadId: 'uint32_t' })
const CreateProcessW = k32.func('bool __stdcall CreateProcessW(void *app, void *cmd, void *pa, void *ta, bool inherit, uint32_t flags, void *env, str16 cwd, STARTUPINFOW *si, _Out_ PROCESS_INFORMATION *pi)')
const CloseHandleP = k32.func('bool __stdcall CloseHandle(void *h)')

/** One argument the way Windows programs read their command line. */
const winArg = (a: string) => (a && !/[\s"]/.test(a) ? a : '"' + a.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1') + '"')

/** Starts a program in a console window of its own (CREATE_NEW_CONSOLE), shown or hidden; returns its pid.
 *  Node's spawn() cannot ask for a new console, and without one conhost.exe closes at once on Windows 11. */
export function createConsole(args: string[], cwd: string, hidden: boolean): number {
  const cmd = Buffer.from(args.map(winArg).join(' ') + '\0', 'utf16le')
  const si: any = { cb: koffi.sizeof(STARTUPINFOW), dwFlags: 1 /* STARTF_USESHOWWINDOW */, wShowWindow: hidden ? 0 : 1 }
  const pi: any = {}
  if (!CreateProcessW(null, cmd, null, null, false, 0x10 /* CREATE_NEW_CONSOLE */ | 0x400 /* CREATE_UNICODE_ENVIRONMENT */, null, cwd, si, pi)) return 0
  CloseHandleP(pi.hThread); CloseHandleP(pi.hProcess)
  return pi.dwProcessId
}
