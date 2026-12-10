// First-run check: is everything there that a session needs to start without asking a question in a hidden window?
// Only facts are read (file exists, a date, a yes/no setting); no token or key ever leaves this file.
import { promises as fs } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import type { SetupCheck } from '../shared/types'
import { findClaude, findCodex } from './launcher'

const HOME = os.homedir()
const json = async (file: string): Promise<any> => { try { return JSON.parse(await fs.readFile(file, 'utf8')) } catch { return null } }
const DAY = 86_400_000

export async function setupChecks(): Promise<SetupCheck[]> {
  const out: SetupCheck[] = []
  const claude = await findClaude()
  out.push(claude
    ? { id: 'claude', title: 'Claude Code installed', state: 'ok', detail: claude }
    : { id: 'claude', title: 'Claude Code is not installed', state: 'missing',
        detail: 'Install it in PowerShell with:  irm https://claude.ai/install.ps1 | iex   then press Check again.' })

  if (claude) {
    const oauth = (await json(path.join(HOME, '.claude', '.credentials.json')))?.claudeAiOauth
    const until = typeof oauth?.refreshTokenExpiresAt === 'number' ? oauth.refreshTokenExpiresAt : 0
    const days = until ? Math.floor((until - Date.now()) / DAY) : null
    if (oauth?.refreshToken && (days === null || days >= 0)) {
      const soon = days !== null && days <= 5
      out.push({ id: 'claude-login', title: soon ? `Claude login ends in ${days === 0 ? 'less than a day' : days === 1 ? '1 day' : days + ' days'}` : 'Signed in to Claude',
        state: soon ? 'warn' : 'ok', fix: soon ? 'login-claude' : undefined,
        detail: soon ? 'Sign in again before it ends: press the button, type /login in the window that opens, then close it.'
          : `Plan: ${oauth.subscriptionType || 'unknown'}. Remote Control needs this claude.ai sign-in.` })
    } else if (process.env.ANTHROPIC_API_KEY) {
      out.push({ id: 'claude-login', title: 'Claude uses an API key', state: 'warn', fix: 'login-claude',
        detail: 'Sessions work, but Remote Control needs a claude.ai sign-in: press the button and type /login.' })
    } else {
      out.push({ id: 'claude-login', title: oauth ? 'Claude login has ended' : 'Not signed in to Claude', state: 'missing', fix: 'login-claude',
        detail: 'Press the button and follow the sign-in in the window that opens (type /login if it does not start by itself), then close it.' })
    }
    const accepted = (await json(path.join(HOME, '.claude', 'settings.json')))?.skipDangerousModePermissionPrompt === true
    out.push(accepted
      ? { id: 'full-access', title: 'Full access warning accepted', state: 'ok', detail: 'Sessions with Full access start without a question.' }
      : { id: 'full-access', title: 'Full access warning not accepted yet', state: 'warn', fix: 'accept-full',
          detail: 'Claude asks once whether you accept Full access mode. A hidden session would wait on that question: press the button, accept in the window, then close it.' })
  }

  const codex = await findCodex()
  if (!codex) {
    out.push({ id: 'codex', title: 'Codex is not installed', state: 'optional', detail: 'Only needed for Codex sessions. Install with:  npm install -g @openai/codex' })
  } else {
    out.push({ id: 'codex', title: 'Codex installed', state: 'ok', detail: codex })
    const signedIn = await fs.stat(path.join(HOME, '.codex', 'auth.json')).then(() => true, () => false)
    out.push(signedIn
      ? { id: 'codex-login', title: 'Signed in to Codex', state: 'ok', detail: '' }
      : { id: 'codex-login', title: 'Not signed in to Codex', state: 'optional', fix: 'login-codex', detail: 'Only needed for Codex sessions. Press the button and follow the sign-in.' })
  }
  return out
}
