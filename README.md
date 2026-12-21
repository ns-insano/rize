<div align="center">
  <img src="public/rize-icon.png" width="72" height="72" alt="RDA globe and download arrow">
  <h1>RDA | Rize Download Accelerator</h1>
  <p>A free, open-source Windows download manager with parallel transfers, a queue, and browser integration.</p>
  <p><a href="https://github.com/ns-insano/rize/releases/tag/v1.3.0-beta.2"><strong>Download Beta 2 for Windows x64</strong></a> · <a href="docs/install.md">Installation guide</a> · <a href="docs/comparison.md">IDM speeds and screenshots</a></p>
</div>

![RDA Beta 2 on Windows showing the download list, queue, and Turbo controls](docs/images/rize-windows-beta.png)

## Download and start

1. Download **Rize-Setup-1.3.0-beta.2.exe** from the [beta release](https://github.com/ns-insano/rize/releases/tag/v1.3.0-beta.2) and run it on Windows 10 or 11 (64-bit).
2. Open **Rize** from the Start menu or desktop.
3. Paste a direct file link into the main window, or use **Add URL** to choose a save location.

The beta is unsigned and Windows may show an unknown-publisher prompt. The installer includes Electron. Node.js is only needed to build from source. For the browser extension, optional media tools, and troubleshooting, see the [installation tutorial](docs/install.md).

## How Turbo works

**Turbo Focus** gives one selected download priority. RDA queues its other transfers temporarily and restores the queue when the focused download finishes or you end focus. Double-click the active row to see its actual connections and transfer rate.

**Adaptive Turbo** generally starts with 4 to 8 connections on servers that support byte ranges. With enough data left, it tries more connections, up to 32. It keeps an increase when measured throughput improves by at least 12%. The source server, network, and storage still determine the speed you can reach.

## RDA and IDM speeds

On one Windows PC, both apps downloaded the same **10 MiB OVH test file** separately. The completed files matched by SHA-256.

| App and configuration | Download time | Average rate |
| --- | ---: | ---: |
| IDM 6.43 | About 3.97 s | About 21.1 Mbps |
| RDA with 8 connections | 2.94 to 3.24 s | 25.9 to 28.6 Mbps |
| RDA with 32 configured, up to 10 active | 3.26 to 4.12 s | 20.3 to 25.8 Mbps |

IDM was timed from file timestamps. RDA was timed from engine start to completion. The small test predates adaptive Turbo and cannot establish which app is faster overall. [See both app screenshots and the full test notes](docs/comparison.md).

## What’s free

The public beta is free and uses the [MIT License](LICENSE). It requires no account, subscription, or license key. The included features cover:

- Direct HTTP and HTTPS downloads with parallel transfers where supported.
- Queue priorities, scheduling, and a configurable active-download limit.
- Pause, retry, and restart checkpoints for compatible servers. If RDA cannot verify that the file is unchanged, it downloads again from the beginning.
- Browser handoff and MP4 or MP3 downloads on supported sites. Media conversion needs optional tools, and available resolutions depend on the source.

## Build from source

On Windows with Node.js 22 or later:

```powershell
npm ci
npm run typecheck
npm run build
npm start
```

Run `npm run dist:win` to build the installer in `release\`. The app uses `127.0.0.1:4789`. Close the running Rize engine before testing a different build.

RDA is an independent project. Internet Download Manager is a separate product.
