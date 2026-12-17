import { chromeStore, type Data } from './store';
import { sortQueue, itemTime } from './queue';
import { view, clock } from './view';
import { buildSettings, starButton } from './settingsForm';
import { t } from './i18n';
import { ICON_SVG } from './icon';
import type { Message } from './content';

/**
 * The toolbar popup: same counters as the bar, Give kudos / Stop, the top of the queue
 * with favourite stars, and settings. Kudos are always sent by a Strava tab's content
 * script (the page's own cookies and CSRF token); the popup only asks it to start.
 */

const TOP = 20;
const store = chromeStore();
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

let data: Data | null = null;
let stravaTab: number | null = null;
let tab: 'queue' | 'settings' = 'queue';

const settings = buildSettings(document, store, 'kq-pop');

function init() {
  document.documentElement.lang = chrome.i18n?.getUILanguage?.() ?? 'en';
  $('logo').innerHTML = ICON_SVG; // constant markup generated at build time
  $('title').textContent = t('extName');
  $('give').textContent = t('giveKudos');
  $('stop').textContent = t('stop');
  $('tab-queue').textContent = t('queueTab');
  $('tab-settings').textContent = t('settings');
  $('order').textContent = t('orderNote');
  $('panel-settings').append(settings.el);

  $('give').addEventListener('click', () => void send({ type: 'kq-give' }));
  $('stop').addEventListener('click', () => void send({ type: 'kq-stop' }));
  $('tab-queue').addEventListener('click', () => showTab('queue'));
  $('tab-settings').addEventListener('click', () => showTab('settings'));

  chrome.storage.onChanged.addListener((_c, area) => {
    if (area === 'local') void refresh();
  });
  setInterval(render, 30_000); // countdown text only
  void findStravaTab().then(() => refresh());
}

function showTab(next: typeof tab) {
  tab = next;
  for (const name of ['queue', 'settings'] as const) {
    $(`tab-${name}`).setAttribute('aria-selected', String(tab === name));
    $(`panel-${name}`).hidden = tab !== name;
  }
}

/** A tab where our content script answers. Needs no "tabs" permission. */
async function findStravaTab() {
  const tabs = [
    ...(await chrome.tabs.query({ active: true, currentWindow: true })),
    ...(await chrome.tabs.query({})),
  ];
  for (const tb of tabs) {
    if (tb.id === undefined) continue;
    try {
      const r = await chrome.tabs.sendMessage(tb.id, { type: 'kq-ping' } satisfies Message);
      if (r?.ok) {
        stravaTab = tb.id;
        return;
      }
    } catch {
      /* no content script there */
    }
  }
  stravaTab = null;
}

async function send(msg: Message) {
  if (stravaTab === null) await findStravaTab();
  if (stravaTab === null) return render();
  try {
    await chrome.tabs.sendMessage(stravaTab, msg);
  } catch {
    stravaTab = null;
  }
  render();
}

async function refresh() {
  data = await store.get();
  render();
}

function render() {
  if (!data) return;
  const now = Date.now();
  const v = view(data, now);
  $('counts').textContent = t('popupCounts', v.pending.toLocaleString(), v.used, v.perHour);

  const give = $<HTMLButtonElement>('give');
  const stop = $<HTMLButtonElement>('stop');
  const running = v.button === 'stop' || v.button === 'finding';
  give.hidden = running;
  stop.hidden = !running;
  give.textContent = v.button === 'wait' ? v.waitLabel : t('giveKudos');
  give.disabled = v.button !== 'give' || stravaTab === null;
  give.classList.toggle('kq-ready', !give.disabled);

  const status = $('status');
  status.textContent = stravaTab === null && !running ? t('openStrava') : v.status;
  status.classList.toggle('kq-warn', v.warn);

  renderQueue(data, now);
  settings.render(data);
}

function renderQueue(d: Data, now: number) {
  const list = $('list');
  const items = sortQueue(d.queue, d.settings.favourites);
  list.replaceChildren();
  if (!items.length) {
    const li = document.createElement('li');
    li.className = 'kq-empty';
    li.textContent = t('emptyQueue');
    list.append(li);
  }
  items.slice(0, TOP).forEach((it, i) => {
    const li = document.createElement('li');
    li.className = 'kq-item';
    const pos = document.createElement('span');
    pos.className = 'kq-pos';
    pos.textContent = String(i + 1);
    const text = document.createElement('a');
    text.className = 'kq-item-text';
    text.href = `https://www.strava.com/activities/${encodeURIComponent(it.activityId)}`;
    text.target = '_blank';
    text.rel = 'noopener';
    const name = document.createElement('span');
    name.className = 'kq-name';
    name.textContent = it.athleteName || t('someone');
    const meta = document.createElement('span');
    meta.className = 'kq-meta';
    const when = it.startTime ? clock(it.startTime, now) : t('seen', clock(itemTime(it), now));
    meta.textContent = [it.sport, when].filter(Boolean).join(' · ');
    text.append(name, meta);
    li.append(pos, text);
    if (it.athleteId) {
      const fav = d.settings.favourites[it.athleteId] !== undefined;
      li.append(starButton(document, store, it.athleteId, it.athleteName || t('someone'), fav));
    }
    list.append(li);
  });
  const more = items.length - TOP;
  const notes = [
    more > 0 ? t('andMore', more.toLocaleString()) : '',
    d.lastDropped > 0 ? t('droppedNote', d.lastDropped, d.settings.maxAgeDays) : '',
  ].filter(Boolean);
  $('more').textContent = notes.join(' ');
  $('more').hidden = !notes.length;
}

init();
