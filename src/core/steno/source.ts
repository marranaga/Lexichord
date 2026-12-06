import type { Stroke } from './keys'

export type DeviceStatus = 'disconnected' | 'connecting' | 'connected' | 'busy' | 'error'

/** Where strokes come from. The quiz only ever sees this interface, never a device protocol. */
export interface StrokeSource {
  onStroke(cb: (stroke: Stroke) => void): () => void
  onStatus(cb: (status: DeviceStatus, detail?: string) => void): () => void
  start(): Promise<void>
  stop(): Promise<void>
}
