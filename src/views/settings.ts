import { escapeHtml, formatBytes } from '../format';
import { icon } from '../icons';
import { activeAiProvider, state } from '../state';
import type { AiAuthKind, AiConfigPublic, AiProvider, AiProviderKind, Settings } from '../types';

function autoThreads(): number {
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 8 : 8;
  return Math.max(1, Math.floor(cores / 2));
}

function switchMarkup(setting: keyof Pick<Settings, 'gentle' | 'grouping'>, label: string): string {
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
    return `<div class="custom-empty">${icon('folder', { size: 15 })}<span>No custom groups yet. Pin any folder to make it a first-class tile.</span></div>`;
  }
  return `<ul class="custom-list">
    ${groups
      .map(
        (path) => `<li class="custom-row">
          <span class="custom-icon">${icon('folder', { size: 15 })}</span>
          <span class="custom-path" title="${escapeHtml(path)}">${escapeHtml(path)}</span>
          ${groupSize(path) > 0 ? `<span class="custom-size">${formatBytes(groupSize(path))}</span>` : ''}
          <button type="button" class="icon-btn bordered danger" data-action="remove-custom-group" data-path="${escapeHtml(path)}" aria-label="Remove custom group ${escapeHtml(path)}" title="Remove group">
            ${icon('x', { size: 13 })}
          </button>
        </li>`,
      )
      .join('')}
  </ul>`;
}

function providerKindLabel(kind: AiProviderKind): string {
  switch (kind) {
    case 'open_code':
      return 'OpenCode';
    case 'open_ai_responses':
      return 'OpenAI Responses';
    default:
      return 'OpenAI-compatible';
  }
}

function authLabel(auth: AiAuthKind): string {
  switch (auth) {
    case 'bearer':
      return 'Bearer token';
    case 'api_key':
      return 'api-key header';
    default:
      return 'No key';
  }
}

function aiModelOptions(provider: AiProvider): string {
  const opencode = provider.kind === 'open_code';
  const current = provider.model
    ? opencode
      ? `${provider.modelPlan ?? 'opencode'}::${provider.model}`
      : provider.model
    : '';
  if (provider.models.length === 0) {
    return `<option value="">${provider.model ? 'Current model' : 'Load models or enter an ID'}</option>`;
  }
  const groups = opencode
    ? [
        { id: 'opencode', label: 'OpenCode' },
        { id: 'opencode-go', label: 'OpenCode Go' },
      ]
    : [{ id: provider.id, label: provider.name }];
  const options = groups
    .map((group) => {
      const models = provider.models.filter((model) => model.provider === group.id);
      if (models.length === 0) return '';
      return `<optgroup label="${escapeHtml(group.label)}">${models
        .map((model) => {
          const value = opencode ? `${model.provider}::${model.id}` : model.id;
          return `<option value="${escapeHtml(value)}" ${current === value ? 'selected' : ''}>${escapeHtml(model.name)}${model.free ? ' · free' : ''}</option>`;
        })
        .join('')}</optgroup>`;
    })
    .join('');
  const currentMissing =
    current &&
    !provider.models.some((model) => (opencode ? `${model.provider}::${model.id}` : model.id) === current)
      ? `<option value="${escapeHtml(current)}" selected>${escapeHtml(provider.model ?? '')} (current)</option>`
      : '';
  return `<option value="">Select a model</option>${currentMissing}${options}`;
}

