# Hello Plugin

A complete, copy-me **reference plugin** for SCUM Server Automation. Read the code top-to-bottom —
every block is one thing a plugin can do, with a comment saying what it demonstrates.

> Plugins are a **Premium** feature. Without an active subscription the manager loads no plugin — no
> backend and no UI. A running plugin also can't unlock, bypass or fake any Premium feature.

## What it shows

- **Config** you can edit on the card — `host.config.get / set / onChange`, with the defaults kept in the backend so a missing file never empties a screen
- **Events** — server lifecycle plus parsed game events (`kill`, player join/leave, …)
- **HTTP routes** — an admin-gated API, a public one for the Field Console, and a signed-in one that only a visitor signed in on the Field Console can reach
- **Game database** — read-only `host.db.scum` (tolerating a stopped server)
- **Persistence** — a key/value `host.store` and a full `host.sqlite()` database
- **In-game chat & a `/command`** — greet players and answer `/online`, `/kit`
- **Player languages** — `host.i18n`: every player reads in-game lines in the language they chose with `/lang`.
  The owner's greeting is a per-language text (`greeting` + `greetingI18n`, edited with `SSA.locText()`), and the
  plugin's own lines are keyed in `web/i18n` and read with `host.i18n.t()`, feature-detected for older managers
- **The SSA Bridge** — run in-game commands with `host.server.command()`
- **Discord** — your own embed + button, and adding a field to the manager's kill feed
- **Time windows** — `host.time`, on the server's wall clock, behind a `/happyhour` command
- **Scheduling & notifications** — timers and `host.notify()`
- **Admin UI** — a workspace tab with the panel's own table, cells, pickers, map picker, record card, modals and live updates, translated into 20 languages from `web/i18n`
- **Field Console UI** — a public tab for your players' stats site, with a signed-in route
- **Working with the server stopped** — every screen loads and says what is waiting, instead of going blank
- **Failure handling** — `SSA.apiClient()` / `FC.apiClient()` reject on an error and `apiError()` turns it into a sentence; chat sends are caught; a bridge command is only reported as done when the game confirmed it

## Install and try it

1. Zip the **contents** of this folder so `plugin.json` sits at the zip root.
2. Admin panel → **Plugins** → **Install…**, choose the zip, then flip the card's switch on.
3. Open `http://<your-server>:8080/api/plugin-public/hello-plugin/hello` — it returns your greeting.
4. Click **Open** on the card to see the plugin's own workspace, and type `/online` in game.

Manager plugins apply instantly — no server or manager restart needed.

## Publish your own

