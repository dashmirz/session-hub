// The Claude Code and Codex sessions on this computer.
//   Claude  ~/.claude/projects/<project>/<session id>.jsonl   history, one JSON object per line
//           ~/.claude/sessions/<pid>.json                     sessions open right now
//   Codex   ~/.codex/sessions/YYYY/MM/DD/rollout-*-<id>.jsonl history; a resumed session can have several files
//           ~/.codex/session_index.jsonl                      names
// History files can be huge (1 GB): only pieces are ever read. Reading never changes a file; the only writes are
// rename() of a stopped session (one appended line, the same one the tools write themselves).
import { promises as fs, createReadStream } from 'node:fs'
import readline from 'node:readline'
import os from 'node:os'
import path from 'node:path'
import type { HistoryChunk, Item, SearchHit, Tool } from '../shared/types'
import { normalize, normalizeCodex } from './normalize'

export const HOME = os.homedir()
const PROJECTS = path.join(HOME, '.claude', 'projects')
const RUNNING = path.join(HOME, '.claude', 'sessions')
const CODEX = path.join(HOME, '.codex', 'sessions')
const CODEX_INDEX = path.join(HOME, '.codex', 'session_index.jsonl')

const HEAD = 400_000
const TAIL = 3_000_000
const CHUNK = 1_500_000         // history is loaded in pieces of about this size
const MAX_LINE = 64_000_000     // a single line larger than this is skipped

export interface Rec {
  key: string; tool: Tool; id: string; title: string; cwd: string; mtime: number; size: number
  file: string            // the history file (Codex: the newest one)
  files: string[]         // all history files of the session
  born: number            // when the newest file was created
}

async function readPart(file: string, start: number, length: number): Promise<Buffer> {
  const h = await fs.open(file, 'r')
  try {
    const buf = Buffer.alloc(length)
    const { bytesRead } = await h.read(buf, 0, length, start)
    return bytesRead === length ? buf : buf.subarray(0, bytesRead)
  } finally {
    await h.close()
  }
}

function firstText(msg: any): string {
  const c = msg?.content
  if (typeof c === 'string') return c
  if (Array.isArray(c)) for (const b of c) if (b?.type === 'text' || b?.type === 'input_text') return b.text || ''
  return ''
}

const short = (s: string) => s.slice(0, 90).replace(/\s+/g, ' ')

interface Meta { id: string; title: string; cwd: string; mtime: number; size: number }
const cache = new Map<string, Meta>()       // file -> what was read at that mtime and size
let known = new Map<string, Rec>()          // key -> record of the last listing

async function claudeMeta(file: string, mtime: number, size: number): Promise<Meta | null> {
  const hit = cache.get(file)
  if (hit && hit.mtime === mtime && hit.size === size) return hit
  let cwd = ''
  let first = ''
  let title = ''
  for (const line of (await readPart(file, 0, Math.min(size, HEAD))).toString('utf8').split('\n')) {
    let j: any
    try { j = JSON.parse(line) } catch { continue }
    cwd ||= j.cwd || ''
    if (!first && j.type === 'user' && !j.isMeta) {
      const t = firstText(j.message).trim()
      if (t && !t.startsWith('<')) first = t
    }
    if (cwd && first) break
  }
  const tailStart = Math.max(0, size - TAIL)
  const tail = (await readPart(file, tailStart, size - tailStart)).toString('utf8').split('\n')
  if (tailStart > 0) tail.shift()
  let ai = ''
  for (let i = tail.length - 1; i >= 0; i--) {
    const line = tail[i]
    if (line.includes('"custom-title"') || line.includes('"ai-title"') || line.includes('"summary"')) {
      try {
        const j = JSON.parse(line)
        if (j.type === 'custom-title' && j.customTitle) { title = j.customTitle; break }      // the name the owner gave wins
        if (!ai && (j.type === 'ai-title' || j.type === 'summary')) ai = j.aiTitle || j.summary || ''
      } catch { /* a cut or broken line */ }
    }
    if (!cwd && line.includes('"cwd"')) {
      try { cwd = JSON.parse(line).cwd || '' } catch { /* same */ }
    }
  }
  title ||= ai || short(first)
  if (!cwd && !title) return null           // empty or broken file
  const meta = { id: path.basename(file, '.jsonl'), title: title || '(no messages yet)', cwd, mtime, size }
  cache.set(file, meta)
  return meta
}

