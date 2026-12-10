// Drives the real window while it is hidden (see electron/main.ts: SESSION_HUB_HIDDEN / SESSION_HUB_TEST) and saves
// screenshots to .test-out/. Starts one Claude and one Codex test session in %TEMP%\session-hub-test-proj (outside
// any git repository, so no folder-trust question), and deletes both at the end (they go to the Recycle Bin).
const fs = require('node:fs')
const path = require('node:path')

module.exports = async (win, app) => {
  const out = path.join(__dirname, '..', '.test-out')
  const proj = path.join(process.env.TEMP, 'session-hub-test-proj')
  fs.mkdirSync(out, { recursive: true })
  fs.mkdirSync(proj, { recursive: true })
  const only = process.env.SESSION_HUB_ONLY || 'claude,codex'
  const js = (code) => win.webContents.executeJavaScript(code, true)
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const shot = async (name) => {
    // a hidden window repaints lazily: ask for a fresh frame, or the picture shows the screen of a moment ago
    for (let i = 0; i < 3; i++) { win.webContents.invalidate(); await js(`new Promise((r) => requestAnimationFrame(() => setTimeout(r, 150)))`) }
    await win.webContents.capturePage()
    await sleep(300)
    fs.writeFileSync(path.join(out, name + '.png'), (await win.webContents.capturePage()).toPNG())
    console.log('shot', name)
  }
  const waitFor = async (what, code, ms = 60000) => {
    const t = Date.now()
    while (Date.now() - t < ms) { if (await js(code)) { console.log('ok  ', what, `(${Date.now() - t} ms)`); return } await sleep(300) }
    await shot('FAILED')
    console.log('main text at failure:', (await js(`document.querySelector('main').innerText`)).slice(-600))
    try {      // what the hidden session's own screen shows at this moment
      const read = (pid) => require('node:child_process').execFileSync(process.execPath, [path.join(__dirname, '..', 'dist-electron', 'typer.js'), String(pid), 'read'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8', windowsHide: true })
      for (const r of await js(`window.hub.listSessions().then((l) => l.filter((s) => s.run && /hub-ui-|PONG/.test(s.title)).map((s) => ({ t: s.title, pid: s.run.pid })))`)) {
        console.log(`screen of "${r.t}":\n` + read(r.pid).split('\n').filter((l) => l.trim()).slice(-14).join('\n'))
      }
    } catch (e) { console.log('(no screen: ' + e.message + ')') }
    // never leave a hidden test session behind
    await js(`(async () => { for (const s of await window.hub.listSessions()) if (s.run && /hub-ui-/.test(s.title)) await window.hub.stopSession(s.key) })()`).catch(() => {})
    throw new Error('timeout waiting for: ' + what)
  }
  const prepare = () => js(`
    window.__set = (el, v) => { const p = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(p, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) };
    window.__rows = () => [...document.querySelectorAll('aside .overflow-y-auto > div[role=button]')];
    window.__btn = (t, root) => [...(root || document).querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(t) || (b.title || '').startsWith(t));
    window.__say = (t) => { window.__set(document.querySelector('textarea'), t); return new Promise((r) => setTimeout(() => { window.__btn('Send').click(); r(true) }, 120)) };
    window.__head = () => document.querySelector('main > div').innerText.replace(/\\n/g, ' | ');
    window.__replies = () => [...document.querySelectorAll('main .md')].map((e) => e.innerText);
    true`)
  await prepare()
  const head = () => js(`window.__head()`)
  const lastReply = (re) => `(${re}).test(window.__replies().slice(-1)[0] || '')`

  await waitFor('session list shown', `window.__rows().length > 3`)
  // Full access is off by default; the test sessions need it (no permission questions in a hidden window)
  await js(`[...document.querySelectorAll('aside [role=switch]')].filter((b) => b.innerText.trim() === 'Full access' && b.getAttribute('aria-checked') === 'false').forEach((b) => b.click()); true`)
  await waitFor('Full access switched on for the test', `[...document.querySelectorAll('aside [role=switch]')].some((b) => b.innerText.trim() === 'Full access' && b.getAttribute('aria-checked') === 'true')`)
  console.log('titlebar:', await js(`document.querySelector('header').innerText.replace(/\\n/g, ' ')`), '| filters:', await js(`[...document.querySelectorAll('aside .rounded-full')].slice(0,3).map((b) => b.innerText).join(', ')`))
  await shot('1-start')

  // setup check: opens from the title bar, lists the checks, the fix buttons are refused in a hidden run (they open a visible window)
  console.log('setup button:', await js(`document.querySelector('[data-setup]').innerText`), '| opened by itself:', await js(`!!document.querySelector('[data-setup-dialog]')`))
  await js(`document.querySelector('[data-setup-dialog]') || document.querySelector('[data-setup]').click(); true`)
  await waitFor('setup check lists Claude Code', `/Claude Code installed/.test(document.querySelector('[data-setup-dialog]')?.innerText || '')`)
  console.log('setup lines:', await js(`[...document.querySelectorAll('[data-setup-dialog] li')].map((l) => l.querySelector('.text-sm').innerText + (l.querySelector('button') ? ' [' + l.querySelector('button').innerText + ']' : '')).join(' | ')`))
  await shot('1b-setup')
  if (await js(`!!document.querySelector('[data-setup-dialog] li button')`)) {
    await js(`document.querySelector('[data-setup-dialog] li button').click(); true`)
    await waitFor('fix button refused in a hidden run, shown as an error line', `/hidden test run/.test(document.querySelector('[data-setup-dialog]').innerText)`)
  }
  await js(`[...document.querySelectorAll('[data-setup-dialog] button')].find((b) => b.innerText === 'Close').click(); true`)
  await waitFor('setup check closed', `!document.querySelector('[data-setup-dialog]')`)

  await js(`window.__btn('Codex').click(); true`)
  await sleep(300)
  if (await js(`window.__rows().length > 0`)) {
    await js(`window.__rows()[0].click(); true`)
    await waitFor('history of a Codex session shown', `window.__replies().length > 0`)
    await shot('2-codex-history')
  }
  await js(`window.__btn('All').click(); true`)

  for (const tool of only.split(',').filter((t) => t === 'claude' || t === 'codex')) {
    const who = tool === 'codex' ? 'Codex' : 'Claude'
    console.log(`---- ${who}`)
    await js(`window.__btn('Start a new session').click(); true`)
    await waitFor('new session dialog', `!!document.querySelector('form input')`)
    if (tool === 'codex') await js(`window.__btn('Codex', document.querySelector('form')).click(); true`)
    await js(`window.__set(document.querySelectorAll('form input')[0], ${JSON.stringify(proj)}); window.__set(document.querySelectorAll('form input')[1], 'hub-ui-test-${tool}'); true`)
    await js(`document.querySelector('form').requestSubmit(); true`)
    await waitFor('draft chat open', `/first message/.test(document.querySelector('main').innerText)`)
    await js(`window.__say('Reply with exactly: PONG-ONE')`)
    await waitFor('new session started hidden and answered the typed message', lastReply('/PONG-ONE/'), 120000)
    console.log('header:', await head())
    await shot(`3-${tool}-first-reply`)

    await js(`window.__say('This message has two lines.\\nReply with exactly: PONG-TWO and nothing else.')`)
    await waitFor('multi-line message answered', lastReply('/PONG-TWO/'), 90000)
    console.log('typed bubbles left as pending:', await js(`document.querySelectorAll('main .border-dashed').length`))
    console.log('multi-line bubble:', JSON.stringify(await js(`[...document.querySelectorAll('main .justify-end .whitespace-pre-wrap')].slice(-1)[0].innerText`)))
    if (await js(`/\\[200~|\\[201~/.test(document.querySelector('main').innerText)`)) throw new Error('paste markers ended up in the message')

    // a pasted picture: saved by the app, its path goes with the message, the session reads it
    await js(`(async () => {
      const c = document.createElement('canvas'); c.width = c.height = 64
      const g = c.getContext('2d'); g.fillStyle = '#dc1414'; g.fillRect(0, 0, 64, 64)
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'))
      const dt = new DataTransfer(); dt.items.add(new File([blob], 'square.png', { type: 'image/png' }))
      document.querySelector('textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
      return true })()`)
    await waitFor('pasted picture waits as a chip above the message box', `document.querySelectorAll('[data-attachments] [data-file] img').length === 1`, 15000)
    await js(`window.__say('What colour is the square in the attached picture? Answer with one word.')`)
    await waitFor('the session saw the picture', lastReply('/\\bred\\b/i'), 120000)
    await waitFor('the message shows the picture, not its path', `(() => { const b = [...document.querySelectorAll('main .justify-end')].slice(-1)[0]; return !!b.querySelector('[data-file] img') && !/Attached file/.test(b.innerText) })()`, 15000)
    await shot(`3a-${tool}-picture`)

    // search in the whole history of this chat
    await js(`window.__btn('Search', document.querySelector('main')).click(); true`)
    await waitFor('search panel', `!!document.querySelector('[data-search] input')`)
    await js(`window.__set(document.querySelector('[data-search] input'), 'pong-two'); true`)
    await waitFor('search finds the question and the answer', `document.querySelectorAll('[data-search] [data-hit]').length >= 2`, 20000)
    console.log('search hits:', await js(`[...document.querySelectorAll('[data-search] [data-hit]')].map((h) => h.innerText.replace(/\\n/g, ' ').slice(0, 70)).join(' || ')`))
    await shot(`3c-${tool}-search`)
    await js(`window.__set(document.querySelector('[data-search] input'), 'zzqqxx-nothing'); true`)
    await waitFor('search says when nothing is found', `/Nothing found/.test(document.querySelector('[data-search]').innerText)`, 20000)
    await js(`window.__btn('Close', document.querySelector('[data-search]')).click(); true`)
    await waitFor('search closed', `!document.querySelector('[data-search]')`)

    if (tool === 'claude') {
      await js(`window.__say('Count slowly from 1 to 3000, one number per line, no other text.')`)
      await waitFor('shows Working', `/Working/.test(window.__head())`, 30000)
      await js(`window.__btn('Stop what').click(); true`)
      await waitFor('Stop ended the turn, session still running', `/Running/.test(window.__head()) && !/Working/.test(window.__head())`, 30000)
      await sleep(2500)
      await js(`window.__say('Reply with exactly: AFTER-STOP')`)
      await waitFor('next message after Stop arrives clean (nothing left in the input box)', lastReply('/^AFTER-STOP$/'), 60000)
      console.log('last typed message on screen:', JSON.stringify(await js(`[...document.querySelectorAll('main .justify-end .whitespace-pre-wrap')].slice(-1)[0].innerText`)))

      // a question Claude asks in its hidden window shows up as a card; a click answers it
      await js(`window.__say('Use your AskUserQuestion tool now to ask me one question: which colour, with the options Red, Green and Blue. After my answer reply with exactly: PICKED and the colour.')`)
      await waitFor('question from the hidden window shown as a card', `!!document.querySelector('[data-question]')`, 60000)
      console.log('card:', JSON.stringify(await js(`document.querySelector('[data-question]').innerText`)), '| header:', await head())
      await shot('3b-claude-question')
      await js(`[...document.querySelectorAll('[data-question] button')].find((b) => /^Green/.test(b.innerText)).click(); true`)
      await waitFor('clicked choice reached Claude', lastReply('/PICKED\\W*Green/i'), 60000)
      await waitFor('card gone', `!document.querySelector('[data-question]')`, 15000)

      await js(`window.__btn('Rename').click(); true`)
      await waitFor('rename dialog', `!!document.querySelector('form input')`)
      await js(`window.__set(document.querySelector('form input'), 'hub-ui-renamed'); document.querySelector('form').requestSubmit(); true`)
      await waitFor('renamed while running (list and header)', `/hub-ui-renamed/.test(window.__head()) && window.__rows().some((r) => /hub-ui-renamed/.test(r.innerText))`, 30000)
      await shot('4-claude-renamed')
    }

    // a session that finishes while another chat is on screen gets a "done" mark, and the owner is told
    await js(`window.__say('Wait about 6 seconds (for example with a sleep command), then reply with exactly: LATER-DONE')`)
    await sleep(2800)
    await js(`window.__rows().find((r) => !/hub-ui-|PONG/.test(r.innerText)).click(); true`)
    await waitFor('finished while not on screen: the row gets a "done" mark', `window.__rows().some((r) => /hub-ui-|PONG/.test(r.innerText) && r.querySelector('[data-unread=done]'))`, 90000)
    await js(`window.__rows().find((r) => /hub-ui-|PONG/.test(r.innerText)).click(); true`)
    await waitFor('the mark goes when the chat is opened', `!document.querySelector('[data-unread]') && /hub-ui-|PONG/.test(window.__head())`, 10000)
    await waitFor('and the reply is there', lastReply('/LATER-DONE/'), 30000)

    // tick "Reopen after restart", stop the session, start the page again as after a restart: the session comes back
    await js(`document.querySelector('[data-reopen]').click(); true`)
    await waitFor('reopen tick set', `document.querySelector('[data-reopen]').dataset.reopen === 'on'`, 5000)
    await js(`window.__btn('Stop', document.querySelector('main')).click(); true`)
    await waitFor('stop question', `[...document.querySelectorAll('h2')].some((h) => /^Stop /.test(h.innerText))`)
    await js(`document.querySelector('form').requestSubmit(); true`)
    await waitFor('session stopped', `/Not running/.test(window.__head())`, 30000)
    win.webContents.reload()
    await sleep(2500)
    await prepare()
    await waitFor('after the app starts again the ticked session is reopened', `window.__rows().some((r) => /hub-ui-|PONG/.test(r.innerText) && r.querySelector('[class*=bg-emerald]'))`, 60000)
    await js(`window.__rows().find((r) => /hub-ui-|PONG/.test(r.innerText)).click(); true`)
    await waitFor('chat open again', `/Running|Working/.test(window.__head())`, 20000)
    await js(`document.querySelector('[data-reopen]').click(); true`)
    await waitFor('reopen tick removed', `document.querySelector('[data-reopen]').dataset.reopen === 'off'`, 5000)
    await sleep(2500)

    await js(`window.__btn('Stop', document.querySelector('main')).click(); true`)
    await waitFor('stop question', `[...document.querySelectorAll('h2')].some((h) => /^Stop /.test(h.innerText))`)
    await js(`document.querySelector('form').requestSubmit(); true`)
    await waitFor('session stopped', `/Not running/.test(window.__head())`, 30000)

    await js(`window.__say('Which exact phrase did I ask for in my very first message? Answer with the phrase only.')`)
    await waitFor('stopped session resumed by sending, remembers the conversation', lastReply('/PONG-ONE/'), 150000)
    console.log('header:', await head())
    await shot(`5-${tool}-resumed`)

    if (tool === 'claude') {
      // rename while stopped
      await js(`window.__btn('Stop', document.querySelector('main')).click(); true`)
      await waitFor('stop question', `[...document.querySelectorAll('h2')].some((h) => /^Stop /.test(h.innerText))`)
      await js(`document.querySelector('form').requestSubmit(); true`)
      await waitFor('stopped again', `/Not running/.test(window.__head())`, 30000)
      await js(`window.__btn('Rename').click(); true`)
      await waitFor('rename dialog', `!!document.querySelector('form input')`)
      await js(`window.__set(document.querySelector('form input'), 'hub-ui-renamed-stopped'); document.querySelector('form').requestSubmit(); true`)
      await waitFor('renamed while stopped', `/hub-ui-renamed-stopped/.test(window.__head())`, 20000)
    } else {
      await js(`window.__btn('Stop', document.querySelector('main')).click(); true`)
      await waitFor('stop question', `[...document.querySelectorAll('h2')].some((h) => /^Stop /.test(h.innerText))`)
      await js(`document.querySelector('form').requestSubmit(); true`)
      await waitFor('stopped again', `/Not running/.test(window.__head())`, 30000)
    }

    const n = await js(`window.__rows().length`)
    await js(`window.__btn('Delete', document.querySelector('main')).click(); true`)
    await waitFor('delete question', `[...document.querySelectorAll('h2')].some((h) => /^Delete /.test(h.innerText))`)
    await shot(`6-${tool}-delete-question`)
    await js(`document.querySelector('form').requestSubmit(); true`)
    await waitFor('deleted: gone from the list', `window.__rows().length === ${n - 1} && !window.__rows().some((r) => /hub-ui-(test|renamed)/.test(r.innerText))`, 20000)
    console.log('notice:', await js(`document.querySelector('aside .bg-dark-card.text-xs')?.innerText || ''`))
  }
  if (only.includes('claude') || only.includes('trust')) {
    // a new folder inside a git repository: Claude asks whether to trust it before it starts
    console.log('---- trust question at start-up')
    const repo = path.join(process.env.TEMP, 'session-hub-test-git-' + Date.now())
    fs.mkdirSync(repo, { recursive: true })
    require('node:child_process').execSync('git init -q', { cwd: repo })
    await js(`window.__btn('Start a new session').click(); true`)
    await waitFor('new session dialog', `!!document.querySelector('form input')`)
    await js(`window.__set(document.querySelectorAll('form input')[0], ${JSON.stringify(repo)}); window.__set(document.querySelectorAll('form input')[1], 'hub-ui-test-trust'); true`)
    await js(`document.querySelector('form').requestSubmit(); true`)
    await waitFor('draft chat open', `/first message/.test(document.querySelector('main').innerText)`)
    await js(`window.__say('Reply with exactly: TRUSTED-OK')`)
    await waitFor('trust question shown as a card while the session starts', `/trust/i.test(document.querySelector('[data-question]')?.innerText || '')`, 60000)
    console.log('card:', JSON.stringify(await js(`document.querySelector('[data-question]').innerText`)))
    await shot('7-trust-question')
    await js(`[...document.querySelectorAll('[data-question] button')].find((b) => /^Yes/.test(b.innerText)).click(); true`)
    await waitFor('after Yes the session started and got the message', lastReply('/TRUSTED-OK/'), 120000)
    await js(`window.__btn('Stop', document.querySelector('main')).click(); true`)
    await waitFor('stop question', `[...document.querySelectorAll('h2')].some((h) => /^Stop /.test(h.innerText))`)
    await js(`document.querySelector('form').requestSubmit(); true`)
    await waitFor('session stopped', `/Not running/.test(window.__head())`, 30000)
    await js(`window.__btn('Delete', document.querySelector('main')).click(); true`)
    await waitFor('delete question', `[...document.querySelectorAll('h2')].some((h) => /^Delete /.test(h.innerText))`)
    await js(`document.querySelector('form').requestSubmit(); true`)
    await waitFor('deleted', `!window.__rows().some((r) => /hub-ui-test-trust/.test(r.innerText))`, 20000)
    fs.rmSync(repo, { recursive: true, force: true })
  }
  const mb = app.getAppMetrics().reduce((n, m) => n + m.memory.workingSetSize, 0) / 1024
  console.log(`memory of the app's own processes: ${mb.toFixed(0)} MB`)
  console.log('UI TEST PASSED')
  app.exit(0)
}
