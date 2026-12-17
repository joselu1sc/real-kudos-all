import { budget, canStart, minutesUntil, type Queue } from './queue';
import { runActive, type Data } from './store';
import { t } from './i18n';

/**
 * What the bar and the popup show, computed from stored data. Pure: easy to test,
 * and the bar and popup always agree. A timer may re-run it to update the countdown;
 * nothing here sends anything.
 */

export type MainButton = 'give' | 'stop' | 'finding' | 'wait';

export interface View {
  pending: number;
  used: number;
  perHour: number;
  button: MainButton;
  /** Label of the disabled button while waiting. */
  waitLabel: string;
  status: string;
  /** Status is a warning (limit / pause). */
  warn: boolean;
  busy: boolean;
}

export function duration(ms: number): string {
  const min = minutesUntil(ms, 0);
  if (min < 60) return t('minutes', min);
  return t('hoursMinutes', Math.floor(min / 60), min % 60);
}

export function clock(at: number, now: number): string {
  const d = new Date(at);
  const sameDay = new Date(now).toDateString() === d.toDateString();
  return d.toLocaleString(undefined, sameDay ? { hour: '2-digit', minute: '2-digit' } : { weekday: 'short', hour: '2-digit', minute: '2-digit' });
}

export const pendingCount = (q: Queue) => Object.keys(q).length;

export function view(d: Data, now: number, ownsRun = false): View {
  const pending = pendingCount(d.queue);
  const per = d.settings.perHour;
  const b = budget(d.sent, now, per);
  const gate = canStart(d.block, d.sent, now, per);
  const active = runActive(d.run, now);
  const busy = active || ownsRun;
  const out: View = { pending, used: b.used, perHour: per, button: 'give', waitLabel: '', status: '', warn: false, busy };

  if (busy) {
    out.button = d.run.phase === 'looking' ? 'finding' : 'stop';
    out.status =
      d.run.phase === 'looking' ? t('statusLooking') : t('statusSending', d.run.index, d.run.total);
    return out;
  }

  if (gate.reason === 'blocked') {
    out.button = 'wait';
    out.waitLabel = t('pausedUntil', clock(gate.until, now));
    out.status = t(d.block.level === '24h' ? 'statusBlocked24h' : 'statusBlocked1h', clock(gate.until, now));
    out.warn = true;
    return out;
  }
  if (gate.reason === 'budget') {
    out.button = 'wait';
    out.waitLabel = t('moreIn', duration(gate.until - now));
    out.status = t('statusLimit', b.used, pending, duration(gate.until - now));
    out.warn = true;
    return out;
  }

  switch (d.run.phase) {
    case 'done':
      out.status =
        d.run.sent === 0 && pending === 0
          ? t('statusNothing')
          : pending === 0
            ? t('statusAllDone', d.run.sent)
            : t('statusDone', d.run.sent, pending);
      break;
    case 'stopped':
      out.status = t('statusStopped', d.run.sent);
      break;
    case 'error':
      out.status = t('statusError');
      out.warn = true;
      break;
    default:
      out.status = t('statusReady', gate.left);
  }
  return out;
}
