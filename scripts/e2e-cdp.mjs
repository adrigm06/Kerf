#!/usr/bin/env node
/**
 * End-to-end check for the real Tauri app using the WebView2 DevTools protocol.
 *
 * Prerequisites:
 *   - the app is running with WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=<port>
 *   - Node 22+ (global WebSocket)
 *
 * Usage:
 *   node scripts/e2e-cdp.mjs --port 9333 --scan "D:\\fixture" --out docs/screenshots
 *   node scripts/e2e-cdp.mjs --port 9333 --delete-first --out docs/screenshots
 */
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
function arg(name, fallback = null) {
  const i = args.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const value = args[i + 1];
  if (!value || value.startsWith('--')) return true;
  return value;
}
const port = Number(arg('port', 9333));
const scanPath = arg('scan', null);
const selectName = arg('select', null);
const uiScan = args.includes('--ui-scan');
const multi = args.includes('--multi');
const expectSnapshot = args.includes('--expect-snapshot');
const permanent = args.includes('--permanent');
const outDir = arg('out', 'docs/screenshots');
const doDelete = args.includes('--delete-first');
const keepOpen = args.includes('--keep-open');
const waitMs = Number(arg('wait', 60000));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log('[e2e]', ...a);

async function findPage() {
  const deadline = Date.now() + 30000;
  let lastError = '';
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page;
      lastError = `no page target (${list.length} targets)`;
    } catch (e) {
      lastError = String(e);
    }
    await sleep(500);
  }
  throw new Error(`Could not connect to WebView2 on port ${port}: ${lastError}`);
}

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.nextId = 1;
    this.pending = new Map();
    this.ws.onmessage = (event) => {
      const raw = typeof event.data === 'string' ? event.data : Buffer.from(event.data).toString('utf8');
      const msg = JSON.parse(raw);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    };
  }
  async open() {
    if (this.ws.readyState === WebSocket.OPEN) return;
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('WebSocket open timeout')), 10000);
      this.ws.onopen = () => {
        clearTimeout(timer);
        resolve();
      };
      this.ws.onerror = () => {
        clearTimeout(timer);
        reject(new Error('WebSocket error'));
      };
    });
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP timeout: ${method}`));
        }
      }, 60000);
    });
  }
  async eval(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (result.exceptionDetails) {
      const details = result.exceptionDetails;
      const description =
        details.exception?.description ||
        details.exception?.value ||
        details.text ||
        'evaluation failed';
      throw new Error(description);
    }
    return result.result?.value;
  }
  close() {
    try {
      this.ws.close();
    } catch {
      /* ignore */
    }
  }
}

async function waitFor(cdp, expression, label, timeout = 30000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    try {
      const value = await cdp.eval(expression);
      if (value) return value;
    } catch {
      /* page may be navigating */
    }
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function screenshot(cdp, name) {
  const result = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, name);
  fs.writeFileSync(file, Buffer.from(result.data, 'base64'));
  log('screenshot', file);
  return file;
}

async function main() {
  const page = await findPage();
  log('target', page.url);
  const cdp = new Cdp(page.webSocketDebuggerUrl);
  await cdp.open();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await waitFor(cdp, 'typeof window.__TAURI_INTERNALS__ === "object"', 'Tauri runtime', 20000);
  log('Tauri runtime detected');

  if (expectSnapshot) {
    await waitFor(
      cdp,
      `document.body.innerText.includes('Largest files')`,
      'restored snapshot overview',
      30000,
    );
    const status = await cdp.eval(`window.__TAURI_INTERNALS__.invoke('get_scan_status')`);
    log('snapshot status', JSON.stringify(status));
    if (!status.done || !status.files) throw new Error('snapshot was not restored');
    await screenshot(cdp, 'snapshot-overview.png');
    cdp.close();
    log('snapshot restore OK');
    return;
  }

  if (scanPath) {
    if (uiScan) {
      await waitFor(
        cdp,
        `document.body.innerText.includes('See where your space went')`,
        'welcome screen',
        20000,
      );
      await screenshot(cdp, 'welcome.png');
      log('starting scan through the UI');
      await cdp.eval(`(() => {
        const button = document.createElement('button');
        button.dataset.action = 'scan-drive';
        button.dataset.path = ${JSON.stringify(scanPath)};
        button.style.display = 'none';
        document.body.appendChild(button);
        button.click();
        button.remove();
      })()`);
      await waitFor(
        cdp,
        `!!document.querySelector('.scan-overlay') || document.body.innerText.includes('Largest files')`,
        'scan start',
        10000,
      );
      await waitFor(
        cdp,
        `document.body.innerText.includes('Largest files')`,
        'scan completion',
        waitMs,
      );
      await sleep(1200);
    } else {
      log('starting scan', scanPath);
      const started = await cdp.eval(
        `window.__TAURI_INTERNALS__.invoke('start_scan', { path: ${JSON.stringify(scanPath)} })`,
      );
      log('scan status', JSON.stringify(started));
      const deadline = Date.now() + waitMs;
      let last = '';
      while (Date.now() < deadline) {
        const status = await cdp.eval(`window.__TAURI_INTERNALS__.invoke('get_scan_status')`);
        const line = `${status.files} files | ${(status.bytes / 1e9).toFixed(2)} GB | ${status.errors} errors | ${status.currentPath || ''}`;
        if (line !== last) {
          log('scan', line);
          last = line;
        }
        if (status.error) throw new Error(`scan failed: ${status.error}`);
        if (status.done) {
          log('scan complete', JSON.stringify(status));
          break;
        }
        if (!status.running) throw new Error('scan stopped without completing');
        await sleep(400);
      }
      log('reloading UI with the finished snapshot');
      await cdp.send('Page.reload', { ignoreCache: true });
      await waitFor(cdp, 'document.readyState === "complete"', 'page reload', 30000);
      await sleep(1500);
    }

    // Exercise the custom-group backend without changing the final snapshot.
    const sub = path.join(scanPath, 'sub');
    if (fs.existsSync(sub)) {
      const added = await cdp.eval(
        `window.__TAURI_INTERNALS__.invoke('add_custom_group', { path: ${JSON.stringify(sub)} })`,
      );
      const hasCustom = Array.isArray(added) && added.some((g) => g.kind === 'custom');
      log('custom group added', hasCustom, Array.isArray(added) ? added.length : 0);
      if (!hasCustom) throw new Error('add_custom_group did not produce a custom group');
      const removed = await cdp.eval(
        `window.__TAURI_INTERNALS__.invoke('remove_custom_group', { path: ${JSON.stringify(sub)} })`,
      );
      const stillCustom = Array.isArray(removed) && removed.some((g) => g.kind === 'custom');
      log('custom group removed', !stillCustom, Array.isArray(removed) ? removed.length : 0);
      if (stillCustom) throw new Error('remove_custom_group left the custom group behind');
    }
  }

  await waitFor(
    cdp,
    `document.body && (document.body.innerText.includes('Largest files') || document.body.innerText.includes('See where your space went'))`,
    'app shell',
    30000,
  );
  await cdp.eval(`document.querySelector('.toast-close')?.click()`);
  await sleep(250);
  await screenshot(cdp, 'overview.png');

  // Disk health card + SMART modal (real backend)
  await waitFor(
    cdp,
    `!!document.querySelector('[data-action="open-health"]')`,
    'disk health card',
    10000,
  );
  await cdp.eval(`document.querySelector('[data-action="open-health"]')?.click()`);
  await waitFor(cdp, `!!document.querySelector('.health-modal')`, 'SMART modal', 5000);
  await screenshot(cdp, 'disk-health.png');
  await cdp.eval(`document.querySelector('[data-health-close]')?.click()`);
  await sleep(300);

  // Files view
  await cdp.eval(`document.querySelector('[data-view="files"]')?.click()`);
  await sleep(1200);
  await screenshot(cdp, 'files.png');

  if (doDelete) {
    const picker = selectName
      ? `Array.from(document.querySelectorAll('[data-action="toggle-select"]')).find((b) => (b.getAttribute('aria-label') || '').includes(${JSON.stringify(selectName)}))`
      : `document.querySelector('[data-action="toggle-select"]')`;
    const clicked = await cdp.eval(`(() => {
      const el = ${picker};
      if (!el) return null;
      el.click();
      return { id: el.getAttribute('data-id'), label: el.getAttribute('aria-label') };
    })()`);
    if (!clicked) throw new Error(`No selectable file row found${selectName ? ` for ${selectName}` : ''}`);
    log('selected', JSON.stringify(clicked));

    if (multi) {
      const second = await cdp.eval(`(() => {
        const el = Array.from(document.querySelectorAll('[data-action="toggle-select"]'))
          .find((b) => (b.getAttribute('aria-label') || '').includes('bundle.zip'));
        if (!el) return null;
        el.click();
        return { id: el.getAttribute('data-id'), label: el.getAttribute('aria-label') };
      })()`);
      if (!second) throw new Error('Could not select the second file');
      log('selected second', JSON.stringify(second));
    }

    await sleep(400);
    await screenshot(cdp, 'files-selection.png');
    const summary = await cdp.eval(`document.querySelector('.selection-bar')?.innerText || ''`);
    log('selection bar', JSON.stringify(String(summary).replace(/\u00b7/g, '-')));
    if (multi && (!/2 items selected/.test(String(summary)) || !/8 MB/.test(String(summary)))) {
      throw new Error(`multi-selection total is wrong: ${summary}`);
    }

    await cdp.eval(`document.querySelector('[data-action="request-delete"]')?.click()`);
    await waitFor(cdp, `!!document.querySelector('[data-modal-confirm]')`, 'delete modal', 5000);
    if (permanent) {
      await cdp.eval(`document.querySelector('[data-delete-mode="permanent"]')?.click()`);
      await waitFor(cdp, `!document.querySelector('.permanent-confirm')?.hidden`, 'permanent confirmation', 5000);
      const ready = await cdp.eval(`(() => {
        const input = document.querySelector('[data-delete-confirm-input]');
        if (!input) return false;
        input.value = 'DELETE';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return !document.querySelector('[data-modal-confirm]')?.disabled;
      })()`);
      if (!ready) throw new Error('Permanent confirmation did not enable the button');
      await screenshot(cdp, 'delete-permanent-confirm.png');
    } else {
      await screenshot(cdp, 'delete-confirm.png');
    }
    await cdp.eval(`document.querySelector('[data-modal-confirm]')?.click()`);
    await waitFor(cdp, `!document.querySelector('[data-modal-confirm]')`, 'delete completion', 30000);
    await sleep(1200);
    await screenshot(cdp, 'after-delete.png');
    log('delete flow completed');
  }

  // Folders
  await cdp.eval(`document.querySelector('[data-view="folders"]')?.click()`);
  await sleep(1000);
  await screenshot(cdp, 'folders.png');

  // Map
  await cdp.eval(`document.querySelector('[data-view="map"]')?.click()`);
  await sleep(2500);
  await screenshot(cdp, 'map.png');

  // Cleanup
  await cdp.eval(`document.querySelector('[data-view="cleanup"]')?.click()`);
  await sleep(1500);
  await screenshot(cdp, 'cleanup.png');

  // Apps
  await cdp.eval(`document.querySelector('[data-view="apps"]')?.click()`);
  await sleep(1500);
  await screenshot(cdp, 'apps.png');

  // Settings
  await cdp.eval(`document.querySelector('#settings-button')?.click()`);
  await sleep(700);
  await screenshot(cdp, 'settings.png');

  // Language switch: Spanish re-renders the shell without a reload.
  await cdp.eval(`document.querySelector('[data-action="set-language"][data-language="es"]')?.click()`);
  await sleep(600);
  const spanishNav = await cdp.eval(`document.querySelector('[data-view="overview"]')?.textContent || ''`);
  if (String(spanishNav).trim() !== 'Resumen') {
    throw new Error(`Spanish switch failed: nav reads "${spanishNav}"`);
  }
  await screenshot(cdp, 'settings-es.png');

  // Spanish health modal
  await cdp.eval(`document.querySelector('[data-view="overview"]')?.click()`);
  await waitFor(
    cdp,
    `!!document.querySelector('[data-action="open-health"]')`,
    'Spanish disk health card',
    10000,
  );
  await cdp.eval(`document.querySelector('[data-action="open-health"]')?.click()`);
  await waitFor(cdp, `!!document.querySelector('.health-modal')`, 'Spanish SMART modal', 5000);
  await cdp.eval(`document.querySelector('.toast-close')?.click()`);
  await sleep(250);
  await screenshot(cdp, 'disk-health-es.png');
  await cdp.eval(`document.querySelector('[data-health-close]')?.click()`);
  await sleep(300);
  await cdp.eval(`document.querySelector('#settings-button')?.click()`);
  await sleep(600);

  // Spanish delete confirmation, then back to English.
  await cdp.eval(`document.querySelector('[data-view="files"]')?.click()`);
  await sleep(700);
  await cdp.eval(`document.querySelector('[data-action="toggle-select"]')?.click()`);
  await sleep(300);
  await cdp.eval(`document.querySelector('[data-action="request-delete"]')?.click()`);
  await waitFor(cdp, `!!document.querySelector('[data-modal-confirm]')`, 'Spanish delete modal', 5000);
  await screenshot(cdp, 'delete-confirm-es.png');
  await cdp.eval(`document.querySelector('[data-modal-cancel]')?.click()`);
  await sleep(300);
  await cdp.eval(`document.querySelector('#settings-button')?.click()`);
  await sleep(600);
  await cdp.eval(`document.querySelector('[data-action="set-language"][data-language="en"]')?.click()`);
  await sleep(600);

  if (!keepOpen) cdp.close();
  log('done');
}

main().catch((err) => {
  console.error('[e2e] FAILED:', err.stack || err);
  process.exit(1);
});