function aiCard(): string {
  const ai: AiConfigPublic = state.ai ?? {
    enabled: false,
    consent: false,
    redactPaths: true,
    activeProvider: 'opencode',
    providers: [
      {
        id: 'opencode',
        name: 'OpenCode',
        kind: 'open_code',
        baseUrl: 'https://opencode.ai/inference',
        auth: 'bearer',
        model: null,
        modelPlan: null,
        models: [],
        isLocal: false,
        hasKey: false,
        keyHint: null,
      },
    ],
  };
  const provider = activeAiProvider(ai);
  const busy = state.aiBusy;
  const status = state.aiStatus ?? (ai.enabled ? 'Ready' : 'Off');
  if (!provider) {
    return `<section class="settings-card ai-card"><p class="setting-desc">No AI provider configured.</p></section>`;
  }
  const needsKey = provider.auth !== 'none';
  const ready = Boolean((!needsKey || provider.hasKey) && provider.model);
  const canEnable = ai.consent && ready;
  const keyPlaceholder = provider.hasKey ? `Key saved · ${provider.keyHint ?? '••••'}` : 'Paste the API key';
  const providerOptions = ai.providers
    .map(
      (entry) =>
        `<option value="${escapeHtml(entry.id)}" ${entry.id === ai.activeProvider ? 'selected' : ''}>${escapeHtml(entry.name)}</option>`,
    )
    .join('');

  return `<section class="settings-card ai-card" aria-labelledby="ai-settings-title">
    <div class="settings-card-head">
      <span class="settings-card-icon ai-icon">${icon('sparkles', { size: 16 })}</span>
      <div class="settings-card-head-copy">
        <h2 class="settings-card-title" id="ai-settings-title">AI assistant</h2>
        <p class="settings-card-sub">Pick a provider and ask what a file is and whether it is safe to remove. Optional and off by default.</p>
      </div>
      <button type="button" class="switch${ai.enabled ? ' is-on' : ''}" role="switch" aria-checked="${ai.enabled}" aria-label="Enable the AI assistant" data-action="toggle-ai-enabled" ${canEnable || ai.enabled ? '' : 'disabled'} title="${canEnable || ai.enabled ? 'Enable or disable the AI assistant' : 'Add a key, confirm the notice and select a model first'}"><span class="switch-knob"></span></button>
    </div>

    <div class="ai-provider-bar">
      <label class="setting-title" for="ai-provider">Provider</label>
      <div class="ai-provider-controls">
        <select id="ai-provider" class="select-input" ${busy ? 'disabled' : ''}>${providerOptions}</select>
        <button type="button" class="btn btn-sm btn-secondary" data-action="ai-add-provider" ${busy ? 'disabled' : ''}>${icon('plus', { size: 13 })}<span>Add provider</span></button>
        <button type="button" class="btn btn-sm btn-secondary" data-action="ai-edit-provider" ${busy ? 'disabled' : ''}>${icon('sliders', { size: 13 })}<span>Edit</span></button>
        <button type="button" class="icon-btn bordered danger" data-action="ai-delete-provider" aria-label="Delete provider" title="Delete provider" ${ai.providers.length <= 1 || busy ? 'disabled' : ''}>${icon('trash', { size: 13 })}</button>
      </div>
      <div class="ai-provider-meta">
        <span class="ai-provider-pill">${escapeHtml(providerKindLabel(provider.kind))}</span>
        <span class="ai-provider-pill">${escapeHtml(authLabel(provider.auth))}</span>
        <span class="ai-provider-pill${provider.isLocal ? ' is-local' : ''}">${provider.isLocal ? 'Local' : 'Cloud'}</span>
        <span class="ai-provider-url" title="${escapeHtml(provider.baseUrl)}">${escapeHtml(provider.baseUrl || '—')}</span>
      </div>
    </div>

    <div class="ai-grid">
      <div class="ai-field">
        <label class="setting-title" for="ai-api-key">API key</label>
        ${
          needsKey
            ? `<div class="ai-input-row">
                <input id="ai-api-key" class="text-input" type="password" placeholder="${escapeHtml(keyPlaceholder)}" autocomplete="off" spellcheck="false" ${busy ? 'disabled' : ''} />
                <button type="button" class="btn btn-sm btn-secondary" data-action="ai-save-key" ${busy ? 'disabled' : ''}>Save key</button>
                ${provider.hasKey ? `<button type="button" class="icon-btn bordered danger" data-action="ai-clear-key" aria-label="Remove the API key" title="Remove key" ${busy ? 'disabled' : ''}>${icon('x', { size: 13 })}</button>` : ''}
              </div>`
            : `<p class="ai-no-key">${icon('lock', { size: 13 })}<span>No key required for this local provider.</span></p>`
        }
        <p class="setting-desc">${needsKey ? 'Stored in Windows Credential Manager, never in settings.json or the page.' : 'Local endpoints do not need a key.'}</p>
      </div>

      <div class="ai-field">
        <label class="setting-title" for="ai-model">Model</label>
        <div class="ai-input-row">
          <select id="ai-model" class="select-input" ${provider.models.length === 0 || busy ? 'disabled' : ''}>${aiModelOptions(provider)}</select>
          <button type="button" class="btn btn-sm btn-secondary" data-action="ai-refresh-models" ${(!needsKey || provider.hasKey) && !busy ? '' : 'disabled'}>${icon('rotate-cw', { size: 13 })}<span>Load models</span></button>
        </div>
        <div class="ai-input-row">
          <input id="ai-model-manual" class="text-input" type="text" placeholder="Or type a model ID…" value="${escapeHtml(provider.model ?? '')}" ${busy ? 'disabled' : ''} />
          <button type="button" class="btn btn-sm btn-secondary" data-action="ai-save-manual-model" ${busy ? 'disabled' : ''}>Use model</button>
        </div>
        <p class="setting-desc">${provider.kind === 'open_code' ? 'Paid OpenCode and Go models are listed; free-tier models only work inside OpenCode.' : 'Uses the provider model list, or the ID you type.'}</p>
      </div>

      <div class="ai-field ai-consent">
        <label class="ai-check">
          <input type="checkbox" id="ai-consent" ${ai.consent ? 'checked' : ''} ${busy ? 'disabled' : ''} />
          <span>I understand that file metadata (name, path, size, category and local risk notes) is sent to <strong>${escapeHtml(provider.name)}</strong> when I ask a question.</span>
        </label>
        <label class="ai-check">
          <input type="checkbox" id="ai-redact" ${ai.redactPaths ? 'checked' : ''} ${busy ? 'disabled' : ''} />
          <span>Redact my Windows user name from paths before sending them.</span>
        </label>
      </div>

      <div class="ai-actions">
        <button type="button" class="btn btn-sm btn-secondary" data-action="ai-test" ${ready && !busy ? '' : 'disabled'}>${icon('sparkles', { size: 13 })}<span>Test connection</span></button>
        <span class="ai-status" id="ai-status" role="status" aria-live="polite">${escapeHtml(status)}</span>
      </div>
    </div>

    <div class="ai-privacy-note">${icon('shield-check', { size: 13 })}<span>The AI is advisory. Local safety rules can raise the risk level but never lower it, and the app still only moves items to the Recycle Bin.</span></div>
  </section>`;
}

