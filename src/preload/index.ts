import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { createIpcPlatformBridge } from '@platform/ipcContract'

const bridge = createIpcPlatformBridge(
  (channel, ...args) => ipcRenderer.invoke(channel, ...args),
  (channel, listener) => {
    const wrapped = (_event: IpcRendererEvent, ...args: unknown[]): void => {
      listener(...args)
    }
    ipcRenderer.on(channel, wrapped)
    return () => {
      ipcRenderer.removeListener(channel, wrapped)
    }
  }
)

contextBridge.exposeInMainWorld('onkai', bridge)
