import { MessagesSquare, ShieldCheck, TriangleAlert } from 'lucide-react'
import { useHub } from '../store'

export default function Titlebar() {
  const sessions = useHub((s) => s.sessions)
  const running = sessions.filter((s) => s.run).length
  const busy = sessions.filter((s) => s.run?.status === 'busy').length
  const waiting = sessions.filter((s) => s.run?.status === 'waiting').length
  const setup = useHub((s) => s.setup)
  const bad = setup.some((c) => c.state === 'missing')
  const warn = setup.some((c) => c.state === 'warn')
  return (
    <header className="drag h-10 shrink-0 flex items-center gap-2 pl-4 pr-[150px] border-b border-dark-line select-none">
      <MessagesSquare size={16} className="text-primary" />
      <span className="text-sm font-semibold text-white">Session Hub</span>
      <span className="text-xs text-gray-500 ml-2">
        {sessions.length} sessions · {running} running{busy > 0 && ` · ${busy} working`}{waiting > 0 && <span className="text-amber-400"> · {waiting} waiting for you</span>}
      </span>
      <button data-setup onClick={() => useHub.getState().setSetupOpen(true)} title="Check that Claude Code and Codex are installed and signed in"
        className={`no-drag ml-auto h-7 px-2.5 rounded-md text-xs flex items-center gap-1.5 hover:bg-white/5 ${bad ? 'text-red-400' : warn ? 'text-amber-400' : 'text-gray-400'}`}>
        {bad || warn ? <TriangleAlert size={14} /> : <ShieldCheck size={14} />}
        {bad ? 'Setup needed' : warn ? 'Setup: 1 thing to look at'.replace('1 thing', setup.filter((c) => c.state === 'warn').length === 1 ? '1 thing' : setup.filter((c) => c.state === 'warn').length + ' things') : 'Setup'}
      </button>
    </header>
  )
}
