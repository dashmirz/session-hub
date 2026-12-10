import { useEffect, useState } from 'react'
import { FileText, X } from 'lucide-react'

/** How files travel in a message: their paths, one per line, under this heading. The session reads them itself. */
const BLOCK = /\n*Attached files?:\n((?:"[^"\n]+"\n?)+)\s*$/
export const withFiles = (text: string, paths: string[]) =>
  paths.length ? `${text.trim()}${text.trim() ? '\n\n' : ''}Attached file${paths.length > 1 ? 's' : ''}:\n${paths.map((p) => `"${p}"`).join('\n')}` : text.trim()
export function splitFiles(text: string): { body: string; paths: string[] } {
  const m = BLOCK.exec(text)
  return m ? { body: text.slice(0, m.index), paths: [...m[1].matchAll(/"([^"\n]+)"/g)].map((x) => x[1]) } : { body: text, paths: [] }
}
const nameOf = (p: string) => p.split(/[\\/]/).pop() || p
const isImage = (p: string) => /\.(png|jpe?g|gif|webp|bmp)$/i.test(p)

export function FileChip({ path, preview, onRemove }: { path: string; preview?: string; onRemove?: () => void }) {
  const [src, setSrc] = useState(preview || '')
  useEffect(() => {
    let live = true
    if (!preview && isImage(path)) void window.hub.image(path).then((u) => { if (live && u) setSrc(u) })
    return () => { live = false }
  }, [path, preview])
  return (
    <div data-file title={path} className="relative flex items-center gap-2 rounded-lg border border-dark-line bg-dark px-2 py-1.5 max-w-[240px]">
      {src ? <img src={src} alt="" className="w-12 h-12 rounded object-cover shrink-0" /> : <FileText size={18} className="text-gray-400 shrink-0" />}
      <span className="text-xs text-gray-300 truncate">{nameOf(path)}</span>
      {onRemove && (
        <button type="button" onClick={onRemove} title="Remove" className="shrink-0 text-gray-500 hover:text-white"><X size={14} /></button>
      )}
    </div>
  )
}
