// Draws the app icon (the chat mark from the title bar, blue on dark) and writes build/icon.ico and build/icon.png.
// Run with:  node_modules\electron\dist\electron.exe scripts\make-icon.cjs      (no window appears)
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
app.disableHardwareAcceleration()
app.whenReady().then(async () => {
  const S = 256
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 256 256">
    <rect width="256" height="256" rx="56" fill="#141414"/>
    <g transform="translate(40 40) scale(7.333)" fill="none" stroke="#2196F3" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z"/><path d="M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1"/>
    </g></svg>`
  const win = new BrowserWindow({ width: S, height: S, show: false, frame: false, transparent: true, useContentSize: true, webPreferences: { offscreen: true } })
  await win.loadURL('data:text/html,' + encodeURIComponent(`<body style="margin:0;background:transparent;overflow:hidden">${svg}</body>`))
  await new Promise((r) => setTimeout(r, 400))
  const big = await win.webContents.capturePage({ x: 0, y: 0, width: S, height: S })
  const sizes = [256, 128, 64, 48, 32, 24, 16]
  const pngs = sizes.map((n) => big.resize({ width: n, height: n, quality: 'best' }).toPNG())
  // .ico: a header, one 16-byte entry per picture, then the PNG files themselves
  const head = Buffer.alloc(6 + 16 * sizes.length)
  head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4)
  let at = head.length
  sizes.forEach((n, i) => {
    const e = 6 + 16 * i
    head.writeUInt8(n === 256 ? 0 : n, e); head.writeUInt8(n === 256 ? 0 : n, e + 1)
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6)
    head.writeUInt32LE(pngs[i].length, e + 8); head.writeUInt32LE(at, e + 12)
    at += pngs[i].length
  })
  const out = path.join(__dirname, '..', 'build')
  fs.mkdirSync(out, { recursive: true })
  fs.writeFileSync(path.join(out, 'icon.ico'), Buffer.concat([head, ...pngs]))
  fs.writeFileSync(path.join(out, 'icon.png'), pngs[0])
  console.log('icon written', big.getSize())
  app.exit(0)
})
