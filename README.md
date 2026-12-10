# Session Hub

A desktop chat app for the Claude Code and Codex sessions on this computer: sessions listed on the right, the
conversation in the middle. It does everything the Session Launcher does (`C:\tools\SESSION_LAUNCHER.md`) and adds
the chat, rename and delete. No terminal and no VS Code needed.

Built 2026-12-10 by session SRV_Dedicated_Main. Plan and owner rules: `C:\tools\SESSION_HUB_HANDOFF.md`.

**Status: version 0.3 works and is tested hidden.** Installer builds (`release\`); it has not been installed anywhere yet.

## How it works (the one idea)

Every session is the **normal** Claude Code or Codex program in its own classic console window, usually hidden,
exactly as the launcher starts it. That is why Remote Control works. The app:
- **reads** the session's history file and shows it, following new lines as they are written (about once a second);
- **types** your message into the session's hidden window;
- reads **who is running** from Claude's own list (`~/.claude/sessions`).

Closing the app leaves every session running. A session started anywhere (launcher, terminal) can be used from the
app, and the phone and the app can be used on the same session at the same time.

Version 0.1 used the Claude Agent SDK ("headless" Claude). It streamed word by word, but a headless session has no
Remote Control and can't be shared with a terminal, so it was replaced the same day.

## What it does

- **Session list (right):** Claude and Codex sessions, newest first; search; All / Claude / Codex filter.
  Green dot = running (pulsing = working), radio icon = Remote Control on, crossed eye = window hidden.
- **Chat (middle):** history with tool calls and thinking folded; **Load earlier messages** reads further back
  (a 550 MB history opens in milliseconds, only pieces of the file are read).
- **Send:** types the message into the session. If the session is not running, it is resumed first (takes a few
  seconds) with the options below. You can send while Claude is working; Claude queues it.
- **Stop (square button):** interrupts the turn (Escape); the session stays open.
- **New:** Claude or Codex, a folder, an optional name. The session starts with the first message.
- **Header buttons:** Open (start without sending), Show window / Hide window, Stop (asks first), Rename (pencil),
  Delete (asks first; only for a stopped session; goes to the **Recycle Bin**).
- **Questions:** when a session asks something in its window (Claude's multiple-choice questions, "do you trust this
  folder?" at start-up), the chat shows the question with its choices as buttons; a click answers it. The row gets
  an amber dot and the title bar counts sessions "waiting for you".
- **Pictures and files in a message:** the + button, paste (a screenshot from the clipboard) or drop. The session
  gets the file's path and reads it itself; the chat shows the picture. A pasted picture is saved under the app's
  data folder (`attachments\`) first.
- **Search in a chat** (Search button or Ctrl+F): searches the whole history file, also the part not loaded; a click
  on a result opens the full message.
- **Reopen after restart** (button in the chat header, small arrow icon on the row): when the app starts and a ticked
  session is not running, it opens it with the current "Sessions open with" options. Setup has a switch "Start
  Session Hub when I sign in to Windows" (off until the owner ticks it); with both, sessions come back after a
  restart as soon as the owner signs in. Nothing can come back before somebody is signed in.
- **Done / asks marks and notifications:** a session that finishes or asks something while it is not the chat in
  front gets a "done" or "asks" mark on its row until it is opened. With "Notify me" on (bottom of the list, on by
  default) and the window not in front, the taskbar button flashes and a Windows notification shows; a click on it
  opens that session. Seen at the list refresh (every 2.5 s), so a turn shorter than that can pass unmarked.
- **Tick boxes** on the rows (appear on hover): Open, Stop or Delete several sessions at once.
- **"Sessions open with"** (bottom of the list): Full access, Remote Control, Hidden. All on by default, remembered.
- **Setup** (title bar): checks that Claude Code and Codex are installed and signed in, that the Claude login is not
  about to end (warns 5 days before), and that the Full access warning was accepted once. Each step only a person
  can do has a button that opens a visible window for it. Opens by itself when something that blocks sessions is
  missing. Only facts are read (file exists, a date, a yes/no setting), never a token.

## Limits to know

- **Replies appear message by message**, not word by word.
- **Questions with typing.** A question that is a list of choices shows as a card with buttons (see below). A choice
  that needs typed text ("Type something else") is left out: press Show window for that. Permission questions
  (Allow / Deny with Full access off) use the same card but were not tested; Codex questions neither.
- **Codex:** only sessions started or resumed **from this app** show as running (Codex keeps no list of running
  sessions). Codex names a session itself after the first message, which can replace the name you gave.
  History is read from the newest file of a session only.
- A session running **inside VS Code** can be read; typing into it is untested.
- Search results open in the search panel; they do not jump to the place in the chat. Installer: not yet.

## Run it

Needs Node.js and Claude Code installed and logged in (`claude`, then `/login`). Windows only.

```powershell
cd D:\session-hub
npm install          # once
npm run build        # after every code change
.\"Session Hub.bat"  # or: npx electron .
```

**On the server never run `npm run dev` and don't open the window from a Claude session** (the server is reached
over RDP; only the owner opens windows). Test hidden instead.

## Installer

```powershell
npm run installer    # builds the app, then release\Session Hub Setup <version>.exe (about 100 MB)
npm run icon         # only when the icon should change: redraws build\icon.ico and icon.png (scripts\make-icon.cjs)
```

The installer puts Session Hub in the user's own programs (no administrator needed), with a Start menu entry, a
desktop shortcut and an uninstaller. It is not code-signed, so Windows SmartScreen warns on first run ("More info",
"Run anyway"). The other computer needs Claude Code (and Codex, if wanted) installed and signed in; the Setup check
in the app says what is missing. Packaged without asar on purpose: the typing helper runs as its own process from
`resources\app\dist-electron\typer.js`. Hidden test runs work only from the source folder, not in the installed app.

## Test it (no window appears)

```powershell
npm test             # plain Node: start a hidden Claude session, find its window, type, read the reply, stop
node scripts/test-win.mjs codex

# the whole interface, window hidden, screenshots in .test-out\
$env:SESSION_HUB_HIDDEN='1'; $env:SESSION_HUB_TEST='D:\session-hub\scripts\ui-test.cjs'
node_modules\electron\dist\electron.exe . > .test-out\run.log 2>&1
```

The interface test starts a new Claude and a new Codex session in `%TEMP%\session-hub-test-proj`, chats, stops a
turn, renames (running and stopped), stops, resumes by sending, and deletes both (Recycle Bin). It uses its own
profile, so it runs while the real app is open. It sends a handful of short messages on the owner's subscriptions.
Don't pipe its output through another program: the hidden sessions keep the pipe open. If `npm test` is used,
delete the leftover `hub-win-test` session afterwards (in the app).

Last full run 2026-12-10: all checks passed.

## How it is built

Electron 39 + React 18 + Vite 7 + Tailwind 3 + zustand; `koffi` for the few Windows calls (no compiler needed).

| Path | What |
|---|---|
| `electron/main.ts` | window, IPC, starting / resuming / sending / rename / delete, the Codex "running" memory |
| `electron/launcher.ts` | finds `claude` and `codex`, builds the command lines, starts consoles, show / hide / stop, calls the typer |
| `electron/typer.ts` | built as its own file: types into a console (`AttachConsole` + `WriteConsoleInput`). Runs as a short-lived separate process, because a process attached to a console dies with it |
| `electron/win.ts` | process tree and console windows through koffi |
| `electron/setup.ts` | the setup check |
| `electron/questions.ts` | finds a question (choices, cursor) in the text of a console screen |
| `electron/sessions.ts` | lists sessions, reads history in pieces, rename of a stopped session |
| `electron/normalize.ts` | one history line -> the items the chat shows (Claude and Codex formats) |
| `electron/preload.ts`, `shared/types.ts` | the bridge to the page (`window.hub`, see `HubApi`) |
| `src/store.ts`, `src/components/` | the page |
| `scripts/` | the tests |

### Details worth knowing
- **Start:** `conhost.exe powershell.exe -NoExit -NoProfile -Command "<title>; Set-Location <cwd>; & <exe> ..."`,
  hidden through the normal "hide window" start flag. `conhost.exe` forces the classic console also on Windows 11.
  - Claude: `[--resume <id>] [--dangerously-skip-permissions] [-n <name>] [--remote-control [<name>]]`
  - Codex: `[resume <id>] [--dangerously-bypass-approvals-and-sandbox]`
- **Ready to type:** a Claude session is typed into only after it appears in `~/.claude/sessions/<pid>.json`
  (it registers there once past its start-up questions). Codex has no such signal: the app waits 7 seconds.
- **Typing:** one line = the characters, then Enter. Several lines = a bracketed paste, then Enter.
- **Stop a turn:** Escape, then Ctrl+C a moment later. Claude puts an interrupted message back into its input box;
  without the Ctrl+C the next message would be glued to it.
- **Questions:** Claude sets `status: "waiting"` in its running file while it asks. Only then (and while a session is
  starting) the app reads the console screen (`typer.js <pid> read`), looks for a list with a `❯` cursor above a
  line like "enter to select · esc to cancel", and answers with arrow keys + Enter (`typer.js <pid> keys`). While a
  question is open at start-up the start may take up to 10 minutes instead of 45 seconds.
- **Files in a message** travel as text: a last block `Attached file(s):` with one quoted path per line
  (`src/components/Attachments.tsx`). Codex turns a picture's path into an attachment and can miss the Enter while
  doing so: after typing to Codex the app reads the screen and presses Enter again while the text is still in the
  input box. Codex gets several lines with Ctrl+J between them (it has no bracketed paste).
- **Rename:** running Claude session = the app types `/rename <name>` (refused while it is working); stopped Claude
  session = one `custom-title` line appended to its history; Codex = one line appended to `session_index.jsonl`.
- **Delete:** the history file(s), plus Claude's side folder of the session, to the Recycle Bin. Refused while running.
- **Busy or idle:** Claude from its running file; Codex from the last `task_started` / `task_complete` in its history.
- **History formats are internal** to Claude Code and Codex and can change with an update: `normalize.ts` and
  `sessions.ts` are the two files to fix then.

## Next steps
1. Polish: app icon and a proper shortcut, the Codex gaps (running sessions started elsewhere, its own renaming, older history files).
2. Install on the home PC and other machines when the owner says so; then the launcher can be retired.
