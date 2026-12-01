import { registerTypedIpcHandler } from '@platform/ipcContract'
import type { ResolvedIpcHandlerDeps } from './index'

export function registerUpdaterIpc({ ipcMain, updateService }: ResolvedIpcHandlerDeps): void {
  registerTypedIpcHandler(ipcMain, 'getUpdateState', () => updateService.getState())

  registerTypedIpcHandler(ipcMain, 'checkForUpdates', (options) =>
    updateService.checkForUpdates({ silent: options?.silent === true })
  )

  registerTypedIpcHandler(ipcMain, 'downloadUpdate', () => updateService.downloadUpdate())

  registerTypedIpcHandler(ipcMain, 'cancelUpdateDownload', () =>
    updateService.cancelUpdateDownload()
  )

  registerTypedIpcHandler(ipcMain, 'applyUpdate', () => updateService.applyUpdate())

  registerTypedIpcHandler(ipcMain, 'openReleasePage', () => updateService.openReleasePage())
}
