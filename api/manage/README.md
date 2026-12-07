# Management API

The Management API reads and changes what the SCUM Server Automation admin panel does, from your own program,
under the panel's own permissions. A script can read the server state, page through players, write a note, ban
a player, schedule a restart or run an in-game action, and every call is in the panel's audit trail under the
key's name. It is version 1 and served by the manager itself, so it is only as reachable as your panel is.

The narrative guide is https://scumsa.com/docs/dev/manage-api; this folder is the reference a program is written against.

## Get a key

In the panel, open **Settings, API keys** and create a Management API key. Pick its scopes (below), and
optionally the addresses it may be used from (up to 20). The key is shown once; it starts with `mgapi_`.
A server holds up to 20 keys, and the API is off until the first one exists. More on the screen:
https://scumsa.com/docs/owners/web-interface#api-keys.

## Files

| File | What |
|---|---|
| `openapi.json` | The OpenAPI 3.1 document of a default install. Your server serves its own at `GET /openapi.json`, with the rows its plugins add. |
| `openapi.d.ts` | TypeScript types for the envelope, the errors, the scopes and the paths. |
| `examples/curl.sh` | curl and a POSIX shell. |
| `examples/example.js` | Node 18 or newer, no dependencies. |
| `examples/example.py` | Python 3.8 or newer, standard library only. |

Every example reads `MANAGE_URL` and `MANAGE_KEY` from the environment and runs the same four steps: a read, paging,
a change that can be undone, and a change that cannot, which stops at its dry run unless `CONFIRM=yes` is set.

## Base URL and the key

```
https://your-manager.example/api/manage/v1/
```

Send the key in the `X-API-Key` header on every call. A key in the address (a query parameter named `key`, `apikey`, `api_key`, `access_key`, `accesskey`, `token`, `x-api-key`, or the key itself anywhere in the URL) is refused with `key_in_url`,
because addresses end up in logs. `GET /` lists every path this server answers and `GET /openapi.json` describes them.

Every answer is JSON: `{ "apiVersion": 1, "data": ..., "page": ... }` on success and
`{ "error": "<code>", "reason": "<sentence>" }` on a refusal. Reads carry an `ETag`; send it back in `If-None-Match`
and an unchanged answer is a `304` with no body.

## Scopes

A scope is a panel permission with `:read` or `:write` after it. `:write` includes reading. A path that names two
permissions takes either; a change that names two with "and" needs both.

| Scope | Panel permission | Group | Reads | Changes | Cannot be undone |
|---|---|---|---|---|---|
| `dashboard:read`, `dashboard:write` | Dashboard | Screens | 12 | 0 | 0 |
| `players:read`, `players:write` | Players | Screens | 14 | 7 | 1 |
| `chat:read`, `chat:write` | Chat | Screens | 1 | 2 | 2 |
| `game-logs:read`, `game-logs:write` | Log Viewer | Screens | 7 | 0 | 0 |
| `map:read`, `map:write` | Live Map | Screens | 6 | 0 | 0 |
| `plugins:read`, `plugins:write` | Plugins | Screens | 13 | 14 | 12 |
| `premium:read`, `premium:write` | Account | Screens | 1 | 0 | 0 |
| `admins:read`, `admins:write` | Admins | Screens | 2 | 0 | 0 |
| `manager:read`, `manager:write` | Manager | Settings | 2 | 3 | 2 |
| `discord:read`, `discord:write` | Discord | Settings | 4 | 3 | 1 |
| `server:read`, `server:write` | Server | Settings | 3 | 1 | 0 |
| `frontend:read`, `frontend:write` | Frontend | Settings | 8 | 3 | 0 |
| `game-settings:read`, `game-settings:write` | Game Settings | Settings | 4 | 6 | 4 |
| `translations:read`, `translations:write` | Translations | Settings | 4 | 10 | 4 |
| `players-ban:read`, `players-ban:write` | Ban / unban players | Actions | 1 | 6 | 3 |
| `bridge:read`, `bridge:write` | In-game control (SSA Bridge) | Actions | 19 | 19 | 7 |
| `server-start:read`, `server-start:write` | Start server | Actions | 0 | 1 | 1 |
| `server-stop:read`, `server-stop:write` | Stop server | Actions | 0 | 3 | 2 |
| `server-restart:read`, `server-restart:write` | Restart server | Actions | 0 | 4 | 1 |
| `server-update:read`, `server-update:write` | Update / validate server | Actions | 0 | 4 | 3 |
| `server-backup:read`, `server-backup:write` | Backups | Actions | 3 | 2 | 1 |

Three scopes stand beside them:

| Scope | What it adds |
|---|---|
| `players:ip` | Players' addresses: without it they are masked in every answer, and a search by address is refused. |
| `destructive` | Changes that cannot be undone, each also needing its own `:write` scope. |
| `save:write` | The two changes that write the game save, beside `destructive`. |

A plugin's own rows take `plugin:<id>:<permission>` (see "Plugin paths").

## Reads, changes and changes that cannot be undone

