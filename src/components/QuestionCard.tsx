import { CircleHelp } from 'lucide-react'
import { useHub } from '../store'
import type { Question } from '../../shared/types'

/** A question the session shows in its (hidden) window, with its choices as buttons. */
export default function QuestionCard({ question, busy }: { question: Question; busy: boolean }) {
  const answer = useHub((s) => s.answer)
  return (
    <div data-question className="my-3 rounded-xl border border-amber-500/40 bg-amber-500/5 p-4">
      <div className="flex items-center gap-2 text-xs font-medium text-amber-400 mb-2"><CircleHelp size={14} /> The session is asking</div>
      {question.text && <div className="text-sm text-gray-200 whitespace-pre-wrap break-words mb-3">{question.text}</div>}
      <div className="flex flex-col gap-2">
        {question.options.map((o) => (
          <button key={o.index} disabled={busy} onClick={() => void answer(o.index)}
            className="text-left rounded-lg border border-dark-line bg-dark-card hover:border-primary/60 hover:bg-primary/10 disabled:opacity-50 px-3 py-2">
            <div className="text-sm text-gray-100">{o.label}</div>
            {o.detail && <div className="text-xs text-gray-500">{o.detail}</div>}
          </button>
        ))}
      </div>
      <div className="text-xs text-gray-500 mt-2">For anything else, press Show window and answer there.</div>
    </div>
  )
}
