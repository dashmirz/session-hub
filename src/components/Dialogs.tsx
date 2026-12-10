import { useEffect, useState } from 'react'
import { useHub } from '../store'

/** Rename, and the two questions the app asks before acting: Stop and Delete. */
export default function Dialogs() {
  const ask = useHub((s) => s.ask)
  const sessions = useHub((s) => s.sessions)
  const { setAsk, rename, remove, stopSessions } = useHub.getState()
  const [name, setName] = useState('')
  const targets = ask ? sessions.filter((s) => ask.keys.includes(s.key)) : []
  const firstTitle = targets[0]?.title ?? ''

  useEffect(() => { if (ask?.type === 'rename') setName(firstTitle) }, [ask, firstTitle])
  if (!ask || !targets.length) return null
  const close = () => setAsk(null)
  const list = (
    <ul className="max-h-48 overflow-auto text-sm text-gray-300 mb-4 space-y-0.5">
      {targets.map((s) => <li key={s.key} className="truncate">· {s.title}</li>)}
    </ul>
  )

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center" onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}
      onKeyDown={(e) => { if (e.key === 'Escape') close() }}>
      <form className="w-[480px] bg-dark-lighter border border-dark-line rounded-xl shadow-2xl p-5"
        onSubmit={(e) => {
          e.preventDefault()
          if (ask.type === 'rename') { if (name.trim()) void rename(ask.keys[0], name) }
          else if (ask.type === 'delete') void remove(ask.keys)
          else void stopSessions(ask.keys)
        }}>
        {ask.type === 'rename' && (
          <>
            <h2 className="text-base font-semibold text-white mb-3">Rename session</h2>
            <input value={name} onChange={(e) => setName(e.target.value.slice(0, 60))} autoFocus onFocus={(e) => e.currentTarget.select()}
              className="w-full h-9 bg-dark-card border border-dark-line rounded-lg px-3 text-sm text-gray-100 outline-none focus:border-primary/60 mb-4" />
          </>
        )}
        {ask.type === 'delete' && (
          <>
            <h2 className="text-base font-semibold text-white mb-1">Delete {targets.length > 1 ? `${targets.length} sessions` : 'this session'}?</h2>
            <p className="text-xs text-gray-500 mb-3">The history goes to the Recycle Bin; you can restore it from there.</p>
            {list}
          </>
        )}
        {ask.type === 'stop' && (
          <>
            <h2 className="text-base font-semibold text-white mb-1">Stop {targets.length > 1 ? `${targets.length} sessions` : 'this session'}?</h2>
            <p className="text-xs text-gray-500 mb-3">Anything it is doing right now is cut off. The history is kept and the session can be opened again.</p>
            {list}
          </>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={close} className="h-9 px-4 rounded-lg text-sm text-gray-300 hover:bg-white/5">Cancel</button>
          <button type="submit" autoFocus={ask.type !== 'rename'}
            className={`h-9 px-4 rounded-lg text-sm font-medium text-white ${ask.type === 'rename' ? 'bg-primary hover:bg-primary-dark' : 'bg-red-600 hover:bg-red-700'}`}>
            {ask.type === 'rename' ? 'Rename' : ask.type === 'delete' ? 'Move to Recycle Bin' : 'Stop'}
          </button>
        </div>
      </form>
    </div>
  )
}
