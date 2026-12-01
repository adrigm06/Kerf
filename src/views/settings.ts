import { escapeHtml, formatBytes } from '../format';
import { icon } from '../icons';
import { getLanguage, locale, t } from '../i18n';
import { activeAiProvider, state } from '../state';
import type { AiAuthKind, AiConfigPublic, AiProvider, AiProviderKind, Settings } from '../types';

function autoThreads(): number {
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 8 : 8;
  return Math.max(1, Math.floor(cores / 2));
}

function switchMarkup(
  setting: keyof Pick<
    Settings,
    'gentle' | 'grouping' | 'dedupeHardlinks' | 'dryRun' | 'checkUpdates'
  >,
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
  const path = info?.path ?? '%APPDATA%\\Kerf\\rules';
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
  const status = state.aiStatus ?? (ai.enabled ? t('Ready') : t('Disabled'));
  if (!provider) {
    return `<section class="settings-card ai-card"><p class="setting-desc">${escapeHtml(t('No AI provider configured.'))}</p></section>`;
  }
  const needsKey = provider.auth !== 'none';
  const ready = Boolean((!needsKey || provider.hasKey) && provider.model);
  const canEnable = ai.consent && ready;
  const keyPlaceholder = provider.hasKey ? t('Key saved · {hint}', { hint: provider.keyHint ?? '••••' }) : t('Paste the API key');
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
        <h2 class="settings-card-title" id="ai-settings-title">${escapeHtml(t('AI assistant'))}</h2>
        <p class="settings-card-sub">${escapeHtml(t('Pick a provider and ask what a file is and whether it is safe to remove. Optional and off by default.'))}</p>
      </div>
      <button type="button" class="switch${ai.enabled ? ' is-on' : ''}" role="switch" aria-checked="${ai.enabled}" aria-label="${escapeHtml(t('Enable the AI assistant'))}" data-action="toggle-ai-enabled" ${canEnable || ai.enabled ? '' : 'disabled'} title="${escapeHtml(t(canEnable || ai.enabled ? 'Enable or disable the AI assistant' : 'Add a key, confirm the notice and select a model first'))}"><span class="switch-knob"></span></button>
    </div>

    <div class="ai-provider-bar">
      <label class="setting-title" for="ai-provider">${escapeHtml(t('Provider'))}</label>
      <div class="ai-provider-controls">
        <select id="ai-provider" class="select-input" ${busy ? 'disabled' : ''}>${providerOptions}</select>
        <button type="button" class="btn btn-sm btn-secondary" data-action="ai-add-provider" ${busy ? 'disabled' : ''}>${icon('plus', { size: 13 })}<span>${escapeHtml(t('Add provider'))}</span></button>
        <button type="button" class="btn btn-sm btn-secondary" data-action="ai-edit-provider" ${busy ? 'disabled' : ''}>${icon('sliders', { size: 13 })}<span>${escapeHtml(t('Edit'))}</span></button>
        <button type="button" class="icon-btn bordered danger" data-action="ai-delete-provider" aria-label="${escapeHtml(t('Delete provider'))}" title="${escapeHtml(t('Delete provider'))}" ${ai.providers.length <= 1 || busy ? 'disabled' : ''}>${icon('trash', { size: 13 })}</button>
      </div>
      <div class="ai-provider-meta">
        <span class="ai-provider-pill">${escapeHtml(providerKindLabel(provider.kind))}</span>
        <span class="ai-provider-pill">${escapeHtml(authLabel(provider.auth))}</span>
        <span class="ai-provider-pill${provider.isLocal ? ' is-local' : ''}">${escapeHtml(t(provider.isLocal ? 'Local' : 'Cloud'))}</span>
        <span class="ai-provider-url" title="${escapeHtml(provider.baseUrl)}">${escapeHtml(provider.baseUrl || '—')}</span>
      </div>
    </div>

    <div class="ai-grid">
      <div class="ai-field">
        <label class="setting-title" for="ai-api-key">${escapeHtml(t('API key'))}</label>
        ${
          needsKey
            ? `<div class="ai-input-row">
                <input id="ai-api-key" class="text-input" type="password" placeholder="${escapeHtml(keyPlaceholder)}" autocomplete="off" spellcheck="false" ${busy ? 'disabled' : ''} />
                <button type="button" class="btn btn-sm btn-secondary" data-action="ai-save-key" ${busy ? 'disabled' : ''}>${escapeHtml(t('Save key'))}</button>
                ${provider.hasKey ? `<button type="button" class="icon-btn bordered danger" data-action="ai-clear-key" aria-label="${escapeHtml(t('Remove the API key'))}" title="${escapeHtml(t('Remove key'))}" ${busy ? 'disabled' : ''}>${icon('x', { size: 13 })}</button>` : ''}
              </div>`
            : `<p class="ai-no-key">${icon('lock', { size: 13 })}<span>${escapeHtml(t('No key required for this local provider.'))}</span></p>`
        }
        <p class="setting-desc">${escapeHtml(t(needsKey ? 'Stored in Windows Credential Manager, never in settings.json or the page.' : 'Local endpoints do not need a key.'))}</p>
      </div>

      <div class="ai-field">
        <label class="setting-title" for="ai-model">${escapeHtml(t('Model'))}</label>
        <div class="ai-input-row">
          <select id="ai-model" class="select-input" ${provider.models.length === 0 || busy ? 'disabled' : ''}>${aiModelOptions(provider)}</select>
          <button type="button" class="btn btn-sm btn-secondary" data-action="ai-refresh-models" ${(!needsKey || provider.hasKey) && !busy ? '' : 'disabled'}>${icon('rotate-cw', { size: 13 })}<span>${escapeHtml(t('Load models'))}</span></button>
        </div>
        <div class="ai-input-row">
          <input id="ai-model-manual" class="text-input" type="text" placeholder="${escapeHtml(t('Or type a model ID...'))}" value="${escapeHtml(provider.model ?? '')}" ${busy ? 'disabled' : ''} />
          <button type="button" class="btn btn-sm btn-secondary" data-action="ai-save-manual-model" ${busy ? 'disabled' : ''}>${escapeHtml(t('Use model'))}</button>
        </div>
        <p class="setting-desc">${escapeHtml(t(provider.kind === 'open_code' ? 'Paid OpenCode and Go models are listed; free-tier models only work inside OpenCode.' : 'Uses the provider model list, or the ID you type.'))}</p>
      </div>

      <div class="ai-field ai-consent">
        <label class="ai-check">
          <input type="checkbox" id="ai-consent" ${ai.consent ? 'checked' : ''} ${busy ? 'disabled' : ''} />
          <span>${escapeHtml(t('I understand that file metadata (name, path, size, category and local risk notes) is sent to'))} <strong>${escapeHtml(provider.name)}</strong> ${escapeHtml(t('when I ask a question.'))}</span>
        </label>
        <label class="ai-check">
          <input type="checkbox" id="ai-redact" ${ai.redactPaths ? 'checked' : ''} ${busy ? 'disabled' : ''} />
          <span>${escapeHtml(t('Redact my Windows user name from paths before sending them.'))}</span>
        </label>
      </div>

      <div class="ai-actions">
        <button type="button" class="btn btn-sm btn-secondary" data-action="ai-test" ${ready && !busy ? '' : 'disabled'}>${icon('sparkles', { size: 13 })}<span>${escapeHtml(t('Test connection'))}</span></button>
        <span class="ai-status" id="ai-status" role="status" aria-live="polite">${escapeHtml(status)}</span>
      </div>
    </div>

    <div class="ai-privacy-note">${icon('shield-check', { size: 13 })}<span>${escapeHtml(t('The AI is advisory. Local safety rules can raise the risk level but never lower it, and the AI never deletes anything.'))}</span></div>
  </section>`;
}

function explorerCard(): string {
  if (state.demo) return '';
  const status = state.contextMenu;
  const enabled = status?.state === 'enabled';
  const stale = status?.state === 'stale';
  const description =
    status === null
      ? t('Checking the current registration…')
      : enabled
        ? t('Registered for {exe}.', { exe: status.exe ?? '' })
        : stale
          ? t('The registered path no longer matches this executable. Toggle it to repair it.')
          : t('Not registered. It only writes to your user account.');
  return `<section class="settings-card" aria-labelledby="explorer-title">
    <div class="settings-card-head">
      <span class="settings-card-icon">${icon('folder-open', { size: 16 })}</span>
      <div>
        <h2 class="settings-card-title" id="explorer-title">${escapeHtml(t('Explorer integration'))}</h2>
        <p class="settings-card-sub">${escapeHtml(t('Right-click a folder or a drive to analyze it with Kerf.'))}</p>
      </div>
    </div>
    <div class="setting-row">
      <div class="setting-copy">
        <div class="setting-title">${escapeHtml(t('Add "Analyze with Kerf"'))}</div>
        <div class="setting-desc">${escapeHtml(description)}</div>
      </div>
      <button type="button" class="switch${enabled ? ' is-on' : ''}" role="switch" aria-checked="${enabled}" aria-label="${escapeHtml(t('Explorer integration'))}" data-action="toggle-shell" ${state.contextMenuBusy || status === null ? 'disabled' : ''}><span class="switch-knob"></span></button>
    </div>
    <p class="setting-desc setting-footnote">${escapeHtml(t('No administrator rights: the entry lives in your user account and the current executable path is used.'))}</p>
  </section>`;
}

function updateCard(): string {
  const cfg = state.settings;
  const last = cfg.lastUpdateCheck ? new Date(cfg.lastUpdateCheck) : null;
  const checked =
    last && !Number.isNaN(last.getTime())
      ? t('Last check: {date}', {
          date: last.toLocaleString(locale(), {
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
          }),
        })
      : t('Not checked yet');
  const skipped = cfg.dismissedVersion ? ` · ${t('Skipped v{version}', { version: cfg.dismissedVersion })}` : '';
  return `<section class="settings-card" aria-labelledby="updates-title">
    <div class="settings-card-head">
      <span class="settings-card-icon">${icon('download', { size: 16 })}</span>
      <div>
        <h2 class="settings-card-title" id="updates-title">${escapeHtml(t('Updates'))}</h2>
        <p class="settings-card-sub">${escapeHtml(t('Kerf is portable: it never installs anything silently. The check only reads the latest GitHub release.'))}</p>
      </div>
    </div>
    <div class="setting-row">
      <div class="setting-copy">
        <div class="setting-title">${escapeHtml(t('Check for updates'))}</div>
        <div class="setting-desc">${escapeHtml(t('One request to GitHub at most once a day. Turn it off and Kerf makes no network calls on its own.'))}</div>
      </div>
      ${switchMarkup('checkUpdates', t('Check for updates'))}
    </div>
    <div class="update-settings-footer">
      <span class="update-current">
        <strong class="mono-small">v${__APP_VERSION__}</strong>
        <span class="update-current-meta">${escapeHtml(checked)}${escapeHtml(skipped)}</span>
      </span>
      <button type="button" class="btn btn-sm btn-secondary" data-action="check-updates" ${state.updateChecking ? 'disabled' : ''}>
        ${icon('rotate-cw', { size: 13 })}<span>${escapeHtml(t(state.updateChecking ? 'Checking…' : 'Check now'))}</span>
      </button>
    </div>
    <p class="setting-desc setting-footnote">${escapeHtml(t('The check only reads the public release: no account, no identifiers and nothing about your files.'))}</p>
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

          ${explorerCard()}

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
          ${aiCard()}
          ${updateCard()}

          <section class="info-card privacy-card" aria-labelledby="privacy-title">
            <span class="info-card-icon">${icon('shield-check', { size: 18 })}</span>
            <h2 class="info-card-title" id="privacy-title">${escapeHtml(t('Everything stays local.'))}</h2>
            <p class="info-card-copy">${escapeHtml(t('Kerf reads the filesystem directly on this machine. There is no cloud sync, no account and no telemetry. The update check is the only outbound request, and it can be turned off.'))}</p>
            <div class="info-rows">
              <div class="info-row"><span>${escapeHtml(t('Network access'))}</span><strong>${escapeHtml(t('Update check only'))}</strong></div>
              <div class="info-row"><span>${escapeHtml(t('Telemetry'))}</span><strong>${escapeHtml(t('Off'))}</strong></div>
              <div class="info-row"><span>${escapeHtml(t('Settings file'))}</span><strong class="mono-small">%APPDATA%\\Kerf</strong></div>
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
            <h2 class="info-card-title">Kerf</h2>
            <p class="info-card-copy">${escapeHtml(t('v{version} · local-only Windows disk explorer', { version: __APP_VERSION__ }))}</p>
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
