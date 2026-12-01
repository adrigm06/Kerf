import { state } from '../state';

/** A second launch with `--scan <path>` reuses this instance and emits an event. */
export async function installScanRequests(onRequest: (path: string) => void): Promise<void> {
  if (state.demo) return;
  try {
    const { listen } = await import('@tauri-apps/api/event');
    await listen<string>('scan-request', (event) => {
      if (typeof event.payload === 'string' && event.payload) onRequest(event.payload);
    });
  } catch {
    // Event permissions or the runtime are unavailable; startup scans still work.
  }
}
