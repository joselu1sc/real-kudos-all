import { normalizeSettings, MIN_PER_HOUR, MAX_PER_HOUR, type Settings } from './queue';
import type { Data, Store } from './store';
import { t } from './i18n';

/** The settings form, shared by the popup and the bar's gear panel. */

const AGE_OPTIONS = [3, 7, 14];

function h<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  cls: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = doc.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

let uid = 0;

export function buildSettings(doc: Document, store: Store, idPrefix = 'kq'): {
  el: HTMLElement;
  render: (d: Data) => void;
} {
  const n = ++uid;
  const id = (s: string) => `${idPrefix}-${s}-${n}`;
  const el = h(doc, 'div', 'kq-settings');

  const save = async (patch: Partial<Settings>) => {
    await store.update((d) => ({ settings: normalizeSettings({ ...d.settings, ...patch }) }));
  };

  // Kudos per hour
  const perWrap = h(doc, 'div', 'kq-field');
  const perLabel = h(doc, 'label', 'kq-label');
  perLabel.htmlFor = id('per');
  const per = h(doc, 'input', 'kq-range');
  per.type = 'range';
  per.id = id('per');
  per.min = String(MIN_PER_HOUR);
  per.max = String(MAX_PER_HOUR);
  per.step = '10';
  per.addEventListener('input', () => (perLabel.textContent = t('perHourLabel', per.value)));
  per.addEventListener('change', () => void save({ perHour: Number(per.value) }));
  perWrap.append(perLabel, per, h(doc, 'span', 'kq-help', t('perHourHelp')));

  // Max age
  const ageWrap = h(doc, 'div', 'kq-field');
  const ageLabel = h(doc, 'label', 'kq-label', t('maxAgeLabel'));
  ageLabel.htmlFor = id('age');
  const age = h(doc, 'select', 'kq-select');
  age.id = id('age');
  for (const days of AGE_OPTIONS) {
    const o = h(doc, 'option', '', t('days', days));
    o.value = String(days);
    age.append(o);
  }
  age.addEventListener('change', () => void save({ maxAgeDays: Number(age.value) }));
  ageWrap.append(ageLabel, age);

  // Re-check
  const recheckLabel = h(doc, 'label', 'kq-check');
  const recheck = h(doc, 'input', '');
  recheck.type = 'checkbox';
  recheck.addEventListener('change', () => void save({ recheck: recheck.checked }));
  recheckLabel.append(recheck, h(doc, 'span', '', t('recheckLabel')));

  // Look back when the Dashboard opens
  const autoFindLabel = h(doc, 'label', 'kq-check');
  const autoFind = h(doc, 'input', '');
  autoFind.type = 'checkbox';
  autoFind.addEventListener('change', () => void save({ autoFind: autoFind.checked }));
  autoFindLabel.append(autoFind, h(doc, 'span', '', t('autoFindLabel')));

  // Show the full bar on the feed
  const showBarLabel = h(doc, 'label', 'kq-check');
  const showBar = h(doc, 'input', '');
  showBar.type = 'checkbox';
  showBar.addEventListener('change', () => void save({ barHidden: !showBar.checked }));
  showBarLabel.append(showBar, h(doc, 'span', '', t('showBarLabel')));

  // Favourites
  const favWrap = h(doc, 'div', 'kq-field');
  favWrap.append(h(doc, 'span', 'kq-label', t('favourites')));
  const favList = h(doc, 'ul', 'kq-favs');
  favWrap.append(favList);

  // Clear list (two clicks, no browser dialog)
  const clear = h(doc, 'button', 'kq-btn kq-btn-plain', t('clearQueue'));
  clear.type = 'button';
  let armed = false;
  let disarm: ReturnType<typeof setTimeout> | undefined;
  clear.addEventListener('click', () => {
    if (!armed) {
      armed = true;
      clear.textContent = t('clearConfirm');
      disarm = setTimeout(() => {
        armed = false;
        clear.textContent = t('clearQueue');
      }, 4000);
      return;
    }
    clearTimeout(disarm);
    armed = false;
    clear.textContent = t('clearQueue');
    void store.set({ queue: {}, lastDropped: 0 });
  });

  el.append(perWrap, ageWrap, recheckLabel, autoFindLabel, showBarLabel, favWrap, clear, h(doc, 'p', 'kq-help', t('privacyNote')));

  function render(d: Data) {
    const s = d.settings;
    if (doc.activeElement !== per) {
      per.value = String(s.perHour);
      perLabel.textContent = t('perHourLabel', s.perHour);
    }
    const ages = AGE_OPTIONS.includes(s.maxAgeDays) ? AGE_OPTIONS : [...AGE_OPTIONS, s.maxAgeDays].sort((a, b) => a - b);
    if (age.options.length !== ages.length) {
      age.replaceChildren(
        ...ages.map((days) => {
          const o = h(doc, 'option', '', t('days', days));
          o.value = String(days);
          return o;
        }),
      );
    }
    age.value = String(s.maxAgeDays);
    recheck.checked = s.recheck;
    showBar.checked = !s.barHidden;
    autoFind.checked = s.autoFind;

    const favs = Object.entries(s.favourites);
    // Rebuild only on change: the bar lives in the page, where DOM changes wake our observer.
    const key = JSON.stringify(favs);
    if (favList.dataset.key === key) return;
    favList.dataset.key = key;
    favList.replaceChildren();
    if (!favs.length) favList.append(h(doc, 'li', 'kq-help', t('noFavourites')));
    for (const [athleteId, name] of favs) {
      const li = h(doc, 'li', 'kq-fav');
      li.append(h(doc, 'span', '', name || t('someone')));
      li.append(starButton(doc, store, athleteId, name || t('someone'), true));
      favList.append(li);
    }
  }

  return { el, render };
}

export const STAR_SVG =
  '<svg width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87L18.18 21 12 17.27 5.82 21 7 14.14l-5-4.87 6.91-1.01z"></path></svg>';

export function starButton(doc: Document, store: Store, athleteId: string, name: string, fav: boolean): HTMLButtonElement {
  const b = h(doc, 'button', `kq-star${fav ? ' kq-on' : ''}`);
  b.type = 'button';
  b.innerHTML = STAR_SVG; // constant markup, never user data
  b.setAttribute('aria-pressed', String(fav));
  b.setAttribute('aria-label', fav ? t('removeFav', name) : t('makeFav', name));
  b.addEventListener('click', () =>
    void store.update((d) => {
      const favourites = { ...d.settings.favourites };
      if (favourites[athleteId] !== undefined) delete favourites[athleteId];
      else favourites[athleteId] = name;
      return { settings: normalizeSettings({ ...d.settings, favourites }) };
    }),
  );
  return b;
}
