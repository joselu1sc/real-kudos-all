import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export function fixture(name: string): string {
  return readFileSync(join(__dirname, 'fixtures', name), 'utf8');
}

export function propsPage(props: Record<string, unknown>): string {
  const json = JSON.stringify(props).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  return `<html><body><div data-react-class="ADPKudosAndComments" data-react-props="${json}"></div></body></html>`;
}

/** Lets pending promise chains settle. */
export async function flush(times = 10) {
  for (let i = 0; i < times; i++) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
}
