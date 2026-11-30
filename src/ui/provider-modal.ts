import { escapeHtml } from '../format';
import { icon } from '../icons';
import { t } from '../i18n';
import type { AiAuthKind, AiProvider, AiProviderInput, AiProviderKind } from '../types';

interface ProviderPreset {
  id: string;
  label: string;
  kind: AiProviderKind;
  name: string;
  baseUrl: string;
  auth: AiAuthKind;
  local: boolean;
  hint: string;
}

const PRESETS: ProviderPreset[] = [
  {
    id: 'opencode',
    label: 'OpenCode (pay-as-you-go + Go)',
    kind: 'open_code',
    name: 'OpenCode',
    baseUrl: 'https://opencode.ai/inference',
    auth: 'bearer',
    local: false,
    hint: 'Uses the OpenCode Console API key. The model list includes both pay-as-you-go and Go models.',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    kind: 'open_ai_compatible',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    auth: 'bearer',
    local: false,
    hint: 'Uses the OpenAI Chat Completions API with an OpenAI API key.',
  },
  {
    id: 'codex',
    label: 'OpenAI Codex / Responses',
    kind: 'open_ai_responses',
    name: 'OpenAI Codex',
    baseUrl: 'https://api.openai.com/v1',
    auth: 'bearer',
    local: false,
    hint: 'Uses the OpenAI Responses API. Requires an OpenAI API key; a ChatGPT/Codex subscription sign-in is not supported.',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    kind: 'open_ai_compatible',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    auth: 'bearer',
    local: false,
    hint: 'One OpenRouter key gives access to many models, including Anthropic, Google and open-weight models.',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    kind: 'open_ai_compatible',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    auth: 'bearer',
    local: false,
    hint: 'Uses the DeepSeek OpenAI-compatible API.',
  },
  {
    id: 'groq',
    label: 'Groq',
    kind: 'open_ai_compatible',
    name: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    auth: 'bearer',
    local: false,
    hint: 'Uses Groq’s OpenAI-compatible endpoint for fast open-weight models.',
  },
  {
    id: 'mistral',
    label: 'Mistral',
    kind: 'open_ai_compatible',
    name: 'Mistral',
    baseUrl: 'https://api.mistral.ai/v1',
    auth: 'bearer',
    local: false,
    hint: 'Uses Mistral’s OpenAI-compatible API.',
  },
  {
    id: 'xai',
    label: 'xAI (Grok)',
    kind: 'open_ai_compatible',
    name: 'xAI',
    baseUrl: 'https://api.x.ai/v1',
    auth: 'bearer',
    local: false,
    hint: 'Uses the xAI OpenAI-compatible API.',
  },
  {
    id: 'ollama',
    label: 'Ollama (local)',
    kind: 'open_ai_compatible',
    name: 'Ollama',
    baseUrl: 'http://localhost:11434/v1',
    auth: 'none',
    local: true,
    hint: 'Local models. No API key and no metadata leaves this machine.',
  },
  {
    id: 'lmstudio',
    label: 'LM Studio (local)',
    kind: 'open_ai_compatible',
    name: 'LM Studio',
    baseUrl: 'http://localhost:1234/v1',
    auth: 'none',
    local: true,
    hint: 'Local models served by LM Studio. No API key and no metadata leaves this machine.',
  },
  {
    id: 'custom',
    label: 'Custom OpenAI-compatible',
    kind: 'open_ai_compatible',
    name: '',
    baseUrl: '',
    auth: 'bearer',
    local: false,
    hint: 'Any endpoint that implements GET /models and POST /chat/completions. Enter the base URL including /v1 if the provider needs it.',
  },
];

let previousFocus: HTMLElement | null = null;

function setBackgroundInert(inert: boolean): void {
  document.querySelectorAll<HTMLElement>('.app-shell').forEach((element) => {
    if (inert) element.setAttribute('inert', '');
    else element.removeAttribute('inert');
  });
  const bar = document.getElementById('selection-bar');
  if (!bar) return;
  if (inert) bar.setAttribute('inert', '');
  else if (bar.classList.contains('is-visible')) bar.removeAttribute('inert');
  else bar.setAttribute('inert', '');
}