A **read** is a `GET` and needs a `:read` scope. A few calls are reads sent as `POST` (a preview, a survey, a check)
and need only the read scope too; `openapi.json` marks them `x-risk: safe`.

A **change** (`x-risk: reversible`) needs a `:write` scope, an `Idempotency-Key` header, and HTTPS or a caller on the
same machine (the owner can allow plain HTTP on the local network on the API keys screen).

A **change that cannot be undone** (`x-risk: destructive`) also needs the `destructive` scope and two calls:

1. Send the call without `X-Confirm-Token`. Nothing runs. The answer says what would change and carries a token:

```json
{
  "apiVersion": 1,
  "data": {
    "dryRun": true,
    "wouldChange": {
      "method": "DELETE",
      "path": "/chat-history/:id",
      "summary": "Delete one stored chat line",
      "why": "Deletes the line for good.",
      "params": {
        "id": "42"
      },
      "query": {},
      "bodySha256": "<sha-256 of the body>"
    },
    "confirm": {
      "token": "mgconf_<32 characters>",
      "expiresAt": "<ISO time>",
      "ttlSeconds": 120,
      "header": "X-Confirm-Token"
    }
  }
}
```

2. Send the same call (the same path, arguments and body) with that token in `X-Confirm-Token` and a new
   `Idempotency-Key`. The token works once, for that call only, for 2 minutes; a manager restart forgets it,
   and a key holds at most 20 unused ones. Never send it in the address or the body.

Some changes decide their risk from what they are asked to do: an in-game action (`POST /bridge/actions/{id}`) takes
its risk from the action and its arguments, and a ban or a ban lift becomes destructive past 20 an hour. Such a call answers with the dry run when its request turns out destructive.

## Idempotency

Every change carries an `Idempotency-Key` header: 1 to 128 letters, digits or `. _ : -`. The same key, path and body
within 24 hours gets the first answer again, with `Idempotent-Replayed: true`, without running twice. The
same key with another body is refused (`idempotency_mismatch`). A key remembers up to 200 changes, and a body
over 16 KB is run but not remembered. A `504 outcome_unknown` means the change was sent and no answer came:
read the state before sending it again.

## Limits

| What | Limit |
|---|---|
| Calls from one address | 240 a minute (IPv6 is counted per /64) |
| Calls with one key | 600 a minute |
| Changes with one key | 60 a minute |
| Changes that cannot be undone, one key | 30 an hour, 6 of them starting, stopping, restarting or updating |
| A scheduled restart | at least 5 minutes ahead, one per key every 10 minutes |
| Single bans and ban lifts | 20 an hour before each becomes destructive |
| A page | `limit` 1 to 200, 50 when left out |
| A body | 1 MB for a key with no write scope, 5 MB otherwise |

A limit answers `429` with a `Retry-After` header in seconds.

## Paging

A list answers one page in `data.rows` and the cursor for the next in `page.next` (`null` on the last page). Ask for
the next page with the same query and `after=<page.next>` (or `before=`, where the path pages backwards: its
parameters in `openapi.json` say which). A cursor is opaque: pass it back as it came.

## Errors