async function codexMeta(file: string, mtime: number, size: number): Promise<Meta | null> {
  const hit = cache.get(file)
  if (hit && hit.mtime === mtime && hit.size === size) return hit
  let id = ''
  let cwd = ''
  let first = ''
  for (const line of (await readPart(file, 0, Math.min(size, 2_000_000))).toString('utf8').split('\n')) {
    let j: any
    try { j = JSON.parse(line) } catch { continue }
    const p = j.payload || {}
    if (j.type === 'session_meta') { id = p.id || p.session_id || ''; cwd = p.cwd || '' }
    else if (!first && j.type === 'event_msg' && p.type === 'user_message') first = String(p.message || '').trim()
    else if (!first && j.type === 'response_item' && p.type === 'message' && p.role === 'user') {
      const t = firstText(p).trim()
      if (t && !t.startsWith('<')) first = t
    }
    if (id && first) break
  }
  if (!id) return null
  const meta = { id, title: short(first), cwd, mtime, size }
  cache.set(file, meta)
  return meta
}

async function walk(dir: string, depth: number): Promise<string[]> {
  let names: string[] = []
  try { names = await fs.readdir(dir) } catch { return [] }
  if (depth === 0) return names.filter((n) => n.startsWith('rollout-') && n.endsWith('.jsonl')).map((n) => path.join(dir, n))
  return (await Promise.all(names.map((n) => walk(path.join(dir, n), depth - 1)))).flat()
}

/** Every session on this computer, newest first. */
export async function listAll(): Promise<Rec[]> {
  const recs = new Map<string, Rec>()
  let projects: string[] = []
  try { projects = await fs.readdir(PROJECTS) } catch { /* Claude Code never ran here */ }
  await Promise.all(projects.map(async (p) => {
    const dir = path.join(PROJECTS, p)
    let files: string[] = []
    try { files = await fs.readdir(dir) } catch { return }
    await Promise.all(files.filter((f) => f.endsWith('.jsonl')).map(async (f) => {
      const file = path.join(dir, f)
      try {
        const st = await fs.stat(file)
        const m = await claudeMeta(file, st.mtimeMs, st.size)
        if (m) recs.set('claude:' + m.id, { key: 'claude:' + m.id, tool: 'claude', ...m, file, files: [file], born: st.birthtimeMs })
      } catch { /* deleted meanwhile */ }
    }))
  }))

  const names = new Map<string, string>()
  try {
    for (const line of (await fs.readFile(CODEX_INDEX, 'utf8')).split('\n')) {
      try { const j = JSON.parse(line); if (j.id) names.set(j.id, j.thread_name || '') } catch { /* blank line */ }
    }
  } catch { /* no Codex */ }
  const parts: (Meta & { file: string; born: number })[] = []
  await Promise.all((await walk(CODEX, 3)).map(async (file) => {
    try {
      const st = await fs.stat(file)
      const m = await codexMeta(file, st.mtimeMs, st.size)
      if (m) parts.push({ ...m, file, born: st.birthtimeMs })
    } catch { /* deleted meanwhile */ }
  }))
  for (const m of parts.sort((a, b) => a.mtime - b.mtime)) {       // oldest first: the newest file ends up as `file`
    const key = 'codex:' + m.id
    const r = recs.get(key)
    if (r) Object.assign(r, { mtime: m.mtime, size: r.size + m.size, title: names.get(m.id) || m.title || r.title, cwd: m.cwd || r.cwd, file: m.file, files: [...r.files, m.file], born: m.born })
    else recs.set(key, { key, tool: 'codex', id: m.id, title: names.get(m.id) || m.title || '(no messages yet)', cwd: m.cwd, mtime: m.mtime, size: m.size, file: m.file, files: [m.file], born: m.born })
  }
  known = recs
  return [...recs.values()].sort((a, b) => b.mtime - a.mtime)
}

