// Isolated world bridge — relays postMessage from MAIN world to service worker
// and relays service worker messages back to MAIN world.
// This script has access to chrome.runtime; the tracker scripts do not.

import { debugLog } from '../shared/debug';

const SOURCE = '__bug_intel__';
const SW_SOURCE = '__bug_intel_sw__'; // marks messages originating from the SW, not forwarded back
let invalidated = false;

// MAIN → SW: only forward messages tagged with SOURCE (not SW_SOURCE, to avoid loops)
window.addEventListener('message', (event) => {
  if (event.source !== window) return;
  if (!event.data || event.data.__source !== SOURCE) return;
  if (invalidated) return;

  const { __source: _, ...message } = event.data as Record<string, unknown>;

  try {
    chrome.runtime.sendMessage(message);
  } catch (e) {
    if ((e as Error).message?.includes('Extension context invalidated')) {
      invalidated = true;
    }
  }
});

// SW → MAIN: relay service worker messages back to page context using SW_SOURCE tag
chrome.runtime.onMessage.addListener((message) => {
  window.postMessage({ __source: SW_SOURCE, ...message }, '*');
});

// Pull the current config from the SW once on load. Later changes (including
// the SW's first fresh sync from the server) arrive through the SW's
// RUNTIME_CONFIG broadcast, which the listener above relays, so there is no
// need to keep polling. Only retry when the SW didn't answer (e.g. it was
// still starting up).
const MAX_CONFIG_ATTEMPTS = 3;
const CONFIG_RETRY_MS = 1000;

function pullConfig(attempt: number) {
  chrome.runtime.sendMessage({ type: 'GET_RUNTIME_CONFIG' }).then((cfg) => {
    debugLog('[BugIntel Bridge] Got runtime config:', cfg, 'attempt=', attempt);
    if (cfg) {
      window.postMessage({ __source: SW_SOURCE, type: 'RUNTIME_CONFIG', replayEnabled: cfg.replayEnabled }, '*');
    } else if (attempt < MAX_CONFIG_ATTEMPTS) {
      setTimeout(() => pullConfig(attempt + 1), CONFIG_RETRY_MS);
    }
  }).catch((e) => {
    if ((e as Error).message?.includes('Extension context invalidated')) {
      invalidated = true;
      return;
    }
    debugLog('[BugIntel Bridge] GET_RUNTIME_CONFIG failed:', (e as Error).message);
    if (attempt < MAX_CONFIG_ATTEMPTS) setTimeout(() => pullConfig(attempt + 1), CONFIG_RETRY_MS);
  });
}

debugLog('[BugIntel Bridge] Requesting runtime config from SW');
pullConfig(1);
