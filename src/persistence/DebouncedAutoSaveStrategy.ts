import type { SaveContext, SaveStrategy } from './types'

/**
 * Automatically persists workspace-backed projects after a short debounce window,
 * and flushes any pending changes immediately before leaving the editor.
 */
export class DebouncedAutoSaveStrategy implements SaveStrategy {
  readonly id = 'auto' as const
  readonly label = '自動保存（推奨）'
  readonly description = '編集後に自動で上書き保存し、ホーム画面へ戻るときも確実に保存します。'
  readonly flushesSilentlyOnClose = true

  private readonly delayMs: number
  private timerId: ReturnType<typeof setTimeout> | null = null
  private inFlightSave: Promise<boolean> | null = null

  constructor(delayMs = 1200) {
    this.delayMs = delayMs
  }

  onProjectChanged(getContext: () => SaveContext): void {
    this.clearTimer()
    const ctx = getContext()
    if (!ctx.hasFilePath || !ctx.isDirty) return

    this.timerId = setTimeout(() => {
      this.timerId = null
      void this.runQuietSave(getContext)
    }, this.delayMs)
  }

  async prepareLeave(getContext: () => SaveContext): Promise<boolean> {
    this.clearTimer()
    if (this.inFlightSave) {
      await this.inFlightSave
    }
    const ctx = getContext()
    if (!ctx.isDirty) return true
    if (ctx.hasFilePath) {
      return this.runQuietSave(getContext)
    }
    const decision = await ctx.askLeaveDecision()
    if (decision === 'save') {
      return ctx.saveExplicitly()
    }
    return decision === 'discard'
  }

  dispose(): void {
    this.clearTimer()
  }

  private runQuietSave(getContext: () => SaveContext): Promise<boolean> {
    const previous = this.inFlightSave
    const task = (async (): Promise<boolean> => {
      if (previous) {
        await previous
      }
      const latest = getContext()
      if (!latest.hasFilePath || !latest.isDirty) return true
      try {
        return await latest.saveQuietly()
      } catch {
        return false
      }
    })()

    this.inFlightSave = task
    void task.finally(() => {
      if (this.inFlightSave === task) {
        this.inFlightSave = null
      }
    })
    return task
  }

  private clearTimer(): void {
    if (this.timerId !== null) {
      clearTimeout(this.timerId)
      this.timerId = null
    }
  }
}
