// Runs in preview pages. The server sends the ID of the last build, and a page from another build reloads.

const RELOADED_KEY = 'jsda-live-reload';

let pageBuildId = new URL(import.meta.url).searchParams.get('build');

/** @type {EventSource | null} */
let events = null;

/**
 * Reloads once per build: a service worker can keep returning the page of an older build.
 * @param {MessageEvent<String>} event
 */
function onBuild({ data }) {
  if (data === pageBuildId || sessionStorage.getItem(RELOADED_KEY) === data) return;
  sessionStorage.setItem(RELOADED_KEY, data);
  location.reload();
}

// Hidden pages disconnect, because browsers allow only six connections per host over HTTP/1.1.
function updateConnection() {
  events?.close();
  events = null;
  if (document.visibilityState === 'visible') {
    events = new EventSource('/.jsda/events');
    events.onmessage = onBuild;
  }
}

document.addEventListener('visibilitychange', updateConnection);
updateConnection();
