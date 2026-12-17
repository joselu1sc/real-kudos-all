import en from '../static/_locales/en/messages.json';

type Messages = Record<string, { message: string; placeholders?: Record<string, { content: string }> }>;
export type MessageKey = keyof typeof en;

/** chrome.i18n in the extension; the bundled English file in tests. */
export function t(key: MessageKey, ...subs: Array<string | number>): string {
  const s = subs.map(String);
  let fromChrome = '';
  try {
    fromChrome = globalThis.chrome?.i18n?.getMessage?.(key, s) ?? '';
  } catch {
    // extension reloaded or removed while this page stayed open: fall back to English
  }
  if (fromChrome) return fromChrome;
  const m = (en as Messages)[key];
  let out = m.message;
  for (const [name, ph] of Object.entries(m.placeholders ?? {})) {
    const idx = Number(ph.content.slice(1)) - 1;
    out = out.replace(new RegExp(`\\$${name}\\$`, 'gi'), s[idx] ?? '');
  }
  return out;
}