export function renderSettings(): string {
  const cfg = state.settings;
  const auto = cfg.threads === 0;
  const threads = cfg.threads === 0 ? autoThreads() : cfg.threads;

  return `<section class="view view-settings" aria-label="Settings">
    <div class="settings-wrap">
      <div class="settings-head">
        <button type="button" class="icon-btn back-btn" data-action="settings-back" aria-label="Back">${icon('arrow-left', { size: 16 })}</button>
        <div class="settings-heading">
          <div class="eyebrow">Preferences</div>
          <h1 class="page-title">Settings</h1>
          <p class="page-subtitle">Scan behaviour, custom groups and privacy.</p>
        </div>
        <span class="saved-pill" id="settings-saved" aria-live="polite">${icon('check', { size: 12 })}<span>Saved</span></span>
      </div>

      <div class="settings-grid">
        <div class="settings-col">
          <section class="settings-card" aria-labelledby="scan-settings-title">
            <div class="settings-card-head">
              <span class="settings-card-icon">${icon('sliders', { size: 16 })}</span>
              <div>
                <h2 class="settings-card-title" id="scan-settings-title">Scanning</h2>
                <p class="settings-card-sub">Trade speed for how much of the machine the scan may use.</p>
              </div>
            </div>

            <div class="setting-row">
              <div class="setting-copy">
                <div class="setting-title">Worker threads</div>
                <div class="setting-desc">Parallel directory walks. Auto uses half the logical CPUs.</div>
              </div>
              <div class="worker-control">
                <div class="auto-row">
                  <span class="auto-label">Auto</span>
                  <button type="button" class="switch${auto ? ' is-on' : ''}" role="switch" aria-checked="${auto}" aria-label="Automatic worker threads" data-action="toggle-auto-workers"><span class="switch-knob"></span></button>
                </div>
                <div class="thread-slider">
                  <input id="threads-range" type="range" min="1" max="32" step="1" value="${threads}" ${auto ? 'disabled' : ''} aria-label="Worker thread count" />
                  <span class="thread-value" id="threads-value">${auto ? `Auto · ${autoThreads()} threads` : `${cfg.threads} threads`}</span>
                </div>
              </div>
            </div>

            <div class="setting-row">
              <div class="setting-copy">
                <div class="setting-title">Gentle scan</div>
                <div class="setting-desc">Throttles I/O between directory batches so the rest of the system stays responsive.</div>
              </div>
              ${switchMarkup('gentle', 'Gentle scan')}
            </div>

            <div class="setting-row">
              <div class="setting-copy">
                <div class="setting-title">Collapse groups by default</div>
                <div class="setting-desc">Show detected games and projects as a single tile when the map opens.</div>
              </div>
              ${switchMarkup('grouping', 'Collapse groups by default')}
            </div>
          </section>

          <section class="settings-card" aria-labelledby="custom-groups-title">
            <div class="settings-card-head">
              <span class="settings-card-icon">${icon('folder-plus', { size: 16 })}</span>
              <div class="settings-card-head-copy">
                <h2 class="settings-card-title" id="custom-groups-title">Custom groups</h2>
                <p class="settings-card-sub">Folders you want treated as a single app-like unit.</p>
              </div>
              <button type="button" class="btn btn-sm btn-secondary" data-action="add-custom-group">${icon('plus', { size: 13 })}<span>Add folder</span></button>
            </div>
            ${customGroups()}
          </section>
        </div>

        <div class="settings-col">
          <section class="info-card privacy-card" aria-labelledby="privacy-title">
            <span class="info-card-icon">${icon('shield-check', { size: 18 })}</span>
            <h2 class="info-card-title" id="privacy-title">Local by default.</h2>
            <p class="info-card-copy">Disk Manager reads the filesystem directly on this machine. The optional AI assistant is the only feature that can send data, and only file metadata to OpenCode when you ask.</p>
            <div class="info-rows">
              <div class="info-row"><span>Network access</span><strong>Off unless AI is on</strong></div>
              <div class="info-row"><span>AI provider</span><strong>OpenCode (optional)</strong></div>
              <div class="info-row"><span>Telemetry</span><strong>Off</strong></div>
              <div class="info-row"><span>Settings file</span><strong class="mono-small">%APPDATA%\\DiskManager</strong></div>
            </div>
          </section>

          <section class="info-card safety-card" aria-labelledby="safety-title">
            <span class="info-card-icon">${icon('trash', { size: 18 })}</span>
            <h2 class="info-card-title" id="safety-title">Safe by default.</h2>
            <p class="info-card-copy">Deletions are recoverable and the scan root is always protected.</p>
            <ul class="safety-list">
              <li>${icon('check', { size: 12 })}<span>Items move to the Recycle Bin, never permanent delete.</span></li>
              <li>${icon('check', { size: 12 })}<span>The scan root can never be selected or removed.</span></li>
              <li>${icon('check', { size: 12 })}<span>Locked files are reported individually, not silently skipped.</span></li>
            </ul>
          </section>

          <section class="info-card about-card">
            <div class="info-card-icon">${icon('hard-drive', { size: 18 })}</div>
            <h2 class="info-card-title">Disk Manager</h2>
            <p class="info-card-copy">v0.1.0 · local-first Windows disk explorer</p>
            <div class="info-rows">
              <div class="info-row"><span>Runtime</span><strong>${state.demo ? 'Browser demo' : 'Tauri 2'}</strong></div>
              <div class="info-row"><span>AI</span><strong>${state.ai?.enabled ? 'Enabled' : 'Optional'}</strong></div>
              <div class="info-row"><span>Last root</span><strong class="mono-small" title="${escapeHtml(cfg.lastRoot ?? '')}">${escapeHtml(cfg.lastRoot ?? '—')}</strong></div>
            </div>
          </section>
        </div>
      </div>
      ${aiCard()}
    </div>
  </section>`;
}
