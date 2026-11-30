import { escapeHtml, formatBytes, formatCount } from '../format';
import { icon } from '../icons';
import { t } from '../i18n';
import { state } from '../state';
import type {
  AttributeUnit,
  DiskHealth,
  DiskHealthReport,
  HealthStatus,
  SmartAttribute,
} from '../types';

const SEVERITY: Record<HealthStatus, number> = {
  unknown: 0,
  good: 1,
  caution: 2,
  bad: 3,
};

function worstStatus(report: DiskHealthReport | null): HealthStatus {
  let worst: HealthStatus = 'unknown';
  for (const disk of report?.disks ?? []) {
    if (disk.status === 'unknown') continue;
    if (worst === 'unknown' || SEVERITY[disk.status] > SEVERITY[worst]) {
      worst = disk.status;
    }
  }
  return worst;
}

function statusLabel(status: HealthStatus): string {
  if (status === 'good') return t('Good');
  if (status === 'caution') return t('Caution');
  if (status === 'bad') return t('Critical');
  return t('Unknown');
}

function statusClass(status: HealthStatus): string {
  if (status === 'good') return 'health-good';
  if (status === 'caution') return 'health-caution';
  if (status === 'bad') return 'health-bad';
  return 'health-unknown';
}

function formatAttributeRaw(attribute: SmartAttribute): string {
  if (attribute.raw === null) return '—';
  const raw = attribute.raw;
  const unit: AttributeUnit = attribute.unit;
  if (unit === 'bytes') return formatBytes(raw);
  if (unit === 'celsius') return `${raw} °C`;
  if (unit === 'percent') return `${raw}%`;
  if (unit === 'hours') return `${formatCount(raw)} h`;
  if (unit === 'minutes') return `${formatCount(raw)} min`;
  if (unit === 'bitfield') return `0x${Math.max(0, raw).toString(16).padStart(2, '0')}`;
  return formatCount(raw);
}

function attributeRows(attributes: SmartAttribute[]): string {
  if (attributes.length === 0) {
    return `<tr><td colspan="6" class="health-table-empty">${escapeHtml(t('No attributes reported.'))}</td></tr>`;
  }
  return attributes
    .map(
      (attribute) => `<tr class="health-attr health-${attribute.status}">
        <td class="health-attr-id">${escapeHtml(attribute.id)}</td>
        <td class="health-attr-name">${escapeHtml(t(attribute.name))}</td>
        <td>${attribute.value === null ? '—' : formatCount(attribute.value)}</td>
        <td>${attribute.worst === null ? '—' : formatCount(attribute.worst)}</td>
        <td>${attribute.threshold === null ? '—' : formatCount(attribute.threshold)}</td>
        <td class="health-attr-raw">${escapeHtml(formatAttributeRaw(attribute))}</td>
      </tr>`,
    )
    .join('');
}

function diskSection(disk: DiskHealth): string {
  const metrics: string[] = [];
  if (disk.temperatureC !== null) {
    metrics.push(`<div class="health-modal-metric"><span>${escapeHtml(t('Temperature'))}</span><strong>${disk.temperatureC} °C</strong></div>`);
  }
  if (disk.lifePercent !== null) {
    metrics.push(`<div class="health-modal-metric"><span>${escapeHtml(t('Life remaining'))}</span><strong>${disk.lifePercent}%</strong></div>`);
  }
  if (disk.powerOnHours !== null) {
    metrics.push(`<div class="health-modal-metric"><span>${escapeHtml(t('Power-on hours'))}</span><strong>${formatCount(disk.powerOnHours)} h</strong></div>`);
  }
  if (disk.powerCycles !== null) {
    metrics.push(`<div class="health-modal-metric"><span>${escapeHtml(t('Power cycles'))}</span><strong>${formatCount(disk.powerCycles)}</strong></div>`);
  }
  if (disk.mediaErrors !== null) {
    metrics.push(`<div class="health-modal-metric"><span>${escapeHtml(t('Media errors'))}</span><strong>${formatCount(disk.mediaErrors)}</strong></div>`);
  }
  if (disk.dataWrittenBytes !== null) {
    metrics.push(`<div class="health-modal-metric"><span>${escapeHtml(t('Written'))}</span><strong>${formatBytes(disk.dataWrittenBytes)}</strong></div>`);
  }
  if (disk.availableSpare !== null) {
    metrics.push(`<div class="health-modal-metric"><span>${escapeHtml(t('Available spare'))}</span><strong>${disk.availableSpare}%</strong></div>`);
  }
  if (disk.percentageUsed !== null) {
    metrics.push(`<div class="health-modal-metric"><span>${escapeHtml(t('Percentage used'))}</span><strong>${disk.percentageUsed}%</strong></div>`);
  }

  return `<section class="health-disk-section">
    <div class="health-disk-head">
      <div>
        <div class="health-disk-model">${escapeHtml(disk.model || t('Unknown drive'))}</div>
        <div class="health-disk-meta">
          <span class="bus-pill">${escapeHtml(t(disk.bus || 'Unknown'))}</span>
          <span>${escapeHtml(t('Disk {n}', { n: disk.diskNumber }))}</span>
          ${disk.firmware ? `<span>${escapeHtml(t('Firmware {value}', { value: disk.firmware }))}</span>` : ''}
          ${disk.serial ? `<span>${escapeHtml(t('Serial {value}', { value: disk.serial }))}</span>` : ''}
        </div>
      </div>
      <span class="health-pill ${statusClass(disk.status)}"><span class="health-dot"></span>${escapeHtml(statusLabel(disk.status))}</span>
    </div>
    ${metrics.length > 0 ? `<div class="health-modal-metrics">${metrics.join('')}</div>` : ''}
    ${disk.note ? `<p class="disk-health-note">${icon('info', { size: 12 })}<span>${escapeHtml(t(disk.note))}</span></p>` : ''}
    <table class="health-table">
      <thead>
        <tr>
          <th scope="col">${escapeHtml(t('ID'))}</th>
          <th scope="col">${escapeHtml(t('Attribute'))}</th>
          <th scope="col">${escapeHtml(t('Value'))}</th>
          <th scope="col">${escapeHtml(t('Worst'))}</th>
          <th scope="col">${escapeHtml(t('Threshold'))}</th>
          <th scope="col">${escapeHtml(t('Raw'))}</th>
        </tr>
      </thead>
      <tbody>${attributeRows(disk.attributes)}</tbody>
    </table>
  </section>`;
}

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

