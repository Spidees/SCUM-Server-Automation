# SSA Bridge

The in-game mod that lets the manager, a bot or your own tool talk to a running SCUM server. It is free and runs without the manager.

The download is a file on the [Releases page](https://github.com/Spidees/SCUM-Server-Automation/releases), not in this folder.

## Current release

| | |
|---|---|
| Version | **3.1.2** |
| Download | [SSABridge-v3.1.2.zip](https://github.com/Spidees/SCUM-Server-Automation/releases/download/bridge-v3.1.2/SSABridge-v3.1.2.zip) |
| Size | 13,282,035 bytes (12.7 MiB) |
| SHA-256 | `b9d09c66db8c432f7f5fc1e2f1466442ac43c1f42494f36bdd83d51ba86440b9` |
| Release | [bridge-v3.1.2](https://github.com/Spidees/SCUM-Server-Automation/releases/tag/bridge-v3.1.2) |
| Source commit | `8c502398f8cc40b7451a904e2a511887d9c7c433` |

Unpack it into your server's `SCUM/Binaries/Win64/`. UE4SS is in the archive, so there is nothing else to fetch. The SDK for your own tools stays in this folder, in [`sdk/`](sdk).

## Check the download

The SHA-256 of the file you downloaded must be the one above. On Windows:

```
Get-FileHash .\SSABridge-v3.1.2.zip -Algorithm SHA256
```

On Linux: `sha256sum SSABridge-v3.1.2.zip`.

## Older versions

Every earlier version is on the [Releases page](https://github.com/Spidees/SCUM-Server-Automation/releases), and the newest release is always at [releases/latest](https://github.com/Spidees/SCUM-Server-Automation/releases/latest).
