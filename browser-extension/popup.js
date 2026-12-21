const browserApi = globalThis.browser ?? globalThis.chrome;
const RIZE_API = 'http://127.0.0.1:4789';

async function init() {
  const badge = document.getElementById('status-badge');
  const toggle = document.getElementById('toggle-enabled');
  const openBtn = document.getElementById('open-rize');

  const stored = await browserApi.storage.local.get(['enabled']);
  toggle.checked = stored.enabled !== undefined ? stored.enabled : true;

  toggle.addEventListener('change', async () => {
    await browserApi.storage.local.set({ enabled: toggle.checked });
  });

  openBtn.addEventListener('click', () => {
    browserApi.tabs.create({ url: RIZE_API });
  });

  try {
    const res = await fetch(`${RIZE_API}/api/ping?extensionVersion=${browserApi.runtime.getManifest().version}`);
    if (res.ok) {
      badge.textContent = 'Connected';
      badge.classList.add('online');
    }
  } catch {
    badge.textContent = 'Offline';
  }
}

init();
