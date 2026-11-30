import { escapeHtml, formatBytes } from '../format';
import { icon } from '../icons';
import { getLanguage, t } from '../i18n';
import { state } from '../state';
import type { Settings } from '../types';

function autoThreads(): number {
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 8 : 8;
  return Math.max(1, Math.floor(cores / 2));
}

function switchMarkup(
  setting: keyof Pick<Settings, 'gentle' | 'grouping' | 'dedupeHardlinks' | 'dryRun'>,
  label: string,
): string {
  const on = Boolean(state.settings[setting]);
  return `<button type="button" class="switch${on ? ' is-on' : ''}" role="switch" aria-checked="${on}" aria-label="${escapeHtml(label)}" data-action="toggle-setting" data-setting="${setting}"><span class="switch-knob"></span></button>`;
}

function groupSize(path: string): number {
  const group = state.groups.find((entry) => entry.path.toLowerCase() === path.toLowerCase());
  return group?.size ?? 0;
}

function customGroups(): string {
  const groups = state.settings.customGroups;
  if (groups.length === 0) {
    return `<div class="custom-empty">${icon('folder', { size: 15 })}<span>${escapeHtml(t('No custom groups yet. Pin any folder to make it a first-class tile.'))}</span></div>`;
  }
  return `<ul class="custom-list">
    ${groups
      .map(
        (path) => `<li class="custom-row">
          <span class="custom-icon">${icon('folder', { size: 15 })}</span>
          <span class="custom-path" title="${escapeHtml(path)}">${escapeHtml(path)}</span>
          ${groupSize(path) > 0 ? `<span class="custom-size">${formatBytes(groupSize(path))}</span>` : ''}
          <button type="button" class="icon-btn bordered danger" data-action="remove-custom-group" data-path="${escapeHtml(path)}" aria-label="${escapeHtml(t('Remove custom group {path}', { path }))}" title="${escapeHtml(t('Remove group'))}">
            ${icon('x', { size: 13 })}
          </button>
        </li>`,
      )
      .join('')}
  </ul>`;
}

function rulesCard(): string {
  const info = state.rulesInfo;
  const path = info?.path ?? '%APPDATA%\\DiskManager\\rules';
  const errors = info?.errors ?? [];
  const counts = info
    ? t('{categories} category rules · {groups} group rules · {protected} protected · {cleanup} cleanup', {
        categories: info.categories,
        groups: info.groups,
        protected: info.protected,
        cleanup: info.cleanup,
      })
    : t('Loading rules…');
  return `<section class="settings-card" aria-labelledby="rules-title">
    <div class="settings-card-head">
      <span class="settings-card-icon">${icon('sliders', { size: 16 })}</span>
      <div class="settings-card-head-copy">
        <h2 class="settings-card-title" id="rules-title">${escapeHtml(t('Rules'))}</h2>
        <p class="settings-card-sub">${escapeHtml(t('Optional TOML overrides for categories, groups, protection and cleanup.'))}</p>
      </div>
      <button type="button" class="btn btn-sm btn-secondary" data-action="reload-rules">${icon('rotate-cw', { size: 13 })}<span>${escapeHtml(t('Reload'))}</span></button>
    </div>
    <div class="rules-path mono-small" title="${escapeHtml(path)}">${escapeHtml(path)}</div>
    <div class="rules-counts">${escapeHtml(counts)}</div>
    ${
      errors.length > 0
        ? `<ul class="rules-errors">${errors.map((error) => `<li>${escapeHtml(error)}</li>`).join('')}</ul>`
        : ''
    }
    <div class="rules-actions">
      <button type="button" class="btn btn-sm btn-secondary" data-action="open-rules">${icon('folder-open', { size: 13 })}<span>${escapeHtml(t('Open rules folder'))}</span></button>
      <span class="rules-note">${escapeHtml(t('Changes apply on the next scan.'))}</span>
    </div>
  </section>`;
}

function languageCard(): string {
  const current = getLanguage();
  const option = (value: 'en' | 'es', label: string): string => `<button type="button" class="language-option${current === value ? ' is-active' : ''}" data-action="set-language" data-language="${value}" aria-pressed="${current === value}">
    <span class="language-code">${value.toUpperCase()}</span>
    <span>${escapeHtml(label)}</span>
    ${current === value ? icon('check', { size: 13 }) : ''}
  </button>`;
  return `<section class="settings-card" aria-labelledby="language-title">
    <div class="settings-card-head">
      <span class="settings-card-icon">${icon('languages', { size: 16 })}</span>
      <div class="settings-card-head-copy">
        <h2 class="settings-card-title" id="language-title">${escapeHtml(t('Language'))}</h2>
        <p class="settings-card-sub">${escapeHtml(t('Choose the language used across the interface. It applies immediately.'))}</p>
      </div>
    </div>
    <div class="language-options" role="group" aria-label="${escapeHtml(t('Interface language'))}">
      ${option('en', t('English'))}
      ${option('es', t('Español'))}
    </div>
  </section>`;
}

