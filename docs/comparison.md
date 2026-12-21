# RDA (Rize Download Accelerator) and Internet Download Manager

## Picture 1 · Current Rize beta

![Rize Beta 2 on Windows](images/rize-windows-beta.png)

Rize’s main window puts download actions above a table with filename, status, size, and speed. Turbo Focus and the queue have their own controls.

## Picture 2 · IDM 6.43 reference

![User-provided Windows screenshot showing an earlier Rize build above IDM 6.43](images/rize-idm-desktop-reference.png)

The lower window shows IDM 6.43. It groups downloads by category on the left and shows the transfer table on the right. The upper window shows an earlier Rize build. This screenshot is a layout reference.

## IDM and RDA download speeds

The test used the same [10 MiB OVH file](https://gra.proof.ovh.net/files/10Mb.dat) on one Windows PC. The two apps ran separately. Every completed file matched by SHA-256.

| Configuration | Time | Average rate |
| --- | ---: | ---: |
| IDM 6.43 | About 3.97 s | About 21.1 Mbps |
| Rize, 32 configured, up to 10 active | 3.26–4.12 s | 20.3–25.8 Mbps |
| Rize, 8 connections | 2.94–3.24 s | 25.9–28.6 Mbps |

IDM’s time came from file timestamps. Rize’s time ran from engine start to completion. The timing methods, single host, and small sample make this an informal check. The runs predate adaptive Turbo and the latest startup improvement. They do not establish which app is faster overall.

[Install RDA and try the same file](install.md)
