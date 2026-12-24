# Field Console API

The Field Console API serves what a server's public Field Console shows an anonymous visitor (the status, who is
online, the leaderboards, squads, the kill feed, the economy, the item database) as JSON, for your own website,
Discord bot or app. It is read-only and version 1, served by the manager itself.

The narrative guide is https://scumsa.com/docs/dev/field-console-api. A complete website built on this API is
`../../examples/field-console-site/`.

## Get a key

In the panel, open **Settings, API keys** and create a Field Console API key. The key is shown once; it starts with
`fcapi_`. A server holds up to 20 keys, and the API is off until the first one exists.

A key for a web page in a visitor's browser lists the origins allowed to use it (up to 10, such as
`https://your-site.example`). A call from a browser whose `Origin` is not on the key's list is refused with
`origin_not_allowed`; a call from a server, which sends no `Origin`, is not checked. A key in a page is visible to
anyone who opens it, which is why this API only reads what the Field Console already shows.

## Files

| File | What |
|---|---|
| `openapi.json` | The OpenAPI 3.1 document. Your server serves its own at `GET /openapi.json`. |
| `openapi.d.ts` | TypeScript types for the envelope, the errors and the paths. |
| `examples/curl.sh` | curl and a POSIX shell. |
| `examples/example.js` | Node 18 or newer, no dependencies. |
| `examples/example.py` | Python 3.8 or newer, standard library only. |

Every example reads `FC_URL` and `FC_KEY` from the environment, reads the status, pages through the players online
and repeats a read with its ETag.

## Base URL and the key

```
https://your-manager.example/api/v1/
```

