<div align="center">
  <img src="public/rize-icon.png" width="72" height="72" alt="Rize">
  <h1>Rize Download Accelerator</h1>
  <p>A Windows download manager with parallel transfers, a queue, and browser integration.</p>
  <p><a href="https://github.com/ns-insano/rize/releases/tag/v1.3.0-beta.2"><strong>Download the Windows beta</strong></a> · <a href="docs/comparison.md">Rize and IDM comparison</a></p>
</div>

![Rize 1.3.0 Beta 2 on Windows](docs/images/rize-windows-beta.png)

## Install on Windows

1. Download **Rize Setup 1.3.0-beta.2.exe** from the [beta release](https://github.com/ns-insano/rize/releases/tag/v1.3.0-beta.2). The installer targets **64-bit Windows 10 and 11** and includes Electron. Node.js is only needed to build from source.
2. Run the installer and open Rize. The beta is unsigned, so Windows may show an unknown-publisher prompt.
3. For browser integration, open **Help → Browser extension**. Chrome and Edge testers can load the bundled folder unpacked. Firefox’s temporary add-on mode is available for testing.

Direct HTTP and HTTPS files work with the app alone. For supported media sites, install [yt-dlp](https://github.com/yt-dlp/yt-dlp/releases) and [FFmpeg](https://ffmpeg.org/download.html) on PATH or put their executables in `%USERPROFILE%\.rize\bin`. Check detection under **Help → Versions**.

## What Rize does

- Uses parallel connections on servers that support byte ranges.
- Queues transfers with priorities, scheduling, and an active-download limit.
- Saves restart checkpoints for compatible servers. Rize starts from zero when it cannot verify that the server still has the same file.
- Gives one download priority with Turbo Focus. Adaptive Turbo keeps additional connections when they improve measured throughput.
- Shows the media formats it can download for the current video in supported browser integrations.

## Build from source

On Windows with Node.js 22 or later:

```powershell
npm ci
npm run typecheck
npm run build
npm start
```

Run `npm run dist:win` to build the installer in `release\`. The app uses `127.0.0.1:4789`. Close the running Rize engine before testing a different build.

## License

MIT. See [LICENSE](LICENSE). Rize is an independent project. Internet Download Manager is a separate product.
