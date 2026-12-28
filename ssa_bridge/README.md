# SSA Bridge

The in-game mod that lets the manager, a bot or your own tool talk to a running SCUM server. It is free and runs without the manager.

The download is a file on the [Releases page](https://github.com/Spidees/SCUM-Server-Automation/releases), not in this folder.

## Current release

| | |
|---|---|
| Version | **3.1.4** |
| Download | [SSABridge-v3.1.4.zip](https://github.com/Spidees/SCUM-Server-Automation/releases/download/bridge-v3.1.4/SSABridge-v3.1.4.zip) |
| Size | 13,437,893 bytes (12.8 MiB) |
| SHA-256 | `df4d2c786e5e1e94fc478b9a5327edfaaf35d08bda3ba6ded6aad0a91c40a221` |
| Release | [bridge-v3.1.4](https://github.com/Spidees/SCUM-Server-Automation/releases/tag/bridge-v3.1.4) |
| Source commit | `6e0da0c6ba346af5bc6f83b406ce65bd1d6f2037` |

Unpack it into your server's `SCUM/Binaries/Win64/`. UE4SS is in the archive, so there is nothing else to fetch. The SDK for your own tools stays in this folder, in [`sdk/`](sdk).

## Check the download

The SHA-256 of the file you downloaded must be the one above. On Windows:

```
Get-FileHash .\SSABridge-v3.1.4.zip -Algorithm SHA256
```

On Linux: `sha256sum SSABridge-v3.1.4.zip`.

## Older versions

Every earlier version is on the [Releases page](https://github.com/Spidees/SCUM-Server-Automation/releases), and the newest release is always at [releases/latest](https://github.com/Spidees/SCUM-Server-Automation/releases/latest).
