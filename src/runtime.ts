export type LeviEvent<T> = { event: string; payload: T }

type LeviBridge = {
  invoke<T = unknown>(command: string, args?: Record<string, unknown>): Promise<T>
  listen<T = unknown>(event: string, callback: (event: LeviEvent<T>) => void): () => void
  window: {
    minimize(): Promise<void>
    toggleMaximize(): Promise<void>
    isMaximized(): Promise<boolean>
    close(): Promise<void>
    onResized(callback: (state: { maximized: boolean }) => void): Promise<() => void>
  }
}

declare global { interface Window { levi: LeviBridge } }

/** Small adapter for the existing LEVI chrome to use the allowlisted Electron bridge. */
export function invoke<T = unknown>(command: string, args?: Record<string, unknown>): Promise<T> {
  return window.levi.invoke<T>(command, args)
}

export async function listen<T = unknown>(
  name: string,
  callback: (event: LeviEvent<T>) => void,
  _options?: unknown,
): Promise<() => void> {
  return window.levi.listen<T>(name, callback)
}