| Status | `error` | What it means |
|---|---|---|
| 400 | `arg_unknown` | This action takes no argument by that name. |
| 400 | `bad_arg` | An argument has the wrong shape. |
| 400 | `bad_body` | Send the body as a JSON object. |
| 400 | `bad_cursor` | The page cursor is not one this path gave out. |
| 400 | `confirm_in_body` | Send the confirmation token in the X-Confirm-Token header, never in the body. |
| 400 | `confirm_in_url` | Send the confirmation token in the X-Confirm-Token header, never in the address. |
| 400 | `idempotency_key_invalid` | The Idempotency-Key header has the wrong shape: 1 to 128 letters, digits, or . _ : -. |
| 400 | `idempotency_key_missing` | Send an Idempotency-Key header with every change: 1 to 128 letters, digits, or . _ : -. |
| 400 | `ip_search_needs_scope` | Searching by an address needs the players:ip scope. |
| 400 | `key_in_url` | Send the key in the X-API-Key header, never in the address. |
| 401 | `key_invalid` | This key is not known to this server. |
| 401 | `key_missing` | Send your key in the X-API-Key header. |
| 401 | `key_revoked` | This key was revoked by the owner. |
| 402 | `premium_required` | This part needs the server's SCUMSA licence, as in the panel. |
| 403 | `api_off` | The management API is off. The owner turns it on by creating a key in the panel (Settings, API keys). |
| 403 | `destructive_scope_missing` | This change cannot be undone: the key needs the destructive scope, which the owner switches on for it in the panel (Settings, API keys). |
| 403 | `https_required` | A key changes things only over HTTPS, or from this machine. Behind an HTTPS proxy, web.trustProxy must name the proxy's address (for example "loopback"), not a hop count. The owner can allow plain HTTP on the API keys screen. |
| 403 | `https_required_destructive` | A change that cannot be undone needs HTTPS, this machine, or the local network with plain HTTP switched on. |
| 403 | `ip_not_allowed` | This key may not be used from this address. |
| 403 | `never_by_key` | A key never makes this change: it stays with a signed-in admin. |
| 403 | `save_write_scope_missing` | This change writes the game save: the key needs the save:write scope beside destructive. |
| 403 | `scope_missing` | This key does not hold the scope this path needs. |
| 403 | `write_scope_missing` | This key only reads: it holds no write scope. |
| 404 | `action_unknown` | No action by that id a key can run. GET /api/manage/v1/bridge/actions lists them. |
| 404 | `no_route` | Nothing on this server answers that path. |
| 404 | `not_found` | No such path in this API version. GET /api/manage/v1/ lists them. |
| 405 | `method_not_allowed` | This path does not take that method. GET /api/manage/v1/openapi.json lists what each path takes. |
| 409 | `confirm_expired` | This confirmation token has expired (two minutes). Send the call without X-Confirm-Token for a new one. |
| 409 | `confirm_invalid` | This confirmation token is not one this key was given. Send the call without X-Confirm-Token for a new one. |
| 409 | `confirm_used` | This confirmation token was already used. Send the call without X-Confirm-Token for a new one. |
| 409 | `idempotency_in_progress` | A change with this Idempotency-Key is still running. Ask again in a moment. |
| 409 | `refused` | The game refused the read. |
| 413 | `body_too_large` | The body is larger than this key may send. |
| 422 | `confirm_mismatch` | This confirmation token was given for another call: the path, its arguments or the body differ. It is still good for the call it was given for. |
| 422 | `idempotency_mismatch` | This Idempotency-Key was already used with another body. Use a new one for a new change. |
| 423 | `licence_locked` | The manager's licence is locked; every API answers this until the owner settles it. |
| 429 | `destructive_hourly_limit` | This key made 30 changes that cannot be undone in the last hour. Ask again after Retry-After seconds. |
| 429 | `idempotency_busy` | This key already has as many changes running as it may keep. Ask again once one has finished. |
| 429 | `lifecycle_hourly_limit` | This key started, stopped, restarted or updated the server or the manager 6 times in the last hour. Ask again after Retry-After seconds. |
| 429 | `rate_limited` | Too many calls in the last minute. Ask again after Retry-After seconds. |
| 429 | `schedule_too_soon` | This key scheduled a restart less than 10 minutes ago. Ask again later. |
| 500 | `api_error` | The server could not answer this request. |
| 502 | `upstream_error` | The server could not answer this request. |
| 502 | `upstream_not_json` | That path did not answer with data. |
| 503 | `game_not_readable` | The running game cannot be asked right now: the server or the bridge is not running. |
| 503 | `save_not_readable` | The game save cannot be read right now (no save yet, or the server is being installed). |
| 504 | `outcome_unknown` | The change was sent but no answer came back in time, so it may or may not have happened. Read the state before sending it again. |
| 504 | `upstream_timeout` | The server took too long to answer. |

A `reason` is a sentence for a person and may be worded better in a later release; a program reads `error`.

## Versions

This is version 1. Within it the API only grows: a path, a field, a scope or an error code once published is not
removed or renamed, and a new one may appear in any release. A program ignores a field it does not know.
A change that would break that is a new version under a new base path, beside this one.

## Plugin paths

A plugin can add read paths of its own under `/plugin-api/<plugin id>/...`. They appear in your server's `GET /` and
`GET /openapi.json` while the plugin is on, and each needs exactly the scope `plugin:<id>:<permission>` its row
names. They are GET only, a plugin has at most 20 of them, a parameter takes 1 to 128 of `A-Z a-z 0-9 . _ -`, and no query
string is passed on. A plugin waits 15 seconds for its answer unless its row sets up to 120. A file row supports
`Range` (`206`) and one key downloads at most 2 files at a time (`429 too_many_downloads`). How a plugin declares
them: https://scumsa.com/docs/dev/plugin-sdk.

## Every path

Grouped by the permission that reads or changes it. `openapi.json` has the parameters of each.

### The API itself

| Call | Scope | Risk | What it does |
|---|---|---|---|
| `GET /` | any key | read | The API index: its version and every path |
| `GET /openapi.json` | any key | read | The OpenAPI document |

### Dashboard (`dashboard`)

| Call | Scope | Risk | What it does |
|---|---|---|---|
| `GET /status` | `dashboard:read` | read | Server state: running, players, uptime |
| `GET /host` | `dashboard:read` | read | The host machine: CPU, memory, disk |
| `GET /update/status` | `dashboard:read` | read | Game update state |
| `GET /game-stats` | `dashboard:read` | read | Totals the dashboard shows |
| `GET /server-history` | `dashboard:read` | read | Player count and performance history |
| `GET /dashboard/readiness` | `dashboard:read` | read | The dashboard readiness list |
| `GET /dashboard/plugins` | `dashboard:read` | read | The dashboard plugin cards |
| `GET /events` | `dashboard:read` | read | The event timeline |
| `GET /events/{id}` | `dashboard:read` | read | One timeline event |
| `GET /logs/tail` | `dashboard:read` | read | The last lines of the manager log |
| `GET /item-info` | `dashboard:read` | read | Item names and icons by code |
| `GET /item-record` | `dashboard:read` | read | One item record |

