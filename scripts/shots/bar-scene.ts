import { createBar } from '../../src/bar';
import { memoryStore } from '../../src/store';
import { fakeData, PEOPLE, type Scene } from './fixture';

const scene = (location.hash.slice(1) || 'ready') as Scene;
const now = Date.now();
const store = memoryStore(fakeData(scene, now));

const HEART =
  '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10v11H3V10h4zm2 11V9.6l4.3-7.1c.6-.9 2.2-.5 2.2.7V8h5a2 2 0 0 1 2 2.3l-1.4 8.6A2.5 2.5 0 0 1 18.6 21H9z" fill="currentColor"/></svg>';

const feed = document.querySelector('.feed')!;
PEOPLE.slice(0, 6).forEach(([name, sport, title, stats], i) => {
  const card = document.createElement('article');
  card.className = 'card';
  const initials = name.split(' ').map((p) => p[0]).join('');
  const given = scene === 'sending' && i < 2;
  card.innerHTML = `
    <div class="who"><span class="avatar a${i % 6}">${initials}</span>
      <div><strong>${name}</strong><span class="when">${sport} · ${20 + i * 35} min ago</span></div></div>
    <h3>${title}</h3>
    <p class="stats">${stats}</p>
    <div class="map m${i % 3}"></div>
    <div class="foot"><button class="kudo${given ? ' kq-given' : ''}" type="button">${HEART}</button>
      <span>${given ? 'You and ' : ''}${3 + i * 2} people gave kudos</span></div>`;
  feed.append(card);
});

const bar = createBar(document, store, { give() {}, stop() {} });
feed.before(bar.el);
void store.get().then((d) => {
  bar.render(d, now, scene === 'sending');
  if (scene === 'settings') (bar.el.querySelector('.kq-gear') as HTMLButtonElement).click();
  document.body.dataset.ready = '1';
});
