import { useState } from 'react'
import { DeviceBar } from './components/DeviceBar'
import { Library } from './components/Library'
import { Quiz } from './components/Quiz'

type View = 'library' | 'quiz'

function App(): React.JSX.Element {
  const [view, setView] = useState<View>('library')
  return (
    <>
      <DeviceBar />
      <nav aria-label="Main" className="main-nav">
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
      {view === 'library' ? <Library /> : <Quiz />}
    </>
  )
}

export default App
