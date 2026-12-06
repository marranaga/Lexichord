import { useState } from 'react'
import { DeviceBar } from './components/DeviceBar'
import { Home } from './components/Home'
import { Library } from './components/Library'
import { Quiz } from './components/Quiz'

type View = 'home' | 'library' | 'quiz'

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
      </nav>
      {view === 'home' && <Home onNavigate={setView} />}
      {view === 'library' && <Library />}
      {view === 'quiz' && <Quiz />}
    </>
  )
}

export default App