export function openProviderModal(options: {
  provider?: AiProvider | null;
  existingIds?: string[];
  onSave: (input: AiProviderInput) => Promise<void>;
}): void {
  const host = document.getElementById('modal-root');
  if (!host) return;
  closeProviderModal();
  const editing = options.provider ?? null;
  let kind: AiProviderKind = editing?.kind ?? 'open_ai_compatible';
  previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  host.innerHTML = `<div class="overlay modal-overlay ai-provider-overlay">
    <div class="modal ai-provider-modal" role="dialog" aria-modal="true" aria-labelledby="provider-modal-title">
      <div class="modal-head">
        <span class="modal-icon ai-icon">${icon('sparkles', { size: 18 })}</span>
        <div class="ai-modal-heading">
          <div class="eyebrow">${escapeHtml(t(editing ? 'Edit provider' : 'Add provider'))}</div>
          <h2 id="provider-modal-title">${editing ? escapeHtml(editing.name) : escapeHtml(t('Connect a model provider'))}</h2>
        </div>
        <button type="button" class="icon-btn modal-close" data-provider-cancel aria-label="${escapeHtml(t('Close'))}">${icon('x', { size: 14 })}</button>
      </div>
      <div class="modal-body">
        <div class="ai-form-grid">
          <label class="ai-form-field ai-form-wide">
            <span>${escapeHtml(t('Preset'))}</span>
            <select id="provider-preset" class="select-input">
              <option value="">${escapeHtml(t(editing ? 'Keep current provider type' : 'Choose a preset...'))}</option>
              ${PRESETS.map((preset) => {
                const alreadyAdded =
                  !editing &&
                  preset.id === 'opencode' &&
                  options.existingIds?.includes('opencode');
                return `<option value="${preset.id}" ${alreadyAdded ? 'disabled' : ''}>${escapeHtml(t(preset.label))}${alreadyAdded ? ` - ${escapeHtml(t('already added, use Edit'))}` : ''}</option>`;
              }).join('')}
            </select>
          </label>
          <label class="ai-form-field">
            <span>${escapeHtml(t('Name'))}</span>
            <input id="provider-name" class="text-input" type="text" value="${escapeHtml(editing?.name ?? '')}" placeholder="${escapeHtml(t('My provider'))}" />
          </label>
          <label class="ai-form-field">
            <span>${escapeHtml(t('Authentication'))}</span>
            <select id="provider-auth" class="select-input">
              <option value="bearer" ${editing?.auth === 'bearer' || !editing ? 'selected' : ''}>${escapeHtml(t('Bearer token'))}</option>
              <option value="api_key" ${editing?.auth === 'api_key' ? 'selected' : ''}>${escapeHtml(t('api-key header'))}</option>
              <option value="none" ${editing?.auth === 'none' ? 'selected' : ''}>${escapeHtml(t('No key (local)'))}</option>
            </select>
          </label>
          <label class="ai-form-field ai-form-wide">
            <span>${escapeHtml(t('Base URL'))}</span>
            <input id="provider-base-url" class="text-input" type="text" value="${escapeHtml(editing?.baseUrl ?? '')}" placeholder="https://api.example.com/v1" spellcheck="false" />
          </label>
          <label class="ai-form-field ai-form-wide">
            <span>${escapeHtml(t('API key'))} ${editing?.hasKey ? escapeHtml(t('(leave blank to keep the saved key)')) : escapeHtml(t('(optional for local providers)'))}</span>
            <input id="provider-key" class="text-input" type="password" autocomplete="off" spellcheck="false" placeholder="${editing?.hasKey ? escapeHtml(t('Key saved · {hint}', { hint: editing.keyHint ?? '••••' })) : escapeHtml(t('Paste the API key'))}" />
          </label>
          <label class="ai-form-field ai-form-wide">
            <span>${escapeHtml(t('Model (optional)'))}</span>
            <input id="provider-model" class="text-input" type="text" value="${escapeHtml(editing?.model ?? '')}" placeholder="${escapeHtml(t('e.g. gpt-4o-mini or llama3.1:8b'))}" spellcheck="false" />
          </label>
          <label class="ai-check ai-form-wide">
            <input type="checkbox" id="provider-local" ${editing?.isLocal ? 'checked' : ''} />
            <span>${escapeHtml(t('Local or LAN endpoint. Allows HTTP for localhost and private addresses; metadata stays on your network.'))}</span>
          </label>
        </div>
        <p class="ai-modal-hint" id="provider-hint">${escapeHtml(editing ? t('Update the endpoint, key or model for this provider.') : t('Pick a preset, then adjust the fields if needed.'))}</p>
        <p class="ai-form-error" id="provider-error" hidden></p>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" data-provider-cancel>${escapeHtml(t('Cancel'))}</button>
        <button type="button" class="btn btn-primary" data-provider-save>${editing ? escapeHtml(t('Save changes')) : escapeHtml(t('Add provider'))}</button>
      </div>
    </div>
  </div>`;

  const presetSelect = host.querySelector<HTMLSelectElement>('#provider-preset');
  const nameInput = host.querySelector<HTMLInputElement>('#provider-name');
  const authSelect = host.querySelector<HTMLSelectElement>('#provider-auth');
  const baseInput = host.querySelector<HTMLInputElement>('#provider-base-url');
  const keyInput = host.querySelector<HTMLInputElement>('#provider-key');
  const modelInput = host.querySelector<HTMLInputElement>('#provider-model');
  const localInput = host.querySelector<HTMLInputElement>('#provider-local');
  const hint = host.querySelector<HTMLElement>('#provider-hint');
  const errorBox = host.querySelector<HTMLElement>('#provider-error');
  const saveButton = host.querySelector<HTMLButtonElement>('[data-provider-save]');
  if (
    !presetSelect ||
    !nameInput ||
    !authSelect ||
    !baseInput ||
    !keyInput ||
    !modelInput ||
    !localInput ||
    !hint ||
    !errorBox ||
    !saveButton
  ) {
    return;
  }

  const showError = (message: string): void => {
    errorBox.textContent = message;
    errorBox.hidden = false;
  };
  const clearError = (): void => {
    errorBox.hidden = true;
    errorBox.textContent = '';
  };
  const setKeyEnabled = (): void => {
    keyInput.disabled = authSelect.value === 'none';
    if (keyInput.disabled) keyInput.value = '';
  };
  const setOpenCodeFields = (isOpenCode: boolean): void => {
    nameInput.disabled = isOpenCode;
    baseInput.disabled = isOpenCode;
    authSelect.disabled = isOpenCode;
    localInput.disabled = isOpenCode;
  };

  const applyPreset = (id: string): void => {
    const preset = PRESETS.find((entry) => entry.id === id);
    if (!preset) return;
    kind = preset.kind;
    nameInput.value = preset.name;
    baseInput.value = preset.baseUrl;
    authSelect.value = preset.auth;
    localInput.checked = preset.local;
    hint.textContent = t(preset.hint);
    setKeyEnabled();
    setOpenCodeFields(preset.kind === 'open_code');
    clearError();
  };

  presetSelect.addEventListener('change', () => applyPreset(presetSelect.value));
  authSelect.addEventListener('change', () => {
    setKeyEnabled();
    clearError();
  });
  if (editing) {
    const current = PRESETS.find((preset) => preset.kind === editing.kind && preset.baseUrl === editing.baseUrl);
    if (current) presetSelect.value = current.id;
    hint.textContent = current ? t(current.hint) : t('Edit the endpoint, key or model for this provider.');
    setOpenCodeFields(editing.kind === 'open_code');
  }
  setKeyEnabled();

  const close = (): void => closeProviderModal();
  host.querySelectorAll('[data-provider-cancel]').forEach((button) => button.addEventListener('click', close));
  const overlay = host.querySelector<HTMLElement>('.ai-provider-overlay');
  overlay?.addEventListener('click', (event) => {
    if (event.target === overlay) close();
  });

  const save = async (): Promise<void> => {
    clearError();
    const name = nameInput.value.trim();
    const baseUrl = baseInput.value.trim();
    const auth = authSelect.value as AiAuthKind;
    const apiKey = keyInput.value.trim() || null;
    if (!name) {
      showError('Give the provider a name.');
      nameInput.focus();
      return;
    }
    if (kind !== 'open_code' && !baseUrl) {
      showError('Enter the base URL for this provider.');
      baseInput.focus();
      return;
    }
    if (auth !== 'none' && !editing?.hasKey && !apiKey) {
      showError('Paste the API key for this provider.');
      keyInput.focus();
      return;
    }
    const input: AiProviderInput = {
      id: editing?.id ?? null,
      name,
      kind,
      baseUrl,
      auth,
      model: modelInput.value.trim() || null,
      modelPlan: editing?.modelPlan ?? null,
      isLocal: localInput.checked,
      apiKey,
    };
    saveButton.disabled = true;
    saveButton.textContent = 'Saving…';
    try {
      await options.onSave(input);
      closeProviderModal();
    } catch (error) {
      saveButton.disabled = false;
      saveButton.textContent = editing ? 'Save changes' : 'Add provider';
      showError(error instanceof Error ? error.message : String(error));
    }
  };

  saveButton.addEventListener('click', () => void save());
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement && event.target.tagName !== 'TEXTAREA') {
      event.preventDefault();
      void save();
      return;
    }
    if (event.key !== 'Tab') return;
    const modal = host.querySelector<HTMLElement>('.ai-provider-modal');
    if (!modal) return;
    const focusable = [
      ...modal.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ].filter((element) => element.offsetParent !== null);
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };
  document.addEventListener('keydown', onKeyDown, true);
  (host as HTMLElement & { __providerKeydown?: (event: KeyboardEvent) => void }).__providerKeydown = onKeyDown;
  setBackgroundInert(true);
  window.setTimeout(() => nameInput.focus(), 30);
}

export function closeProviderModal(): void {
  const host = document.getElementById('modal-root');
  if (!host) return;
  const handler = (host as HTMLElement & { __providerKeydown?: (event: KeyboardEvent) => void })
    .__providerKeydown;
  if (handler) document.removeEventListener('keydown', handler, true);
  delete (host as HTMLElement & { __providerKeydown?: (event: KeyboardEvent) => void })
    .__providerKeydown;
  host.innerHTML = '';
  setBackgroundInert(false);
  previousFocus?.focus({ preventScroll: true });
  previousFocus = null;
}
