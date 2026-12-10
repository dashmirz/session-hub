import { create } from 'zustand'
import type { EnvInfo, Item, LaunchOptions, NewSession, SessionInfo, Tool, SetupCheck, Question } from '../shared/types'

export interface Chat {
  items: Item[]
  start: number             // bytes of the history file shown: [start, end)
  end: number
  loaded: boolean
  loading: boolean
  pending: { id: string; text: string; at: number }[]   // typed here, not in the history file yet
  sending: boolean          // a message is on its way (the session may be starting)
  question?: Question | null   // what the session asks in its window right now
  answering?: boolean
  error?: string
  draft?: NewSession        // a new chat that has no session yet
  orphans: Record<string, { text: string; isError: boolean }>   // results whose tool call is in an earlier piece
}

export type Ask = { type: 'rename' | 'delete' | 'stop'; keys: string[] } | null

interface State {
  env: EnvInfo | null
  setup: SetupCheck[]
  setupOpen: boolean
  checkSetup(): Promise<void>
  unread: Record<string, 'done' | 'waiting'>   // sessions that finished or ask something and were not looked at yet
  notify: boolean
  setNotify(on: boolean): void
  setReopen(key: string, on: boolean): Promise<void>
  watchQuestion(): Promise<void>
  answer(index: number): Promise<void>
  setSetupOpen(open: boolean): void
  sessions: SessionInfo[]
  selected: string | null
  search: string
  filter: 'all' | Tool
  options: LaunchOptions
  chats: Record<string, Chat>
  checked: string[]
  newOpen: boolean
  ask: Ask
  notice: string            // one line at the bottom of the list
  init(): Promise<void>
  refresh(): Promise<void>
  select(key: string | null): Promise<void>
  loadEarlier(): Promise<void>
  follow(): Promise<void>
  send(text: string): Promise<void>
  stopTurn(): void
  open(keys: string[]): Promise<void>
  showWindow(key: string, show: boolean): Promise<void>
  stopSessions(keys: string[]): Promise<void>
  rename(key: string, name: string): Promise<void>
  remove(keys: string[]): Promise<void>
  toggleCheck(key: string): void
  clearChecks(): void
  setSearch(s: string): void
  setFilter(f: 'all' | Tool): void
  setOption(k: keyof LaunchOptions, on: boolean): void
  setNewOpen(on: boolean): void
  setAsk(a: Ask): void
  startDraft(d: NewSession): void
}

const blank = (): Chat => ({ items: [], start: 0, end: 0, loaded: false, loading: false, pending: [], sending: false, orphans: {} })
let seq = 0
const squash = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 160)
const clean = (e: any) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/** Add items to a chat: results go into their tool call, the rest is appended (or put in front). */
function merge(chat: Chat, incoming: Item[], where: 'end' | 'start'): Chat {
  const orphans = { ...chat.orphans }
  const have = new Set(chat.items.map((i) => i.kind + i.id))
  const fresh: Item[] = []
  let items = chat.items
  let pending = chat.pending
  for (const it of incoming) {
    if (it.kind === 'result') {
      const inFresh = fresh.findIndex((x) => x.kind === 'tool' && x.id === it.toolId)
      if (inFresh !== -1) { fresh[inFresh] = { ...(fresh[inFresh] as Extract<Item, { kind: 'tool' }>), result: it.text, isError: it.isError }; continue }
      let found = -1
      for (let i = items.length - 1; i >= 0; i--) if (items[i].kind === 'tool' && items[i].id === it.toolId) { found = i; break }
      if (found !== -1) {
        items = items.slice()
        items[found] = { ...(items[found] as Extract<Item, { kind: 'tool' }>), result: it.text, isError: it.isError }
      } else orphans[it.toolId] = { text: it.text, isError: it.isError }
      continue
    }
    if (have.has(it.kind + it.id)) continue
    have.add(it.kind + it.id)
    // a message typed here has arrived in the history: the "sending" copy goes
    if (it.kind === 'user' && where === 'end' && pending.length) {
      const i = pending.findIndex((p) => squash(p.text) === squash(it.text))
      if (i !== -1) pending = pending.filter((_, n) => n !== i)
      // the tool may store the text a little differently (pasted lines): an older copy has arrived by now too
      else pending = pending.filter((p) => Date.now() - p.at < 8000)
    }
    if (it.kind === 'tool' && orphans[it.id]) {
      fresh.push({ ...it, result: orphans[it.id].text, isError: orphans[it.id].isError })
      delete orphans[it.id]
    } else fresh.push(it)
  }
  return { ...chat, orphans, pending, items: where === 'end' ? [...items, ...fresh] : [...fresh, ...items] }
}

