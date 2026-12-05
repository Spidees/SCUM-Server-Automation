# Site Blocks Example

A small plugin that gives the Field Console site builder two blocks of its own and draws a ring on the console's maps.

## What it adds

- **Event countdown**, a block for any page of your site: a title, a start date and the days, hours, minutes and
  seconds left. Its settings (title, start, how many units, large numbers, boxed or plain) are in the block's
  settings in the builder.
- **Event spot**, a block that names the event and its radius, read from this plugin's own settings.
- **Event ring**, a layer on the zone map: a circle around the event spot, with its own switch in the map's layers
  panel.

## Setup

- Install the plugin and open its settings. Set the event name, the centre in world centimetres and the radius in
  metres.
- In the Field Console builder, open **Add block**. Both blocks are under **Plugins**.
- Open the zone map on your site: the ring is there, and **Plugin layers** in the legend turns it on and off.

The plugin needs no Bridge, no Discord and no Premium.

## How it is built

- `plugin.json` declares the blocks under `fc.blocks`, each with its settings. The builder draws the settings form
  from that list; a label is translated through `labelKey` from the plugin's `web/i18n` files.
- `payload/fc/plugin.js` draws the blocks with `FC.blocks.register()` and adds the map layer with
  `FC.map.layers.add()`. It tests for both first, so it does nothing on an older manager.
- `payload/backend/index.js` hands the event spot to visitors on a public route, `/event`.

## Test it without a server

`mock-sdk.js` in the examples folder runs the script in Node. Draw a block with its settings, or the map layer:

```js
const { createMockSDK } = require('../mock-sdk');
const m = createMockSDK({ lang: 'en', routes: { 'GET /event': { shown: true, name: 'Convoy', x: 0, y: 0, radius: 500 } } });
m.load('payload/fc/plugin.js');
m.boot();
const block = m.renderBlock('countdown', { title: { en: 'Convoy' }, at: '2030-01-01T18:00:00Z', parts: 2, big: true, look: 'boxed' });
console.log(block.textContent);
const ring = m.drawMapLayer('event-ring', 'zones');
m.settle().then(() => console.log(ring.innerHTML));
```
