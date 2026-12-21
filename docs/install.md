# Install RDA on Windows

RDA stands for **Rize Download Accelerator**. Beta 3 targets Windows 10 and 11 on x64 PCs.

## 1. Install the app

1. Open the [RDA Beta 3 release](https://github.com/ns-insano/rize/releases/tag/v1.3.0-beta.3).
2. Download **Rize-Setup-1.3.0-beta.3.exe** from **Assets**.
3. Run the installer and follow its prompts. The beta is unsigned, so Windows may identify it as an unknown publisher.
4. Open **Rize** from the Start menu or desktop. The version appears in the status bar and under **Help → Versions**.

The installer contains the desktop runtime. Direct downloads do not need Node.js, a browser extension, or a license key.

## 2. Download a file

1. Click **Add URL** and paste a direct HTTP or HTTPS link. To test the app, you can use the [10 MiB OVH test file](https://gra.proof.ovh.net/files/10Mb.dat).
2. Choose **Download**. Enable **Choose save location** first if you want to pick a folder.
3. When the transfer completes, use **Open file** or **Open folder**. Double-click a running transfer to see its progress.

## 3. Use Turbo Focus and the queue

1. Select an unfinished download and click **Turbo**, or right-click the row and choose **Focus this download**.
2. RDA prioritizes the selected transfer and holds its other transfers in the queue. Use the Turbo button again to end focus early.
3. When no unfinished download is selected, the Turbo button controls the general Turbo setting.
4. Choose **Downloads → Configure queue** to set the active-download limit, change priorities, or schedule a start time. If the queue is paused, choose **Start queue** first.

## 4. Add the optional browser extension

Keep RDA open while using the extension.

### Chrome and Edge

1. In RDA, open **Help → Browser extension**, then choose your browser. You can also download and extract **Rize-Browser-Extension-1.6.0.zip** from the [release](https://github.com/ns-insano/rize/releases/tag/v1.3.0-beta.3).
2. Open `chrome://extensions` in Chrome or `edge://extensions` in Edge.
3. Enable **Developer mode**, choose **Load unpacked**, and select the folder containing `manifest.json`.
4. Open the extension popup to check that it says **Connected**. Refresh any video tabs already open.
5. Turn on **Catch browser downloads**. Choose a minimum file size and whether to show progress in the RDA window. If RDA is closed or cannot start the file, the browser keeps the download.

Automatic handoff covers supported HTTP and HTTPS files. Browser-generated files, web pages, and installer or script links stay with the browser. Use **Download with Rize** from the right-click menu for a direct link you intentionally want to send to RDA.

[Chrome’s unpacked extension guide](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world)

### Firefox testing

1. Open `about:debugging` and choose **This Firefox**.
2. Choose **Load Temporary Add-on**, then select the release ZIP or the extracted `manifest.json`.
3. Repeat after restarting Firefox, since this is a temporary beta setup.

[Firefox’s temporary add-on guide](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/)

## 5. Set up optional media downloads

1. Download the Windows builds of [yt-dlp](https://github.com/yt-dlp/yt-dlp/releases) and [FFmpeg](https://ffmpeg.org/download.html).
2. Put `yt-dlp.exe`, `ffmpeg.exe`, and `ffprobe.exe` in `%USERPROFILE%\.rize\bin`, or install them on PATH.
3. Open **Help → Versions** and confirm that RDA detects the tools. Relaunch RDA if you changed PATH.
4. Paste a supported media link into **Add URL**, then choose MP4 or MP3. The extension’s YouTube menu checks which formats are downloadable for the current video.

## Troubleshooting

| What you see | What to check |
| --- | --- |
| The extension says Offline | Open RDA and check the popup again. If you updated the extension files, reload it from the browser’s Extensions page. |
| A job says Waiting in queue | Start the queue or wait for a free slot or the scheduled start. |
| MP3 or a higher resolution is missing | Check **Help → Versions** for the media tools and confirm the source offers the requested format. |
| You want to verify the installer file | Compare its SHA-256 with `SHA256SUMS.txt` from the same release. In PowerShell, use `Get-FileHash .\Rize-Setup-1.3.0-beta.3.exe`. |