### Players (`players`)

| Call | Scope | Risk | What it does |
|---|---|---|---|
| `GET /leaderboards` | `players:read` (needs the game save) | read | Every leaderboard |
| `GET /leaderboards/{category}` | `players:read` (needs the game save) | read | One leaderboard |
| `GET /leaderboard-categories` | `players:read` | read | Leaderboard categories |
| `GET /players` | `players:read` (needs the game save) | read | Players online now |
| `GET /players/roster` | `players:read` (needs the game save) | read | Every player, paged by profile id |
| `GET /players/search` | `players:read` or `frontend:read` (needs the game save) | read | Find players by name or Steam ID |
| `GET /players/by-steam/{steamId}/prisoner` | `players:read` (needs the game save) | read | A player's prisoner sheet |
| `GET /players/by-steam/{steamId}` | `players:read` (needs the game save) | read | A player card by Steam ID |
| `GET /players/{name}` | `players:read` (needs the game save) | read | A player card by name |
| `GET /intel/watchlist` | `players:read` | read | The player watchlist |
| `GET /intel/summary` | `players:read` | read | The player intel summary |
| `GET /squads` | `players:read` (needs the game save) | read | Every squad, paged by squad id |
| `GET /squads/search` | `players:read` or `frontend:read` (needs the game save) | read | Find squads by name |
| `GET /squads/{id}` | `players:read` (needs the game save) | read | One squad |
| `POST /players/{steamId}/unlink-discord` | `players:write` | reversible | Unlink one player's Discord account |
| `POST /players/{steamId}/lang` | `players:write` | reversible | Set a player's language |
| `POST /players/{steamId}/intel-refresh` | `players:write` | reversible | Refresh a player's intel |
| `POST /players/{steamId}/intel-note` | `players:write` | reversible | Write a player's intel note |
| `POST /players/{steamId}/intel-watch` | `players:write` | reversible | Watch or unwatch a player |
| `POST /players/{steamId}/intel-review` | `players:write` | reversible | Mark a player reviewed |
| `DELETE /players/{steamId}/avatar` | `players:write` + `destructive` | destructive | Delete a player's picture. Deletes the picture. |

### Chat (`chat`)

| Call | Scope | Risk | What it does |
|---|---|---|---|
| `GET /chat-history` | `chat:read` | read | Stored chat, newest first, paged |
| `POST /chat-history/delete` | `chat:write` + `destructive` | destructive | Delete stored chat. Deletes the lines for good. |
| `DELETE /chat-history/{id}` | `chat:write` + `destructive` | destructive | Delete one stored chat line. Deletes the line for good. |

### Log Viewer (`game-logs`)

| Call | Scope | Risk | What it does |
|---|---|---|---|
| `GET /game-logs/types` | `game-logs:read` | read | Game log types |
| `GET /game-logs/files` | `game-logs:read` | read | Game log files of a type |
| `GET /game-logs/player` | `game-logs:read` | read | Game log lines about a player |
| `GET /game-logs/squad` | `game-logs:read` | read | Game log lines about a squad |
| `GET /game-logs/entity` | `game-logs:read` | read | Game log lines about an object |
| `GET /game-logs/squads` | `game-logs:read` | read | Squads seen in the game logs |
| `GET /game-logs` | `game-logs:read` | read | Game log lines |

### Live Map (`map`)

| Call | Scope | Risk | What it does |
|---|---|---|---|
| `GET /map/live` | `map:read` | read | The live map layers |
| `GET /map/player/{steamId}/carried/search` | `map:read` | read | Search what a player carries |
| `GET /map/player/{steamId}/carried` | `map:read` | read | What a player carries |
| `GET /map/container/{id}/search` | `map:read` | read | Search a container |
| `GET /map/container/{id}` | `map:read` | read | A container's contents |
| `GET /map/vehicle/{id}/parts` | `map:read` | read | A vehicle's parts |

### Plugins (`plugins`)

