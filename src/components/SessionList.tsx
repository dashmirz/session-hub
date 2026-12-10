import { useMemo } from 'react'
import clsx from 'clsx'
import { Check, EyeOff, Play, Plus, Radio, RotateCw, Search, Square, Trash2, X } from 'lucide-react'
import type { LaunchOptions, SessionInfo } from '../../shared/types'
import { ago, folderName, useHub } from '../store'

export default function SessionList() {
  const sessions = useHub((s) => s.sessions)
  const chats = useHub((s) => s.chats)
  const selected = useHub((s) => s.selected)
  const search = useHub((s) => s.search)
  const filter = useHub((s) => s.filter)
  const checked = useHub((s) => s.checked)
  const options = useHub((s) => s.options)
  const unread = useHub((s) => s.unread)
  const notify = useHub((s) => s.notify)
  const notice = useHub((s) => s.notice)
  const { select, setSearch, setFilter, setNewOpen, toggleCheck, clearChecks, open, setAsk, setOption } = useHub.getState()

  const drafts = Object.entries(chats).filter(([, c]) => c.draft)
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return sessions.filter((s) => (filter === 'all' || s.tool === filter) && (!q || `${s.title} ${s.cwd} ${s.id}`.toLowerCase().includes(q)))
  }, [sessions, search, filter])
  const picked = sessions.filter((s) => checked.includes(s.key))
  const stopped = picked.filter((s) => !s.run)
  const running = picked.filter((s) => s.run)

  return (
    <aside className="w-[350px] shrink-0 flex flex-col bg-dark-lighter border-l border-dark-line">
      <div className="p-3 pb-2 flex gap-2">
        <label className="flex-1 flex items-center gap-2 bg-dark-card border border-dark-line rounded-lg px-2.5 h-9 focus-within:border-primary/60">
          <Search size={15} className="text-gray-500 shrink-0" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search sessions"
            className="flex-1 min-w-0 bg-transparent text-sm text-gray-200 placeholder-gray-500 outline-none" />
        </label>
        <button type="button" onClick={() => setNewOpen(true)} title="Start a new session"
          className="h-9 px-3 flex items-center gap-1.5 rounded-lg bg-primary hover:bg-primary-dark text-white text-sm font-medium transition-colors">
          <Plus size={16} /> New
        </button>
      </div>
      <div className="px-3 pb-2 flex gap-1.5 text-xs">
        {(['all', 'claude', 'codex'] as const).map((f) => (
          <button key={f} type="button" onClick={() => setFilter(f)}
            className={clsx('px-2.5 py-1 rounded-full border', filter === f ? 'border-primary/60 bg-primary/15 text-white' : 'border-dark-line text-gray-400 hover:text-gray-200')}>
            {f === 'all' ? 'All' : f === 'claude' ? 'Claude' : 'Codex'} {f === 'all' ? sessions.length : sessions.filter((s) => s.tool === f).length}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-2">
        {drafts.map(([key, c]) => (
          <Row key={key} active={selected === key} onClick={() => void select(key)} title={c.draft!.name || 'New session'}
            sub={folderName(c.draft!.cwd)} time="new" tool={c.draft!.tool} dot="draft" />
        ))}
        {rows.map((s) => (
          <Row key={s.key} active={selected === s.key} onClick={() => void select(s.key)} title={s.title} sub={folderName(s.cwd) || s.cwd}
            time={ago(s.mtime)} tool={s.tool} dot={dotOf(s)} rc={!!s.run?.rc} hidden={!!s.run?.hidden} reopen={s.reopen} unread={unread[s.key]} tip={`${s.cwd}\n${statusText(s)}`}
            checked={checked.includes(s.key)} onCheck={() => toggleCheck(s.key)} />
        ))}
        {!rows.length && !drafts.length && (
          <p className="text-sm text-gray-500 text-center mt-10 px-6">
            {sessions.length ? 'No session matches.' : 'No sessions found on this computer yet. Press New to start one.'}
          </p>
        )}
      </div>

      {picked.length > 0 && (
        <div className="px-3 py-2 border-t border-dark-line flex items-center gap-1.5 text-xs">
          <span className="text-gray-300 mr-auto">{picked.length} selected</span>
          {stopped.length > 0 && <Bar icon={<Play size={13} />} label={`Open ${stopped.length}`} onClick={() => void open(stopped.map((s) => s.key))} />}
          {running.length > 0 && <Bar icon={<Square size={12} />} label={`Stop ${running.length}`} onClick={() => setAsk({ type: 'stop', keys: running.map((s) => s.key) })} />}
          {stopped.length > 0 && <Bar icon={<Trash2 size={13} />} label="Delete" danger onClick={() => setAsk({ type: 'delete', keys: stopped.map((s) => s.key) })} />}
          <button type="button" onClick={clearChecks} title="Clear the selection" className="p-1 text-gray-500 hover:text-white"><X size={14} /></button>
        </div>
      )}
      {notice && <div className="px-3 py-2 border-t border-dark-line text-xs text-gray-300 bg-dark-card">{notice}</div>}

      <div className="px-3 py-2.5 border-t border-dark-line">
        <button type="button" role="switch" aria-checked={notify} data-notify onClick={() => useHub.getState().setNotify(!notify)}
          title="A Windows notification and a flashing taskbar button when a session finishes or asks something while you are not looking at it. The 'done' and 'asks' marks in the list always show."
          className={clsx('mb-2 flex items-center gap-1.5 text-xs rounded-full border px-2.5 py-1', notify ? 'border-primary/50 bg-primary/15 text-white' : 'border-dark-line text-gray-500')}>
          <span className={clsx('w-3.5 h-3.5 rounded-full flex items-center justify-center', notify ? 'bg-primary' : 'bg-dark-line')}>{notify && <Check size={10} strokeWidth={3} />}</span>
          Notify me when a session finishes or asks
        </button>
        <div className="text-[11px] uppercase tracking-wide text-gray-600 mb-1.5">Sessions open with</div>
        <div className="flex flex-wrap gap-1.5">
          <Opt k="fullAccess" label="Full access" tip="No permission questions: Claude and Codex run commands and change files without asking" on={options.fullAccess} set={setOption} />
          <Opt k="remoteControl" label="Remote Control" tip="Claude sessions also appear on claude.ai and the phone app" on={options.remoteControl} set={setOption} />
          <Opt k="hidden" label="Hidden" tip="The session's own window stays hidden; Show window brings it up" on={options.hidden} set={setOption} />
        </div>
      </div>
    </aside>
  )
}

function Opt(p: { k: keyof LaunchOptions; label: string; tip: string; on: boolean; set: (k: keyof LaunchOptions, on: boolean) => void }) {
  return (
    <button type="button" title={p.tip} onClick={() => p.set(p.k, !p.on)} role="switch" aria-checked={p.on}
      className={clsx('flex items-center gap-1.5 text-xs rounded-full border px-2.5 py-1', p.on ? 'border-primary/50 bg-primary/15 text-white' : 'border-dark-line text-gray-500')}>
      <span className={clsx('w-3.5 h-3.5 rounded-full flex items-center justify-center', p.on ? 'bg-primary' : 'bg-dark-line')}>{p.on && <Check size={10} strokeWidth={3} />}</span>
      {p.label}
    </button>
  )
}

function Bar(p: { icon: React.ReactNode; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" onClick={p.onClick}
      className={clsx('flex items-center gap-1 px-2 py-1 rounded-md border border-dark-line hover:bg-white/5', p.danger ? 'text-red-300' : 'text-gray-200')}>
      {p.icon} {p.label}
    </button>
  )
}

type Dot = 'busy' | 'waiting' | 'idle' | 'off' | 'draft'
const dotOf = (s: SessionInfo): Dot => (!s.run ? 'off' : s.run.status === 'busy' ? 'busy' : s.run.status === 'waiting' ? 'waiting' : 'idle')
export const statusText = (s: SessionInfo): string =>
  !s.run ? 'Not running' : [s.run.status === 'busy' ? 'Working' : s.run.status === 'waiting' ? 'Waiting for your answer' : 'Running', s.run.rc && 'Remote Control on',
    s.run.ownWindow ? (s.run.hidden ? 'window hidden' : 'window shown') : `inside ${s.run.host || 'another program'}`].filter(Boolean).join(' · ')
const DOT: Record<Dot, string> = {
  busy: 'bg-emerald-400 animate-pulse',
  waiting: 'bg-amber-400 animate-pulse',
  idle: 'bg-emerald-500',
  off: 'bg-transparent border border-gray-700',
  draft: 'bg-amber-400',
}

function Row(p: { active: boolean; onClick: () => void; title: string; sub: string; time: string; tool: string; dot: Dot; rc?: boolean; hidden?: boolean; reopen?: boolean; unread?: 'done' | 'waiting'
  tip?: string; checked?: boolean; onCheck?: () => void }) {
  return (
    <div title={p.tip} onClick={p.onClick} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') p.onClick() }}
      className={clsx('group w-full text-left rounded-lg px-2.5 py-2 mb-0.5 flex items-start gap-2 cursor-pointer transition-colors',
        p.active ? 'bg-primary/15 ring-1 ring-primary/40' : 'hover:bg-white/5')}>
      {p.onCheck ? (
        <button type="button" aria-label="Select" aria-pressed={!!p.checked} onClick={(e) => { e.stopPropagation(); p.onCheck!() }}
          className={clsx('mt-0.5 w-4 h-4 shrink-0 rounded border flex items-center justify-center',
            p.checked ? 'bg-primary border-primary text-white' : 'border-gray-700 text-transparent opacity-0 group-hover:opacity-100 focus:opacity-100')}>
          <Check size={11} strokeWidth={3} />
        </button>
      ) : <span className="w-4 shrink-0" />}
      <span className={clsx('mt-1.5 w-2 h-2 rounded-full shrink-0', DOT[p.dot])} />
      <span className="flex-1 min-w-0">
        <span className="flex items-center gap-1.5">
          <span className={clsx('block text-sm truncate', p.active || p.unread ? 'text-white font-medium' : 'text-gray-200')}>{p.title}</span>
          {p.unread && <span data-unread={p.unread} className={clsx('shrink-0 text-[10px] font-semibold px-1.5 rounded-full', p.unread === 'waiting' ? 'bg-amber-400 text-black' : 'bg-primary text-white')}>{p.unread === 'waiting' ? 'asks' : 'done'}</span>}
        </span>
        <span className="flex items-center gap-1.5 text-xs text-gray-500">
          <span className={clsx('shrink-0 text-[10px] font-semibold px-1 rounded', p.tool === 'codex' ? 'bg-violet-500/20 text-violet-300' : 'bg-orange-500/15 text-orange-300')}>
            {p.tool === 'codex' ? 'Codex' : 'Claude'}
          </span>
          <span className="truncate">{p.sub}</span>
          {p.rc && <Radio size={11} className="shrink-0 text-emerald-500" aria-label="Remote Control on" />}
          {p.hidden && <EyeOff size={11} className="shrink-0 text-gray-600" aria-label="Window hidden" />}
          {p.reopen && <RotateCw size={11} className="shrink-0 text-primary-light" aria-label="Reopens after restart" />}
          <span className="ml-auto shrink-0">{p.time}</span>
        </span>
      </span>
    </div>
  )
}
