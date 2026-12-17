import { SEL, q, csrfToken } from './selectors';
import { readPageData, harvestEntries, harvestDom, nextCursor, domActivities, type PageData } from './feed';
import { giveKudo, fetchKudoState, fetchFeedPage } from './strava';
import { createRunner, saveHarvest } from './runner';
import { chromeStore, runActive, type Data } from './store';
import { createBar } from './bar';

/**
 * Entry point, on https://www.strava.com/dashboard* only.
 * Without a click it never sends kudos. On open it reads the page and, unless turned
 * off in settings, a few older feed pages (at most every 30 min). Kudos are sent only
 * after a click on Give kudos (in the bar or the popup).
 */

export type Message = { type: 'kq-ping' } | { type: 'kq-give' } | { type: 'kq-stop' };

function start() {
  const root = document.documentElement;
  if (root.dataset.kqLoaded) return;
  root.dataset.kqLoaded = '1';

  const store = chromeStore();
  const owner = Math.random().toString(36).slice(2);
  const page: PageData | null = readPageData(document);
  const viewerId = page?.viewerId ?? null;
  const seen = new Set<string>();
  const known = new Map<string, boolean>(); // activityId → kudoed, as last written from the DOM
  let data: Data | null = null;

  const runner = createRunner({
    store,
    owner,
    give: (id) => giveKudo(id, fetch, csrfToken()),
    kudoState: (id) => fetchKudoState(id),
    feedPage: (before, cursor) => fetchFeedPage(viewerId!, before, cursor),
    startCursor: () => (page ? nextCursor(page.entries, null) : null),
    viewerId: () => viewerId,
    seenOnPage: () => seen,
    onSent: markSent,
  });

  const bar = createBar(document, store, {
    give: () => void give(),
    stop: () => void stop(),
  });

  let finding: Promise<unknown> | null = null;

  async function give() {
    if (finding) await finding; // the look-back on open is still going: send right after it
    if (runner.running) return;
    const p = runner.giveKudos();
    void refresh();
    await p;
    void refresh();
  }

  async function stop() {
    if (runner.running) return runner.stop();
    await store.update((d) => ({ run: { ...d.run, stopRequested: true } }));
  }

  function markSent(activityId: string) {
    for (const a of domActivities(document)) {
      if (a.activityId === activityId) {
        a.button.classList.add('kq-given');
        a.button.dataset.kqGiven = '1';
      }
    }
  }

  // ---- collect what the user sees ---------------------------------------------

  async function collect() {
    const now = Date.now();
    const dom = harvestDom(document, viewerId, now);
    const fresh = {
      pending: dom.pending.filter((p) => known.get(p.activityId) !== false),
      done: dom.done.filter((id) => known.get(id) !== true),
    };
    for (const p of dom.pending) {
      seen.add(p.activityId);
      known.set(p.activityId, false);
    }
    for (const id of dom.done) {
      seen.add(id);
      known.set(id, true);
    }
    await saveHarvest(store, fresh);
  }

  async function collectPageData() {
    if (!page) return;
    const h = harvestEntries(page.entries, viewerId, Date.now());
    for (const p of h.pending) seen.add(p.activityId);
    for (const id of h.done) seen.add(id);
    await saveHarvest(store, h);
  }

  // ---- the bar ------------------------------------------------------------------

  function inject(): boolean {
    if (document.querySelector('[data-kq="bar"]')) return true;
    const column = q(document, SEL.feedColumn);
    if (column?.parentElement) {
      column.before(bar.el);
      return true;
    }
    return false; // markup changed: stay out of the way
  }

  // ---- after the extension is reloaded or removed --------------------------------
  // This copy keeps running in the open tab but can no longer reach Chrome: tidy up.

  let observer: MutationObserver | null = null;
  let ticker: ReturnType<typeof setInterval> | undefined;
  let gone = false;

  function alive(): boolean {
    if (gone) return false;
    try {
      if (chrome.runtime?.id) return true;
    } catch {
      /* context invalidated */
    }
    gone = true;
    observer?.disconnect();
    clearInterval(ticker);
    runner.stop();
    bar.el.remove();
    return false;
  }

  async function refresh() {
    if (!alive()) return;
    try {
      data = await store.get();
    } catch {
      alive();
      return;
    }
    render();
  }

  function render() {
    if (!alive() || !data || !inject()) return;
    bar.render(data, Date.now(), runner.running);
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const run = changes.run?.newValue as Data['run'] | undefined;
    if (run?.stopRequested && runner.running) runner.stop();
    void refresh();
  });

  chrome.runtime.onMessage.addListener((msg: Message, _sender, reply) => {
    if (msg?.type === 'kq-ping') reply({ ok: true, running: runner.running });
    else if (msg?.type === 'kq-give') {
      void give();
      reply({ ok: true });
    } else if (msg?.type === 'kq-stop') {
      void stop();
      reply({ ok: true });
    }
    return false;
  });

  let scheduled = false;
  observer = new MutationObserver(() => {
    if (scheduled || !alive()) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      try {
        render();
        void collect().catch(() => alive());
      } catch {
        // Strava changed something unexpected: stay out of the way.
      }
    }, 300);
  });
  observer.observe(document.body, { childList: true, subtree: true });

  // Only updates the countdown text. Never sends anything.
  ticker = setInterval(() => {
    if (data && !runActive(data.run, Date.now())) render();
  }, 30_000);

  void (async () => {
    try {
      await collectPageData();
      await collect();
    } catch {
      /* ignore */
    }
    await refresh();
    // Fill the list without scrolling: read older feed pages once. Never sends.
    if ((await store.get()).settings.autoFind) {
      finding = runner.findOnly().catch(() => undefined);
      await finding;
      finding = null;
      void refresh();
    }
  })();
}

if (/^\/dashboard/.test(location.pathname)) start();