| Call | Scope | Risk | What it does |
|---|---|---|---|
| `GET /plugins` | `plugins:read` | read | Installed plugins |
| `GET /plugins/bridge-needs` | `plugins:read` | read | What plugins need from the bridge |
| `GET /plugins/catalog` | `plugins:read` | read | The plugin catalogue |
| `GET /plugins/catalog/{id}/readme` | `plugins:read` | read | A catalogue plugin's readme |
| `GET /plugins/mods` | `plugins:read` | read | Installed mods |
| `GET /plugins/mods/library` | `plugins:read` | read | The mod library |
| `GET /plugins/mods/library/{id}` | `plugins:read` | read | One library mod |
| `GET /plugins/mods/updates` | `plugins:read` | read | Mod updates |
| `GET /plugins/mods/plan/{id}` | `plugins:read` | read | What installing a mod would do |
| `GET /plugins/mods/client` | `plugins:read` | read | Mods players need |
| `GET /plugins/{id}/bridge-needs` | `plugins:read` | read | What one plugin needs from the bridge |
| `GET /plugins/{id}/settings` | `plugins:read` | read | A plugin's settings form, credentials as set or not |
| `GET /plugins/{id}/readme` | `plugins:read` | read | A plugin's readme |
| `POST /plugins/{id}/settings` | `plugins:write` | reversible | Save a plugin's settings (credentials stay with the panel) |
| `POST /plugins/{id}/bridge-needs/apply` | `plugins:write` | reversible | Apply the bridge settings a plugin needs |
| `POST /plugins/mods/install` | `plugins:write` + `destructive` | destructive | Install a mod. Installs a mod into the game server. |
| `POST /plugins/mods/enable` | `plugins:write` + `destructive` | destructive | Switch a mod on or off. Changes the mods the game server loads. |
| `POST /plugins/mods/order` | `plugins:write` + `destructive` | destructive | Change the mod load order. Changes the order the game server loads mods in. |
| `POST /plugins/mods/remove` | `plugins:write` + `destructive` | destructive | Remove a mod. Removes the mod's files. |
| `POST /plugins/mods/apply` | `plugins:write` + `destructive` | destructive | Write the mod set into the game server. Rewrites the mods the game server loads. |
| `POST /plugins/mods/client` | `plugins:write` + `destructive` | destructive | Change the mods players must download. Changes what every player's client must hold. |
| `POST /plugins/{id}/toggle` | `plugins:write` + `destructive` | destructive | Switch a plugin on or off. Stops or starts a plugin, with what it was doing. |
| `POST /plugins/{id}/save-write` | `plugins:write` + `destructive` + `save:write` | destructive | Allow or forbid a plugin's save writes. Lets a plugin write the game save. |
| `POST /plugins/{id}/consent` | `plugins:write` + `destructive` | destructive | Allow or forbid a plugin to update the server or restore a backup. Lets a plugin update the game server or put a backup back over the save. |
| `POST /plugins/{id}/uninstall` | `plugins:write` + `destructive` | destructive | Uninstall a plugin. Removes the plugin and its files. |
| `POST /plugins/install-remote` | `plugins:write` + `destructive` | destructive | Install a plugin from the catalogue. Installs code that runs inside the manager. |
| `POST /plugins/restart` | `plugins:write` + `destructive` | destructive | Restart every plugin. Stops every plugin, with what each was doing. |

### Account (`premium`)

| Call | Scope | Risk | What it does |
|---|---|---|---|
| `GET /config` | `frontend:read` or `manager:read` or `discord:read` or `premium:read` or `server:read` | read | Manager settings, an allow-listed set |

### Admins (`admins`)

| Call | Scope | Risk | What it does |
|---|---|---|---|
| `GET /audit` | `admins:read` | read | The audit trail |
| `GET /audit/actors` | `admins:read` | read | Who appears in the audit trail |

### Manager (`manager`)

| Call | Scope | Risk | What it does |
|---|---|---|---|
| `GET /manager/update` | `manager:read` | read | Manager update state |
| `POST /manager/update/dismiss` | `manager:write` | reversible | Dismiss a manager update notice |
| `POST /manager/restart` | `manager:write` + `destructive` | destructive | Restart the manager. Every connection, this one included, drops while it starts again. |
| `POST /manager/update` | `manager:write` + `destructive` | destructive | Update the manager. Replaces the manager and restarts it. |

### Discord (`discord`)

| Call | Scope | Risk | What it does |
|---|---|---|---|
| `GET /discord/guild` | `discord:read` | read | The Discord server: channels and roles |
| `GET /discord/plugin-feeds` | `discord:read` | read | Discord feeds plugins add |
| `GET /account-linking/profiles` | `discord:read` | read | Discord to Steam links, paged |
| `POST /account-linking/unlink` | `discord:write` | reversible | Unlink one Discord account |
| `POST /discord/sync-linked-roles` | `discord:write` | reversible | Sync the linked-player Discord roles |
| `POST /discord-oauth/restart-bot` | `discord:write` + `destructive` | destructive | Restart the Discord bot. Cuts the bot off Discord while it starts again. |

### Server (`server`)

| Call | Scope | Risk | What it does |
|---|---|---|---|
| `GET /scheduling` | `server:read` | read | Restart and backup schedule |
| `GET /announcements` | `server:read` | read | Scheduled announcements |
| `POST /announcements/{id}/send` | `server:write` | reversible | Send a scheduled announcement now |

### Frontend (`frontend`)

| Call | Scope | Risk | What it does |
|---|---|---|---|
| `GET /economy/traders` | `frontend:read` | read | Traders as the Field Console shows them |
| `GET /fc-config/zones` | `frontend:read` | read | Custom zones for the Field Console map |
| `GET /fc-access` | `frontend:read` | read | Field Console access mode and groups |
| `GET /fc-access/people` | `frontend:read` | read | People for the Field Console access lists |
| `GET /config/frontend-lock` | `frontend:read` | read | Whether the Field Console settings are locked |
| `POST /economy/traders` | `frontend:write` | reversible | Save the traders the Field Console shows |
| `POST /fc-access` | `frontend:write` | reversible | Field Console access mode and groups (a mode change or a removal is destructive) |
| `POST /fc-access/requests/{key}/{verdict}` | `frontend:write` | reversible | Accept, reject or forget an access request |