export const recOf = (key: string): Rec | undefined => known.get(key)

function pidAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true } catch (e: any) { return e?.code === 'EPERM' }
}

export interface ClaudeRun { pid: number; status: string; rc: boolean; name: string; cwd: string; started: number }

/** Claude session id -> the Claude Code process that has it open now */
export async function runningClaude(): Promise<Map<string, ClaudeRun>> {
  const out = new Map<string, ClaudeRun>()
  let names: string[] = []
  try { names = await fs.readdir(RUNNING) } catch { return out }
  for (const n of names) {
    if (!n.endsWith('.json')) continue
    try {
      const j = JSON.parse(await fs.readFile(path.join(RUNNING, n), 'utf8'))
      if (j.sessionId && typeof j.pid === 'number' && pidAlive(j.pid)) {
        out.set(j.sessionId, { pid: j.pid, status: j.status || '', rc: !!j.bridgeSessionId, name: j.name || '', cwd: j.cwd || '', started: j.startedAt || Date.now() })
      }
    } catch { /* a file being written */ }
  }
  return out
}

/** Is a Codex session in the middle of a turn? From the end of its history: the last task_started / task_complete. */
export async function codexBusy(file: string): Promise<boolean> {
  try {
    const size = (await fs.stat(file)).size
    const from = Math.max(0, size - 400_000)
    const text = (await readPart(file, from, size - from)).toString('utf8')
    const started = text.lastIndexOf('"task_started"')
    return started !== -1 && started > Math.max(text.lastIndexOf('"task_complete"'), text.lastIndexOf('"turn_aborted"'))
  } catch { return false }
}

/** Items of the complete lines in buf; `base` = byte position of buf in the file */
function parseLines(buf: Buffer, base: number, tool: Tool): Item[] {
  const items: Item[] = []
  let pos = 0
  while (pos < buf.length) {
    let nl = buf.indexOf(0x0a, pos)
    if (nl === -1) nl = buf.length
    if (nl > pos) {
      const line = buf.toString('utf8', pos, nl)
      // cheap filter first: most lines are bookkeeping the chat never shows
      try {
        if (tool === 'claude') {
          if (line.includes('"type":"user"') || line.includes('"type":"assistant"') || line.includes('"compact_boundary"')) items.push(...normalize(JSON.parse(line), 'h' + (base + pos)))
        } else if (line.includes('"response_item"') || line.includes('"compacted"')) items.push(...normalizeCodex(JSON.parse(line), 'h' + (base + pos)))
      } catch { /* a cut line */ }
    }
    pos = nl + 1
  }
  return items
}

/**
 * A piece of a session's history.
 *   no range      the newest piece
 *   before: n     the piece that ends at byte n   ("load earlier")
 *   after: n      everything written since byte n (following a running session)
 */
