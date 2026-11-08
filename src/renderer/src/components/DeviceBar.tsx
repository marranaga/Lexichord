import { useCallback, useEffect, useState } from 'react'
import type { DeviceStatus } from '@core/steno/source'
import type { PortInfo } from '../../../shared/api'

const STATUS_LABEL: Record<DeviceStatus, string> = {
  connected: 'Connected',
  disconnected: 'Disconnected',
  connecting: 'Connecting…',
  busy: 'Port busy',
  error: 'Error'
}

export function DeviceBar(): React.JSX.Element {
  const [ports, setPorts] = useState<PortInfo[]>([])
  const [path, setPath] = useState('')
  const [status, setStatus] = useState<DeviceStatus>('disconnected')
  const [detail, setDetail] = useState<string | undefined>()
  const [error, setError] = useState<string | null>(null)
  const [lastStroke, setLastStroke] = useState<string | null>(null)

  const loadPorts = useCallback(async () => {
    const result = await window.lexichord.devicePorts()
    if (result.ok) setPorts(result.value)
    else setError(result.message)
  }, [])

  useEffect(() => {
    let live = true
    void window.lexichord.deviceState().then((result) => {
      if (!live || !result.ok) return
      setPath(result.value.path ?? '')
      setStatus(result.value.status)
      setDetail(result.value.detail)
    })
    void loadPorts()
    const off = window.lexichord.onStatus((next, nextDetail) => {
      setStatus(next)
      setDetail(nextDetail)
    })
    const offStroke = window.lexichord.onStroke(setLastStroke)
    return () => {
      live = false
      off()
      offStroke()
    }
  }, [loadPorts])

  async function choose(value: string): Promise<void> {
    setPath(value)
    if (value === '') return
    setError(null)
    const result = await window.lexichord.deviceSelect(value)
    if (!result.ok) setError(result.message)
  }

  const known = ports.some((p) => p.path === path)
  const problem = error ?? (status === 'busy' || status === 'error' ? detail : undefined)

  return (
    <header className="device-bar">
      <strong className="brand">Lexichord</strong>
      <label htmlFor="port-select">Steno machine port</label>
      <select id="port-select" value={path} onChange={(e) => void choose(e.target.value)}>
        <option value="">Choose a port…</option>
        {path !== '' && !known && <option value={path}>{path} (not found)</option>}
        {ports.map((p) => (
          <option key={p.path} value={p.path}>
            {p.label}
          </option>
        ))}
      </select>
      <button type="button" onClick={() => void loadPorts()}>
        Refresh ports
      </button>
      <span role="status" className={`status status-${status}`}>
        {STATUS_LABEL[status]}
      </span>
      <span className="last-stroke">
        Last stroke: <code>{lastStroke ?? 'none yet'}</code>
      </span>
      {problem && <p role="alert">{problem}</p>}
    </header>
  )
}
