# SSA Bridge

The in-game mod that lets the manager, a bot or your own tool talk to a running SCUM server. It is free and runs without the manager.

The download is a file on the [Releases page](https://github.com/Spidees/SCUM-Server-Automation/releases), not in this folder.

## Current release

| | |
|---|---|
| Version | **3.0.0** |
| Download | [SSABridge-v3.0.0.zip](https://github.com/Spidees/SCUM-Server-Automation/releases/download/bridge-v3.0.0/SSABridge-v3.0.0.zip) |
| Size | 11,899,776 bytes (11.3 MiB) |
| SHA-256 | `96323d3f5096ee4fd403c913b8991e71040ba78ebbffaabae01e010ab720d344` |
| Release | [bridge-v3.0.0](https://github.com/Spidees/SCUM-Server-Automation/releases/tag/bridge-v3.0.0) |
| Source commit | `34b6959f1a6aed8d40e3cf347c516754599c030b` |

Unpack it into your server's `SCUM/Binaries/Win64/`. UE4SS is in the archive, so there is nothing else to fetch. The SDK for your own tools stays in this folder, in [`sdk/`](sdk).

## Check the download

The SHA-256 of the file you downloaded must be the one above. On Windows:

```
Get-FileHash .\SSABridge-v3.0.0.zip -Algorithm SHA256
```

On Linux: `sha256sum SSABridge-v3.0.0.zip`.

## Older versions

Every earlier version is on the [Releases page](https://github.com/Spidees/SCUM-Server-Automation/releases), and the newest release is always at [releases/latest](https://github.com/Spidees/SCUM-Server-Automation/releases/latest).