export async function readHistory(key: string, range: { before?: number; after?: number } = {}): Promise<HistoryChunk> {
  const rec = known.get(key) ?? (await listAll(), known.get(key))
  if (!rec) return { items: [], start: 0, end: 0 }
  const { file, tool } = rec
  let size = 0
  try { size = (await fs.stat(file)).size } catch { known.delete(key); return { items: [], start: 0, end: 0 } }   // deleted meanwhile

  if (range.after !== undefined) {
    const from = Math.min(range.after, size)
    if (size - from > MAX_LINE) return readHistory(key)            // far behind: start over from the newest piece
    const buf = await readPart(file, from, size - from)
    const last = buf.lastIndexOf(0x0a)
    if (last === -1) return { items: [], start: from, end: from }  // a line still being written
    return { items: parseLines(buf.subarray(0, last + 1), from, tool), start: from, end: from + last + 1 }
  }

  const end = Math.min(range.before ?? size, size)
  let want = CHUNK
  for (;;) {
    const from = Math.max(0, end - want)
    const buf = await readPart(file, from, end - from)
    let head = 0
    if (from > 0) {                                                // drop the line cut at the front
      const nl = buf.indexOf(0x0a)
      if (nl === -1) {
        if (want >= MAX_LINE) return { items: [], start: from, end }
        want *= 4
        continue
      }
      head = nl + 1
    }
    let tail = buf.length
    if (range.before === undefined) {                              // the newest piece may end in a line being written
      const last = buf.lastIndexOf(0x0a)
      tail = last === -1 ? head : last + 1
    }
    const items = parseLines(buf.subarray(head, tail), from + head, tool)
    if (!items.length && from > 0 && want < MAX_LINE) { want *= 4; continue }   // only bookkeeping lines: read further back
    return { items, start: from + head, end: from + tail }
  }
}

/** Names a session that is not running: appends the line the tool itself writes for a rename. */
export async function renameStopped(rec: Rec, name: string): Promise<void> {
  if (rec.tool === 'claude') {
    const size = (await fs.stat(rec.file)).size
    const endsClean = size === 0 || (await readPart(rec.file, size - 1, 1))[0] === 0x0a
    await fs.appendFile(rec.file, (endsClean ? '' : '\n') + JSON.stringify({ type: 'custom-title', customTitle: name, sessionId: rec.id }) + '\n')
  } else {
    await fs.appendFile(CODEX_INDEX, JSON.stringify({ id: rec.id, thread_name: name, updated_at: new Date().toISOString() }) + '\n')
  }
  cache.delete(rec.file)
}

/** What a delete moves to the Recycle Bin: the history file(s) and, for Claude, the session's side folder. */
export async function filesOf(rec: Rec): Promise<string[]> {
  const out = [...rec.files]
  if (rec.tool === 'claude') {
    const side = rec.file.slice(0, -'.jsonl'.length)
    try { if ((await fs.stat(side)).isDirectory()) out.push(side) } catch { /* none */ }
  }
  return out
}

let searchRun = 0
/** Every message of one session that contains `query` (letter case ignored), newest first. Reads the whole file once. */
export async function searchHistory(key: string, query: string): Promise<SearchHit[]> {
  const rec = known.get(key) ?? (await listAll(), known.get(key))
  const q = query.trim().toLowerCase()
  const mine = ++searchRun                       // a newer search ends this one
  if (!rec || q.length < 2) return []
  const needles = [q, JSON.stringify(q).slice(1, -1)]      // as typed, and as it stands inside a JSON string
  const hits: SearchHit[] = []
  const rl = readline.createInterface({ input: createReadStream(rec.file, { encoding: 'utf8' }), crlfDelay: Infinity })
  const flat = (t: string) => t.replace(/\s+/g, ' ')
  let n = 0
  try {
    for await (const line of rl) {
      if (mine !== searchRun) return []
      n++
      const low = line.toLowerCase()
      if (!needles.some((x) => low.includes(x))) continue
      for (const it of parseLines(Buffer.from(line), n, rec.tool)) {
        if (it.kind !== 'user' && it.kind !== 'assistant') continue
        const at = it.text.toLowerCase().indexOf(q)
        if (at === -1) continue
        hits.push({ id: `${n}-${it.id}`, kind: it.kind, ts: it.ts, text: it.text,
          before: flat(it.text.slice(Math.max(0, at - 70), at)), match: it.text.slice(at, at + q.length), after: flat(it.text.slice(at + q.length, at + q.length + 160)) })
        if (hits.length > 300) hits.shift()
      }
    }
  } finally { rl.close() }
  return hits.reverse()
}
