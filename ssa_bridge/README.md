# SSA Bridge

The in-game mod that lets the manager, a bot or your own tool talk to a running SCUM server. It is free and runs without the manager.

The download is a file on the [Releases page](https://github.com/Spidees/SCUM-Server-Automation/releases), not in this folder.

## Current release

| | |
|---|---|
| Version | **3.1.3** |
| Download | [SSABridge-v3.1.3.zip](https://github.com/Spidees/SCUM-Server-Automation/releases/download/bridge-v3.1.3/SSABridge-v3.1.3.zip) |
| Size | 13,309,470 bytes (12.7 MiB) |
| SHA-256 | `096fa4cdee7cbf72b2d59cdc4a27f5b9c1512c0b2b2112aa45009f212d59e3dc` |
| Release | [bridge-v3.1.3](https://github.com/Spidees/SCUM-Server-Automation/releases/tag/bridge-v3.1.3) |
| Source commit | `2aae021c079853263ca7267d2623553bbf4742e2` |

Unpack it into your server's `SCUM/Binaries/Win64/`. UE4SS is in the archive, so there is nothing else to fetch. The SDK for your own tools stays in this folder, in [`sdk/`](sdk).

## Check the download

The SHA-256 of the file you downloaded must be the one above. On Windows:

```
Get-FileHash .\SSABridge-v3.1.3.zip -Algorithm SHA256
```

On Linux: `sha256sum SSABridge-v3.1.3.zip`.

## Older versions

Every earlier version is on the [Releases page](https://github.com/Spidees/SCUM-Server-Automation/releases), and the newest release is always at [releases/latest](https://github.com/Spidees/SCUM-Server-Automation/releases/latest).
