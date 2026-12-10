import { useEffect } from 'react'
import { useHub } from './store'
import Titlebar from './components/Titlebar'
import SessionList from './components/SessionList'
import ChatView from './components/ChatView'
import NewSessionDialog from './components/NewSessionDialog'
import Dialogs from './components/Dialogs'
import SetupDialog from './components/SetupDialog'

export default function App() {
  const init = useHub((s) => s.init)
  const refresh = useHub((s) => s.refresh)
  const follow = useHub((s) => s.follow)
  const watchQuestion = useHub((s) => s.watchQuestion)

  useEffect(() => {
    void init()
    // everything on screen follows the files: what Claude writes, what arrives from the phone, what other programs do
    const list = setInterval(() => { if (!document.hidden) void refresh() }, 2500)
    const tail = setInterval(() => { if (!document.hidden) void follow() }, 1200)
    const ask = setInterval(() => { if (!document.hidden) void watchQuestion() }, 1500)
    return () => { clearInterval(list); clearInterval(tail); clearInterval(ask) }
  }, [init, refresh, follow, watchQuestion])

  return (
    <div className="h-full flex flex-col bg-dark">
      <Titlebar />
      <div className="flex-1 min-h-0 flex">
        <ChatView />
        <SessionList />
      </div>
      <NewSessionDialog />
      <Dialogs />
      <SetupDialog />
    </div>
  )
}
