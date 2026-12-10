import { useEffect, useState } from 'react'
import clsx from 'clsx'
import { FolderOpen, X } from 'lucide-react'
import type { Tool } from '../../shared/types'
import { useHub } from '../store'

export default function NewSessionDialog() {
  const open = useHub((s) => s.newOpen)
  const env = useHub((s) => s.env)
  const current = useHub((s) => s.sessions.find((x) => x.key === s.selected)?.cwd)
  const { setNewOpen: setOpen, startDraft } = useHub.getState()
  const [tool, setTool] = useState<Tool>('claude')
  const [cwd, setCwd] = useState('')
  const [name, setName] = useState('')

  useEffect(() => { if (open) { setCwd(current ?? ''); setName(''); setTool('claude') } }, [open, current])
  if (!open) return null

  const browse = async () => { const d = await window.hub.pickFolder(cwd || undefined); if (d) setCwd(d) }
  const missing = tool === 'claude' ? !env?.claude : !env?.codex
  const ok = cwd.trim().length > 0 && !missing

  return (
    <div className="fixed inset-0 z-40 bg-black/60 flex items-center justify-center" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false) }}>
      <form className="w-[520px] bg-dark-lighter border border-dark-line rounded-xl shadow-2xl p-5"
        onSubmit={(e) => { e.preventDefault(); if (ok) startDraft({ tool, cwd: cwd.trim(), name: name.trim() }) }}
        onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false) }}>
        <div className="flex items-center mb-4">
          <h2 className="text-base font-semibold text-white">New session</h2>
          <button type="button" onClick={() => setOpen(false)} className="ml-auto text-gray-500 hover:text-white"><X size={18} /></button>
        </div>
        <div className="flex gap-2 mb-3">
          {(['claude', 'codex'] as const).map((t) => (
            <button key={t} type="button" onClick={() => setTool(t)} aria-pressed={tool === t}
              className={clsx('flex-1 h-9 rounded-lg border text-sm', tool === t ? 'border-primary/60 bg-primary/15 text-white' : 'border-dark-line text-gray-400 hover:text-gray-200')}>
              {t === 'claude' ? 'Claude Code' : 'Codex'}
            </button>
          ))}
        </div>
        {missing && <p className="text-xs text-amber-400 mb-3">{tool === 'claude' ? 'Claude Code' : 'Codex'} was not found on this computer.</p>}
        <label className="block text-xs text-gray-400 mb-1">Folder it works in</label>
        <div className="flex gap-2 mb-3">
          <input value={cwd} onChange={(e) => setCwd(e.target.value)} placeholder="C:\path\to\project" autoFocus
            className="flex-1 min-w-0 h-9 bg-dark-card border border-dark-line rounded-lg px-3 text-sm text-gray-100 outline-none focus:border-primary/60" />
          <button type="button" onClick={() => void browse()}
            className="h-9 px-3 flex items-center gap-1.5 rounded-lg border border-dark-line text-sm text-gray-200 hover:bg-white/5">
            <FolderOpen size={15} /> Browse
          </button>
        </div>
        <label className="block text-xs text-gray-400 mb-1">Name (optional)</label>
        <input value={name} onChange={(e) => setName(e.target.value.slice(0, 60))} placeholder="Named from the first message when left empty"
          className="w-full h-9 bg-dark-card border border-dark-line rounded-lg px-3 text-sm text-gray-100 outline-none focus:border-primary/60 mb-4" />
        <p className="text-xs text-gray-500 mb-4">The session starts when you send the first message, with the options at the bottom of the session list.</p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => setOpen(false)} className="h-9 px-4 rounded-lg text-sm text-gray-300 hover:bg-white/5">Cancel</button>
          <button type="submit" disabled={!ok} className="h-9 px-4 rounded-lg text-sm font-medium bg-primary text-white hover:bg-primary-dark disabled:opacity-40">Create</button>
        </div>
      </form>
    </div>
  )
}
