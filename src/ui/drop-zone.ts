import { icon } from '../icons';
import { t } from '../i18n';
import { state } from '../state';
import { showToast } from './toast';

let installed = false;

function overlay(): HTMLElement {
  let element = document.getElementById('drop-zone');
  if (element) return element;
  element = document.createElement('div');
  element.id = 'drop-zone';
  element.className = 'drop-zone';
  element.setAttribute('aria-hidden', 'true');
  element.innerHTML = `<div class="drop-zone-card">
    <span class="drop-zone-icon">${icon('folder-open', { size: 26 })}</span>
    <strong>${t('Drop a folder to scan it')}</strong>
    <span>${t('Release to start a new scan. Nothing leaves this device.')}</span>
  </div>`;
  document.body.appendChild(element);
  return element;
}

function show(): void {
  overlay().classList.add('is-visible');
}

function hide(): void {
  document.getElementById('drop-zone')?.classList.remove('is-visible');
}

/**
 * Ask Tauri for OS drag and drop events. The webview keeps its normal HTML5
 * behaviour in demo mode, where there is no Tauri runtime.
 */
export async function installDropZone(onDrop: (path: string) => void): Promise<void> {
  if (installed || state.demo) return;
  installed = true;
  try {
    const { getCurrentWebview } = await import('@tauri-apps/api/webview');
    await getCurrentWebview().onDragDropEvent((event) => {
      const payload = event.payload;
      if (payload.type === 'enter' || payload.type === 'over') {
        show();
        return;
      }
      if (payload.type === 'leave') {
        hide();
        return;
      }
      hide();
      const path = payload.paths[0];
      if (!path) return;
      if (state.scanning) {
        showToast({
          title: t('A scan is already running'),
          message: t('Wait for it to finish or cancel it before starting another one.'),
        });
        return;
      }
      onDrop(path);
    });
  } catch {
    installed = false;
  }
}
