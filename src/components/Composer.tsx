import { useEffect, useRef, useState } from 'react'
import { ArrowUp, Plus, Square } from 'lucide-react'
import { FileChip, withFiles } from './Attachments'

interface Att { id: string; path: string; preview?: string }
let attSeq = 0
import { useHub } from '../store'

export default function Composer({ working, blocked }: { working: boolean; blocked: string }) {
  const selected = useHub((s) => s.selected)
  const sending = useHub((s) => (s.selected ? s.chats[s.selected]?.sending : false) ?? false)
  const tool = useHub((s) => (s.selected ? s.chats[s.selected]?.draft?.tool ?? s.sessions.find((x) => x.key === s.selected)?.tool : undefined) ?? 'claude')
  const { send, stopTurn } = useHub.getState()
  const [drafts, setDrafts] = useState<Record<string, string>>({})   // what was typed, per session
  const [files, setFiles] = useState<Record<string, Att[]>>({})         // files waiting to go with the next message, per session
  const [fileError, setFileError] = useState('')
  const [over, setOver] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)
  const atts = selected ? files[selected] ?? [] : []
  const text = selected ? drafts[selected] ?? '' : ''
  const who = tool === 'codex' ? 'Codex' : 'Claude'

  useEffect(() => {
    const el = area.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 220) + 'px'
  }, [text, selected])
  useEffect(() => { area.current?.focus() }, [selected])

  const submit = () => {
    if (!selected || sending || blocked || (!text.trim() && !atts.length)) return
    void send(withFiles(text, atts.map((a) => a.path)))
    setDrafts((d) => ({ ...d, [selected]: '' }))
    setFiles((f) => ({ ...f, [selected]: [] }))
  }
  const add = (key: string, more: Att[]) => setFiles((f) => ({ ...f, [key]: [...(f[key] ?? []), ...more.filter((m) => !(f[key] ?? []).some((x) => x.path === m.path))].slice(0, 12) }))
  /** Files dropped or pasted: one on disk keeps its path; a pasted picture is saved first */
  const take = async (list: File[]) => {
    const key = selected
    if (!key || !list.length) return
    setFileError('')
    for (const f of list) {
      try {
        const path = window.hub.pathOf(f) || (await window.hub.saveAttachment(f.name || 'pasted.png', await f.arrayBuffer()))
        add(key, [{ id: `a${attSeq++}`, path, preview: f.type.startsWith('image/') ? URL.createObjectURL(f) : undefined }])
      } catch (e) { setFileError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)) }
    }
  }
  const pick = async () => { const key = selected; if (key) add(key, (await window.hub.pickFiles()).map((path) => ({ id: `a${attSeq++}`, path }))) }

  if (blocked) {
    return (
      <div className="shrink-0 px-6 pb-5">
        <div className="max-w-3xl mx-auto text-sm text-gray-400 bg-dark-lighter border border-dark-line rounded-xl px-4 py-3">{blocked}</div>
      </div>
    )
  }

  return (
    <div className="shrink-0 px-6 pb-4">
      <div className="max-w-3xl mx-auto"
        onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void take([...e.dataTransfer.files]) }}>
        {atts.length > 0 && (
          <div data-attachments className="flex flex-wrap gap-2 mb-2">
            {atts.map((a) => <FileChip key={a.id} path={a.path} preview={a.preview} onRemove={() => selected && setFiles((f) => ({ ...f, [selected]: (f[selected] ?? []).filter((x) => x.id !== a.id) }))} />)}
          </div>
        )}
        {fileError && <div className="text-xs text-red-400 mb-1 px-2">{fileError}</div>}
        <div className={`flex items-end gap-1 bg-dark-lighter border rounded-2xl pl-2 pr-2 py-2 focus-within:border-primary/60 ${over ? 'border-primary' : 'border-dark-line'}`}>
          <button type="button" onClick={() => void pick()} title="Add pictures or files (you can also paste a picture or drop files here)"
            className="w-9 h-9 shrink-0 flex items-center justify-center rounded-full text-gray-400 hover:text-white hover:bg-white/5">
            <Plus size={20} />
          </button>
          <textarea ref={area} rows={1} value={text} placeholder={working ? `${who} is working… you can already type the next message` : `Message ${who}`}
            onChange={(e) => selected && setDrafts((d) => ({ ...d, [selected]: e.target.value }))}
            onPaste={(e) => { const got = [...e.clipboardData.files]; if (got.length) { e.preventDefault(); void take(got) } }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit() } }}
            className="flex-1 resize-none bg-transparent outline-none text-[15px] leading-relaxed text-gray-100 placeholder-gray-500 py-1.5 max-h-[220px]" />
          {working && (
            <button type="button" onClick={stopTurn} title="Stop what it is doing (the session stays open)"
              className="w-9 h-9 shrink-0 flex items-center justify-center rounded-full bg-white text-black hover:bg-gray-200">
              <Square size={14} fill="currentColor" />
            </button>
          )}
          <button type="button" onClick={submit} disabled={(!text.trim() && !atts.length) || sending} title="Send (Enter)"
            className="w-9 h-9 shrink-0 flex items-center justify-center rounded-full bg-primary text-white hover:bg-primary-dark disabled:bg-dark-card disabled:text-gray-600">
            <ArrowUp size={18} />
          </button>
        </div>
        <div className="mt-1.5 px-2 text-xs text-gray-600 text-right">Enter to send · Shift+Enter for a new line · paste or drop pictures and files</div>
      </div>
    </div>
  )
}
