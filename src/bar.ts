import { ICON_SVG } from './icon';
import { t } from './i18n';
import { view } from './view';
import { buildSettings } from './settingsForm';
import { normalizeSettings } from './queue';
import type { Data, Store } from './store';

/**
 * The pending bar at the top of the Dashboard feed: counters, one main button
 * (Give kudos / Stop), a gear for settings and a polite live status line.
 */

export interface BarHandlers {
  give: () => void;
  stop: () => void;
}

function h<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, cls: string, text?: string) {
  const e = doc.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function createBar(doc: Document, store: Store, handlers: BarHandlers) {
  const bar = h(doc, 'section', 'kq-bar');
  bar.setAttribute('aria-label', t('extName'));
  bar.dataset.kq = 'bar';

  const row = h(doc, 'div', 'kq-row');
  const logo = h(doc, 'span', 'kq-logo');
  logo.setAttribute('aria-hidden', 'true');
  logo.innerHTML = ICON_SVG; // constant markup generated at build time

  const count = h(doc, 'div', 'kq-count');
  const num = h(doc, 'strong', 'kq-num', '0');
  count.append(num, h(doc, 'span', 'kq-sub', t('pendingLabel')));

  const budgetBox = h(doc, 'div', 'kq-budget');
  const budgetText = h(doc, 'span', 'kq-budget-text');
  const meter = h(doc, 'div', 'kq-meter');
  meter.setAttribute('aria-hidden', 'true');
  const fill = h(doc, 'div', 'kq-meter-fill');
  meter.append(fill);
  budgetBox.append(budgetText, meter);

  const actions = h(doc, 'div', 'kq-actions');
  const main = h(doc, 'button', 'kq-btn kq-main', t('giveKudos'));
  main.type = 'button';
  const stop = h(doc, 'button', 'kq-btn kq-btn-plain', t('stop'));
  stop.type = 'button';
  stop.hidden = true;
  const gear = h(doc, 'button', 'kq-btn kq-gear');
  gear.type = 'button';
  gear.setAttribute('aria-expanded', 'false');
  gear.setAttribute('aria-label', t('settings'));
  gear.innerHTML =
    '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>';
  const hide = h(doc, 'button', 'kq-btn kq-btn-plain kq-hide', t('hideBar'));
  hide.type = 'button';
  hide.setAttribute('aria-label', t('hideBarLabel'));
  const show = h(doc, 'button', 'kq-btn kq-btn-plain kq-show', t('showBar'));
  show.type = 'button';
  show.setAttribute('aria-label', t('showBarLabel'));
  actions.append(main, stop, gear, hide, show);

  row.append(logo, count, budgetBox, actions);

  const status = h(doc, 'p', 'kq-status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');

  const settings = buildSettings(doc, store, 'kq-bar');
  const panel = h(doc, 'div', 'kq-panel');
  panel.hidden = true;
  panel.append(settings.el);

  bar.append(row, status, panel);

  // Strava's feed may react to clicks; keep ours to ourselves.
  bar.addEventListener('click', (ev) => ev.stopPropagation());
  main.addEventListener('click', () => handlers.give());
  stop.addEventListener('click', () => handlers.stop());
  const setHidden = (barHidden: boolean) =>
    void store.update((d) => ({ settings: normalizeSettings({ ...d.settings, barHidden }) }));
  hide.addEventListener('click', () => {
    setHidden(true);
    show.focus();
  });
  show.addEventListener('click', () => {
    setHidden(false);
    hide.focus();
  });
  gear.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    gear.setAttribute('aria-expanded', String(!panel.hidden));
    gear.setAttribute('aria-label', panel.hidden ? t('settings') : t('closeSettings'));
  });

  const setText = (e: HTMLElement, s: string) => {
    if (e.textContent !== s) e.textContent = s;
  };

  function render(d: Data, now: number, ownsRun: boolean) {
    const v = view(d, now, ownsRun);
    setText(num, v.pending.toLocaleString());
    setText(budgetText, t('sentThisHour', v.used, v.perHour));
    fill.style.width = `${Math.min(100, Math.round((v.used / v.perHour) * 100))}%`;
    const label =
      v.button === 'give' ? t('giveKudos') : v.button === 'finding' ? t('finding') : v.button === 'wait' ? v.waitLabel : t('giveKudos');
    setText(main, label);
    main.hidden = v.button === 'stop';
    main.disabled = v.button !== 'give';
    main.classList.toggle('kq-ready', v.button === 'give');
    stop.hidden = !(v.button === 'stop' || v.button === 'finding');
    setText(status, v.status);
    status.classList.toggle('kq-warn', v.warn);
    settings.render(d);
    const mini = d.settings.barHidden;
    bar.classList.toggle('kq-mini', mini);
    if (mini && !panel.hidden) {
      panel.hidden = true;
      gear.setAttribute('aria-expanded', 'false');
      gear.setAttribute('aria-label', t('settings'));
    }
  }

  return { el: bar, render };
}
