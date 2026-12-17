/**
 * Service worker: only keeps the toolbar badge showing the pending count.
 * No network, no alarms, never sends kudos.
 */

async function updateBadge() {
  const { queue } = await chrome.storage.local.get('queue');
  const n = queue && typeof queue === 'object' ? Object.keys(queue).length : 0;
  await chrome.action.setBadgeBackgroundColor({ color: '#c2410c' });
  await chrome.action.setBadgeText({ text: n === 0 ? '' : n > 999 ? '999+' : String(n) });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.queue) void updateBadge();
});
chrome.runtime.onStartup.addListener(() => void updateBadge());
chrome.runtime.onInstalled.addListener(() => void updateBadge());
