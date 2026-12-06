# SSA Bridge

The in-game mod that lets the manager, a bot or your own tool talk to a running SCUM server. It is free and runs without the manager.

The download is a file on the [Releases page](https://github.com/Spidees/SCUM-Server-Automation/releases), not in this folder.

## Current release

| | |
|---|---|
| Version | **3.0.3** |
| Download | [SSABridge-v3.0.3.zip](https://github.com/Spidees/SCUM-Server-Automation/releases/download/bridge-v3.0.3/SSABridge-v3.0.3.zip) |
| Size | 12,042,902 bytes (11.5 MiB) |
| SHA-256 | `e26a6ccc4229aa19129de98c2a1f38597dd3ec93d272fafbfaa57b6991c421a8` |
| Release | [bridge-v3.0.3](https://github.com/Spidees/SCUM-Server-Automation/releases/tag/bridge-v3.0.3) |
| Source commit | `6c2a8c1bfcdfd7482990dd43bae87d4a005ee6d2` |

Unpack it into your server's `SCUM/Binaries/Win64/`. UE4SS is in the archive, so there is nothing else to fetch. The SDK for your own tools stays in this folder, in [`sdk/`](sdk).

## Check the download

The SHA-256 of the file you downloaded must be the one above. On Windows:

```
Get-FileHash .\SSABridge-v3.0.3.zip -Algorithm SHA256
```

On Linux: `sha256sum SSABridge-v3.0.3.zip`.

## Older versions

Every earlier version is on the [Releases page](https://github.com/Spidees/SCUM-Server-Automation/releases), and the newest release is always at [releases/latest](https://github.com/Spidees/SCUM-Server-Automation/releases/latest).
