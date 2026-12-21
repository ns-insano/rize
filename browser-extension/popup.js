const browserApi = globalThis.browser ?? globalThis.chrome;
const RIZE_API = 'http://127.0.0.1:4789';
const badge = document.getElementById('status-badge');
const connection = document.getElementById('connection');
const note = document.getElementById('connection-note');
const toggle = document.getElementById('toggle-enabled');
const minimum = document.getElementById('min-size');
const progress = document.getElementById('show-progress');
const latest = document.getElementById('latest');

function paintActivity(message) {
  latest.textContent = message || '';
  latest.hidden = !message;
}

async function checkConnection() {
  badge.textContent = 'Checking';
  connection.disabled = true;
  try {
    const response = await fetch(`${RIZE_API}/api/ping?extensionVersion=${browserApi.runtime.getManifest().version}`, {
      signal: AbortSignal.timeout(1200),
    });
    if (!response.ok) throw new Error('Offline');
    const info = await response.json();
    if (info.name !== 'Rize' || !info.ok) throw new Error('Offline');
    const ready = info.browserHandoff === 1;
    badge.textContent = ready ? 'Connected' : 'Update needed';
    connection.dataset.state = ready ? 'online' : 'update';
    note.textContent = ready ? `Running RDA ${info.version}` : 'Update the RDA desktop beta to use automatic handoff.';
  } catch {
    badge.textContent = 'Offline';
    connection.dataset.state = 'offline';
    note.textContent = 'Start RDA from the desktop to catch browser downloads.';
  } finally {
    connection.disabled = false;
  }
}

async function save(key, readValue) {
  try {
    await browserApi.storage.local.set({ [key]: readValue() });
  } catch {
    note.textContent = 'Your browser could not save this setting.';
  }
}

async function init() {
  await Promise.all([checkConnection(), (async () => {
    const config = await browserApi.storage.local.get(['enabled', 'minSizeBytes', 'showProgress', 'latestHandoff']);
    toggle.checked = config.enabled ?? true;
    minimum.value = String(config.minSizeBytes ?? 0);
    if (!minimum.value) minimum.value = '0';
    progress.checked = config.showProgress ?? true;
    toggle.disabled = minimum.disabled = progress.disabled = false;
    paintActivity(config.latestHandoff);
  })()]);
}

toggle.addEventListener('change', () => save('enabled', () => toggle.checked));
minimum.addEventListener('change', () => save('minSizeBytes', () => Number(minimum.value)));
progress.addEventListener('change', () => save('showProgress', () => progress.checked));
connection.addEventListener('click', checkConnection);
document.getElementById('open-rize').addEventListener('click', () => browserApi.tabs.create({ url: RIZE_API }));
browserApi.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.latestHandoff) paintActivity(changes.latestHandoff.newValue);
});

init().catch(() => { note.textContent = 'Could not load browser settings.'; });
