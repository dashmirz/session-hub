// Shapes shared by the main process (electron/) and the page (src/).

export type Tool = 'claude' | 'codex'

/** A session that is running right now. */
export interface RunInfo {
  pid: number
  status: 'idle' | 'busy' | 'waiting' | 'running'   // waiting = it asked something; running = alive, activity unknown
  rc: boolean            // Remote Control connected (Claude)
  ownWindow: boolean     // has its own console window (false: inside VS Code or another program)
  hidden: boolean        // that window is hidden
  host: string           // the program it runs inside when it has no own window, e.g. "code"
  canType: boolean       // the app can type into it
}

export interface SessionInfo {
  key: string            // "<tool>:<id>"
  tool: Tool
  id: string
  title: string
  cwd: string
  mtime: number          // ms
  size: number           // bytes of history
  run: RunInfo | null
  reopen: boolean        // ticked: the app opens it again when it starts and finds it not running (after a restart)
}

/** One thing shown in the chat. `result` never reaches the screen on its own: it is merged into its tool. */
export type Item =
  | { kind: 'user'; id: string; text: string; ts?: string; images?: number }
  | { kind: 'assistant'; id: string; text: string; ts?: string }
  | { kind: 'thinking'; id: string; text: string }
  | { kind: 'tool'; id: string; name: string; summary: string; input: string; result?: string; isError?: boolean }
  | { kind: 'result'; id: string; toolId: string; text: string; isError: boolean }
  | { kind: 'note'; id: string; text: string; tone: 'info' | 'error' }

/** A piece of a history file: items of the complete lines between byte `start` and byte `end`. */
export interface HistoryChunk {
  items: Item[]
  start: number
  end: number
}

export interface LaunchOptions {
  fullAccess: boolean
  remoteControl: boolean   // Claude only
  hidden: boolean
}

/** A question the session shows in its window: a list of choices. `index` is the choice's place in that list. */
export interface Question {
  text: string
  options: { index: number; label: string; detail: string }[]
}

/** A message found by the search in one chat, newest first. */
export interface SearchHit { id: string; kind: 'user' | 'assistant'; ts?: string; before: string; match: string; after: string; text: string }

export interface NewSession { tool: Tool; cwd: string; name: string }

export interface EnvInfo {
  claude: string | null
  codex: string | null
  home: string
  version: string
}

/** One line of the setup check. missing = sessions can't work; warn = works, but needs attention; optional = only for Codex. */
export type SetupFix = 'login-claude' | 'accept-full' | 'login-codex'
export interface SetupCheck {
  id: 'claude' | 'claude-login' | 'full-access' | 'codex' | 'codex-login'
  title: string
  state: 'ok' | 'warn' | 'missing' | 'optional'
  detail: string
  fix?: SetupFix
}

export interface HubApi {
  env(): Promise<EnvInfo>
  setup(): Promise<SetupCheck[]>
  /** Opens a visible console window where the owner signs in or accepts the warning. */
  setupFix(fix: SetupFix): Promise<void>
  listSessions(): Promise<SessionInfo[]>
  history(key: string, range?: { before?: number; after?: number }): Promise<HistoryChunk>
  /** Types a message into the session; starts (resumes) it first when it is not running. */
  send(key: string, text: string, o: LaunchOptions): Promise<void>
  /** Starts a new session and types its first message. Resolves with the new session's key. */
  startNew(what: NewSession, text: string, o: LaunchOptions, draftKey?: string): Promise<string>
  /** The question the session (or a session that is still starting) shows in its window, if any. */
  question(key: string): Promise<Question | null>
  answer(key: string, index: number): Promise<void>
  /** Opens (resumes) sessions without sending anything. Resolves with the titles that could not be opened. */
  open(keys: string[], o: LaunchOptions): Promise<string[]>
  interrupt(key: string): Promise<void>            // Escape: stop the turn, the session stays
  showWindow(key: string, show: boolean): Promise<boolean>
  stopSession(key: string): Promise<void>
  rename(key: string, name: string): Promise<void>
  remove(key: string): Promise<void>               // to the Recycle Bin
  pickFolder(start?: string): Promise<string | null>
  /** Tells the owner outside the window: a Windows notification and a flashing taskbar button (only when the window is not in front). */
  notify(title: string, body: string, key: string): Promise<void>
  /** The owner clicked a notification: show that session. */
  onShowSession(cb: (key: string) => void): void
  setReopen(key: string, on: boolean): Promise<void>
  /** Does the app start by itself when the owner signs in to Windows? `set` changes it. */
  startAtSignIn(set?: boolean): Promise<boolean>
  /** Searches the whole history of one session (not only what is loaded). */
  search(key: string, query: string): Promise<SearchHit[]>
  /** Files for a message: the session gets their paths and reads them itself. */
  pickFiles(): Promise<string[]>
  pathOf(file: File): string                                   // '' for a pasted picture that is not a file on disk
  saveAttachment(name: string, data: ArrayBuffer): Promise<string>
  image(path: string): Promise<string | null>                  // a picture as a data: URL, for showing it
}
