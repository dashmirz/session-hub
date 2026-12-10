// Types into another process's console, hidden or not. Runs as its own short-lived process (Electron as Node):
// a process attached to a console dies with it, so the app itself must never attach.
//   typer.js <pid> <line|paste|esc|stop>      the text comes on stdin (UTF-8)
//   typer.js <pid> read                         prints what is on the console's screen right now (UTF-8, one line per row)
//   typer.js <pid> keys                         stdin = key names separated by spaces: enter esc up down tab, or single characters
//   lines = like paste, for programs without bracketed paste (Codex): Ctrl+J between the lines
//   stop = Escape, then Ctrl+C: Claude puts an interrupted message back into its input box, and Ctrl+C empties it
// exit codes: 0 ok, 2 could not attach, 3 could not write
import koffi from 'koffi'

const k32 = koffi.load('kernel32.dll')
const FreeConsole = k32.func('bool __stdcall FreeConsole()')
const AttachConsole = k32.func('bool __stdcall AttachConsole(uint32 pid)')
const CreateFileW = k32.func('intptr_t __stdcall CreateFileW(str16 name, uint32 access, uint32 share, void *sec, uint32 disp, uint32 flags, intptr_t tmpl)')
const KEY_EVENT_RECORD = koffi.struct('KEY_EVENT_RECORD', {
  bKeyDown: 'int32', wRepeatCount: 'uint16', wVirtualKeyCode: 'uint16', wVirtualScanCode: 'uint16', UnicodeChar: 'uint16', dwControlKeyState: 'uint32',
})
export const INPUT_RECORD = koffi.struct('INPUT_RECORD', { EventType: 'uint16', pad: 'uint16', Key: KEY_EVENT_RECORD })
const WriteConsoleInputW = k32.func('bool __stdcall WriteConsoleInputW(intptr_t h, INPUT_RECORD *recs, uint32 n, _Out_ uint32 *written)')

const COORD = koffi.struct('COORD', { X: 'int16', Y: 'int16' })
const SMALL_RECT = koffi.struct('SMALL_RECT', { Left: 'int16', Top: 'int16', Right: 'int16', Bottom: 'int16' })
koffi.struct('CONSOLE_SCREEN_BUFFER_INFO', { dwSize: COORD, dwCursorPosition: COORD, wAttributes: 'uint16', srWindow: SMALL_RECT, dwMaximumWindowSize: COORD })
const GetConsoleScreenBufferInfo = k32.func('bool __stdcall GetConsoleScreenBufferInfo(intptr_t h, _Out_ CONSOLE_SCREEN_BUFFER_INFO *info)')
const ReadConsoleOutputCharacterW = k32.func('bool __stdcall ReadConsoleOutputCharacterW(intptr_t h, _Out_ uint16 *buf, uint32 n, COORD at, _Out_ uint32 *read)')

/** The visible part of the console, row by row */
function screen(): string {
  const h = CreateFileW('CONOUT$', 0xc0000000, 3, null, 3, 0, 0)
  const info: any = {}
  if (!GetConsoleScreenBufferInfo(h, info)) process.exit(3)
  const width = info.dwSize.X
  const rows: string[] = []
  for (let y = info.srWindow.Top; y <= info.srWindow.Bottom; y++) {
    const buf = new Uint16Array(width)
    const n = [0]
    if (!ReadConsoleOutputCharacterW(h, buf, width, { X: 0, Y: y }, n)) process.exit(3)
    rows.push(String.fromCharCode(...buf.subarray(0, n[0])).replace(/\s+$/, ''))
  }
  return rows.join('\n')
}

const NAMED: Record<string, [number, number]> = { enter: [0x0d, 13], esc: [0x1b, 27], up: [0x26, 0], down: [0x28, 0], tab: [0x09, 9] }
function keyRecords(names: string[]) {
  const out: unknown[] = []
  for (const name of names) {
    const [vk, ch] = NAMED[name] ?? [0, name.charCodeAt(0)]
    for (const down of [1, 0]) out.push({ EventType: 1, pad: 0, Key: { bKeyDown: down, wRepeatCount: 1, wVirtualKeyCode: vk, wVirtualScanCode: 0, UnicodeChar: ch, dwControlKeyState: 0 } })
  }
  return out
}

function records(s: string, ctrl = 0) {
  const out: unknown[] = []
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i)
    const vk = code === 13 ? 0x0d : code === 27 ? 0x1b : code === 3 ? 0x43 : code === 10 ? 0x4a : 0
    for (const down of [1, 0]) out.push({ EventType: 1, pad: 0, Key: { bKeyDown: down, wRepeatCount: 1, wVirtualKeyCode: vk, wVirtualScanCode: 0, UnicodeChar: code, dwControlKeyState: ctrl } })
  }
  return out
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function main() {
  const pid = Number(process.argv[2])
  const mode = process.argv[3]
  let text = ''
  if (mode !== 'esc' && mode !== 'stop' && mode !== 'read') for await (const chunk of process.stdin) text += chunk.toString('utf8')
  FreeConsole()
  if (!AttachConsole(pid)) process.exit(2)
  if (mode === 'read') { const text = screen(); FreeConsole(); process.stdout.write(text, () => process.exit(0)); return }
  const h = CreateFileW('CONIN$', 0xc0000000, 3, null, 3, 0, 0)
  if (mode === 'keys') {
    const recs = keyRecords(text.trim().split(/\s+/).filter(Boolean))
    const n = [0]
    if (!WriteConsoleInputW(h, recs, recs.length, n)) process.exit(3)
    FreeConsole(); process.exit(0)
  }
  const write = (s: string, ctrl = 0) => {
    const recs = records(s, ctrl)
    for (let i = 0; i < recs.length; i += 2000) {      // in pieces: the console's input buffer is not endless
      const part = recs.slice(i, i + 2000)
      const n = [0]
      if (!WriteConsoleInputW(h, part, part.length, n) || n[0] !== part.length) process.exit(3)
    }
  }
  if (mode === 'esc') write('\x1b')
  else if (mode === 'stop') { write('\x1b'); await sleep(900); write('\x03', 0x0008) }
  else if (mode === 'line') { write(text); await sleep(300); write('\r') }
  else if (mode === 'lines') {
    const rows = text.replace(/\r\n/g, '\n').split('\n')
    for (let i = 0; i < rows.length; i++) { if (i) write('\n', 0x0008); write(rows[i]) }
    await sleep(1200); write('\r')       // a path to a picture becomes an attachment first: give that a moment
  }
  else { write('\x1b[200~' + text.replace(/\r\n/g, '\n').replace(/\n/g, '\r') + '\x1b[201~'); await sleep(500); write('\r') }   // bracketed paste keeps line breaks
  FreeConsole()
  process.exit(0)
}
void main()