When your plugin is ready, share it in the [mod library](https://scumsa.com/mods/) as a **Manager plugin**:

1. Give it your own `id`, `name` and `author` in `plugin.json`. The library refuses the ids `ue4ss` and `ssa-bridge`, and an id that already belongs to another account.
2. Set `version` to `x.y.z`. Every new upload needs a higher version, because managers only update a plugin when the version changes.
3. Zip the contents of the folder: `plugin.json` at the top of the zip, everything that runs under `payload/`.
4. Sign in on scumsa.com and upload it. The checks and every refusal are on [Publishing to the library](https://scumsa.com/docs/dev/publishing).

## Anatomy

```
hello-plugin/
  plugin.json          manifest (below) — always at the root
  README.md            shown in the card's "Readme" viewer
  icon.png             209x209 icon on the card and in the library
  payload/             everything that gets deployed and loaded
    backend/index.js   Node entry — exports register(host) / unregister(host)
    web/plugin.js      admin-panel UI (window.SSA)
    web/plugin.css     admin-panel styles
    fc/plugin.js       public Field Console UI (window.FC)
    config.json        your editable config
    state/             created for you — your writable scratch dir (survives updates)
```

`plugin.json`, `README.md` and the icon live at the **root**; everything that runs lives under
**`payload/`**. Manifest paths are relative to `payload/` (except `image`/`readme`, at the root).

## Manifest fields (`plugin.json`)

- `id` — unique slug (letters, digits, `.` `_` `-`); also the folder name. Required.
- `name`, `description`, `author`, `website` — shown on the card.
- `type` — `manager` (this plugin), or `ue4ss` for an in-game mod. Required.
- `version` — bump it to ship a payload update; `updated` — an optional date string.
- `image` — card icon at the root. Use a PNG (209x209): the library shows PNG, JPEG or WebP, and nothing else.
- `apiVersion` — the plugin API you target (current: `1`).
- `minManagerVersion` / `maxManagerVersion` — optional manager version range. The minimum is the newest
  manager that ships every host and SDK name you call without a feature test; a name an older manager
  lacks is `undefined`, and calling it throws. Every declaration in `ssa-plugin-sdk.d.ts` carries an
  `@since` tag: use the highest one among the calls you make.
- `dependencies` — other plugins that must be active first (with optional versions, below).
- `capabilities` — what the plugin asks the bridge for. This one sends chat lines (`chat`), runs two
  admin commands (`cmd:Announce`, `cmd:SpawnItem`) and reads the live player list (`live:read`).
- `main` — backend entry under `payload/`; omit for a frontend-only plugin.
- `web` — admin UI: `{ "script": "web/plugin.js", "style": "web/plugin.css", "i18n": "web/i18n" }`. `i18n` is a folder with one flat `<lang>.json` per language and no `en.json`: English is the fallback written at each `SSA.t('pl.<id>.key', 'English')` call.
- `fc` — public Field Console UI: `{ "script": "fc/plugin.js", "style": "fc/plugin.css" }`. Add `"requireLogin": true` to keep the plugin's tabs behind the console's sign-in card; protect the data itself with `host.routes.player.*`, because the script and style still load for everyone.
- `config` — your editable config file under `payload/`.
- `settings` — a form the manager draws over that config file, with the panel's own controls. This one
  offers the greeting, the join greeting in chat and the report channel. The form needs manager 7.0.0,
  which is why `minManagerVersion` says so.
- `readme` — a specific readme file (defaults to a `README.*` at the root).
- Any other key is ignored, so a manifest written for a newer manager still loads on an older one.

## Dependencies and versioning

Yes — dependencies support versions, just like the manager gate does. A dependency is either a plain
id or an object with a `min` / `max` range (`major.minor.patch`):

```jsonc
{
  "dependencies": [
    "ssa-bridge",                          // any version, just needs to be active
    { "id": "embed-editor", "min": "1.2.0" },
    { "id": "some-lib", "min": "2.0.0", "max": "2.9.9" }
  ],
  "minManagerVersion": "6.0.0",            // gate against the MANAGER version too
  "apiVersion": 1                          // and against the plugin API version
}
```

If a dependency is missing or out of range (or the manager is too old), the card shows exactly why and
the plugin won't load until it's satisfied. Dependencies also set load order — a plugin loads after the
plugins it depends on.

## Using the SSA Bridge (in-game control)

The **SSA Bridge** is what lets a plugin act inside the game — run admin commands, spawn items,
message players. From a plugin you call it through `host`:

```js
// Always pre-check, and read what comes back. The command is the bare verb: no chat '#'.
const health = await host.server.bridge();          // { available, licensed, players, version }
if (!health.available) return;
const r = await host.server.command('Announce Hello');
if (!r.ok) host.logger.warn(r.error);
// ok is not "done": confirmed === false means the game was handed the line and nothing confirmed it.
// Never charge or consume anything on that.
if (r.ok && r.confirmed === false) host.logger.warn('not confirmed');

// A command that lands on a specific player (no Location arg) — run it through them:
await host.server.command('SpawnItem Weapon_M1911 1', { executor: steamId });

// In-game chat is bridge-powered too. It REJECTS when nothing was sent, so catch it:
host.chat.dm(steamId, 'Welcome!', { name: 'SERVER' }).catch(() => {});
host.chat.onCommand('online', (ctx) => ctx.reply(`Online: ${host.stats.onlineCount()}`));
```

## Combining UE4SS and manager plugins

A single plugin is **one** type — `manager` **or** `ue4ss`, not both. You combine them by shipping two
plugins with a dependency:

- The **SSA Bridge** (and other in-game features) are `ue4ss` mods that load with the game.
- A `manager` plugin reaches them by listing the mod in `dependencies` and calling `host.server.*` /
  `host.chat.*`, which route through the Bridge.

For guaranteed in-game control add `{ "dependencies": ["ssa-bridge"] }` so your plugin only enables
once the Bridge is on. This example keeps `dependencies` empty and degrades gracefully when the Bridge
is offline, so it installs anywhere.

## The Open button and background menus

- Plugin screens are **not** added to the top navigation. Each plugin with a visible tab gets an
  **Open** button on its card that reveals its own workspace (a back bar plus your tabs). Register
  several tabs and they become sub-tabs there.
- `SSA.actions.player(fn)` and `SSA.actions.entity(kind, fn)` add entries to the **action menus** that
  appear on players and map entities (vehicles, chests, bases, storage). Return `{ label, icon?,
  danger?, run }`, or `null` to add nothing.
- A tab or action is hidden unless it passes its gates (`premium`, `permission`, `when`). If a plugin
  has no visible tab, its Open button doesn't appear.

## Writing your plugin's README

Every plugin should ship a `README.md` — it's shown in the card's **Readme** viewer. Keep it in this
shape so it reads well:

- Start with a `#` title and one plain-language sentence on what the plugin does.
- Use `##` for sections and short `-` bullet lists; put commands and config in fenced ```code``` blocks.
- The viewer renders a focused subset of Markdown: **headings**, **bold** / *italic*, `inline code`,
  [links](https://scumsa.com), bullet and numbered lists, code fences, `>` quotes and `---` rules.
  **Tables and images are not rendered** — use lists instead, and put the icon in `plugin.json`.
- Say what it needs (the Bridge? a Discord channel id? Premium?) and how to configure it.

## Full documentation

The complete Plugin SDK — every `host` and `window.SSA` / `window.FC` method, all events, and more
worked examples — lives at **https://scumsa.com/docs**. Typings for editor autocomplete are in
`examples/ssa-plugin-sdk.d.ts`.
