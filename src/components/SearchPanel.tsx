import { useEffect, useRef, useState } from 'react'
import { Loader2, Search, X } from 'lucide-react'
import type { SearchHit } from '../../shared/types'
import Markdown from './Markdown'

const when = (ts?: string) => { const d = ts ? new Date(ts) : null; return d && !isNaN(+d) ? d.toLocaleString([], { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '' }

/** Search in the whole history of the chat on screen. A click on a result opens the full message. */
export default function SearchPanel({ chatKey, who, onClose }: { chatKey: string; who: string; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<SearchHit[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const round = useRef(0)

  useEffect(() => {
    const mine = ++round.current
    setOpen(null)
    if (q.trim().length < 2) { setHits(null); setBusy(false); return }
    setBusy(true)
    const t = setTimeout(() => {
      void window.hub.search(chatKey, q).then((r) => { if (mine === round.current) { setHits(r); setBusy(false) } }, () => { if (mine === round.current) { setHits([]); setBusy(false) } })
    }, 350)
    return () => clearTimeout(t)
  }, [q, chatKey])

  return (
    <div data-search className="absolute top-0 right-0 bottom-0 z-20 w-[440px] max-w-full flex flex-col bg-dark-lighter border-l border-dark-line shadow-2xl"
      onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}>
      <div className="h-12 shrink-0 flex items-center gap-2 px-3 border-b border-dark-line">
        <Search size={15} className="text-gray-500 shrink-0" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search in this chat"
          className="flex-1 bg-transparent outline-none text-sm text-gray-100 placeholder-gray-500" />
        {busy && <Loader2 size={14} className="animate-spin text-gray-500" />}
        <button type="button" onClick={onClose} title="Close (Esc)" className="text-gray-500 hover:text-white"><X size={16} /></button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto">
        {hits === null && <p className="text-xs text-gray-500 p-4">Type at least 2 letters. The whole history is searched, also the part that is not loaded.</p>}
        {hits && !hits.length && !busy && <p className="text-sm text-gray-500 p-4">Nothing found.</p>}
        {hits && hits.length > 0 && <p className="text-xs text-gray-500 px-4 pt-3">{hits.length >= 300 ? 'The newest 300 messages' : `${hits.length} message${hits.length > 1 ? 's' : ''}`}, newest first</p>}
        {hits?.map((h) => (
          <div key={h.id} data-hit className="px-4 py-3 border-b border-dark-line/60">
            <button type="button" onClick={() => setOpen(open === h.id ? null : h.id)} className="block w-full text-left">
              <div className="flex items-center gap-2 text-[11px] text-gray-500 mb-1">
                <span className={h.kind === 'user' ? 'text-primary-light' : 'text-emerald-400'}>{h.kind === 'user' ? 'You' : who}</span>
                <span>{when(h.ts)}</span>
              </div>
              {open !== h.id && (
                <div className="text-sm text-gray-300 break-words">
                  {h.before.length >= 70 && '…'}{h.before}<mark className="bg-amber-400/30 text-amber-200 rounded px-0.5">{h.match}</mark>{h.after}{h.after.length >= 160 && '…'}
                </div>
              )}
            </button>
            {open === h.id && (
              <div className="mt-1 max-h-[60vh] overflow-y-auto text-sm select-text">
                {h.kind === 'user' ? <div className="whitespace-pre-wrap break-words text-gray-100">{h.text}</div> : <Markdown text={h.text} />}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
