import { useEffect } from 'react'
import { useStore } from './store'
import { startProjectTracking, saveProject } from './lib/projects'
import { startLaserTracking } from './lib/laser'
import { useProjectUi } from './lib/projectUi'
import { ProjectDialogs } from './components/ProjectDialogs'
import { Files } from './screens/Files'
import { Library } from './screens/Library'
import { TopBar } from './components/TopBar'
import { Toasts } from './components/ui'
import { ImageWizard } from './components/ImageWizard'
import { BoxWizard } from './components/BoxWizard'
import { Prepare } from './screens/Prepare'
import { Materials } from './screens/Materials'
import { Cut } from './screens/Cut'

export default function App(): JSX.Element {
  const screen = useStore((s) => s.screen)
  useEffect(() => {
    startProjectTracking()
    startLaserTracking()
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 's') return
      e.preventDefault()
      if (e.shiftKey) useProjectUi.getState().openSaveAs(true)
      else void saveProject()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return (
    <div className="flex h-full flex-col bg-bg">
      <TopBar />
      <main className="min-h-0 flex-1">
        {screen === 'prepare' && <Prepare />}
        {screen === 'materials' && <Materials />}
        {screen === 'cut' && <Cut />}
        {screen === 'files' && <Files />}
        {screen === 'library' && <Library />}
      </main>
      <ProjectDialogs />
      <ImageWizard />
      <BoxWizard />
      <Toasts />
    </div>
  )
}