### Game Settings (`game-settings`)

| Call | Scope | Risk | What it does |
|---|---|---|---|
| `GET /economy/catalogue` | `game-settings:read` | read | The economy editor catalogue |
| `GET /game-config/ini/{key}` | `game-settings:read` | read | Server settings, passwords left out |
| `GET /game-config/list/{key}` | `game-settings:read` | read | A game user list |
| `GET /game-config/json/{key}` | `game-settings:read` | read | A game JSON file |
| `POST /game-config/ini/{key}/preview` | `game-settings:write` | safe | Preview a server settings change (not the passwords) |
| `POST /game-config/ini/{key}` | `game-settings:write` | reversible | Change server settings (kept for undo; not the passwords) |
| `POST /game-config/ini/{key}/undo` | `game-settings:write` | reversible | Undo the last server settings change |
| `POST /game-config/economy/check` | `game-settings:read` | safe | Check an economy file before saving it |
| `POST /game-config/list/{key}` | `game-settings:write` + `destructive` | destructive | Replace a game user list. Replaces the list whole: the admins, bans, whitelist and exclusive lists are the server's own access control. |
| `POST /game-config/json/{key}` | `game-settings:write` + `destructive` | destructive | Replace a game JSON file. Replaces the file whole (the economy override, raid times, notifications), with no undo. |
| `POST /game-config/ini/server-settings/remove-unknown` | `game-settings:write` + `destructive` | destructive | Remove the setting lines the game does not know. Removes those lines from the file. |
| `POST /game-config/sync-restart-notifications` | `game-settings:write` + `destructive` | destructive | Bring the restart notices in line with the schedule. Removes the restart notices that no longer match. |

### Translations (`translations`)

| Call | Scope | Risk | What it does |
|---|---|---|---|
| `GET /translations` | `translations:read` | read | Languages and their coverage |
| `GET /translations/flags` | `translations:read` | read | Language flags |
| `GET /translations/plugins/{lang}` | `translations:read` | read | Plugin strings in a language |
| `GET /translations/{area}/{lang}` | `translations:read` | read | One area's strings in a language |
| `POST /translations/flags` | `translations:write` | reversible | Add a language flag |
| `POST /translations/languages` | `translations:write` | reversible | Add a language |
| `PUT /translations/languages/{code}` | `translations:write` | reversible | Change a language |
| `PUT /translations/plugins/{lang}` | `translations:write` | reversible | Save plugin strings in a language |
| `PUT /translations/{area}/{lang}` | `translations:write` | reversible | Save one area's strings |
| `POST /translations/{area}/{lang}/import` | `translations:write` | reversible | Import one area's strings |
| `DELETE /translations/flags/{name}` | `translations:write` + `destructive` | destructive | Delete a language flag. Deletes the flag's file. |
| `DELETE /translations/languages/{code}` | `translations:write` + `destructive` | destructive | Delete a language. Deletes the language and its strings. |
| `DELETE /translations/plugins/{lang}` | `translations:write` + `destructive` | destructive | Delete plugin strings in a language. Deletes the strings. |
| `DELETE /translations/{area}/{lang}` | `translations:write` + `destructive` | destructive | Delete one area's strings. Deletes the strings. |

### Ban / unban players (`players-ban`)

| Call | Scope | Risk | What it does |
|---|---|---|---|
| `GET /bans` | `players-ban:read` | read | The ban list; paged by Steam ID when `limit` or `after` is given |
| `POST /bans` | `players-ban:write` | reversible | Ban one player (past 20 single bans and lifts an hour, destructive) |
| `DELETE /bans/{steamId}` | `players-ban:write` | reversible | Lift one ban (past 20 single bans and lifts an hour, destructive) |
| `PUT /bans/{steamId}/public-reason` | `players-ban:write` | reversible | Set a ban's public reason |
| `POST /bans/many` | `players-ban:write` + `destructive` | destructive | Ban several players at once. A bulk change to the server's access control. |
| `POST /bans/remove` | `players-ban:write` + `destructive` | destructive | Lift several bans at once. A bulk change to the server's access control. |
| `POST /bans/squad/{id}` | `players-ban:write` + `destructive` | destructive | Ban a whole squad. A bulk change to the server's access control. |

### In-game control (SSA Bridge) (`bridge`)

