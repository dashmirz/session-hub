# Session Hub

A Windows desktop app for chatting with the **Claude Code** and **Codex** sessions on your computer, without a
terminal and without VS Code. Sessions are listed on the side, the conversation is in the middle.

![The chat with a session, the session list on the right](docs/chat.png)

Session Hub does not replace Claude Code or Codex and does not talk to any API itself. Every session is the normal
`claude` or `codex` program, running in its own (usually hidden) console window with your own login. The app reads
the session's history file and types your messages into that console. Because the session is the real program:

- **Remote Control keeps working.** The same session can be used from the app and from your phone at the same time.
- **Closing the app closes nothing.** Sessions keep running; open the app again and they are still there.
- **Sessions started elsewhere show up too**, for example one you started in a terminal.

> Session Hub is an independent project. It is not affiliated with, endorsed by or supported by Anthropic or OpenAI.
> "Claude" and "Codex" are trademarks of their owners.

## What it does

- **Session list:** Claude and Codex sessions, last used first, with search and an All / Claude / Codex filter.
  A green dot means running (pulsing while it works), an amber dot means it is waiting for you.
- **Chat:** the history with tool calls and thinking folded away. Long histories open at once, because only pieces
  of the file are read; "Load earlier messages" reads further back.
- **Send:** types the message into the session. A stopped session is resumed first. You can send while Claude is
  working; Claude queues the message.
- **Questions as buttons:** when a session asks a multiple-choice question, or asks whether it may trust a folder,
  the chat shows the choices as buttons.
- **Pictures and files:** the + button, paste a screenshot, or drop files on the message box.
- **Search in a chat** (Ctrl+F): searches the whole history file, including the part that is not loaded.
- **New, Open, Stop, Rename, Delete:** delete moves the history to the Recycle Bin, and only for a stopped session.
  Tick boxes on the rows act on several sessions at once.
- **Reopen after restart:** tick a session, switch on "Start Session Hub when I sign in to Windows" in Setup, and
  ticked sessions come back after a restart as soon as you sign in.
- **Done / asks marks and notifications:** a session that finishes or asks something while you are looking elsewhere
  gets a mark on its row, and a Windows notification if the app is not in front.
- **Setup check:** tells you whether Claude Code and Codex are installed and signed in, and warns a few days before
  the Claude login ends. It reads facts only (a file exists, a date, a yes/no setting), never a token.

| Search in a chat | New session |
|---|---|
| ![Search panel with two results](docs/search.png) | ![New session dialog](docs/new-session.png) |

The pictures show invented demo sessions (`scripts/screenshots.cjs` makes them).

### "Sessions open with"

Three switches at the bottom of the list decide how the app starts a session. They are remembered.

| Switch | Default | Meaning |
|---|---|---|
| **Full access** | off | Starts Claude with `--dangerously-skip-permissions` and Codex with `--dangerously-bypass-approvals-and-sandbox`. The session then runs commands and changes files **without asking**. Turn it on only if you understand that. |
| **Remote Control** | on | Starts Claude with `--remote-control`, so the session can be reached from the Claude apps. |
| **Hidden** | on | The session's console window is hidden. "Show window" in the chat header brings it up. |

## Install

64-bit Windows. Tested on Windows Server 2022 and Windows 11.

