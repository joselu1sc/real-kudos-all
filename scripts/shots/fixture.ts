import { fill, type Data } from '../../src/store';
import { DEFAULT_SETTINGS, type QueueItem } from '../../src/queue';

/** Made-up athletes for store screenshots. No real people or ids. */
export const PEOPLE: Array<[string, string, string, string]> = [
  // name, sport, title, stats
  ['Lucía Romero', 'Run', 'Morning Run', '8.2 km · 5:12 /km · 42m'],
  ['Ben Carter', 'Ride', 'Coffee loop', '46.5 km · 28.1 km/h · 1h 39m'],
  ['Aiko Tanaka', 'Swim', 'Lunch swim', '2,000 m · 1:58 /100m · 39m'],
  ['Marco Bellini', 'Run', 'Easy recovery', '6.0 km · 5:48 /km · 34m'],
  ['Priya Nair', 'Ride', 'Hill repeats', '32.0 km · 640 m · 1h 22m'],
  ['Tom Okafor', 'Run', 'Track 8×400', '9.1 km · 4:41 /km · 43m'],
  ['Sofia Lindqvist', 'Hike', 'Ridge walk', '14.3 km · 820 m · 4h 05m'],
  ['Diego Alvarez', 'Ride', 'Commute home', '12.4 km · 24.0 km/h · 31m'],
  ['Hannah Weiss', 'Run', 'Long run', '21.1 km · 5:20 /km · 1h 53m'],
  ['Kwame Mensah', 'Walk', 'Evening walk', '4.8 km · 58m'],
  ['Elena Petrova', 'Swim', 'Open water', '1,500 m · 2:05 /100m · 31m'],
  ['Jack Morrison', 'Run', 'Tempo Tuesday', '10.0 km · 4:35 /km · 46m'],
];

/** More made-up names, so the pending list has no repeats. */
const MORE = ['Nora Haddad', 'Lukas Brandt', 'Mei Chen', 'Rafael Costa', 'Isabel Moreno', 'Sam Whitfield',
  'Yara Saleh', 'Oliver Grant', 'Chloé Martin', 'Arjun Mehta', 'Freya Olsen'];
const SPORTS = ['Run', 'Ride', 'Run', 'Swim', 'Ride', 'Walk', 'Run', 'Hike', 'Run', 'Ride', 'Run'];

const MIN = 60_000;

export type Scene = 'ready' | 'sending' | 'limit' | 'settings' | 'popup';

export function fakeData(scene: Scene, now: number): Data {
  const queue: Record<string, QueueItem> = {};
  const extra = scene === 'limit' ? 12 : 23;
  for (let i = 0; i < extra; i++) {
    const [name, sport] = i < PEOPLE.length ? PEOPLE[i] : [MORE[i - PEOPLE.length], SPORTS[i - PEOPLE.length]];
    const id = String(9100000000 + i);
    queue[id] = {
      activityId: id,
      athleteId: String(500 + i),
      athleteName: name,
      startTime: now - (25 + i * 37) * MIN,
      sport,
      seenAt: now,
    };
  }
  const favourites: Record<string, string> = { '502': 'Aiko Tanaka', '508': 'Hannah Weiss' };
  let sent: number[] = [];
  if (scene === 'sending') sent = Array.from({ length: 6 }, (_, i) => now - (6 - i) * 4000);
  if (scene === 'limit') sent = Array.from({ length: 100 }, (_, i) => now - 38 * MIN + i * 20_000);
  const run =
    scene === 'sending'
      ? { phase: 'sending' as const, index: 7, total: 23, sent: 6, owner: 'shots', heartbeat: now, stopRequested: false }
      : { phase: 'idle' as const, index: 0, total: 0, sent: 0, owner: '', heartbeat: 0, stopRequested: false };
  return fill({
    queue,
    sent,
    settings: { ...DEFAULT_SETTINGS, favourites },
    lastLookBack: now - 2 * MIN,
    run,
  });
}
