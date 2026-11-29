# SSA Bridge

The in-game mod that lets the manager, a bot or your own tool talk to a running SCUM server. It is free and runs without the manager.

The download is a file on the [Releases page](https://github.com/Spidees/SCUM-Server-Automation/releases), not in this folder.

## Current release

| | |
|---|---|
| Version | **3.0.1** |
| Download | [SSABridge-v3.0.1.zip](https://github.com/Spidees/SCUM-Server-Automation/releases/download/bridge-v3.0.1/SSABridge-v3.0.1.zip) |
| Size | 11,919,216 bytes (11.4 MiB) |
| SHA-256 | `43c2c758d192499413ba30c3ac32042748cb4db1ad0a59d17ace6c89b4d648d3` |
| Release | [bridge-v3.0.1](https://github.com/Spidees/SCUM-Server-Automation/releases/tag/bridge-v3.0.1) |
| Source commit | `f55eef6f1d50508a63ad4b965d7b45cdb445507f` |

Unpack it into your server's `SCUM/Binaries/Win64/`. UE4SS is in the archive, so there is nothing else to fetch. The SDK for your own tools stays in this folder, in [`sdk/`](sdk).

## Check the download

The SHA-256 of the file you downloaded must be the one above. On Windows:

```
Get-FileHash .\SSABridge-v3.0.1.zip -Algorithm SHA256
```

On Linux: `sha256sum SSABridge-v3.0.1.zip`.

## Older versions

Every earlier version is on the [Releases page](https://github.com/Spidees/SCUM-Server-Automation/releases), and the newest release is always at [releases/latest](https://github.com/Spidees/SCUM-Server-Automation/releases/latest).
