const browserApi = globalThis.browser ?? globalThis.chrome;
const contextMenus = browserApi.contextMenus ?? browserApi.menus;

const RIZE_API = 'http://127.0.0.1:4789';
const extensionVersion = browserApi.runtime.getManifest().version;
const reportVersion = () => fetch(`${RIZE_API}/api/ping?extensionVersion=${extensionVersion}`).catch(() => undefined);
browserApi.runtime.onStartup.addListener(reportVersion);

async function getConfig() {
  const config = await browserApi.storage.local.get(['enabled', 'minSizeBytes', 'showProgress']);
  return {
    enabled: config.enabled ?? true,
    minSizeBytes: config.minSizeBytes ?? 0,
    showProgress: config.showProgress ?? true,
  };
}

async function supportsHandoff() {
  try {
    const response = await fetch(`${RIZE_API}/api/ping?extensionVersion=${extensionVersion}`, {
      signal: AbortSignal.timeout(900),
    });
    return response.ok && (await response.json()).browserHandoff === 1;
  } catch {
    return false;
  }
}

function reportHandoff(message) {
  void browserApi.storage.local.set({ latestHandoff: message }).catch(() => undefined);
}

async function getCookieHeader(url) {
  try {
    const cookies = await browserApi.cookies.getAll({ url });
    if (!cookies || cookies.length === 0) return undefined;
    return cookies.map((c) => `${c.name}=${c.value}`).join('; ');
  } catch {
    return undefined;
  }
}

async function sendToRize(url, fileName, referer, format, quality, options = {}) {
  const cookie = format === "mp4" || format === "mp3" ? undefined : await getCookieHeader(url);
  const res = await fetch(`${RIZE_API}/api/downloads/add?extensionVersion=${extensionVersion}`, {
    method: 'POST',
    signal: AbortSignal.timeout(options.browserHandoff ? 5500 : 3500),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url,
      fileName: fileName || undefined,
      referer: referer || undefined,
      cookie,
      format: format || 'auto',
      quality: quality || 'best',
      browserHandoff: options.browserHandoff === true,
      showProgress: options.showProgress ?? (await getConfig()).showProgress,
    }),
  });
  const result = await res.json();
  if (!res.ok || !result.id) throw new Error(result.error || 'Rize could not accept this download.');
  return result;
}

// Receive 1-click YouTube Quality / MP3 requests from youtube-overlay.js
browserApi.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'RIZE_MEDIA_FORMATS' && typeof msg.url === 'string') {
    fetch(`${RIZE_API}/api/media/formats?extensionVersion=${extensionVersion}`, {
      method: 'POST',
      signal: AbortSignal.timeout(16_000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: msg.url }),
    })
      .then(async response => {
        if (response.status === 404) throw new Error('Restart Rize to load the updated media engine.');
        const formats = await response.json();
        if (!response.ok) throw new Error(formats.error || 'Could not check download formats.');
        sendResponse({ ok: true, formats });
      })
      .catch(error => sendResponse({
        ok: false,
        error: error instanceof TypeError ? 'Open Rize on your PC and try again.' : error.message,
      }));
    return true;
  }
  if (msg?.type === 'RIZE_MEDIA_DOWNLOAD' && msg.url) {
    sendToRize(msg.url, null, msg.url, msg.format || 'mp4', msg.quality || 'best')
      .then(() => sendResponse({ ok: true }))
      .catch(error => sendResponse({
        ok: false,
        error: error instanceof TypeError ? 'Open Rize on your PC and try again.' : error.message,
      }));
    return true;
  }
});

// Create right-click context menu on install
browserApi.runtime.onInstalled.addListener(() => {
  void reportVersion();
  contextMenus.create({
    id: 'rize-download-link',
    title: 'Download with Rize',
    contexts: ['link', 'video', 'audio', 'image'],
  });
});

contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId !== 'rize-download-link') return;
  const targetUrl = info.linkUrl || info.srcUrl;
  if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) return;

  try {
    await sendToRize(targetUrl, null, info.pageUrl);
  } catch {
    browserApi.notifications.create({
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title: 'Rize could not accept the download',
      message: 'Open Rize on your PC and try again.',
    });
  }
});

browserApi.downloads.onCreated.addListener(async (item) => {
  const config = await getConfig();
  const url = item.finalUrl || item.url;
  if (!config.enabled || !/^https?:\/\//i.test(url) || item.paused || item.state !== 'in_progress') return;
  if (item.danger && !['safe', 'deepScannedSafe'].includes(item.danger)) return;

  const name = item.filename?.split(/[\\/]/).pop() || new URL(url).pathname.split('/').pop() || '';
  // Keep installers, scripts, and web pages with the browser's own download checks.
  if (/\.(exe|msi|msix|appx|com|bat|cmd|ps1|scr|js|vbs|lnk|jar|html?|svg)$/i.test(name)
      || /msdownload|portable-executable|text\/html/i.test(item.mime || '')) return;
  const bytes = item.totalBytes > 0 ? item.totalBytes : item.fileSize;
  if (config.minSizeBytes > 0 && (!(bytes > 0) || bytes < config.minSizeBytes)) return;
  if (!await supportsHandoff()) return;

  try {
    await browserApi.downloads.pause(item.id);
  } catch {
    return;
  }
  try {
    const result = await sendToRize(url, item.filename?.split(/[\\/]/).pop(), item.referrer, 'auto', 'best', {
      browserHandoff: true,
      showProgress: config.showProgress,
    });
    await browserApi.downloads.cancel(item.id);
    await browserApi.downloads.erase({ id: item.id }).catch(() => undefined);
    reportHandoff('Sent to RDA: ' + result.fileName);
  } catch {
    await browserApi.downloads.resume(item.id).catch(() => undefined);
    reportHandoff('Continued in your browser: ' + (name || 'download'));
  }
});
