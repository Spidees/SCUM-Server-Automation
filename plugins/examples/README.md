# Examples

One example for every kind of thing you can publish in the [scumsa.com library](https://scumsa.com/mods/).
Copy one, make it yours, and upload it under the kind in the second column.

| Example | Upload as | What it is |
|---|---|---|
| [`hello-plugin`](hello-plugin) | Manager plugin | A complete manager plugin: config, events, routes, the game database, in-game chat, Discord, an admin tab and a Field Console tab. |
| [`site-blocks-example`](site-blocks-example) | Manager plugin | Two blocks an owner places on the Field Console site with the builder, each with its own settings, and a ring on the zone map. |
| [`ue4ss-example`](ue4ss-example) | UE4SS mod | A small, safe Lua mod that reads a live game object on the game thread. Ships as a plain mod folder or wrapped as a manager plugin. |
| [`server-pak-example`](server-pak-example) | Server pak | How to cook, pack and publish a `.pak` the dedicated server loads. |
| [`client-pak-example`](client-pak-example) | Client pak | How to cook, pack and publish a `.pak` a player's game loads, and what players need the SCUMSA Launcher for. |
| [`zone-list-tool`](zone-list-tool) | Tool | A Python script that lists the custom zones in a server's save, read-only. |
| [`ssa-plugin-sdk.d.ts`](ssa-plugin-sdk.d.ts) | | TypeScript typings for the plugin `host`, `SSA` and `FC` APIs, for editor autocomplete. It is one file: copy it into your plugin folder. |
| [`mock-host.js`](mock-host.js) | | A stand-in for the plugin `host`, so a backend can be tested with plain Node. [`test-hello-plugin.js`](test-hello-plugin.js) is the example plugin's tests written on it. |
| [`mock-sdk.js`](mock-sdk.js) | | A stand-in for the panel's `SSA` and the Field Console's `FC`, so a web script can be tested with plain Node. [`test-hello-plugin-web.js`](test-hello-plugin-web.js) is the example plugin's screen tests written on it. |

The pak examples hold no pak: a real one comes from your own cooked content.

## Testing a plugin

Copy `test-hello-plugin.js` next to your plugin and change what the plugin should answer. It needs Node 20 or newer and no packages:

```
node plugins/examples/test-hello-plugin.js [path/to/your-plugin]
```

The mock knows only the names in `ssa-plugin-sdk.d.ts`. Reading any other name throws, because the manager does not have it either, and the game and the bridge answer only what your test tells them to. The options are listed at the top of `mock-host.js`. Passing on the mock does not prove the game does what you asked, so try the plugin on your own server too.

### Testing the screens

`test-hello-plugin-web.js` does the same for `payload/web/plugin.js` and `payload/fc/plugin.js`:

```
node plugins/examples/test-hello-plugin-web.js [path/to/your-plugin]
```

`mock-sdk.js` has every `SSA` and `FC` name the panel has, with the same number of arguments. It records what your script registers (tabs, cards, actions, commands, toasts), answers its requests from the `routes` your test gives it, and reads your plugin's own `i18n` files for `SSA.t`. A request nothing answers is a 404 and is listed in `unanswered`. The page is a small stand-in for a browser: elements, classes, selectors, events and `innerHTML` work, but nothing is laid out or styled, and timers run only when the test calls `runTimers()`. `renderBlock(type, settings, ctx)` draws one of your site blocks, and `drawMapLayer(id, 'zones')` runs your map layer's `draw` on a stand-in map. The top of `mock-sdk.js` says what it does and does not do, and `test-hello-plugin-web.js` shows the options in use. Look at the screens in a real panel before you publish.

## Uploading

Sign in on scumsa.com and choose **Submit** in the mod library, or **Submit a tool** for a tool. Every
upload is checked by machine, VirusTotal included, and a clean one is public at once. What each kind
must contain, and what every refusal means, is on
[Publishing to the library](https://scumsa.com/docs/dev/publishing).

Give your copy its own name and id before you upload it: an id belongs to the first account that uploads it.

## Licence

The examples are MIT-licensed (see [`LICENSE`](LICENSE)). Copy them freely as a starting point.
