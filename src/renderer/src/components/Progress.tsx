import { useState } from 'react'
import { Scoreboard } from './Scoreboard'
import { WordStats } from './WordStats'

type Tab = 'scoreboard' | 'words'

const TABS: { id: Tab; label: string }[] = [
  { id: 'scoreboard', label: 'Scoreboard' },
  { id: 'words', label: 'Words' }
]

export function Progress(): React.JSX.Element {
  const [tab, setTab] = useState<Tab>('scoreboard')
  return (
    <div className="progress">
      <header className="page-head">
        <h2>Progress</h2>
      </header>
      <div role="tablist" aria-label="Progress" className="tabs">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`progress-tab-${id}`}
            aria-selected={tab === id}
            aria-controls="progress-panel"
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="progress-panel" aria-labelledby={`progress-tab-${tab}`}>
        {tab === 'scoreboard' ? <Scoreboard /> : <WordStats />}
      </div>
    </div>
  )
}
