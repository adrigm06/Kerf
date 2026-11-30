import { escapeHtml, formatBytes, formatPercent } from '../format';
import { icon } from '../icons';
import { t } from '../i18n';
import type { AiAnswer, AiMode, AiVerdict, SelectableItem } from '../types';

const VERDICT_LABEL: Record<AiVerdict, string> = {
  safe: 'Safe to remove',
  caution: 'Review before removing',
  risky: 'Do not remove',
  unknown: 'Not enough context',
};

const MODE_LABEL: Record<AiMode, string> = {
  explain: 'Explain this item',
  delete_advice: 'Can I delete this?',
  custom: 'Question',
};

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

function answerMarkup(answer: AiAnswer): string {
  const confidence = Math.round(answer.confidence * 100);
  const source = answer.providerName ? `${answer.providerName} · ${answer.model}` : answer.model;
  const evidence = answer.evidence.length
    ? `<ul class="ai-evidence">${answer.evidence.map((item) => `<li>${icon('check', { size: 11 })}<span>${escapeHtml(item)}</span></li>`).join('')}</ul>`
    : '';
  return `<div class="ai-answer">
    <div class="ai-verdict-row">
      <span class="ai-verdict ai-verdict-${answer.verdict}">${icon(answer.verdict === 'risky' ? 'alert-triangle' : answer.verdict === 'safe' ? 'shield-check' : 'info', { size: 14 })}<span>${escapeHtml(t(VERDICT_LABEL[answer.verdict]))}</span></span>
      <span class="ai-confidence">${escapeHtml(t('{pct} confidence', { pct: formatPercent(answer.confidence, 0) }))}</span>
    </div>
    <div class="ai-confidence-track" aria-hidden="true"><span class="ai-confidence-fill ai-fill-${answer.verdict}" style="width:${confidence}%"></span></div>
    <h3 class="ai-purpose">${escapeHtml(answer.purpose || t('No summary returned.'))}</h3>
    <p class="ai-explanation">${escapeHtml(answer.explanation || t('The model did not return an explanation.'))}</p>
    ${evidence ? `<div class="ai-evidence-block"><div class="ai-section-label">${escapeHtml(t('Evidence'))}</div>${evidence}</div>` : ''}
    ${
      answer.suggestedAction
        ? `<div class="ai-suggestion"><span class="ai-section-label">${escapeHtml(t('Suggested action'))}</span><p>${escapeHtml(answer.suggestedAction)}</p></div>`
        : ''
    }
    <div class="ai-answer-meta">
      <span>${escapeHtml(source)}</span>
      <span>${escapeHtml(t('Metadata only · contents not read'))}</span>
      ${answer.cached ? `<span>${escapeHtml(t('Cached'))}</span>` : ''}
    </div>
  </div>`;
}

function renderBody(html: string): void {
  const body = document.getElementById('ai-modal-body');
  if (body) body.innerHTML = html;
}

export function openAiModal(item: SelectableItem, mode: AiMode): void {
  const host = document.getElementById('modal-root');
  if (!host) return;
  closeAiModal();
  previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  host.innerHTML = `<div class="overlay modal-overlay ai-modal-overlay">
    <div class="modal ai-modal" role="dialog" aria-modal="true" aria-labelledby="ai-modal-title" aria-describedby="ai-modal-desc">
      <div class="modal-head">
        <span class="modal-icon ai-icon">${icon('sparkles', { size: 18 })}</span>
        <div class="ai-modal-heading">
          <div class="eyebrow">${escapeHtml(t(MODE_LABEL[mode]))}</div>
          <h2 id="ai-modal-title">${escapeHtml(item.name)}</h2>
          <p class="ai-modal-subtitle" id="ai-modal-desc">${escapeHtml(item.path)} · ${formatBytes(item.size)}</p>
        </div>
        <button type="button" class="icon-btn modal-close" data-ai-close aria-label="${escapeHtml(t('Close'))}">${icon('x', { size: 14 })}</button>
      </div>
      <div class="modal-body ai-modal-body" id="ai-modal-body">
        <div class="ai-modal-loading">
          <span class="button-spinner" aria-hidden="true"></span>
          <p>${escapeHtml(t('Reading metadata and local risk signals…'))}</p>
          <span class="ai-modal-hint">${escapeHtml(t('Only file metadata is sent. The file contents are never read.'))}</span>
        </div>
      </div>
      <div class="modal-actions ai-modal-actions">
        <button type="button" class="btn btn-secondary" data-ai-close>${escapeHtml(t('Close'))}</button>
      </div>
    </div>
  </div>`;

  setBackgroundInert(true);
  const closeButton = host.querySelector<HTMLButtonElement>('[data-ai-close]');
  window.setTimeout(() => closeButton?.focus(), 30);

  const close = (): void => closeAiModal();
  host.querySelectorAll('[data-ai-close]').forEach((button) => button.addEventListener('click', close));
  const overlay = host.querySelector<HTMLElement>('.ai-modal-overlay');
  overlay?.addEventListener('click', (event) => {
    if (event.target === overlay) close();
  });
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== 'Tab') return;
    const modal = host.querySelector<HTMLElement>('.ai-modal');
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
  (host as HTMLElement & { __aiKeydown?: (event: KeyboardEvent) => void }).__aiKeydown = onKeyDown;
}

export function resolveAiModal(answer: AiAnswer): void {
  renderBody(answerMarkup(answer));
}

export function failAiModal(message: string): void {
  renderBody(`<div class="ai-modal-error">
    <span class="ai-modal-error-icon">${icon('alert-triangle', { size: 18 })}</span>
    <h3>${escapeHtml(t('Could not get an answer'))}</h3>
    <p>${escapeHtml(message)}</p>
    <p class="ai-modal-hint">${escapeHtml(t('Check the API key, the selected model and your connection in Settings.'))}</p>
  </div>`);
}

export function closeAiModal(): void {
  const host = document.getElementById('modal-root');
  if (!host) return;
  const handler = (host as HTMLElement & { __aiKeydown?: (event: KeyboardEvent) => void }).__aiKeydown;
  if (handler) document.removeEventListener('keydown', handler, true);
  delete (host as HTMLElement & { __aiKeydown?: (event: KeyboardEvent) => void }).__aiKeydown;
  host.innerHTML = '';
  setBackgroundInert(false);
  previousFocus?.focus({ preventScroll: true });
  previousFocus = null;
}
