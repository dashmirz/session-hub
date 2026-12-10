import { useEffect, useState } from 'react'
import { CircleCheck, CircleAlert, CircleX, CircleDashed } from 'lucide-react'
import { useHub } from '../store'
import type { SetupCheck, SetupFix } from '../../shared/types'

const icon = (c: SetupCheck) =>
  c.state === 'ok' ? <CircleCheck size={18} className="text-emerald-400" />
  : c.state === 'warn' ? <CircleAlert size={18} className="text-amber-400" />
  : c.state === 'missing' ? <CircleX size={18} className="text-red-400" />
  : <CircleDashed size={18} className="text-gray-500" />

const fixLabel: Record<SetupFix, string> = { 'login-claude': 'Sign in', 'accept-full': 'Open to accept', 'login-codex': 'Sign in' }

/** The setup check: what is installed and signed in, and a button for each step only a person can do. */
export default function SetupDialog() {
  const open = useHub((s) => s.setupOpen)
  const checks = useHub((s) => s.setup)
  const { setSetupOpen, checkSetup } = useHub.getState()
  const [error, setError] = useState('')
  const [opened, setOpened] = useState(false)
  const [atSignIn, setAtSignIn] = useState(false)
  useEffect(() => { if (open) void window.hub.startAtSignIn().then(setAtSignIn, () => {}) }, [open])
  if (!open) return null
  const close = () => { setSetupOpen(false); setError(''); setOpened(false) }
  const blocked = checks.some((c) => c.state === 'missing')
  const fix = async (f: SetupFix) => {
    setError('')
    try { await window.hub.setupFix(f); setOpened(true) } catch (e) { setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)) }
  }

  return (
    <div data-setup-dialog className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center" onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}
      onKeyDown={(e) => { if (e.key === 'Escape') close() }}>
      <div className="w-[560px] bg-dark-lighter border border-dark-line rounded-xl shadow-2xl p-5">
        <h2 className="text-base font-semibold text-white mb-1">Setup check</h2>
        <p className="text-xs text-gray-500 mb-4">
          {blocked ? 'Something a session needs is missing. Fix the red lines, then press Check again.' : 'What sessions need on this computer.'}
        </p>
        <ul className="space-y-3 mb-4">
          {checks.map((c) => (
            <li key={c.id} className="flex items-start gap-3">
              <span className="mt-0.5 shrink-0">{icon(c)}</span>
              <div className="min-w-0 flex-1">
                <div className="text-sm text-gray-100">{c.title}</div>
                {c.detail && <div className="text-xs text-gray-500 break-words select-text">{c.detail}</div>}
              </div>
              {c.fix && (
                <button onClick={() => void fix(c.fix!)} className="shrink-0 h-8 px-3 rounded-lg text-xs font-medium text-white bg-primary hover:bg-primary-dark">{fixLabel[c.fix]}</button>
              )}
            </li>
          ))}
        </ul>
        <label data-sign-in className="flex items-start gap-3 mb-4 pt-3 border-t border-dark-line cursor-pointer">
          <input type="checkbox" checked={atSignIn} className="mt-1 accent-[#2196F3]"
            onChange={(e) => { setError(''); void window.hub.startAtSignIn(e.target.checked).then(setAtSignIn, (x) => setError(String(x?.message || x).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))) }} />
          <span>
            <span className="block text-sm text-gray-100">Start Session Hub when I sign in to Windows</span>
            <span className="block text-xs text-gray-500">Together with the "Reopen after restart" tick on a session: after a restart, sign in and the ticked sessions come back by themselves.</span>
          </span>
        </label>
        {opened && <p className="text-xs text-gray-400 mb-3">A window opened for that step. Finish it there, close the window, then press Check again.</p>}
        {error && <p className="text-xs text-red-400 mb-3">{error}</p>}
        <div className="flex justify-end gap-2">
          <button onClick={() => { setOpened(false); void checkSetup() }} className="h-9 px-4 rounded-lg text-sm text-gray-300 hover:bg-white/5">Check again</button>
          <button onClick={close} autoFocus className="h-9 px-4 rounded-lg text-sm font-medium text-white bg-primary hover:bg-primary-dark">Close</button>
        </div>
      </div>
    </div>
  )
}
