import { useState } from 'react'
import { DeviceBar } from './components/DeviceBar'
import { Home } from './components/Home'
import { Library } from './components/Library'
import { Progress } from './components/Progress'
import { Quiz } from './components/Quiz'

type View = 'home' | 'library' | 'quiz' | 'progress'

function App(): React.JSX.Element {
  const [view, setView] = useState<View>('home')
  return (
    <>
      <DeviceBar />
      <nav aria-label="Main" className="main-nav">
        <button
          type="button"
          aria-current={view === 'home' ? 'page' : undefined}
          onClick={() => setView('home')}
        >
          Home
        </button>
        <button
          type="button"
          aria-current={view === 'library' ? 'page' : undefined}
          onClick={() => setView('library')}
        >
          Library
        </button>
        <button
          type="button"
          aria-current={view === 'quiz' ? 'page' : undefined}
          onClick={() => setView('quiz')}
        >
          Quiz
        </button>
        <button
          type="button"
          aria-current={view === 'progress' ? 'page' : undefined}
          onClick={() => setView('progress')}
        >
          Progress
        </button>
      </nav>
      {view === 'home' && <Home onNavigate={setView} />}
      {view === 'library' && <Library />}
      {view === 'quiz' && <Quiz />}
      {view === 'progress' && <Progress />}
    </>
  )
}

export default App
