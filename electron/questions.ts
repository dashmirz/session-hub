// Finds a question Claude Code (or Codex) is showing in its console: a list of choices with a cursor and a footer
// like "enter to select · esc to cancel". Works on the plain text of the screen, so it survives small layout changes.
import type { Question } from '../shared/types'

const RULE = /^\s*─{20,}/
const SKIP = /^(type something|chat about this)/i     // choices that need typing in the window itself

export function parseQuestion(screen: string): (Question & { cursor: number; count: number }) | null {
  const lines = screen.split('\n').map((l) => l.replace(/\s+$/, ''))
  let end = lines.length - 1
  while (end >= 0 && (!lines[end] || RULE.test(lines[end]))) end--
  if (end < 2 || !/esc to cancel/i.test(lines[end]) || !/enter to/i.test(lines[end])) return null
  let top = end - 1
  while (top >= 0 && !RULE.test(lines[top])) top--
  const block = lines.slice(top + 1, end)
  const at = block.findIndex((l) => /^\s*❯\s/.test(l))
  if (at === -1) return null

  const all: { label: string; detail: string }[] = []
  let cursor = 0
  let first = at
  if (/^\s*❯\s*\d+\.\s/.test(block[at])) {
    const opt = /^\s*(❯\s*)?\d+\.\s+(.*)$/
    first = block.findIndex((l) => opt.test(l))
    for (let i = first; i < block.length; i++) {
      const m = opt.exec(block[i])
      if (m) { if (m[1]) cursor = all.length; all.push({ label: m[2].trim(), detail: '' }) }
      else if (block[i].trim() && all.length) all[all.length - 1].detail = (all[all.length - 1].detail + ' ' + block[i].trim()).trim()
    }
  } else {
    const indent = block[at].indexOf('❯') + 2
    const isOpt = (l: string | undefined) => !!l && l.length > indent && l[indent] !== ' ' && /^[\s❯]*$/.test(l.slice(0, indent))
    while (first > 0 && isOpt(block[first - 1])) first--
    for (let i = first; i < block.length && isOpt(block[i]); i++) { if (i === at) cursor = all.length; all.push({ label: block[i].slice(indent).trim(), detail: '' }) }
  }
  if (all.length < 2) return null
  const text = block.slice(0, first).map((l) => l.trim()).filter(Boolean).join('\n')
  return { text, cursor, count: all.length, options: all.map((o, index) => ({ index, ...o })).filter((o) => !SKIP.test(o.label)) }
}
