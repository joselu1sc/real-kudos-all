import { DEFAULT_SETTINGS, NO_BLOCK, normalizeSettings, type BlockState, type Queue, type Settings } from './queue';

/** What a round of "Give kudos" is doing, shown by the bar and the popup. */
export type RunPhase = 'idle' | 'looking' | 'sending' | 'done' | 'stopped' | 'limit' | 'blocked' | 'error';

export interface RunStatus {
  phase: RunPhase;
  /** 1-based position of the kudo being sent. */
  index: number;
  total: number;
  sent: number;
  /** Random id of the tab running the round. */
  owner: string;
  heartbeat: number;
  stopRequested: boolean;
}

export const IDLE_RUN: RunStatus = {
  phase: 'idle',
  index: 0,
  total: 0,
  sent: 0,
  owner: '',
  heartbeat: 0,
  stopRequested: false,
};

/** Everything the extension keeps, all in chrome.storage.local. Nothing leaves the device. */
export interface Data {
  queue: Queue;
  /** Timestamps of kudos sent in the last hour. */
  sent: number[];
  block: BlockState;
  settings: Settings;
  /** When the quiet look-back through the feed last ran. */
  lastLookBack: number;
  /** How many items the last expiry dropped. */
  lastDropped: number;
  run: RunStatus;
}

export const DEFAULT_DATA: Data = {
  queue: {},
  sent: [],
  block: NO_BLOCK,
  settings: DEFAULT_SETTINGS,
  lastLookBack: 0,
  lastDropped: 0,
  run: IDLE_RUN,
};

export const KEYS = Object.keys(DEFAULT_DATA) as Array<keyof Data>;

export interface Store {
  get(): Promise<Data>;
  set(patch: Partial<Data>): Promise<void>;
  /** Read-modify-write, serialized with this store's other updates (one tab never races itself). */
  update(fn: (d: Data) => Partial<Data>): Promise<void>;
}

/** Wraps get/set into a Store whose update() calls run one at a time. */
export function withUpdate(base: Pick<Store, 'get' | 'set'>): Store {
  let chain: Promise<unknown> = Promise.resolve();
  return {
    get: () => base.get(),
    set: (patch) => {
      const p = chain.then(() => base.set(patch));
      chain = p.catch(() => undefined);
      return p;
    },
    update: (fn) => {
      const p = chain.then(async () => base.set(fn(await base.get())));
      chain = p.catch(() => undefined);
      return p;
    },
  };
}

export function fill(raw: Partial<Record<keyof Data, unknown>>): Data {
  const d = { ...DEFAULT_DATA, ...(raw as Partial<Data>) };
  d.settings = normalizeSettings(d.settings);
  d.queue = d.queue && typeof d.queue === 'object' ? d.queue : {};
  d.sent = Array.isArray(d.sent) ? d.sent.filter((n) => typeof n === 'number') : [];
  d.block = { ...NO_BLOCK, ...(d.block ?? {}) };
  d.run = { ...IDLE_RUN, ...(d.run ?? {}) };
  return d;
}

export function chromeStore(): Store {
  return withUpdate({
    async get() {
      return fill((await chrome.storage.local.get([...KEYS])) as Partial<Record<keyof Data, unknown>>);
    },
    async set(patch) {
      await chrome.storage.local.set(patch);
    },
  });
}

/** In-memory store, for tests. */
export function memoryStore(init: Partial<Data> = {}): Store & { data: Data } {
  const box = { data: fill(structuredClone(init)) };
  const store = withUpdate({
    async get() {
      return structuredClone(box.data);
    },
    async set(patch: Partial<Data>) {
      box.data = { ...box.data, ...structuredClone(patch) };
    },
  });
  return Object.defineProperty(store, 'data', { get: () => box.data }) as Store & { data: Data };
}

/** A round is considered abandoned (tab closed) when its heartbeat is older than this. */
export const RUN_STALE_MS = 60_000;

export function runActive(run: RunStatus, now: number): boolean {
  return (run.phase === 'looking' || run.phase === 'sending') && now - run.heartbeat < RUN_STALE_MS;
}