Send the key in the `X-API-Key` header on every call. A key in the address (a query parameter named `key`, `apikey`, `api_key`, `access_key`, `accesskey`, `token`, `x-api-key`, or the key itself anywhere in the URL) is refused with `key_in_url`.
`GET /` lists every path and `GET /openapi.json` describes them. `GET` (and a browser's `OPTIONS` preflight)
is answered on every path; the one write is the `POST` below, to a plugin's own route, as the same anonymous visitor.

Every answer is JSON: `{ "apiVersion": 1, "data": ..., "page": ... }` on success and
`{ "error": "<code>", "reason": "<sentence>" }` on a refusal. What the owner hides on the Field Console is hidden
here too: a path for a tab the owner switched off answers as the Field Console does.

## Paths

| Call | What it answers | Cached for | Query |
|---|---|---|---|
| `GET /status` | Whether the game server is online, its player count and capacity | 10 s |  |
| `GET /server` | Server name, branding, theme, owner texts, enabled tabs and languages | 60 s |  |
| `GET /app` | The manager's name and version and whether the game database answers | 60 s |  |
| `GET /access` | The Field Console's access mode as an anonymous visitor sees it | 30 s |  |
| `GET /texts` | The Field Console's own interface words in one language | 300 s | `lang` |
| `GET /overview` | The overview: status, world, weather, next restart, top squads and players, board leaders | 15 s |  |
| `GET /game-stats` | World totals: players, vehicles, bases, squads | 30 s |  |
| `GET /player-history` | The online-player history behind the overview's chart | 60 s |  |
| `GET /players` | Who is online now, when the owner shows the list | 15 s | `limit`, `offset` |
| `GET /players/new` | Players who joined in the last days, when a block of the site shows them | 60 s | `days`, `limit` |
| `GET /avatars` | Avatar picture links for player names (each a /api/public/avatar/ link) | 300 s | `names` |
| `GET /stat-catalog` | The stat groups, labels and formats every board and sheet uses | 300 s |  |
| `GET /leaderboards` | Every board the owner shows, with its top rows | 30 s | `limit`, `weekly`, `span`, `period` |
| `GET /leaderboards/periods` | The finished weeks and months a board can be read for, newest first | 300 s |  |
| `GET /leaderboards/{category}` | One board | 30 s | `weekly`, `span`, `period`, `limit`, `offset` |
| `GET /events` | Event rankings | 30 s | `weekly` |
| `GET /squads` | The squad board | 30 s | `weekly`, `limit`, `offset` |
| `GET /squads/{id}` | One squad and its members, as the Field Console shows it | 30 s |  |
| `GET /killfeed` | The public kill feed, newest first | 5 s | `all`, `ev`, `lang`, `limit`, `offset`, `since` |
| `GET /chat` | The public chat, when the owner shows it | 5 s | `limit`, `offset`, `since` |
| `GET /banlist` | The public ban list, when the owner shows it | 60 s | `lang`, `limit`, `offset` |
| `GET /banlookup` | Whether one Steam ID is banned, with the public reason and the end, when the owner shows the ban list (20 a minute) | 30 s | `steamId`, `lang` |
| `GET /economy` | Traders, funds, gold, market and recent trades | 10 s | `lang` |
| `GET /economy/traders` | The traders and their outposts | 60 s |  |
| `GET /economy/traders/{id}/offer` | What one trader sells and buys | 60 s | `lang` |
| `GET /bunkers` | Abandoned bunkers and their state | 30 s |  |
| `GET /zone-map` | The owner's published zone map: zones, groups, world calibration and tile path | 60 s |  |
| `GET /pages/{id}` | One of the owner's own pages | 60 s | `lang` |
| `GET /items` | Search the item database (pages of its own) | 60 s | `q`, `domain`, `category`, `subcategory`, `page`, `size`, `lang` |
| `GET /items/{id}` | One item record | 300 s | `domain`, `lang` |
| `GET /item-categories` | The item categories | 300 s |  |
| `GET /db-domains` | The item database's domains and their record counts | 300 s |  |
| `GET /site` | The site's pages, menus and colours as a visitor gets them (owner words in every language, each page's name in one) | 60 s | `lang` |
| `GET /site/pages/{id}` | One page of the site: its sections, rows, columns and blocks | 60 s |  |
| `GET /posts` | The published news posts, newest first, when a block of the site shows them | 60 s | `tag`, `limit`, `offset` |
| `GET /posts/{slug}` | One published post with its body | 60 s |  |
| `GET /calendar` | The owner's published events, when a block of the site shows them | 60 s | `days`, `tag`, `restarts` |
| `GET /discord` | The Discord server's name, member counts and invite, when a block of the site shows them | 300 s |  |
| `GET /vote` | The server's votes on scumsa this month, its rank and vote link, when a block of the site shows them | 300 s |  |
| `GET /layout` | The Field Console's pages and sections in order, as an anonymous visitor may see them | 60 s |  |
| `GET /plugins` | The plugins with a Field Console page this visitor may see | 60 s |  |
| `GET /plugins/{id}/{path}` | A plugin's own Field Console data route | 15 s |  |
| `POST /plugins/{id}/{path}` | Send to a plugin's own public Field Console route, as an anonymous visitor (a JSON body up to 256 KB) | never | |
| `POST /forms/{id}` | Send one of the site's forms an anonymous visitor may see ({ def, values, lang }), only with a key the owner let send form answers (403 key_forms_off otherwise); it reaches the panel's form inbox under this key's name (20 posts an hour per address, 100 kept an hour per key, 500 per key and 1,000 from all keys in one form) | never | |

## Paging

A path with `limit` and `offset` pages one list: `limit` 1 to 100 (50 when left out), `offset` from 0. The answer's
`page` is `{ "total", "offset", "limit", "next" }`, where `next` is the offset of the next page or `null` on the last.
A feed that grows (the kill feed, the chat) also takes `since`, a number or a date: only rows newer than it are
answered, and `page.cursor` is the value to send as `since` next time.

## Caching

Every answer carries `Cache-Control: max-age` (the table above) and an `ETag`. Send the ETag back in
`If-None-Match` and an unchanged answer is a `304` with no body. A browser reads `ETag` and `Retry-After` across
origins.

## Limits

