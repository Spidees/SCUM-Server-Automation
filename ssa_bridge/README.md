# SSA Bridge

The in-game mod that lets the manager, a bot or your own tool talk to a running SCUM server. It is free and runs without the manager.

The download is a file on the [Releases page](https://github.com/Spidees/SCUM-Server-Automation/releases), not in this folder.

## Current release

| | |
|---|---|
| Version | **3.0.2** |
| Download | [SSABridge-v3.0.2.zip](https://github.com/Spidees/SCUM-Server-Automation/releases/download/bridge-v3.0.2/SSABridge-v3.0.2.zip) |
| Size | 12,034,007 bytes (11.5 MiB) |
| SHA-256 | `b2ecff8f4588eb60fa85b3fb79e71b5dc2033258b8d117e2c0766b6a9d42b164` |
| Release | [bridge-v3.0.2](https://github.com/Spidees/SCUM-Server-Automation/releases/tag/bridge-v3.0.2) |
| Source commit | `9eef04e452d0a95bc808302da49a9b425d267f6c` |

Unpack it into your server's `SCUM/Binaries/Win64/`. UE4SS is in the archive, so there is nothing else to fetch. The SDK for your own tools stays in this folder, in [`sdk/`](sdk).

## Check the download

The SHA-256 of the file you downloaded must be the one above. On Windows:

```
Get-FileHash .\SSABridge-v3.0.2.zip -Algorithm SHA256
```

On Linux: `sha256sum SSABridge-v3.0.2.zip`.

## Older versions

Every earlier version is on the [Releases page](https://github.com/Spidees/SCUM-Server-Automation/releases), and the newest release is always at [releases/latest](https://github.com/Spidees/SCUM-Server-Automation/releases/latest).