const saved = (k: string, dflt: boolean) => { const v = localStorage.getItem('opt.' + k); return v === null ? dflt : v === '1' }

export const useHub = create<State>((set, get) => {
  const patch = (key: string, fn: (c: Chat) => Chat) =>
    set((s) => ({ chats: { ...s.chats, [key]: fn(s.chats[key] ?? blank()) } }))

  const load = async (key: string) => {
    patch(key, (c) => ({ ...c, loading: true }))
    try {
      const h = await window.hub.history(key)
      patch(key, (c) => merge({ ...c, items: [], orphans: {}, start: h.start, end: h.end, loaded: true, loading: false }, h.items, 'end'))
    } catch {
      patch(key, (c) => ({ ...c, loading: false, loaded: true }))
    }
  }
  const say = (notice: string) => { set({ notice }); if (notice) setTimeout(() => { if (get().notice === notice) set({ notice: '' }) }, 6000) }

  return {
    env: null,
    setup: [],
    setupOpen: false,
    async checkSetup() {
      try { set({ setup: await window.hub.setup() }) } catch { /* keep the last result */ }
    },
    // a question can only be open while the session waits for the owner, or while it is still starting
    async watchQuestion() {
      const { selected: key, chats, sessions } = get()
      const c = key ? chats[key] : undefined
      if (!key || !c) return
      const waiting = sessions.find((s) => s.key === key)?.run?.status === 'waiting'
      if (!waiting && !c.sending) { if (c.question) patch(key, (x) => ({ ...x, question: null })); return }
      if (c.answering) return
      try {
        const q = await window.hub.question(key)
        patch(key, (x) => (JSON.stringify(x.question ?? null) === JSON.stringify(q) ? x : { ...x, question: q }))
      } catch { /* next round */ }
    },
    async answer(index) {
      const key = get().selected
      if (!key) return
      patch(key, (x) => ({ ...x, answering: true, error: undefined }))
      try {
        await window.hub.answer(key, index)
        patch(key, (x) => ({ ...x, question: null }))
        await new Promise((r) => setTimeout(r, 900))       // the screen needs a moment to move on
      } catch (e) {
        patch(key, (x) => ({ ...x, error: clean(e) }))
      }
      patch(key, (x) => ({ ...x, answering: false }))
      void get().refresh()
    },
    async setReopen(key, on) {
      await window.hub.setReopen(key, on).catch(() => {})
      set((s) => ({ sessions: s.sessions.map((x) => (x.key === key ? { ...x, reopen: on } : x)) }))
      say(on ? 'Ticked: the app opens this session again when it starts and finds it not running.' : 'No longer reopened by the app.')
    },
    unread: {},
    notify: saved('notify', true),
    setNotify(on) { localStorage.setItem('opt.notify', on ? '1' : '0'); set({ notify: on }) },
    setSetupOpen: (setupOpen) => { set({ setupOpen }); if (setupOpen) void get().checkSetup() },
    sessions: [],
    selected: null,
    search: '',
    filter: 'all',
    // Full access is off until the person turns it on (it lets sessions run commands without asking); remembered after that
    options: { fullAccess: saved('fullAccess', false), remoteControl: saved('remoteControl', true), hidden: saved('hidden', true) },
    chats: {},
    checked: [],
    newOpen: false,
    ask: null,
    notice: '',

    async init() {
      set({ env: await window.hub.env() })
      window.hub.onShowSession((key) => void get().select(key))
      await get().refresh()
      await get().checkSetup()
      // on the first start, or when something that blocks sessions is missing, the check opens by itself
      const blocked = get().setup.some((c) => c.state === 'missing' || (c.id === 'full-access' && c.state !== 'ok' && get().options.fullAccess))
      if (blocked) set({ setupOpen: true })
      // sessions ticked "Reopen after restart" that are not running (the computer restarted, or they were closed): open them
      const back = get().sessions.filter((s) => s.reopen && !s.run)
      if (back.length && !blocked) {
        const failed = await window.hub.open(back.map((s) => s.key), get().options).catch((e) => [clean(e)])
        say(failed.length ? `Could not reopen: ${failed.join('; ')}` : `Reopening ${back.length} ticked session${back.length > 1 ? 's' : ''}: ${back.map((s) => s.title).join(', ').slice(0, 120)}`)
        setTimeout(() => void get().refresh(), 5000)
        setTimeout(() => void get().refresh(), 15000)
      }
    },

    async refresh() {
      try {
        const sessions = await window.hub.listSessions()
        const keys = new Set(sessions.map((s) => s.key))
        // what changed since the last look: a session that finished its work, or one that now asks something
        const { sessions: before, selected, notify } = get()
        const was = new Map(before.map((s) => [s.key, s]))
        const unread = { ...get().unread }
        const watching = (key: string) => key === selected && document.hasFocus()
        for (const s of sessions) {
          const old = was.get(s.key)
          if (!old || !s.run) { if (!s.run) delete unread[s.key]; continue }
          const now = s.run.status
          const prev = old.run?.status
          const event = now === 'waiting' && prev !== 'waiting' ? 'waiting' : now === 'idle' && (prev === 'busy' || prev === 'waiting') ? 'done' : null
          if (now !== 'waiting' && unread[s.key] === 'waiting') delete unread[s.key]
          if (!event || watching(s.key)) continue
          unread[s.key] = event
          if (notify) void window.hub.notify(s.title, event === 'waiting' ? 'is asking you something' : 'has finished', s.key).catch(() => {})
        }
        for (const k of Object.keys(unread)) if (!keys.has(k)) delete unread[k]
        set((s) => ({ sessions, unread, checked: s.checked.filter((k) => keys.has(k)) }))
      } catch { /* keep the old list */ }
    },

    async select(key) {
      set((s) => { const { [key ?? '']: _seen, ...unread } = s.unread; return { selected: key, unread } })
      if (!key) return
      const c = get().chats[key]
      if (c?.draft || c?.loading) return
      if (!c?.loaded) await load(key)
      else await get().follow()
    },

    async loadEarlier() {
      const key = get().selected
      const c = key ? get().chats[key] : undefined
      if (!key || !c || c.loading || c.start <= 0) return
      patch(key, (x) => ({ ...x, loading: true }))
      try {
        const h = await window.hub.history(key, { before: c.start })
        patch(key, (x) => ({ ...merge(x, h.items, 'start'), start: h.start, loading: false }))
      } catch {
        patch(key, (x) => ({ ...x, loading: false }))
      }
    },

    /** Pick up what was written to the selected session since we last looked (by Claude, the phone, this app). */
    async follow() {
      const key = get().selected
      const c = key ? get().chats[key] : undefined
      if (!key || !c || !c.loaded || c.loading || c.draft) return
      try {
        const h = await window.hub.history(key, { after: c.end })
        if (h.start !== c.end) { await load(key); return }       // the file was replaced or we fell far behind
        if (h.end > c.end) patch(key, (x) => (x.end === c.end ? { ...merge(x, h.items, 'end'), end: h.end } : x))
      } catch { /* try again next time */ }
    },

    async send(text) {
      const { selected: key, chats, options } = get()
      const t = text.trim()
      if (!key || !t) return
      const c = chats[key] ?? blank()
      const mine = { id: `p${Date.now()}-${seq++}`, text: t, at: Date.now() }
      patch(key, (x) => ({ ...x, pending: [...x.pending, mine], sending: true, error: undefined }))
      try {
        if (c.draft) {
          const real = await window.hub.startNew(c.draft, t, options, key)
          // the new chat became a real session: what was kept under the temporary key moves to its key
          set((s) => {
            const { [key]: old, ...rest } = s.chats
            return { chats: { ...rest, [real]: { ...blank(), pending: old?.pending ?? [], loaded: true } }, selected: s.selected === key ? real : s.selected }
          })
          await get().refresh()
        } else {
          await window.hub.send(key, t, options)
          patch(key, (x) => ({ ...x, sending: false }))
          void get().refresh()
        }
      } catch (e) {
        patch(key, (x) => ({ ...x, sending: false, pending: x.pending.filter((p) => p.id !== mine.id), error: clean(e) }))
        void get().refresh()
      }
    },

    stopTurn() { const k = get().selected; if (k) void window.hub.interrupt(k) },

    async open(keys) {
      const failed = await window.hub.open(keys, get().options).catch((e) => [clean(e)])
      set({ checked: [] })
      say(failed.length ? `Could not open: ${failed.join('; ')}` : `Opening ${keys.length} session${keys.length > 1 ? 's' : ''}…`)
      setTimeout(() => void get().refresh(), 4000)
      setTimeout(() => void get().refresh(), 12000)
    },

    async showWindow(key, show) {
      const ok = await window.hub.showWindow(key, show).catch(() => false)
      if (!ok) say('This session has no window of its own (it runs inside another program).')
      setTimeout(() => void get().refresh(), 400)
    },

    async stopSessions(keys) {
      for (const k of keys) await window.hub.stopSession(k).catch(() => undefined)
      set({ checked: [], ask: null })
      say(`Stopped ${keys.length} session${keys.length > 1 ? 's' : ''}. The history is kept.`)
      setTimeout(() => void get().refresh(), 1500)
    },

    async rename(key, name) {
      try {
        await window.hub.rename(key, name)
        set({ ask: null })
        setTimeout(() => void get().refresh(), 800)
        setTimeout(() => void get().refresh(), 3000)
      } catch (e) { say(clean(e)) }
    },

    async remove(keys) {
      const failed: string[] = []
      for (const k of keys) await window.hub.remove(k).catch((e) => failed.push(clean(e)))
      set((s) => {
        const chats = { ...s.chats }
        for (const k of keys) delete chats[k]
        return { chats, checked: [], ask: null, selected: s.selected && keys.includes(s.selected) && !failed.length ? null : s.selected }
      })
      say(failed.length ? failed[0] : `Moved ${keys.length} session${keys.length > 1 ? 's' : ''} to the Recycle Bin.`)
      await get().refresh()
    },

    toggleCheck(key) { set((s) => ({ checked: s.checked.includes(key) ? s.checked.filter((k) => k !== key) : [...s.checked, key] })) },
    clearChecks() { set({ checked: [] }) },
    setSearch(search) { set({ search }) },
    setFilter(filter) { set({ filter }) },
    setNewOpen(newOpen) { set({ newOpen }) },
    setAsk(ask) { set({ ask }) },

    setOption(k, on) {
      localStorage.setItem('opt.' + k, on ? '1' : '0')
      set((s) => ({ options: { ...s.options, [k]: on } }))
    },

    startDraft(d) {
      const key = `new-${Date.now()}`
      set((s) => ({ chats: { ...s.chats, [key]: { ...blank(), loaded: true, draft: d } }, selected: key, newOpen: false }))
    },
  }
})

export function folderName(p: string): string {
  const parts = p.replace(/[\\/]+$/, '').split(/[\\/]/)
  return parts[parts.length - 1] || p
}

export function ago(ms: number): string {
  const d = Date.now() - ms
  if (d < 60_000) return 'now'
  if (d < 3_600_000) return `${Math.floor(d / 60_000)} min`
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)} h`
  if (d < 7 * 86_400_000) return `${Math.floor(d / 86_400_000)} d`
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
