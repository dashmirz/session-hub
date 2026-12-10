import { memo, useState } from 'react'
import { FileChip, splitFiles } from './Attachments'
import clsx from 'clsx'
import { AlertTriangle, Brain, Check, ChevronRight, FileText, Globe, Image, Loader2, Search, Terminal, Wrench } from 'lucide-react'
import type { Item } from '../../shared/types'
import Markdown from './Markdown'

const LONG = 1800     // a typed message longer than this is folded

export default memo(function Message({ item, running }: { item: Item; running: boolean }) {
  switch (item.kind) {
    case 'user': return <UserBubble text={item.text} images={item.images} />
    case 'assistant': return <div className="my-4"><Markdown text={item.text} /></div>
    case 'thinking': return <Fold icon={<Brain size={14} />} label="Thinking" body={item.text} />
    case 'tool': return <Tool item={item} running={running} />
    case 'note':
      return (
        <div className={clsx('my-3 flex items-center justify-center gap-2 text-xs', item.tone === 'error' ? 'text-red-400' : 'text-gray-500')}>
          {item.tone === 'error' && <AlertTriangle size={13} className="shrink-0" />}
          <span className="whitespace-pre-wrap">{item.text}</span>
        </div>
      )
    default: return null
  }
})

function UserBubble({ text: full, images }: { text: string; images?: number }) {
  const [open, setOpen] = useState(false)
  const { body: text, paths } = splitFiles(full)
  const long = text.length > LONG
  return (
    <div className="my-4 flex justify-end">
      <div className="max-w-[85%] bg-dark-card border border-dark-line rounded-2xl rounded-br-md px-4 py-2.5">
        {!!images && <div className="flex items-center gap-1.5 text-xs text-gray-400 mb-1"><Image size={13} /> {images} image{images > 1 ? 's' : ''}</div>}
        {paths.length > 0 && <div className="flex flex-wrap gap-2 mb-1.5">{paths.map((p) => <FileChip key={p} path={p} />)}</div>}
        {text && <div className="text-[15px] leading-relaxed text-gray-100 whitespace-pre-wrap break-words">{long && !open ? text.slice(0, LONG) + '…' : text}</div>}
        {long && (
          <button type="button" onClick={() => setOpen(!open)} className="mt-1 text-xs text-primary-light hover:underline">
            {open ? 'Show less' : `Show all (${text.length.toLocaleString()} characters)`}
          </button>
        )}
      </div>
    </div>
  )
}

function toolIcon(name: string) {
  if (/bash|shell|powershell/i.test(name)) return <Terminal size={14} />
  if (/read|write|edit|notebook/i.test(name)) return <FileText size={14} />
  if (/grep|glob|search/i.test(name)) return <Search size={14} />
  if (/web|fetch|browser|chrome/i.test(name)) return <Globe size={14} />
  return <Wrench size={14} />
}

function Tool({ item, running }: { item: Extract<Item, { kind: 'tool' }>; running: boolean }) {
  const [open, setOpen] = useState(false)
  const done = item.result !== undefined
  return (
    <div className="my-1">
      <button type="button" onClick={() => setOpen(!open)}
        className="w-full flex items-center gap-2 text-left text-[13px] text-gray-400 hover:text-gray-200 rounded-md px-2 py-1 hover:bg-white/5">
        <ChevronRight size={13} className={clsx('shrink-0 transition-transform', open && 'rotate-90')} />
        <span className="shrink-0 text-gray-500">{toolIcon(item.name)}</span>
        <span className="shrink-0 font-medium text-gray-300">{item.name.replace(/^mcp__/, '').replace(/__/g, ' › ')}</span>
        <span className="truncate font-mono text-xs text-gray-500">{item.summary}</span>
        <span className="ml-auto shrink-0">
          {item.isError ? <AlertTriangle size={13} className="text-red-400" /> : done ? <Check size={13} className="text-emerald-500" />
            : running ? <Loader2 size={13} className="animate-spin text-primary" /> : null}
        </span>
      </button>
      {open && (
        <div className="ml-7 mt-1 mb-2 space-y-2">
          <Block label="Input" text={item.input} />
          {done && <Block label={item.isError ? 'Error' : 'Result'} text={item.result || '(empty)'} error={item.isError} />}
        </div>
      )}
    </div>
  )
}

function Block({ label, text, error }: { label: string; text: string; error?: boolean }) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wide text-gray-600 mb-0.5">{label}</div>
      <pre className={clsx('text-xs font-mono whitespace-pre-wrap break-words rounded-md border px-3 py-2 max-h-80 overflow-auto',
        error ? 'border-red-900/60 bg-red-950/20 text-red-200' : 'border-dark-line bg-[#111] text-gray-300')}>{text}</pre>
    </div>
  )
}

function Fold({ icon, label, body }: { icon: React.ReactNode; label: string; body: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="my-1">
      <button type="button" onClick={() => setOpen(!open)}
        className="flex items-center gap-2 text-[13px] text-gray-500 hover:text-gray-300 rounded-md px-2 py-1 hover:bg-white/5">
        <ChevronRight size={13} className={clsx('transition-transform', open && 'rotate-90')} />
        {icon} {label}
      </button>
      {open && <div className="ml-7 mt-1 mb-2 text-[13px] leading-relaxed text-gray-400 whitespace-pre-wrap border-l-2 border-dark-line pl-3">{body}</div>}
    </div>
  )
}
