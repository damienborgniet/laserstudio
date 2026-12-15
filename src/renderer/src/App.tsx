import { useStore } from './store'
import { TopBar } from './components/TopBar'
import { Toasts } from './components/ui'
import { Prepare } from './screens/Prepare'
import { Materials } from './screens/Materials'
import { Cut } from './screens/Cut'
import { Placeholder } from './screens/Placeholder'

export default function App(): JSX.Element {
  const screen = useStore((s) => s.screen)
  return (
    <div className="flex h-full flex-col bg-bg">
      <TopBar />
      <main className="min-h-0 flex-1">
        {screen === 'prepare' && <Prepare />}
        {screen === 'materials' && <Materials />}
        {screen === 'cut' && <Cut />}
        {screen === 'files' && <Placeholder title="Fichiers" phase="Phase 5" text="Vos projets sauvegardés (.atelierlaser), avec miniature, matériau et dimensions de plaque, apparaîtront ici." />}
        {screen === 'library' && <Placeholder title="Bibliothèque" phase="Phase 5" text="Matériaux favoris, réglages personnalisés, projets favoris et modèles SVG réutilisables." />}
      </main>
      <Toasts />
    </div>
  )
}