| Call | Scope | Risk | What it does |
|---|---|---|---|
| `GET /things/capture` | `bridge:read` (needs the game save) | read | A chest, vehicle or loadout from the save, as a Thing spec |
| `GET /things/templates` | `bridge:read` | read | Saved Thing templates |
| `GET /things/templates/{id}` | `bridge:read` | read | One Thing template with its spec |
| `GET /bridge/status` | `bridge:read` | read | Bridge state |
| `GET /bridge/commands` | `bridge:read` | read | The admin command catalogue |
| `GET /bridge/chat-templates` | `bridge:read` | read | Saved chat templates |
| `GET /bridge/perf` | `bridge:read` | read | Server frame time and performance |
| `GET /bridge/players` | `bridge:read` | read | Players as the bridge sees them |
| `GET /bridge/modules` | `bridge:read` | read | Bridge modules and their settings |
| `GET /bridge/modules/{id}/data/{what}` | `bridge:read` | read | One read a screen offers from one bridge module: a settings form's choices or a live map layer |
| `GET /bridge/modules/{id}/kept` | `bridge:read` | read | The changes one bridge module keeps across a restart |
| `GET /bridge/presets` | `bridge:read` | read | Module setting presets |
| `GET /bridge/manager-set` | `bridge:read` | read | Module settings the manager needs |
| `GET /bridge/area` | `bridge:read` | read | Area actions and their limits |
| `GET /bridge/zones` | `bridge:read` | read | Zone layers |
| `GET /bridge/map-memory` | `bridge:read` | read | Remembered map places |
| `GET /bridge/squads/{id}/each` | `bridge:read` | read | A squad's members for an action |
| `GET /bridge/actions` | `bridge:read` | read | The in-game read actions and their parameters |
| `GET /bridge/actions/{id}` | `bridge:read` | read | Run one in-game read action |
| `POST /bridge/chat` | `bridge:write` | reversible | Send in-game chat |
| `POST /bridge/chat-templates` | `bridge:write` | reversible | Save the chat templates |
| `POST /bridge/chat-templates/{id}/used` | `bridge:write` | reversible | Mark a chat template used |
| `POST /bridge/groundz` | `bridge:read` | safe | The ground height at a point |
| `POST /bridge/manager-set/apply` | `bridge:write` | reversible | Apply the module settings the manager needs |
| `POST /bridge/manager-set/revert` | `bridge:write` | reversible | Put back the module settings from before |
| `POST /bridge/modules/{id}/config` | `bridge:write` | reversible | Save a bridge module's settings (not the bridge's own or the report's) |
| `POST /bridge/area` | `bridge:write` | safe | Area reads and the survey; a fan-out of a reversible action |
| `POST /bridge/zones` | `bridge:write` | reversible | Change zones live (the save write is not here) |
| `POST /bridge/squads/{id}/each` | `bridge:write` | reversible | Run one reversible action for every squad member |
| `POST /bridge/squads/{id}/rank` | `bridge:write` | reversible | Promote or demote a squad member |
| `POST /bridge/heal` | `bridge:write` | reversible | Heal a player |
| `POST /bridge/actions/{id}` | `bridge:write` | reversible | Run one in-game action (a destructive one, by its own risk or its arguments, in two calls) |
| `POST /things/diff` | `bridge:read` | safe | Compare two Thing captures, property by property |
| `POST /things/templates` | `bridge:write` | reversible | Save a Thing capture as a template (never into the save) |
| `POST /bridge/cmd` | `bridge:write` + `destructive` | destructive | Run one admin command. Any admin command, including the ones that kill or destroy. |
| `POST /bridge/batch` | `bridge:write` + `destructive` | destructive | Run admin commands in a batch. Any admin commands, including the ones that kill or destroy. |
| `POST /bridge/modules/{id}/command` | `bridge:write` + `destructive` | destructive | Run one module command. Any module command. |
| `POST /bridge/modules/{id}/kept/migrate` | `bridge:write` + `destructive` | destructive | Send kept module changes again. Sends kept module changes again and forgets the old ones. |
| `POST /bridge/map-memory/forget` | `bridge:write` + `destructive` | destructive | Forget remembered map places. Forgets them for good. |
| `POST /bridge/zones/saved-write` | `bridge:write` + `destructive` + `save:write` | destructive | Write zones into the game save. Writes the game save. |
| `DELETE /things/templates/{id}` | `bridge:write` + `destructive` | destructive | Delete a Thing template. Deletes the template for good. |

### Start server (`server-start`)

| Call | Scope | Risk | What it does |
|---|---|---|---|
| `POST /control/start` | `server-start:write` + `destructive` | destructive | Start the game server. Starts the game server now. |

### Stop server (`server-stop`)

| Call | Scope | Risk | What it does |
|---|---|---|---|
| `POST /control/schedule/cancel` | `server-restart:write` or `server-stop:write` or `server-update:write` | reversible | Cancel a scheduled restart, stop or update |
| `POST /control/stop` | `server-stop:write` + `destructive` | destructive | Stop the game server. Stops the game server now, with every player on it. |
| `POST /backups/restore` | `server-backup:write` and `server-stop:write` + `destructive` + `save:write` | destructive | Put a whole backup back over the save. Replaces the save (it needs server-stop too; the save before is kept aside). |

### Restart server (`server-restart`)

| Call | Scope | Risk | What it does |
|---|---|---|---|
| `POST /control/schedule` | `server-restart:write` | reversible | Schedule a restart, 5 minutes or more ahead, one per key every 10 minutes |
| `POST /control/restart-skip` | `server-restart:write` | reversible | Skip the next scheduled restart |
| `POST /control/restart` | `server-restart:write` + `destructive` | destructive | Restart the game server now. Restarts the game server now, with every player on it. |

### Update / validate server (`server-update`)

