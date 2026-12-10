import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AlertTriangle, Eye, EyeOff, Folder, Loader2, MessagesSquare, Pencil, Play, Power, RotateCw, Search, Trash2 } from 'lucide-react'
import { useHub } from '../store'
import Message from './Message'
import Composer from './Composer'
import QuestionCard from './QuestionCard'
import SearchPanel from './SearchPanel'
import { FileChip, splitFiles } from './Attachments'
import { statusText } from './SessionList'

export default function ChatView() {
  const selected = useHub((s) => s.selected)
  const chat = useHub((s) => (s.selected ? s.chats[s.selected] : undefined))
  const session = useHub((s) => s.sessions.find((x) => x.key === s.selected))
  const { loadEarlier, open, showWindow, setAsk, setReopen } = useHub.getState()

  const box = useRef<HTMLDivElement>(null)
  const atBottom = useRef(true)
  const before = useRef<{ height: number; first: string | undefined } | null>(null)
  const first = chat?.items[0]?.id
  const count = chat?.items.length ?? 0

  const [searching, setSearching] = useState(false)
  // a session newly on screen starts at its end
  useEffect(() => { atBottom.current = true; setSearching(false) }, [selected])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && useHub.getState().selected) { e.preventDefault(); setSearching(true) } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // "Load earlier" puts lines above: keep what was being read where it is. New lines below: stay at the end.
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    if (before.current && before.current.first !== first) el.scrollTop += el.scrollHeight - before.current.height
    else if (atBottom.current) el.scrollTop = el.scrollHeight
    before.current = null
  }, [selected, count, first, chat?.pending.length, chat?.sending, chat?.loaded])

  if (!selected || !chat) {
    return (
      <main className="flex-1 min-w-0 flex flex-col items-center justify-center text-center px-8">
        <MessagesSquare size={44} className="text-gray-700 mb-4" />
        <h1 className="text-xl font-semibold text-white mb-1">Session Hub</h1>
        <p className="text-sm text-gray-500 max-w-sm">Pick a session on the right to read it and continue the conversation, or press New to start one.</p>
      </main>
    )
  }

  const run = session?.run ?? null
  const title = chat.draft ? chat.draft.name || 'New session' : session?.title || 'Session'
  const cwd = chat.draft?.cwd ?? session?.cwd ?? ''
  const working = run?.status === 'busy'

  return (
    <main className="relative flex-1 min-w-0 flex flex-col">
      {searching && session && <SearchPanel chatKey={session.key} who={session.tool === 'codex' ? 'Codex' : 'Claude'} onClose={() => setSearching(false)} />}
      <div className="h-12 shrink-0 flex items-center gap-3 px-5 border-b border-dark-line">
        <div className="min-w-[8rem] flex-1">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-white truncate">{title}</span>
            {session && (
              <button type="button" onClick={() => setAsk({ type: 'rename', keys: [session.key] })} title="Rename" className="text-gray-600 hover:text-white shrink-0"><Pencil size={13} /></button>
            )}
          </div>
          <div className="flex items-center gap-1.5 text-xs text-gray-500"><Folder size={11} className="shrink-0" /><span className="truncate">{cwd}</span></div>
        </div>
        {session && (
          <div className="ml-auto flex items-center gap-1 min-w-0">
            <span className={`mr-2 text-xs flex items-center gap-1.5 min-w-0 ${run ? 'text-emerald-400' : 'text-gray-500'}`}>
              <span className={`w-2 h-2 shrink-0 rounded-full ${run ? 'bg-emerald-500' : 'border border-gray-600'} ${working ? 'animate-pulse' : ''}`} />
              <span className="truncate">{statusText(session)}</span>
            </span>
            <button type="button" data-reopen={session.reopen ? 'on' : 'off'} onClick={() => void setReopen(session.key, !session.reopen)}
              title={session.reopen ? 'Ticked: the app opens this session again when it starts and finds it not running (for example after a restart). Click to untick.' : 'Tick to have the app open this session again after a restart of the computer'}
              className={`h-7 px-2 flex items-center gap-1.5 rounded-md text-xs hover:bg-white/10 ${session.reopen ? 'text-primary-light bg-primary/15' : 'text-gray-300 hover:text-white'}`}>
              <RotateCw size={14} /> {session.reopen ? 'Reopens after restart' : 'Reopen after restart'}
            </button>
            <Act icon={<Search size={14} />} label="Search" tip="Search in this chat (Ctrl+F)" onClick={() => setSearching(true)} />
            {!run && <Act icon={<Play size={14} />} label="Open" tip="Start this session now, without sending a message" onClick={() => void open([session.key])} />}
            {run?.ownWindow && (run.hidden
              ? <Act icon={<Eye size={14} />} label="Show window" tip="Show the session's own window" onClick={() => void showWindow(session.key, true)} />
              : <Act icon={<EyeOff size={14} />} label="Hide window" tip="Hide the session's own window" onClick={() => void showWindow(session.key, false)} />)}
            {run && <Act icon={<Power size={14} />} label="Stop" tip="Close this session. Its history is kept and it can be opened again." onClick={() => setAsk({ type: 'stop', keys: [session.key] })} />}
            {!run && <Act icon={<Trash2 size={14} />} label="Delete" tip="Move this session to the Recycle Bin" danger onClick={() => setAsk({ type: 'delete', keys: [session.key] })} />}
          </div>
        )}
      </div>

      <div ref={box} className="flex-1 min-h-0 overflow-y-auto"
        onScroll={(e) => { const el = e.currentTarget; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80 }}>
        <div className="max-w-3xl mx-auto px-6 py-4">
          {chat.start > 0 && (
            <div className="flex justify-center mb-2">
              <button type="button" disabled={chat.loading}
                onClick={() => { before.current = { height: box.current?.scrollHeight ?? 0, first }; void loadEarlier() }}
                className="text-xs text-gray-400 hover:text-white border border-dark-line rounded-full px-3 py-1 hover:bg-white/5 disabled:opacity-50">
                {chat.loading ? 'Loading…' : 'Load earlier messages'}
              </button>
            </div>
          )}
          {!chat.loaded && <div className="flex justify-center py-16"><Loader2 className="animate-spin text-gray-600" /></div>}
          {chat.loaded && !count && !chat.pending.length && (
            <p className="text-sm text-gray-500 text-center py-16">
              {chat.draft ? 'Type the first message below to start this session.' : 'No messages in this session yet.'}
            </p>
          )}
          {chat.items.map((it) => <Message key={it.kind + it.id} item={it} running={working} />)}
          {chat.pending.map((p) => (
            <div key={p.id} className="my-4 flex justify-end">
              <div className="max-w-[85%] bg-dark-card border border-dashed border-dark-line rounded-2xl rounded-br-md px-4 py-2.5 opacity-70">
                {splitFiles(p.text).paths.length > 0 && <div className="flex flex-wrap gap-2 mb-1.5">{splitFiles(p.text).paths.map((f) => <FileChip key={f} path={f} />)}</div>}
                <div className="text-[15px] leading-relaxed text-gray-100 whitespace-pre-wrap break-words">{splitFiles(p.text).body}</div>
                <div className="text-[11px] text-gray-500 mt-1">{chat.sending ? (run ? 'Sending…' : 'Starting the session…') : working ? 'Waiting for Claude to pick it up…' : 'Sent'}</div>
              </div>
            </div>
          ))}
          {working && !chat.sending && (
            <div className="my-3 flex items-center gap-2 text-sm text-gray-500"><Loader2 size={14} className="animate-spin" /> Working…</div>
          )}
          {chat.question && <QuestionCard question={chat.question} busy={!!chat.answering} />}
          {chat.error && (
            <div className="my-3 flex items-start gap-2 text-sm text-red-300 bg-red-950/30 border border-red-900/50 rounded-lg px-3 py-2">
              <AlertTriangle size={15} className="shrink-0 mt-0.5" />
              <span className="whitespace-pre-wrap break-words">{chat.error}</span>
            </div>
          )}
        </div>
      </div>

      <Composer working={!!working} blocked={run && !run.canType ? `This session runs inside ${run.host || 'another program'}, so the app can show it but cannot type into it.` : ''} />
    </main>
  )
}

function Act(p: { icon: React.ReactNode; label: string; tip: string; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" onClick={p.onClick} title={p.tip}
      className={`h-7 px-2 flex items-center gap-1.5 rounded-md text-xs hover:bg-white/10 ${p.danger ? 'text-red-300 hover:text-red-200' : 'text-gray-300 hover:text-white'}`}>
      {p.icon} {p.label}
    </button>
  )
}