export function closeHealthModal(): void {
  const host = document.getElementById('modal-root');
  if (!host) return;
  host.innerHTML = '';
  setBackgroundInert(false);
}

export function openHealthModal(): void {
  const host = document.getElementById('modal-root');
  if (!host) return;
  const report = state.diskHealth;
  const status = worstStatus(report);
  const volume = report?.volume.replace(/[\\/]+$/, '') || t('Disk health');
  const previousFocus =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;

  host.innerHTML = `<div class="overlay modal-overlay health-overlay">
    <div class="modal health-modal" role="dialog" aria-modal="true" aria-labelledby="health-modal-title" aria-describedby="health-modal-desc">
      <div class="modal-head">
        <span class="modal-icon health-icon">${icon('hard-drive', { size: 18 })}</span>
        <div class="health-modal-heading">
          <div class="eyebrow">${escapeHtml(t('Disk health'))}</div>
          <h2 id="health-modal-title">${escapeHtml(volume)}</h2>
          <p class="health-modal-subtitle" id="health-modal-desc">${escapeHtml(t('SMART data is read-only and provided by the drive.'))}</p>
        </div>
        <span class="health-pill ${statusClass(status)}"><span class="health-dot"></span>${escapeHtml(statusLabel(status))}</span>
        <button type="button" class="icon-btn modal-close" data-health-close aria-label="${escapeHtml(t('Close'))}">${icon('x', { size: 14 })}</button>
      </div>
      <div class="modal-body health-modal-body">
        ${
          report && report.disks.length > 0
            ? report.disks.map(diskSection).join('')
            : `<div class="health-modal-empty">
                <span class="empty-glyph">${icon('hard-drive', { size: 22 })}</span>
                <h3>${escapeHtml(t('No SMART data available'))}</h3>
                <p>${escapeHtml(t(report?.note ?? 'SMART data is not available for this device.'))}</p>
              </div>`
        }
        ${report?.note && report.disks.length > 0 ? `<p class="disk-health-note">${icon('info', { size: 12 })}<span>${escapeHtml(t(report.note))}</span></p>` : ''}
        <p class="health-modal-footnote">${icon('shield-check', { size: 12 })}<span>${escapeHtml(t('SMART attributes are diagnostic hints, not a guarantee. Back up important data.'))}</span></p>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" data-health-close>${escapeHtml(t('Close'))}</button>
      </div>
    </div>
  </div>`;

  const overlay = host.querySelector<HTMLElement>('.health-overlay');
  const modal = host.querySelector<HTMLElement>('.health-modal');
  const closeButton = host.querySelector<HTMLButtonElement>('[data-health-close]');
  if (!overlay || !modal || !closeButton) return;
  setBackgroundInert(true);
  window.setTimeout(() => closeButton.focus(), 30);

  const close = (): void => {
    document.removeEventListener('keydown', onKeyDown, true);
    host.innerHTML = '';
    setBackgroundInert(false);
    previousFocus?.focus({ preventScroll: true });
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== 'Tab') return;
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

  host.querySelectorAll('[data-health-close]').forEach((button) => {
    button.addEventListener('click', close);
  });
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) close();
  });
  document.addEventListener('keydown', onKeyDown, true);
}