1. Install [Claude Code](https://claude.com/claude-code) and sign in (`claude`, then `/login`). Codex is optional.
2. Download `Session Hub Setup <version>.exe` from the Releases page and run it.

The installer is not code-signed, so Windows SmartScreen warns on the first run ("More info", then "Run anyway").
It installs for the current user only and needs no administrator rights.

## Limits

- Windows only.
- Replies appear message by message, not word by word.
- A question that needs typed text is not shown as a card; press "Show window" and answer in the console.
  Permission questions (Allow / Deny) and Codex questions have not been tested as cards.
- **Codex:** only sessions started or resumed from this app show as running, because Codex keeps no list of running
  sessions. Codex also names a session itself after the first message, which can replace the name you gave.
- A session that runs inside another program (the VS Code terminal, for example) can be read but not typed into.
- The history files are internal formats of Claude Code and Codex. An update of either can change them; then
  `electron/normalize.ts` and `electron/sessions.ts` need a fix.

## Build from source

Needs Node.js 20 or later.

```powershell
npm install
npm run build        # after every code change
npx electron .       # or double-click "Session Hub.bat"
npm run installer    # builds release\Session Hub Setup <version>.exe
```

## Tests

The tests start real sessions with your own login and send a handful of short messages, so they use a little of
your subscription. No window appears.

```powershell
npm test                          # plumbing: start a hidden Claude session, type, read the reply, stop
node scripts/test-win.mjs codex   # the same for Codex

# the whole interface with the window hidden; screenshots go to .test-out\
$env:SESSION_HUB_HIDDEN = '1'
$env:SESSION_HUB_TEST = (Resolve-Path scripts\ui-test.cjs).Path
node_modules\electron\dist\electron.exe . > .test-out\run.log 2>&1
```

The interface test creates a Claude and a Codex session in a temporary folder and walks through sending, a pasted
picture, search, stopping a turn, a question card, rename, the reopen tick, stop, resume and delete. It uses its own
profile, so it can run while the real app is open. Write its output to a file as shown; piped through another
program it does not end, because the hidden sessions keep the pipe open.

## How it works

Electron + React + Vite + Tailwind + zustand, and [koffi](https://koffi.dev) for the few Windows calls (no compiler
needed).

| Path | What |
|---|---|
| `electron/main.ts` | window, IPC, starting / resuming / sending / rename / delete |
| `electron/launcher.ts` | finds `claude` and `codex`, builds the command lines, starts consoles, show / hide / stop |
| `electron/typer.ts` | built as its own file: types into a console and reads its screen. Runs as a short-lived separate process, because a process attached to a console dies with it |
| `electron/win.ts` | process tree, console windows and console start through koffi |
| `electron/questions.ts` | finds a question (choices, cursor) in the text of a console screen |
| `electron/sessions.ts` | lists sessions, reads history in pieces, search |
| `electron/normalize.ts` | one history line to the items the chat shows (Claude and Codex formats) |
| `electron/setup.ts` | the setup check |
| `src/` | the page |
| `scripts/` | the tests and the icon generator |

Details worth knowing:

- **Start:** `conhost.exe powershell.exe -NoExit -NoProfile -Command "..."`, created with `CreateProcess` and
  `CREATE_NEW_CONSOLE`. `conhost.exe` forces the classic console on Windows 11 too. Node's own `spawn()` cannot ask
  for a new console, and without one the console closes at once on Windows 11.
- **Ready to type:** a Claude session is typed into only after it appears in `~/.claude/sessions/<pid>.json`.
  Codex has no such signal, so the app waits until its screen shows an input line.
- **Typing:** `AttachConsole` + `WriteConsoleInput`. One line is the characters and Enter; several lines are a
  bracketed paste for Claude and Ctrl+J between lines for Codex.
- **Stop a turn:** Escape, then Ctrl+C a moment later. Claude puts an interrupted message back into its input box;
  without the Ctrl+C the next message would be glued to it.
- **Questions:** Claude sets `status: "waiting"` in its running file while it asks. Only then the app reads the
  console screen, looks for a list with a cursor above a line like "enter to select · esc to cancel", and answers
  with arrow keys and Enter.
- **Files in a message** travel as text: a last block `Attached file(s):` with one quoted path per line. The session
  reads the file itself.
- **Rename:** a running Claude session gets `/rename <name>` typed in; a stopped one gets a title line appended to
  its history; Codex gets a line in its session index.
- **Packaging:** without asar on purpose, because the typing helper runs as its own process from a real file.

## License

[MIT](LICENSE)
