import { fakeData } from './fixture';

/** Just enough of the chrome.* API for popup.js to render with fake data. */
let data: Record<string, unknown> = { ...fakeData('popup', Date.now()) };
(globalThis as unknown as { chrome: unknown }).chrome = {
  storage: {
    local: {
      get: async () => structuredClone(data),
      set: async (p: Record<string, unknown>) => {
        data = { ...data, ...p };
      },
    },
    onChanged: { addListener() {} },
  },
  tabs: {
    query: async () => [{ id: 1 }],
    sendMessage: async () => ({ ok: true, running: false }),
  },
  runtime: { id: 'shots' },
};
