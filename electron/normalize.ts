// One history line (or one live SDK message: same shape) -> the items the chat shows.
import type { Item } from '../shared/types'

const MAX_TEXT = 20_000     // longest tool input / result sent to the page

function clip(s: string, max = MAX_TEXT): string {
  return s.length > max ? s.slice(0, max) + `\n… (${s.length - max} more characters)` : s
}

/** Text a person typed, without the wrappers Claude Code adds around it; '' = nothing to show. */
function userText(raw: string): string {
  let t = raw.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim()
  const cmd = /^<command-name>([\s\S]*?)<\/command-name>/.exec(t) || /<command-name>([\s\S]*?)<\/command-name>/.exec(t)
  if (cmd && t.startsWith('<command-')) {
    const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(t)
    return (cmd[1].trim() + ' ' + (args ? args[1].trim() : '')).trim()
  }
  if (/^<(local-command-|task-notification|bash-|user-prompt-submit-hook)/.test(t)) return ''
  t = t.replace(/<\/?pasted_content[^>]*>/g, '').trim()       // the closing tag carries the id too
  return t.trim()
}

function resultText(c: unknown): string {
  if (typeof c === 'string') return c
  if (!Array.isArray(c)) return ''
  return c.map((b: any) => (b?.type === 'text' ? b.text : b?.type === 'image' ? '[image]' : '')).filter(Boolean).join('\n')
}

/** The one line that says what a tool call does. */
function toolSummary(input: any): string {
  if (!input || typeof input !== 'object') return ''
  const v = input.command ?? input.file_path ?? input.path ?? input.pattern ?? input.url ?? input.query ?? input.description
    ?? input.prompt ?? input.skill ?? Object.values(input).find((x) => typeof x === 'string')
  const s = typeof v === 'string' ? v : ''
  return s.replace(/\s+/g, ' ').slice(0, 160)
}

export function normalize(j: any, key: string): Item[] {
  if (!j || typeof j !== 'object') return []
  if (j.isSidechain || j.parent_tool_use_id) return []          // a sub-agent's own conversation
  const ts: string | undefined = typeof j.timestamp === 'string' ? j.timestamp : undefined
  const content = j.message?.content

  if (j.type === 'user') {
    if (j.isMeta) return []
    if (j.isCompactSummary) return [{ kind: 'note', id: key, tone: 'info', text: 'The conversation before this point was summarized to save space.' }]
    if (typeof content === 'string') {
      const t = userText(content)
      return t ? [{ kind: 'user', id: key, text: t, ts }] : []
    }
    if (!Array.isArray(content)) return []
    const out: Item[] = []
    let text = ''
    let images = 0
    content.forEach((b: any, i: number) => {
      if (b?.type === 'text') text += (text ? '\n' : '') + b.text
      else if (b?.type === 'image') images++
      else if (b?.type === 'tool_result') {
        out.push({ kind: 'result', id: `${key}:${i}`, toolId: String(b.tool_use_id), text: clip(resultText(b.content)), isError: !!b.is_error })
      }
    })
    const t = userText(text)
    if (t || (images && !out.length)) out.unshift({ kind: 'user', id: key, text: t, ts, ...(images ? { images } : {}) })
    return out
  }

  if (j.type === 'assistant') {
    if (!Array.isArray(content)) return []
    const out: Item[] = []
    content.forEach((b: any, i: number) => {
      if (b?.type === 'text' && typeof b.text === 'string' && b.text.trim()) out.push({ kind: 'assistant', id: `${key}:${i}`, text: b.text, ts })
      else if (b?.type === 'thinking' && typeof b.thinking === 'string' && b.thinking.trim()) out.push({ kind: 'thinking', id: `${key}:${i}`, text: clip(b.thinking) })
      else if (b?.type === 'tool_use') {
        out.push({ kind: 'tool', id: String(b.id), name: String(b.name), summary: toolSummary(b.input), input: clip(JSON.stringify(b.input ?? {}, null, 2)) })
      }
    })
    return out
  }

  if (j.type === 'system' && j.subtype === 'compact_boundary') {
    return [{ kind: 'note', id: key, tone: 'info', text: 'Conversation compacted.' }]
  }
  return []
}


