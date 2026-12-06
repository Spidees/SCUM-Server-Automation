/* Site Blocks Example: the Field Console half. Talks only to window.FC.
 *
 * Two things a plugin can give the owner's site:
 *   1. Blocks for the site builder. plugin.json declares them under "fc.blocks" with their settings; the owner places
 *      them on any page, and this script draws them with FC.blocks.register().
 *   2. A layer on the console's maps with FC.map.layers.add(): a ring around the event spot, with its own switch in
 *      the map's layers panel.
 *
 * Both are newer than FC itself, so test for them: on an older manager this script does nothing and breaks nothing.
 * Register everything while the script loads, never later from a promise.
 */

const ID = 'site-blocks-example';
const k = (key) => `pl.${ID}.${key}`;
const api = (typeof FC.apiClient === 'function') ? FC.apiClient() : null;

FC.theme.injectCss(`
.sbe-box{padding:.85rem 1rem;background:var(--panel,#15171b);border:1px solid var(--line,#333);border-radius:var(--radius,4px)}
.sbe-box h3{margin:0 0 .5rem}
.sbe-box p{margin:.25rem 0 0}
.sbe-cd{display:flex;flex-wrap:wrap;gap:10px;margin:6px 0}
.sbe-cd-u{min-width:64px;text-align:center}
.sbe-cd.boxed .sbe-cd-u{padding:8px 10px;border:1px solid var(--line,#333);border-radius:8px;background:var(--panel-2,rgba(255,255,255,.04))}
.sbe-cd-n{display:block;font-size:1.4rem;font-weight:700;font-variant-numeric:tabular-nums;color:var(--accent,var(--amber,#c8a64b))}
.sbe-cd.big .sbe-cd-n{font-size:2.4rem}
.sbe-cd-l{display:block;font-size:.75rem;text-transform:uppercase;letter-spacing:.06em;color:var(--muted,#999)}
.sbe-box .sbe-note{color:var(--muted,#999)}
.sbe-ring{position:absolute;transform:translate(-50%,-50%);aspect-ratio:1;border-style:solid;border-color:#3fb6ff;border-radius:50%;background:rgba(63,182,255,.14)}
.sbe-ring-l{position:absolute;transform:translate(-50%,-50%);color:#fff;font-weight:700;white-space:nowrap;text-shadow:0 1px 3px #000}
`);

// ── The event spot, read once from the plugin's public route and shared by the block and the map ──────────────
let spot = null;
function loadSpot() {
  if (!spot) spot = api ? api('/event').catch(() => ({ shown: false })) : Promise.resolve({ shown: false });
  return spot;
}

// ── Block 1: a countdown to the date the owner picked ─────────────────────────────────────────────────────────
const UNITS = [
  ['days', 'Days', 86400], ['hours', 'Hours', 3600], ['minutes', 'Minutes', 60], ['seconds', 'Seconds', 1],
];

// The numbers to show, from days down: `parts` 2 shows days and hours. Null when the date has passed.
function unitsLeft(at, parts) {
  let left = Math.max(0, Math.floor((at - Date.now()) / 1000));
  if (left === 0) return null;
  return UNITS.slice(0, parts).map(([key, en, size]) => {
    const n = Math.floor(left / size);
    left -= n * size;
    return { key, en, n };
  });
}

function drawCountdown(el, set, ctx) {
  const at = Date.parse(set.at || '');
  const title = ctx.text(set.title);
  el.innerHTML = '';
  el.classList.add('sbe-box');
  if (title) el.appendChild(FC.el('h3', { text: title }));
  if (Number.isNaN(at)) {
    // The owner sees a hint in the builder; a visitor sees a quiet word rather than a broken block.
    el.appendChild(FC.el('p', { class: 'sbe-note', text: ctx.editing ? FC.t(k('pickDate'), 'Pick the date in the block settings.') : FC.t(k('soon'), 'Soon') }));
    return;
  }
  const units = unitsLeft(at, set.parts);
  if (!units) { el.appendChild(FC.el('p', { class: 'sbe-cd-n', text: FC.t(k('started'), 'It has started') })); return; }
  el.appendChild(FC.el('div', { class: `sbe-cd ${set.look}${set.big ? ' big' : ''}` }, units.map((u) => FC.el('div', { class: 'sbe-cd-u' }, [
    FC.el('span', { class: 'sbe-cd-n', text: String(u.n) }),
    FC.el('span', { class: 'sbe-cd-l', text: FC.t(k(u.key), u.en) }),
  ]))));
}

// Every second: change the numbers in place, and draw the block again only when its shape changes.
function tickCountdown(el, set, ctx) {
  if (ctx.still) return;
  const nums = el.querySelectorAll('.sbe-cd .sbe-cd-n');
  const units = unitsLeft(Date.parse(set.at || ''), set.parts);
  if (!units || nums.length !== units.length) { drawCountdown(el, set, ctx); return; }
  units.forEach((u, i) => { if (nums[i].textContent !== String(u.n)) nums[i].textContent = String(u.n); });
}

// ── Block 2: the event spot, from the plugin's own route ──────────────────────────────────────────────────────
function drawSpot(el, set, ctx) {
  el.innerHTML = '';
  el.classList.add('sbe-box');
  const body = FC.el('div', {}, [FC.el('p', { class: 'sbe-note', text: FC.t(k('loading'), 'Loading...') })]);
  el.appendChild(body);
  loadSpot().then((s) => {
    body.innerHTML = '';
    if (!s || !s.shown) { body.appendChild(FC.el('p', { class: 'sbe-note', text: FC.t(k('noSpot'), 'No event spot is set.') })); return; }
    body.appendChild(FC.el('h3', { text: ctx.text(set.heading) || s.name }));
    if (ctx.text(set.heading)) body.appendChild(FC.el('p', { text: s.name }));
    if (set.showRadius) body.appendChild(FC.el('p', { class: 'sbe-note', text: `${FC.t(k('radius'), 'Radius')}: ${s.radius} m` }));
    body.appendChild(FC.el('p', { class: 'sbe-note', text: FC.t(k('onMap'), 'The ring on the zone map shows where it is.') }));
  });
}

if (FC.blocks && typeof FC.blocks.register === 'function') {
  FC.blocks.register('countdown', { render: drawCountdown, tick: tickCountdown });
  FC.blocks.register('event-spot', { render: drawSpot });
}

// ── The map layer: a ring around the event spot ───────────────────────────────────────────────────────────────
function ringMarkup(s, map) {
  if (!s || !s.shown) return '';
  const at = map.pos(s.x, s.y);
  const width = map.size(s.radius * 200); // a diameter, metres to centimetres
  return `<i class="sbe-ring" style="left:${at.left}%;top:${at.top}%;width:${width}%;border-width:${map.px(2)}"></i>`
    + `<b class="sbe-ring-l" style="left:${at.left}%;top:${at.top}%;font-size:${map.px(13)}">${map.esc(s.name)}</b>`;
}

if (FC.map && FC.map.layers && typeof FC.map.layers.add === 'function') {
  FC.map.layers.add('event-ring', {
    legend: { label: FC.t(k('ring'), 'Event ring'), color: '#3fb6ff' },
    // draw() is synchronous and called again whenever the map redraws. The first call starts the request and
    // patches the same box when it answers; later calls use the answer at once.
    draw(el, map) {
      loadSpot().then((s) => map.patch(el, ringMarkup(s, map)));
    },
  });
}
