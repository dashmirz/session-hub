import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { HubApi } from '../shared/types'

const api: HubApi = {
  env: () => ipcRenderer.invoke('hub:env'),
  setup: () => ipcRenderer.invoke('hub:setup'),
  setupFix: (fix) => ipcRenderer.invoke('hub:setup-fix', fix),
  listSessions: () => ipcRenderer.invoke('hub:list'),
  history: (key, range) => ipcRenderer.invoke('hub:history', key, range),
  send: (key, text, o) => ipcRenderer.invoke('hub:send', key, text, o),
  startNew: (what, text, o, draftKey) => ipcRenderer.invoke('hub:new', what, text, o, draftKey),
  question: (key) => ipcRenderer.invoke('hub:question', key),
  answer: (key, index) => ipcRenderer.invoke('hub:answer', key, index),
  open: (keys, o) => ipcRenderer.invoke('hub:open', keys, o),
  interrupt: (key) => ipcRenderer.invoke('hub:interrupt', key),
  showWindow: (key, show) => ipcRenderer.invoke('hub:window', key, show),
  stopSession: (key) => ipcRenderer.invoke('hub:stop', key),
  rename: (key, name) => ipcRenderer.invoke('hub:rename', key, name),
  remove: (key) => ipcRenderer.invoke('hub:remove', key),
  pickFolder: (start) => ipcRenderer.invoke('hub:pick-folder', start),
  notify: (title, body, key) => ipcRenderer.invoke('hub:notify', title, body, key),
  onShowSession: (cb) => { ipcRenderer.on('hub:show-session', (_e, key: string) => cb(key)) },
  setReopen: (key, on) => ipcRenderer.invoke('hub:reopen', key, on),
  startAtSignIn: (set) => ipcRenderer.invoke('hub:sign-in-start', set),
  search: (key, query) => ipcRenderer.invoke('hub:search', key, query),
  pickFiles: () => ipcRenderer.invoke('hub:pick-files'),
  pathOf: (file) => { try { return webUtils.getPathForFile(file) } catch { return '' } },
  saveAttachment: (name, data) => ipcRenderer.invoke('hub:attach-save', name, data),
  image: (p) => ipcRenderer.invoke('hub:image', p),
}

contextBridge.exposeInMainWorld('hub', api)
