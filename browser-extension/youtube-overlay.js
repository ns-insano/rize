(function () {
  const runtime = (globalThis.browser ?? globalThis.chrome).runtime;
  const WIDGET_ID = 'rize-yt-widget';
  let activeVideo = null;
  let widget = null;

  function getVideo() {
    const id = location.pathname === '/watch'
      ? new URLSearchParams(location.search).get('v')
      : location.pathname.match(/^\/shorts\/([\w-]{11})\/?$/)?.[1];
    return id && /^[\w-]{11}$/.test(id) ? id : null;
  }

  function findPlayer() {
    if (location.pathname.startsWith('/shorts/')) {
      return document.querySelector('ytd-reel-video-renderer[is-active] #player-container')
        || document.querySelector('#shorts-player');
    }
    return document.querySelector('#movie_player');
  }

  function mountWidget() {
    const video = getVideo();
    if (video !== activeVideo) {
      widget?.remove();
      widget = null;
      activeVideo = video;
    }
    if (!video) return;

    const player = findPlayer();
    if (!player) return;
    if (widget) {
      if (widget.parentElement !== player) player.appendChild(widget);
      return;
    }

    const wrap = document.createElement('div');
    wrap.id = WIDGET_ID;
    wrap.innerHTML = `
      <button id="rize-yt-btn" type="button" aria-expanded="false" aria-controls="rize-yt-menu" aria-label="Download with Rize">
        <img alt="" width="17" height="17" />
        <span>Download</span>
      </button>
      <div id="rize-yt-menu" aria-label="Download formats">
        <div id="rize-yt-formats"></div>
        <div id="rize-yt-status" role="status" hidden></div>
      </div>
    `;
    player.appendChild(wrap);
    widget = wrap;

    const toggle = wrap.querySelector('#rize-yt-btn');
    toggle.querySelector('img').src = runtime.getURL('icons/icon48.png');
    const choices = wrap.querySelector('#rize-yt-formats');
    const status = wrap.querySelector('#rize-yt-status');
    const url = 'https://www.youtube.com/watch?v=' + video;
    let checking = false;
    let loadedAt = 0;
    let sending = false;

    const setOpen = (open) => {
      wrap.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', String(open));
    };

    const showStatus = (message, tone = 'neutral') => {
      status.hidden = !message;
      status.textContent = message;
      status.dataset.tone = tone;
    };

    const heading = (name) => {
      const label = document.createElement('div');
      label.className = 'rize-yt-section';
      label.textContent = name;
      choices.appendChild(label);
    };

    const addOption = (label, format, quality) => {
      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'rize-yt-opt';
      option.textContent = label;
      const tag = document.createElement('span');
      tag.className = 'rize-yt-tag';
      tag.textContent = format.toUpperCase();
      option.appendChild(tag);
      option.addEventListener('click', () => {
        if (sending) return;
        sending = true;
        choices.querySelectorAll('button').forEach(button => { button.disabled = true; });
        showStatus('Sending to Rize…');
        void runtime.sendMessage({ type: 'RIZE_MEDIA_DOWNLOAD', url, format, quality }).catch(() => null).then(response => {
          if (!wrap.isConnected) return;
          sending = false;
          choices.querySelectorAll('button').forEach(button => { button.disabled = false; });
          if (!response?.ok) {
            showStatus(response?.error || 'Reload the page and check that Rize is open.', 'error');
          } else {
            showStatus('Sent to Rize', 'success');
          }
        });
      });
      choices.appendChild(option);
    };

    const checkFormats = () => {
      if (checking || sending || Date.now() - loadedAt < 120_000) return;
      checking = true;
      choices.replaceChildren();
      showStatus('Checking available formats…');
      void runtime.sendMessage({ type: 'RIZE_MEDIA_FORMATS', url }).catch(() => null).then(response => {
        if (!wrap.isConnected) return;
        checking = false;
        if (!response?.ok) {
          showStatus(response?.error || 'Reload the page and check that Rize is open.', 'error');
          const retry = document.createElement('button');
          retry.type = 'button';
          retry.className = 'rize-yt-opt';
          retry.textContent = 'Try again';
          retry.addEventListener('click', checkFormats);
          choices.appendChild(retry);
          return;
        }
        loadedAt = Date.now();
        const { qualities, mp3 } = response.formats;
        showStatus('');
        if (qualities.length) {
          heading('Video');
          addOption('Best available', 'mp4', 'best');
          for (const quality of qualities) {
            addOption(quality === '2160p' ? '4K (2160p)' : quality, 'mp4', quality);
          }
        }
        if (mp3) {
          heading('Audio');
          addOption('MP3 audio', 'mp3', 'best');
        }
        if (!qualities.length && !mp3) showStatus('No supported download formats were found.');
      });
    };

    toggle.addEventListener('click', () => {
      const opening = !wrap.classList.contains('open');
      setOpen(opening);
      if (opening) checkFormats();
    });

    for (const event of ['pointerdown', 'mousedown', 'dblclick', 'click']) {
      wrap.addEventListener(event, e => e.stopPropagation());
    }
    wrap.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        setOpen(false);
        toggle.focus();
      }
    });
  }

  document.addEventListener('click', event => {
    if (!widget || widget.contains(event.target)) return;
    widget.classList.remove('open');
    widget.querySelector('#rize-yt-btn').setAttribute('aria-expanded', 'false');
  }, true);
  window.addEventListener('yt-navigate-finish', mountWidget);
  const observer = new MutationObserver(() => {
    if (getVideo() !== activeVideo || (activeVideo && !widget?.isConnected)) mountWidget();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  mountWidget();
})();