| What | Limit |
|---|---|
| Calls from one address | 240 a minute (IPv6 is counted per /64) |
| Calls with one key | 600 a minute |
| One call | 15 seconds, then `504 upstream_timeout` |

A limit answers `429` with a `Retry-After` header in seconds.

## Errors

| Status | `error` | What it means |
|---|---|---|
| 400 | `bad_cursor` | `since` must be a number or a date. |
| 400 | `bad_json` | The body is not valid JSON. |
| 400 | `bad_types` | Name kill, chat or both in types, or leave types out for both. |
| 400 | `key_in_url` | Send the key in the X-API-Key header, never in the address. |
| 400 | `token_in_url` | Send the player token in the Authorization header, never in the address. |
| 401 | `key_invalid` | This key is not known to this server. |
| 401 | `key_missing` | Send your key in the X-API-Key header. |
| 401 | `key_revoked` | This key was revoked by the owner. |
| 401 | `token_expired` | This player token has expired. Mint a new one with your key. |
| 401 | `token_invalid` | This player token is not known to this server. |
| 401 | `token_missing` | Send the player token as Authorization: Bearer ssap_... |
| 403 | `api_off` | The Field Console API is off. The owner turns it on by creating a key in the panel. |
| 403 | `origin_not_allowed` | This website is not on the key's list of allowed origins. |
| 403 | `token_scope_missing` | This player token was not minted with the scope this row needs. |
| 404 | `no_route` | Nothing on this server answers that path. |
| 404 | `not_found` | No such path in this API version. GET /api/v1/ lists them. |
| 405 | `method_not_allowed` | The Field Console API answers GET; its writes are POSTs to a plugin's own route and to a site form (GET /api/v1/ lists them). |
| 413 | `body_too_large` | The body is over 256 KB. |
| 423 | `licence_locked` | The manager's licence is locked; every API answers this until the owner settles it. |
| 429 | `rate_limited` | Too many calls in the last minute. Ask again after Retry-After seconds. |
| 429 | `stream_limit` | Too many live streams are open now. Ask the rows, and try the stream again later. |
| 429 | `token_rate_limited` | Too many failed token attempts from this address; wait for the Retry-After seconds. |
| 500 | `api_error` | The server could not answer this request. |
| 502 | `upstream_not_json` | That route did not answer with data. |
| 504 | `upstream_timeout` | The server took too long to answer. |

A path that names a thing (a squad, an item, a page) answers what the Field Console answers when it is not there:

| Status | `error` | What it means |
|---|---|---|
| 404 | `not_found` | There is nothing by that id or name on this server. |
| 404 | `no_such_page` | The owner has no page by that id. |
| 400 | `bad_span` | `span` is all, week or month. |
| 400 | `bad_period` | `period` is a finished month YYYY-MM or ISO week YYYY-Www. |
| 404 | `period_unavailable` | That week or month is not on record here: GET /api/v1/leaderboards/periods lists the ones that are. |
| 500 | `leaderboards_unavailable` | The boards could not be read just now. |
| 400 | `bad_id` | `steamId` is a 17-digit Steam ID. |
| 404 | `disabled` | The owner does not show the ban list. |
| 503 | `unreadable` | The ban list could not be read just now; this is not a "no ban". |

A `reason` is a sentence for a person; a program reads `error`.

## Versions

This is version 1. Within it the API only grows: a path, a field or a parameter once published is not removed or
renamed, and a new one may appear in any release. A program ignores a field it does not know. A change that would
break that is a new version under a new base path, beside this one.

## Plugin paths

`GET /plugins` lists the plugins with a Field Console page this visitor may see, and `GET /plugins/{id}/...` reads
a plugin's own Field Console data route, as the plugin's page does. `POST /plugins/{id}/...` sends a JSON body (up
to 256 KB, `Content-Type: application/json`) to a plugin's public route as an anonymous visitor: a route that needs a
signed-in player answers `403`. A write is never cached. What each plugin answers is in its own README.

## License

The files in this folder are MIT licensed ([plugins/examples/LICENSE](../../plugins/examples/LICENSE)).
