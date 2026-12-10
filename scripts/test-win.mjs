// Plain-Node test of the Windows plumbing: start a hidden Claude session, find its window, type, show state, stop.
import { build } from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const out = path.join(root, '.test-out')
for (const f of ['launcher', 'typer', 'sessions']) {
  await build({ entryPoints: [path.join(root, 'electron', f + '.ts')], outfile: path.join(out, f + '.cjs'), bundle: true, platform: 'node', format: 'cjs', external: ['koffi'], logLevel: 'error' })
}
fs.copyFileSync(path.join(out, 'typer.cjs'), path.join(out, 'typer.js'))
const { createRequire } = await import('node:module')
const require = createRequire(import.meta.url)
const L = require(path.join(out, 'launcher.cjs'))
const S = require(path.join(out, 'sessions.cjs'))
const ok = (c, w) => { console.log((c ? 'ok   ' : 'FAIL ') + w); if (!c) process.exitCode = 1 }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const tool = process.argv[2] || 'claude'
// outside any git repository: inside one Claude first asks whether to trust the folder (the app shows that window)
const proj = path.join(process.env.TEMP, 'session-hub-test-proj')
fs.mkdirSync(proj, { recursive: true })
const host = await L.launch({ tool, cwd: proj, name: 'hub-win-test' }, { fullAccess: true, remoteControl: tool === 'claude', hidden: true })
console.log('conhost pid', host)
let pid = null
for (let i = 0; i < 60 && !pid; i++) { await sleep(500); pid = L.sessionBelow(host, tool) }
ok(!!pid, 'session process found below the console: ' + pid)
await sleep(tool === 'claude' ? 15000 : 8000)
const w = L.windowOf(pid)
console.log('window:', JSON.stringify({ own: w.own, hidden: w.hidden, shell: w.shell, top: w.top, wins: w.wins.length }))
ok(w.own && w.hidden && w.top === host, 'own console window, hidden, conhost on top')
if (tool === 'claude') {
  const run = [...(await S.runningSessions())].find(([, r]) => r.pid === pid)
  ok(!!run && run[1].rc, 'registered as running with Remote Control: ' + run?.[0]?.slice(0, 8))
  await L.type(w.shell, 'paste', 'Two lines.\nReply with exactly: WIN-OK')
  let got = false
  for (let i = 0; i < 40 && !got; i++) { await sleep(1000); got = (await S.readHistory(run[0])).items.some((x) => x.kind === 'assistant' && /WIN-OK/.test(x.text)) }
  ok(got, 'typed message answered (read back from the history file)')
  fs.writeFileSync(path.join(out, 'win-session.txt'), run[0])
} else {
  await L.type(w.shell, 'line', 'Reply with exactly: CODEX-TYPED-OK')
  await sleep(25000)
}
await L.stop(pid)
await sleep(1500)
ok(L.sessionBelow(host, tool) === null, 'stopped')
console.log(process.exitCode ? 'SOME CHECKS FAILED' : 'all checks passed')