export function renderSettings(): string {
  const cfg = state.settings;
  const auto = cfg.threads === 0;
  const threads = cfg.threads === 0 ? autoThreads() : cfg.threads;
  const allocated = cfg.measure === 'allocated';

  return `<section class="view view-settings" aria-label="${escapeHtml(t('Settings'))}">
    <div class="settings-wrap">
      <div class="settings-head">
        <button type="button" class="icon-btn back-btn" data-action="settings-back" aria-label="${escapeHtml(t('Back'))}">${icon('arrow-left', { size: 16 })}</button>
        <div class="settings-heading">
          <div class="eyebrow">${escapeHtml(t('Preferences'))}</div>
          <h1 class="page-title">${escapeHtml(t('Settings'))}</h1>
          <p class="page-subtitle">${escapeHtml(t('Scan behaviour, custom groups and privacy.'))}</p>
        </div>
        <span class="saved-pill" id="settings-saved" aria-live="polite">${icon('check', { size: 12 })}<span>${escapeHtml(t('Saved'))}</span></span>
      </div>

      <div class="settings-grid">
        <div class="settings-col">
          <section class="settings-card" aria-labelledby="scan-settings-title">
            <div class="settings-card-head">
              <span class="settings-card-icon">${icon('sliders', { size: 16 })}</span>
              <div>
                <h2 class="settings-card-title" id="scan-settings-title">${escapeHtml(t('Scan settings'))}</h2>
                <p class="settings-card-sub">${escapeHtml(t('Trade speed for how much of the machine the scan may use.'))}</p>
              </div>
            </div>

            <div class="setting-row">
              <div class="setting-copy">
                <div class="setting-title">${escapeHtml(t('Worker threads'))}</div>
                <div class="setting-desc">${escapeHtml(t('Parallel directory walks. Auto uses half the logical CPUs.'))}</div>
              </div>
              <div class="worker-control">
                <div class="auto-row">
                  <span class="auto-label">${escapeHtml(t('Auto'))}</span>
                  <button type="button" class="switch${auto ? ' is-on' : ''}" role="switch" aria-checked="${auto}" aria-label="${escapeHtml(t('Automatic worker threads'))}" data-action="toggle-auto-workers"><span class="switch-knob"></span></button>
                </div>
                <div class="thread-slider">
                  <input id="threads-range" type="range" min="1" max="32" step="1" value="${threads}" ${auto ? 'disabled' : ''} aria-label="${escapeHtml(t('Worker thread count'))}" />
                  <span class="thread-value" id="threads-value">${escapeHtml(auto ? t('Auto · {n} threads', { n: autoThreads() }) : t('{n} threads', { n: cfg.threads }))}</span>
                </div>
              </div>
            </div>

            <div class="setting-row">
              <div class="setting-copy">
                <div class="setting-title">${escapeHtml(t('Gentle scan'))}</div>
                <div class="setting-desc">${escapeHtml(t('Throttles I/O between directory batches so the rest of the system stays responsive.'))}</div>
              </div>
              ${switchMarkup('gentle', t('Gentle scan'))}
            </div>

            <div class="setting-row">
              <div class="setting-copy">
                <div class="setting-title">${escapeHtml(t('Collapse groups by default'))}</div>
                <div class="setting-desc">${escapeHtml(t('Show detected games and projects as a single tile when the map opens.'))}</div>
              </div>
              ${switchMarkup('grouping', t('Collapse groups by default'))}
            </div>

            <div class="setting-row">
              <div class="setting-copy">
                <div class="setting-title">${escapeHtml(t('Size on disk (allocated)'))}</div>
                <div class="setting-desc">${escapeHtml(t('Cluster-rounded and compressed sizes instead of logical file lengths. Applies to the next scan.'))}</div>
              </div>
              <button type="button" class="switch${allocated ? ' is-on' : ''}" role="switch" aria-checked="${allocated}" aria-label="${escapeHtml(t('Measure size on disk'))}" data-action="toggle-measure"><span class="switch-knob"></span></button>
            </div>

            <div class="setting-row">
              <div class="setting-copy">
                <div class="setting-title">${escapeHtml(t('Deduplicate hard links'))}</div>
                <div class="setting-desc">${escapeHtml(t('Count a file with several hard links once. Applies to the next scan.'))}</div>
              </div>
              ${switchMarkup('dedupeHardlinks', t('Deduplicate hard links'))}
            </div>
          </section>

          <section class="settings-card" aria-labelledby="custom-groups-title">
            <div class="settings-card-head">
              <span class="settings-card-icon">${icon('folder-plus', { size: 16 })}</span>
              <div class="settings-card-head-copy">
                <h2 class="settings-card-title" id="custom-groups-title">${escapeHtml(t('Custom groups'))}</h2>
                <p class="settings-card-sub">${escapeHtml(t('Folders you want treated as a single app-like unit.'))}</p>
              </div>
              <button type="button" class="btn btn-sm btn-secondary" data-action="add-custom-group">${icon('plus', { size: 13 })}<span>${escapeHtml(t('Add folder'))}</span></button>
            </div>
            ${customGroups()}
          </section>

          ${rulesCard()}
        </div>

        <div class="settings-col">
          ${languageCard()}

          <section class="info-card privacy-card" aria-labelledby="privacy-title">
            <span class="info-card-icon">${icon('shield-check', { size: 18 })}</span>
            <h2 class="info-card-title" id="privacy-title">${escapeHtml(t('Everything stays local.'))}</h2>
            <p class="info-card-copy">${escapeHtml(t('Disk Manager reads the filesystem directly on this machine. There is no cloud sync, no account and no telemetry.'))}</p>
            <div class="info-rows">
              <div class="info-row"><span>${escapeHtml(t('Network access'))}</span><strong>${escapeHtml(t('None'))}</strong></div>
              <div class="info-row"><span>${escapeHtml(t('Telemetry'))}</span><strong>${escapeHtml(t('Off'))}</strong></div>
              <div class="info-row"><span>${escapeHtml(t('Settings file'))}</span><strong class="mono-small">%APPDATA%\\DiskManager</strong></div>
            </div>
          </section>

          <section class="info-card safety-card" aria-labelledby="safety-title">
            <span class="info-card-icon">${icon('trash', { size: 18 })}</span>
            <h2 class="info-card-title" id="safety-title">${escapeHtml(t('Safe by default.'))}</h2>
            <p class="info-card-copy">${escapeHtml(t('Recycle Bin by default. Permanent deletion requires typing DELETE; protected paths are refused.'))}</p>
            <ul class="safety-list">
              <li>${icon('check', { size: 12 })}<span>${escapeHtml(t('Items move to the Recycle Bin unless you explicitly choose permanent delete.'))}</span></li>
              <li>${icon('check', { size: 12 })}<span>${escapeHtml(t('The scan root and rule-protected system folders can never be removed.'))}</span></li>
              <li>${icon('check', { size: 12 })}<span>${escapeHtml(t('Locked files are reported individually, not silently skipped.'))}</span></li>
            </ul>

            <div class="safety-controls">
              <div class="safety-row">
                <div class="safety-row-copy">
                  <strong>${escapeHtml(t('Dry run'))}</strong>
                  <span>${escapeHtml(t('Simulate deletions without touching disk.'))}</span>
                </div>
                ${switchMarkup('dryRun', t('Dry run'))}
              </div>
              <div class="protected-head">
                <span>${escapeHtml(t('Protected paths'))}</span>
                <button type="button" class="text-link" data-action="add-protected-path">${icon('plus', { size: 12 })}<span>${escapeHtml(t('Add folder'))}</span></button>
              </div>
              ${
                state.settings.protectedPaths.length > 0
                  ? `<ul class="protected-list">${state.settings.protectedPaths
                      .map(
                        (path) => `<li>
                          <span class="protected-path" title="${escapeHtml(path)}">${escapeHtml(path)}</span>
                          <button type="button" class="icon-btn bordered danger" data-action="remove-protected-path" data-path="${escapeHtml(path)}" aria-label="${escapeHtml(t('Remove protected path {path}', { path }))}">${icon('x', { size: 12 })}</button>
                        </li>`,
                      )
                      .join('')}</ul>`
                  : `<p class="protected-empty">${escapeHtml(t('No extra paths. The rules protect system folders by default.'))}</p>`
              }
              <button type="button" class="btn btn-sm btn-secondary safety-log" data-action="open-actions-log">${icon('file', { size: 13 })}<span>${escapeHtml(t('Open actions log'))}</span></button>
            </div>
          </section>

          <section class="info-card about-card">
            <div class="info-card-icon">${icon('hard-drive', { size: 18 })}</div>
            <h2 class="info-card-title">Disk Manager</h2>
            <p class="info-card-copy">${escapeHtml(t('v0.1.0 · local-only Windows disk explorer'))}</p>
            <div class="info-rows">
              <div class="info-row"><span>${escapeHtml(t('Runtime'))}</span><strong>${escapeHtml(state.demo ? t('Browser demo') : 'Tauri 2')}</strong></div>
              <div class="info-row"><span>${escapeHtml(t('Last root'))}</span><strong class="mono-small" title="${escapeHtml(cfg.lastRoot ?? '')}">${escapeHtml(cfg.lastRoot ?? '—')}</strong></div>
            </div>
          </section>
        </div>
      </div>
    </div>
  </section>`;
}