| Call | Scope | Risk | What it does |
|---|---|---|---|
| `POST /control/runtime/install` | `server-update:write` + `destructive` | destructive | Install the Windows runtime the game needs. Installs system software on the machine. |
| `POST /control/update` | `server-update:write` + `destructive` | destructive | Update the game server. Stops the server and updates the game files. |
| `POST /control/validate` | `server-update:write` + `destructive` | destructive | Validate and repair the game files. Stops the server and rewrites the game files that differ. |

### Backups (`server-backup`)

| Call | Scope | Risk | What it does |
|---|---|---|---|
| `GET /backups` | `server-backup:read` | read | Backups on disk |
| `GET /backups/stats` | `server-backup:read` | read | Backup totals |
| `GET /backups/things/capture` | `server-backup:read` | read | A chest, vehicle or loadout as it was in a backup (needs bridge too) |
| `POST /control/backup` | `server-backup:write` | reversible | Make a backup now; the answer waits for the archive (minutes on a large save) |

## What a key never does

These stay with a signed-in admin whatever the key's scopes, and answer `403 never_by_key`. `openapi.json` lists
every one under `x-never-by-key`.

| Calls | Why |
|---|---|
| `POST /auth/login`, `POST /auth/logout`, `POST /auth/discord/link`, `POST /auth/discord/logout` | Sign-in: a key never signs in. |
| `POST /setup/token-check`, `POST /setup/account-check`, `POST /setup/save`, `POST /setup/install` | The first-run setup wizard. |
| `POST /fc-api-keys`, `PATCH /fc-api-keys/{id}`, `POST /fc-api-keys/{id}/revoke`, `DELETE /fc-api-keys/{id}`, `POST /manage-api-keys`, `PATCH /manage-api-keys/{id}`, `POST /manage-api-keys/{id}/revoke`, `DELETE /manage-api-keys/{id}`, `PUT /manage-api-keys/settings` | API keys are made from a signed-in session only. |
| `POST /plugins/mods/link`, `POST /plugins/mods/link/forget` | Links the manager to a mod library account. |
| `POST /plugins/install` | A plugin from a file is unsigned code; a key installs from the catalogue only. |
| `POST /plugins/{id}/config` | A plugin's raw config can hold credentials. |
| `POST /plugins/{id}/settings/credential` | A plugin credential. |
| `POST /bridge/ui` | The in-game kill switch stays with a signed-in admin. |
| `PUT /account`, `POST /account/password`, `DELETE /account/discord`, `DELETE /account/sessions/{key}`, `POST /account/sessions/end-others` | The signed-in admin's own account; a key has none. |
| `POST /admins`, `PUT /admins/{id}`, `POST /admins/{id}/password`, `POST /admins/{id}/sessions/end`, `DELETE /admins/{id}`, `POST /admins/default` | Admin accounts. |
| `POST /config` | The whole manager config, with access rules, keys and credentials. |
| `POST /config/upload-image`, `POST /fc-config/upload-font`, `POST /fc-config/upload-media`, `POST /fc-config/uploads/replace`, `POST /fc-config/uploads/replace-media` | A file upload. |
| `POST /fc-config` | The Field Console settings live on the licence host. |
| `PUT /fc-config/layout/draft`, `DELETE /fc-config/layout/draft`, `POST /fc-config/layout/validate`, `POST /fc-config/layout/publish`, `POST /fc-config/layout/history/{id}/restore`, `POST /fc-config/layout/reset`, `PUT /fc-config/site/draft`, `DELETE /fc-config/site/draft`, `POST /fc-config/site/validate`, `POST /fc-config/site/publish`, `POST /fc-config/site/history/{id}/restore`, `POST /fc-config/site/reset`, `POST /fc-config/site/presence`, `POST /fc-config/site/import`, `POST /fc-config/posts`, `PUT /fc-config/posts/{id}`, `DELETE /fc-config/posts/{id}`, `POST /fc-config/calendar`, `PUT /fc-config/calendar/{id}`, `DELETE /fc-config/calendar/{id}`, `DELETE /fc-config/uploads/{name}` | The Field Console builder is used from a signed-in session. |
| `DELETE /fc-config/forms/{form}`, `DELETE /fc-config/forms/{form}/{id}`, `DELETE /fc-config/form-senders/{who}` | The form inbox holds what players sent; a signed-in admin reads and clears it. |
| `POST /premium-config`, `POST /premium` | The licence and its credentials. |
| `POST /discord/token-check` | A Discord bot token. |
| `POST /discord-oauth` | The Discord sign-in app's credentials. |
| `POST /manager/update/auto`, `POST /manager/update/feed`, `POST /manager/update/channel` | Where and when the manager updates itself. |
| `POST /manager/shutdown` | Shutting the manager down stays with a signed-in admin: no key could start it again. |

The panel reads a key never reaches, each for its reason (sign-in, the key screens themselves, the licence, a
plugin's raw settings, unpaged file downloads), are listed in the guide.

## License

The files in this folder are MIT licensed ([plugins/examples/LICENSE](../../plugins/examples/LICENSE)).