// ---- Codex: ~/.codex/sessions/.../rollout-*.jsonl, lines {type, payload}

function codexText(content: unknown, kind: string): string {
  if (!Array.isArray(content)) return ''
  return content.map((b: any) => (b?.type === kind && typeof b.text === 'string' ? b.text : '')).filter(Boolean).join('\n')
}

function codexOutput(o: unknown): { text: string; isError: boolean } {
  let text = typeof o === 'string' ? o : JSON.stringify(o ?? '')
  let isError = false
  try {
    const j = JSON.parse(text)
    if (j && typeof j === 'object' && 'output' in j) {
      text = String(j.output)
      isError = typeof j.metadata?.exit_code === 'number' && j.metadata.exit_code !== 0
    }
  } catch { /* plain text */ }
  return { text: clip(text), isError }
}

export function normalizeCodex(j: any, key: string): Item[] {
  const p = j?.payload
  if (!p || typeof p !== 'object') return []
  const ts: string | undefined = typeof j.timestamp === 'string' ? j.timestamp : undefined
  if (j.type === 'compacted') return [{ kind: 'note', id: key, tone: 'info', text: 'The conversation before this point was summarized to save space.' }]
  if (j.type !== 'response_item') return []
  switch (p.type) {
    case 'message': {
      if (p.role === 'user') {
        // a picture: Codex puts <image ...> and </image> text parts around the image itself, and [Image #1] where its path was
        const parts: any[] = Array.isArray(p.content) ? p.content : []
        const images = parts.filter((c) => c?.type === 'input_image').length
        let t = codexText(parts.filter((c) => !(c?.type === 'input_text' && /^<\/?image[ >]/.test(String(c.text ?? '')))), 'input_text').trim()
        if (images) t = t.replace(/\n*Attached files?:\n(\[Image #\d+\]\s*)+$/, '').replace(/\[Image #\d+\]/g, '').trim()
        if (t.startsWith('<')) return []                                                  // <environment_context> and the like
        return t || images ? [{ kind: 'user', id: key, text: t, ts, ...(images ? { images } : {}) }] : []
      }
      if (p.role === 'assistant') {
        const t = codexText(p.content, 'output_text')
        return t.trim() ? [{ kind: 'assistant', id: key, text: t, ts }] : []
      }
      return []
    }
    case 'reasoning': {
      const t = Array.isArray(p.summary) ? p.summary.map((x: any) => x?.text || '').filter(Boolean).join('\n\n') : ''
      return t.trim() ? [{ kind: 'thinking', id: key, text: clip(t) }] : []
    }
    case 'function_call': {
      let input: any = p.arguments
      try { input = JSON.parse(p.arguments) } catch { /* not JSON */ }
      const summary = typeof input === 'object' ? toolSummary(Array.isArray(input?.command) ? { command: input.command.join(' ') } : input) : String(input).slice(0, 160)
      return [{ kind: 'tool', id: String(p.call_id), name: String(p.name), summary, input: clip(typeof input === 'string' ? input : JSON.stringify(input, null, 2)) }]
    }
    case 'custom_tool_call':
      return [{ kind: 'tool', id: String(p.call_id), name: String(p.name), summary: String(p.input ?? '').replace(/\s+/g, ' ').slice(0, 160), input: clip(String(p.input ?? '')) }]
    case 'function_call_output':
    case 'custom_tool_call_output': {
      const o = codexOutput(p.output)
      return [{ kind: 'result', id: key, toolId: String(p.call_id), text: o.text, isError: o.isError }]
    }
    case 'web_search_call':
      return [{ kind: 'tool', id: key, name: 'web_search', summary: String(p.action?.query ?? '').slice(0, 160), input: clip(JSON.stringify(p.action ?? {}, null, 2)), result: '' }]
    default:
      return []
  }
}
