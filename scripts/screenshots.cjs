// Makes the pictures in docs/ from invented sessions, with the window hidden. Nothing of the real user is shown:
// run it with USERPROFILE pointing at an empty folder, the script fills that folder with demo conversations.
//
//   $env:USERPROFILE = "$env:TEMP\session-hub-demo-home"; $env:SESSION_HUB_HIDDEN = '1'
//   $env:SESSION_HUB_TEST = (Resolve-Path scripts\screenshots.cjs).Path
//   node_modules\electron\dist\electron.exe . > .test-out\shots.log 2>&1
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn, execFileSync } = require('node:child_process')

module.exports = async (win, app) => {
  const home = os.homedir()
  if (!/session-hub-demo-home/i.test(home)) throw new Error('Refusing to run: USERPROFILE is not the demo folder (' + home + ')')
  const out = path.join(__dirname, '..', 'docs')
  fs.mkdirSync(out, { recursive: true })
  const js = (code) => win.webContents.executeJavaScript(code, true)
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  // through the debugger, so the picture has a fixed size and sharpness whatever screen the computer has right now
  const dbg = win.webContents.debugger
  dbg.attach('1.3')
  await dbg.sendCommand('Emulation.setDeviceMetricsOverride', { width: 1320, height: 800, deviceScaleFactor: 1.5, mobile: false })
  const shot = async (name) => {
    await js(`new Promise((r) => requestAnimationFrame(() => setTimeout(r, 300)))`)
    const { data } = await dbg.sendCommand('Page.captureScreenshot', { format: 'png' })
    fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(data, 'base64'))
    console.log('shot', name)
  }
  const waitFor = async (what, code, ms = 30000) => {
    const t = Date.now()
    while (Date.now() - t < ms) { if (await js(code)) return; await sleep(300) }
    throw new Error('timeout waiting for: ' + what)
  }

  // ---- demo data
  const uuid = (n) => `0000000${n}-aaaa-4bbb-8ccc-dddddddddddd`.slice(-36)
  const now = Date.now()
  const at = (minAgo) => new Date(now - minAgo * 60000).toISOString()
  const user = (text, minAgo, cwd, id) => ({ type: 'user', sessionId: id, cwd, timestamp: at(minAgo), message: { role: 'user', content: text } })
  const say = (blocks, minAgo, cwd, id) => ({ type: 'assistant', sessionId: id, cwd, timestamp: at(minAgo), message: { role: 'assistant', content: blocks } })
  const result = (toolId, text, minAgo, cwd, id) => ({ type: 'user', sessionId: id, cwd, timestamp: at(minAgo), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: toolId, content: text }] } })
  const claude = (n, title, cwd, minAgo, lines) => {
    const id = uuid(n)
    const dir = path.join(home, '.claude', 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-'))
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, id + '.jsonl')
    fs.writeFileSync(file, [...lines(id), { type: 'custom-title', customTitle: title, sessionId: id }].map((l) => JSON.stringify(l)).join('\n') + '\n')
    const t = new Date(now - minAgo * 60000)
    fs.utimesSync(file, t, t)
    return id
  }
  const short = (first, reply) => (cwd, m) => (id) => [user(first, m + 2, cwd, id), say([{ type: 'text', text: reply }], m, cwd, id)]

  const api = 'C:\\Projects\\shop-api'
  const main = claude(1, 'Orders API: slow list endpoint', api, 1, (id) => [
    user('The orders list takes about 4 seconds for customers with a long history. Can you find out why?', 14, api, id),
    say([
      { type: 'text', text: 'I\'ll look at the query behind `GET /orders` first.' },
      { type: 'tool_use', id: 't1', name: 'Grep', input: { pattern: 'findOrders', path: 'src' } },
    ], 13, api, id),
    result('t1', 'src/orders/repository.ts:41:  async findOrders(customerId: string) {', 13, api, id),
    say([{ type: 'tool_use', id: 't2', name: 'Read', input: { file_path: 'src/orders/repository.ts' } }], 13, api, id),
    result('t2', '(file contents)', 13, api, id),
    say([{ type: 'tool_use', id: 't3', name: 'Bash', input: { command: 'npm run db:explain -- orders-list' } }], 12, api, id),
    result('t3', 'Seq Scan on order_items  (cost=0.00..48211.00 rows=1 width=64)', 12, api, id),
    say([{ type: 'text', text: [
      'Found it. The list loads the items of **every order one by one**, and `order_items` has no index on `order_id`, so each of those lookups scans the whole table.',
      '',
      '| | Before | After |',
      '|---|---|---|',
      '| Queries per request | 1 + one per order | 2 |',
      '| Time for 300 orders | 4.1 s | 60 ms |',
      '',
      'The fix has two parts:',
      '',
      '1. Load the items for all listed orders in one query.',
      '2. Add the missing index.',
      '',
      '```sql',
      'CREATE INDEX idx_order_items_order_id ON order_items (order_id);',
      '```',
      '',
      'Shall I make both changes and run the tests?',
    ].join('\n') }], 11, api, id),
    user('Yes, go ahead. Keep the migration in its own file.', 6, api, id),
    say([
      { type: 'tool_use', id: 't4', name: 'Edit', input: { file_path: 'src/orders/repository.ts' } },
    ], 5, api, id),
    result('t4', 'updated', 5, api, id),
    say([{ type: 'tool_use', id: 't5', name: 'Write', input: { file_path: 'migrations/0042_order_items_index.sql' } }], 4, api, id),
    result('t5', 'created', 4, api, id),
    say([{ type: 'tool_use', id: 't6', name: 'Bash', input: { command: 'npm test -- orders' } }], 3, api, id),
    result('t6', 'Tests: 38 passed, 38 total', 3, api, id),
    say([{ type: 'text', text: 'Done. The list now runs 2 queries instead of 301, and all 38 order tests pass. The index is in `migrations/0042_order_items_index.sql`; it has not been applied to any database yet.' }], 2, api, id),
  ])
  const web = 'C:\\Projects\\shop-web'
  const busy = claude(2, 'Checkout page redesign', web, 0, short('Rebuild the checkout page from the new design file and keep the existing form validation.', 'Starting with the layout, then I\'ll move the validation over.')(web, 1))
  claude(3, 'Release notes for 2.4', api, 55, short('Write the release notes for 2.4 from the merged pull requests.', 'Here are the notes, grouped by area.')(api, 55))
  claude(4, 'Flaky login test', web, 180, short('The login test fails about one run in ten on CI. Find out why.', 'The test clicks before the form has finished loading.')(web, 180))
  const docs = 'C:\\Projects\\handbook'
  claude(5, 'Onboarding guide rewrite', docs, 1500, short('Rewrite the onboarding guide so a new developer can set up in one morning.', 'I restructured it into four steps.')(docs, 1500))
  claude(6, 'Nightly backup script', 'C:\\Projects\\ops', 2900, short('Write a script that backs up the database every night and keeps 14 days.', 'The script is in place and logs to a dated file.')('C:\\Projects\\ops', 2900))

  // two Codex sessions
  const codex = (n, first, reply, cwd, minAgo) => {
    const id = uuid(n)
    const d = new Date(now - minAgo * 60000)
    const dir = path.join(home, '.codex', 'sessions', String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0'))
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, `rollout-${d.toISOString().slice(0, 19).replace(/:/g, '-')}-${id}.jsonl`)
    fs.writeFileSync(file, [
      { timestamp: at(minAgo + 2), type: 'session_meta', payload: { id, cwd } },
      { timestamp: at(minAgo + 2), type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: first }] } },
      { timestamp: at(minAgo), type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: reply }] } },
    ].map((l) => JSON.stringify(l)).join('\n') + '\n')
    fs.utimesSync(file, d, d)
  }
  codex(7, 'Add pagination to the product search', 'Pagination is in, 20 results per page.', web, 25)
  codex(8, 'Convert the image script to TypeScript', 'Converted, and the types check.', 'C:\\Projects\\ops', 700)

  // so the Setup button shows a healthy state (invented values, the demo folder has no real login)
  fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), JSON.stringify({ claudeAiOauth: { refreshToken: 'demo', refreshTokenExpiresAt: now + 60 * 86400000 } }))
  fs.writeFileSync(path.join(home, '.claude', 'settings.json'), JSON.stringify({ skipDangerousModePermissionPrompt: true }))
  fs.writeFileSync(path.join(home, '.codex', 'auth.json'), '{}')

  // two sessions "running": a hidden console each, with a stand-in process where Claude would be
  const consoles = []
  const running = (id, name, cwd, status) => {
    const pidFile = path.join(home, `pid-${id}.txt`)
    const c = spawn('conhost.exe', ['powershell.exe', '-NoExit', '-NoProfile', '-Command',
      `$p = Start-Process ping -ArgumentList '-n 600 127.0.0.1' -NoNewWindow -PassThru -RedirectStandardOutput '${path.join(home, 'nul-' + id + '.txt')}'; $p.Id | Set-Content '${pidFile}'; $p.WaitForExit()`],
    { detached: true, windowsHide: true, stdio: 'ignore' })
    c.unref()
    consoles.push(c.pid)
    return async () => {
      for (let i = 0; i < 40 && !fs.existsSync(pidFile); i++) await sleep(250)
      const pid = Number(fs.readFileSync(pidFile, 'utf8').trim())
      fs.mkdirSync(path.join(home, '.claude', 'sessions'), { recursive: true })
      fs.writeFileSync(path.join(home, '.claude', 'sessions', pid + '.json'), JSON.stringify({ pid, sessionId: id, name, cwd, status, bridgeSessionId: 'demo', startedAt: now }))
    }
  }
  const cleanup = () => { for (const pid of consoles) { try { execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' }) } catch { /* gone */ } } }
  try {
    await Promise.all([running(main, 'Orders API: slow list endpoint', api, 'idle'), running(busy, 'Checkout page redesign', web, 'busy')].map((f) => f()))

    // ---- the pictures
    await js(`
      window.__set = (el, v) => { const p = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(p, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) };
      window.__rows = () => [...document.querySelectorAll('aside .overflow-y-auto > div[role=button]')];
      window.__btn = (t, root) => [...(root || document).querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(t) || (b.title || '').startsWith(t));
      true`)
    await waitFor('the demo sessions', `window.__rows().length === 8`)
    // show the switches as a new installation has them: Full access off
    await js(`[...document.querySelectorAll('aside [role=switch]')].filter((b) => b.innerText.trim() === 'Full access' && b.getAttribute('aria-checked') === 'true').forEach((b) => b.click()); true`)
    await js(`document.querySelector('[data-setup-dialog]') && window.__btn('Close').click(); true`)
    await js(`window.__rows().find((r) => r.innerText.includes('Orders API')).click(); true`)
    await waitFor('the chat', `[...document.querySelectorAll('main .md')].length >= 3`)
    await waitFor('running marks', `/Running/.test(document.querySelector('main > div').innerText)`)
    await sleep(1500)
    await shot('chat')

    await js(`window.__btn('Search').click(); true`)
    await waitFor('search panel', `!!document.querySelector('[data-search] input')`)
    await js(`window.__set(document.querySelector('[data-search] input'), 'index'); true`)
    await waitFor('search hits', `document.querySelectorAll('[data-hit]').length >= 2`)
    await sleep(600)
    await shot('search')
    await js(`document.querySelector('[data-search] input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true`)

    await js(`window.__btn('New').click(); true`)
    await waitFor('new session dialog', `!!document.querySelector('form input')`)
    await sleep(500)
    await shot('new-session')
    console.log('SHOTS DONE')
  } finally {
    cleanup()
  }
  app.exit(0)
}
