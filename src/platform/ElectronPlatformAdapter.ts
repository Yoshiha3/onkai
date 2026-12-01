import { IPC_CHANNELS, IPC_EVENTS } from './ipcContract'
import type { PlatformAdapter } from './types'

declare global {
  interface Window {
    onkai?: PlatformAdapter
  }
}

const PLATFORM_METHOD_NAMES = [...Object.keys(IPC_CHANNELS), ...Object.keys(IPC_EVENTS)] as const

export interface ElectronPlatformAdapter extends PlatformAdapter {}

/**
 * Thin renderer-side PlatformAdapter delegating every method declared in
 * `IPC_CHANNELS` and `IPC_EVENTS` to the preload bridge (`window.onkai`).
 */
// biome-ignore lint/suspicious/noUnsafeDeclarationMerging: dynamically binds all PlatformAdapter methods from IPC_CHANNELS and IPC_EVENTS
export class ElectronPlatformAdapter {
  constructor() {
    const target = this as unknown as Record<string, (...args: unknown[]) => unknown>
    for (const method of PLATFORM_METHOD_NAMES) {
      target[method] = (...args: unknown[]) => {
        const bridge = this.bridge as unknown as Record<string, (...callArgs: unknown[]) => unknown>
        return bridge[method](...args)
      }
    }
  }

  private get bridge(): PlatformAdapter {
    if (typeof window === 'undefined' || !window.onkai) {
      throw new Error('Electron preload bridge (window.onkai) is not available')
    }
    return window.onkai
  }
}
