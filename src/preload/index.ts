import { contextBridge, ipcRenderer } from 'electron'
import type { Stroke } from '../core/steno/keys'
import type { DeviceStatus } from '../core/steno/source'
import {
  EVENT_STATUS,
  EVENT_STROKE,
  HANDLER_NAMES,
  ipcChannel,
  type LexichordApi,
  type LexichordHandlers
} from '../shared/api'

function subscribe<A extends unknown[]>(channel: string, cb: (...args: A) => void): () => void {
  const listener = (_event: unknown, ...args: unknown[]): void => cb(...(args as A))
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}

const handlers = Object.fromEntries(
  HANDLER_NAMES.map((name) => [
    name,
    (...args: unknown[]) => ipcRenderer.invoke(ipcChannel(name), ...args)
  ])
) as unknown as LexichordHandlers

const api: LexichordApi = {
  ...handlers,
  onStroke: (cb: (stroke: Stroke) => void) => subscribe(EVENT_STROKE, cb),
  onStatus: (cb: (status: DeviceStatus, detail?: string) => void) =>
    subscribe(EVENT_STATUS, cb)
}

contextBridge.exposeInMainWorld('lexichord', api)
