// SCUMSA plugin SDK mock: window.SSA and window.FC for testing a plugin's web scripts in plain Node. MIT licence.
// Generated from the panel's own SDK on every release; do not edit it, copy it into your plugin's tests.
//   const { createMockSDK } = require('./mock-sdk'); const m = createMockSDK({ routes: { 'GET /config': {} } });
//   m.load('payload/web/plugin.js'); m.boot(); m.renderTab('my-tab'); await m.settle(); then read m.registered, m.calls.
// It has every SSA and FC member with the real name and arity. Registrations (tabs, mounts, sections, card sections,
// actions, map layers, console commands, pickers, site blocks) are recorded; data calls answer from fixtures (players,
// items, site, routes); network calls reach a fake fetch; SSA.t reads the plugin's own payload/web/i18n files.
// A site block draws with m.renderBlock(type, settings, ctx?), an FC map layer with m.drawMapLayer(id, 'zones' | 'mine').
// Its limits: no layout, no CSS and every size is 0; the panel's own screens, the map, the pickers and the player
// card are not drawn (calls are recorded and answered from `answers`); timers run only on m.runTimers(); a
// permission or premium gate answers what the fixtures say, not what a real server would.
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// ── A small browser document: nodes, a tolerant HTML parser, selectors, events and a window ──
// Enough for a plugin's pages to build, query and click their own markup. No layout, no CSS cascade.
const HTML_NS = 'http://www.w3.org/1999/xhtml';
const SVG_NS = 'http://www.w3.org/2000/svg';
const VOID = new Set('area base br col embed hr img input link meta source track wbr'.split(' '));
const RAW = new Set(['script', 'style', 'textarea', 'title']);
const AUTO_CLOSE = { li: ['li'], option: ['option'], p: ['p'], dt: ['dt', 'dd'], dd: ['dt', 'dd'], tr: ['tr', 'td', 'th'], td: ['td', 'th'], th: ['td', 'th'] };
const BOOL_PROPS = { disabled: 'disabled', hidden: 'hidden', readOnly: 'readonly', multiple: 'multiple', required: 'required', open: 'open', autofocus: 'autofocus' };
const STR_PROPS = { title: 'title', href: 'href', src: 'src', name: 'name', placeholder: 'placeholder', min: 'min', max: 'max', step: 'step', htmlFor: 'for', rel: 'rel', target: 'target', alt: 'alt', role: 'role', lang: 'lang', dir: 'dir', accept: 'accept', autocomplete: 'autocomplete', pattern: 'pattern' };
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©', hellip: '…', mdash: '—', ndash: '–', times: '×', rarr: '→', larr: '←', middot: '·', bull: '•', deg: '°' };

const kebab = (s) => s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
const camel = (s) => s.replace(/-([a-z])/g, (m, c) => c.toUpperCase());
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
  return Object.prototype.hasOwnProperty.call(ENTITIES, e) ? ENTITIES[e] : m;
});
const escText = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/ /g, '&nbsp;');
const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/ /g, '&nbsp;');

function domError(name, msg) { const e = new Error(msg); e.name = name; return e; }

// A NodeList has forEach; an HTMLCollection does not, so a plugin that calls it fails here as in a browser.
class NodeList {
  constructor(arr) { arr.forEach((n, i) => { this[i] = n; }); Object.defineProperty(this, 'length', { value: arr.length }); }
  item(i) { return this[i] || null; }
  forEach(fn, self) { for (let i = 0; i < this.length; i++) fn.call(self, this[i], i, this); }
  entries() { return Array.from({ length: this.length }, (x, i) => [i, this[i]])[Symbol.iterator](); }
  keys() { return Array.from({ length: this.length }, (x, i) => i)[Symbol.iterator](); }
  values() { return this[Symbol.iterator](); }
  [Symbol.iterator]() { return Array.prototype.slice.call(this)[Symbol.iterator](); }
}
class HTMLCollection {
  constructor(arr) { arr.forEach((n, i) => { this[i] = n; }); Object.defineProperty(this, 'length', { value: arr.length }); }
  item(i) { return this[i] || null; }
  namedItem(n) { return Array.prototype.find.call(this, (e) => e.id === n || e.getAttribute('name') === n) || null; }
  [Symbol.iterator]() { return Array.prototype.slice.call(this)[Symbol.iterator](); }
}

class Event {
  constructor(type, init) {
    const o = init || {};
    this.type = String(type); this.bubbles = !!o.bubbles; this.cancelable = !!o.cancelable; this.composed = !!o.composed;
    this.defaultPrevented = false; this.target = null; this.currentTarget = null; this.timeStamp = Date.now(); this.isTrusted = false;
    this._stop = false; this._stopNow = false;
  }
  preventDefault() { if (this.cancelable) this.defaultPrevented = true; }
  stopPropagation() { this._stop = true; }
  stopImmediatePropagation() { this._stop = true; this._stopNow = true; }
  composedPath() { return this._path ? this._path.slice() : []; }
}
class CustomEvent extends Event { constructor(type, init) { super(type, init); this.detail = init && init.detail !== undefined ? init.detail : null; } }
class UIEvent extends Event { constructor(type, init) { super(type, init); this.detail = (init && init.detail) || 0; } }
class KeyboardEvent extends UIEvent {
  constructor(type, init) {
    super(type, init); const o = init || {};
    Object.assign(this, { key: o.key || '', code: o.code || '', ctrlKey: !!o.ctrlKey, shiftKey: !!o.shiftKey, altKey: !!o.altKey, metaKey: !!o.metaKey, repeat: !!o.repeat, isComposing: !!o.isComposing });
  }
}
class MouseEvent extends UIEvent {
  constructor(type, init) {
    super(type, init); const o = init || {};
    Object.assign(this, { clientX: o.clientX || 0, clientY: o.clientY || 0, button: o.button || 0, buttons: o.buttons || 0, ctrlKey: !!o.ctrlKey, shiftKey: !!o.shiftKey, altKey: !!o.altKey, metaKey: !!o.metaKey, relatedTarget: o.relatedTarget || null });
  }
}

class EventTarget {
  constructor() { Object.defineProperty(this, '_ls', { value: new Map(), writable: true }); }
  addEventListener(type, fn, opts) {
    if (!fn) return;
    const list = this._ls.get(type) || [];
    if (list.some((l) => l.fn === fn)) return;
    list.push({ fn, once: !!(opts && typeof opts === 'object' && opts.once) });
    this._ls.set(type, list);
  }
  removeEventListener(type, fn) { const list = this._ls.get(type); if (list) this._ls.set(type, list.filter((l) => l.fn !== fn)); }
  _fire(ev) {
    const prop = this['on' + ev.type];
    const list = (this._ls.get(ev.type) || []).slice();
    if (typeof prop === 'function' && Object.prototype.hasOwnProperty.call(this, 'on' + ev.type)) list.unshift({ fn: prop });
    for (const l of list) {
      if (l.once) this.removeEventListener(ev.type, l.fn);
      try {
        const r = typeof l.fn === 'function' ? l.fn.call(this, ev) : l.fn.handleEvent(ev);
        if (r && typeof r.then === 'function') r.then(null, (err) => reportError(this, err));
      } catch (err) { reportError(this, err); }
      if (ev._stopNow) break;
    }
  }
  dispatchEvent(ev) {
    const path = [];
    for (let n = this; n; n = n.parentNode || (n.nodeType === 9 ? n.defaultView : null)) path.push(n);
    ev.target = this; ev._path = path;
    for (let i = 0; i < path.length; i++) {
      if (i > 0 && !ev.bubbles) break;
      ev.currentTarget = path[i];
      path[i]._fire(ev);
      if (ev._stop) break;
    }
    ev.currentTarget = null;
    return !ev.defaultPrevented;
  }
}
// A throw inside a listener does not stop the page; the mock keeps it where a test can read it.
function reportError(at, err) {
  const doc = at.nodeType === 9 ? at : at.ownerDocument || (at.document || null);
  const sink = doc && doc._errors;
  if (sink) sink.push(err); else throw err;
}

class Node extends EventTarget {
  constructor(doc, type) { super(); this.ownerDocument = doc; this.nodeType = type; this.parentNode = null; Object.defineProperty(this, '_kids', { value: [], writable: true }); }
  get childNodes() { return new NodeList(this._kids); }
  get firstChild() { return this._kids[0] || null; }
  get lastChild() { return this._kids[this._kids.length - 1] || null; }
  get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
  get nextSibling() { const p = this.parentNode; return p ? p._kids[p._kids.indexOf(this) + 1] || null : null; }
  get previousSibling() { const p = this.parentNode; return p ? p._kids[p._kids.indexOf(this) - 1] || null : null; }
  get nextElementSibling() { let n = this.nextSibling; while (n && n.nodeType !== 1) n = n.nextSibling; return n; }
  get previousElementSibling() { let n = this.previousSibling; while (n && n.nodeType !== 1) n = n.previousSibling; return n; }
  get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n.nodeType === 9; }
  get nodeValue() { return this.nodeType === 3 || this.nodeType === 8 ? this.data : null; }
  set nodeValue(v) { if (this.nodeType === 3 || this.nodeType === 8) this.data = String(v); }
  get textContent() {
    if (this.nodeType === 3 || this.nodeType === 8) return this.data;
    let s = '';
    const walk = (n) => { for (const c of n._kids) { if (c.nodeType === 3) s += c.data; else if (c.nodeType === 1 || c.nodeType === 11) walk(c); } };
    walk(this);
    return s;
  }
  set textContent(v) {
    if (this.nodeType === 3 || this.nodeType === 8) { this.data = String(v == null ? '' : v); return; }
    this._clear();
    const s = v == null ? '' : String(v);
    if (s) this._adopt(new Text(this.ownerDocument || this, s), null);
  }
  hasChildNodes() { return this._kids.length > 0; }
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  getRootNode() { let n = this; while (n.parentNode) n = n.parentNode; return n; }
  _clear() { for (const c of this._kids) c.parentNode = null; this._kids = []; }
  _adopt(node, ref) {
    if (!(node instanceof Node)) throw new TypeError("Failed to execute 'appendChild' on 'Node': parameter 1 is not of type 'Node'.");
    if (node.contains(this)) throw domError('HierarchyRequestError', 'The new child element contains the parent.');
    const list = node.nodeType === 11 ? node._kids.slice() : [node];
    if (node.nodeType === 11) node._clear();
    for (const n of list) {
      if (n.parentNode) n.parentNode._detach(n);
      const at = ref ? this._kids.indexOf(ref) : -1;
      if (at < 0) this._kids.push(n); else this._kids.splice(at, 0, n);
      n.parentNode = this;
    }
    return node;
  }
  _detach(n) { const i = this._kids.indexOf(n); if (i >= 0) { this._kids.splice(i, 1); n.parentNode = null; } }
  appendChild(n) { return this._adopt(n, null); }
  insertBefore(n, ref) {
    if (ref && ref.parentNode !== this) throw domError('NotFoundError', "Failed to execute 'insertBefore' on 'Node': The node before which the new node is to be inserted is not a child of this node.");
    return this._adopt(n, ref || null);
  }
  removeChild(n) {
    if (!n || n.parentNode !== this) throw domError('NotFoundError', "Failed to execute 'removeChild' on 'Node': The node to be removed is not a child of this node.");
    this._detach(n); return n;
  }
  replaceChild(n, old) {
    if (!old || old.parentNode !== this) throw domError('NotFoundError', "Failed to execute 'replaceChild' on 'Node': The node to be replaced is not a child of this node.");
    const next = old.nextSibling; this._detach(old); this._adopt(n, next); return old;
  }
  _nodes(args) { const doc = this.ownerDocument || this; return args.map((a) => (a instanceof Node ? a : new Text(doc, String(a)))); }
  append(...a) { for (const n of this._nodes(a)) this._adopt(n, null); }
  prepend(...a) { const first = this.firstChild; for (const n of this._nodes(a)) this._adopt(n, first); }
  replaceChildren(...a) { this._clear(); this.append(...a); }
  remove() { if (this.parentNode) this.parentNode._detach(this); }
  before(...a) { const p = this.parentNode; if (p) for (const n of this._nodes(a)) p._adopt(n, this); }
  after(...a) { const p = this.parentNode; if (!p) return; let ref = this.nextSibling; for (const n of this._nodes(a)) p._adopt(n, ref); }
  replaceWith(...a) { const p = this.parentNode; if (!p) return; const ref = this.nextSibling; p._detach(this); for (const n of this._nodes(a)) p._adopt(n, ref); }
  get children() { return new HTMLCollection(this._kids.filter((k) => k.nodeType === 1)); }
  get childElementCount() { return this._kids.filter((k) => k.nodeType === 1).length; }
  get firstElementChild() { return this._kids.find((k) => k.nodeType === 1) || null; }
  get lastElementChild() { const e = this._kids.filter((k) => k.nodeType === 1); return e[e.length - 1] || null; }
  querySelector(sel) { const m = compile(sel); return descendants(this).find((e) => m(e, this)) || null; }
  querySelectorAll(sel) { const m = compile(sel); return new NodeList(descendants(this).filter((e) => m(e, this))); }
  getElementsByTagName(t) { const l = String(t).toLowerCase(); return new HTMLCollection(descendants(this).filter((e) => l === '*' || e.localName.toLowerCase() === l)); }
  getElementsByClassName(c) { const want = String(c).split(/\s+/).filter(Boolean); return new HTMLCollection(descendants(this).filter((e) => want.every((w) => e.classList.contains(w)))); }
  cloneNode(deep) {
    const doc = this.ownerDocument || this;
    let c;
    if (this.nodeType === 3) c = new Text(doc, this.data);
    else if (this.nodeType === 8) c = new Comment(doc, this.data);
    else if (this.nodeType === 11) c = new DocumentFragment(doc);
    else { c = new Element(doc, this.localName, this.namespaceURI); for (const [k, v] of this._attrs) c._attrs.set(k, v); }
    if (deep) for (const k of this._kids) c._adopt(k.cloneNode(true), null);
    return c;
  }
}
function descendants(root) { const out = []; const walk = (n) => { for (const c of n._kids) if (c.nodeType === 1) { out.push(c); walk(c); } }; walk(root); return out; }

class Text extends Node {
  constructor(doc, data) { super(doc, 3); this.data = String(data == null ? '' : data); }
  get nodeName() { return '#text'; }
  get length() { return this.data.length; }
  get wholeText() { return this.data; }
}
class Comment extends Node {
  constructor(doc, data) { super(doc, 8); this.data = String(data == null ? '' : data); }
  get nodeName() { return '#comment'; }
}
class DocumentFragment extends Node {
  constructor(doc) { super(doc, 11); }
  get nodeName() { return '#document-fragment'; }
  get innerHTML() { return serializeKids(this); }
  getElementById(id) { return descendants(this).find((e) => e.id === id) || null; }
}

function classListOf(elm) {
  const read = () => String(elm.getAttribute('class') || '').split(/\s+/).filter(Boolean);
  const write = (l) => elm.setAttribute('class', l.join(' '));
  const tok = (t) => { const s = String(t); if (!s) throw domError('SyntaxError', 'The token provided must not be empty.'); if (/\s/.test(s)) throw domError('InvalidCharacterError', 'The token provided contains HTML space characters.'); return s; };
  return {
    add(...t) { const l = read(); t.map(tok).forEach((x) => { if (!l.includes(x)) l.push(x); }); write(l); },
    remove(...t) { const r = t.map(tok); if (elm.hasAttribute('class')) write(read().filter((x) => !r.includes(x))); },
    toggle(t, force) {
      const x = tok(t), has = read().includes(x), on = force === undefined ? !has : !!force;
      if (on && !has) this.add(x); else if (!on && has) this.remove(x);
      return on;
    },
    contains(t) { return read().includes(String(t)); },
    replace(a, b) { const l = read(), i = l.indexOf(tok(a)); if (i < 0) return false; l[i] = tok(b); write(l.filter((x, k) => l.indexOf(x) === k)); return true; },
    item(i) { return read()[i] || null; },
    get length() { return read().length; },
    get value() { return read().join(' '); },
    toString() { return read().join(' '); },
    forEach(fn) { read().forEach(fn); },
    [Symbol.iterator]() { return read()[Symbol.iterator](); },
  };
}
function styleOf(elm) {
  const map = elm._style;
  const api = {
    setProperty(k, v) { if (v == null || v === '') map.delete(k); else map.set(k, String(v)); },
    getPropertyValue(k) { return map.get(k) || ''; },
    removeProperty(k) { const v = map.get(k) || ''; map.delete(k); return v; },
    get cssText() { return [...map].map(([k, v]) => `${k}: ${v};`).join(' '); },
    set cssText(s) { map.clear(); parseStyle(String(s || ''), map); },
    get length() { return map.size; },
    item(i) { return [...map.keys()][i] || ''; },
  };
  return new Proxy(api, {
    get(t, k) { if (k in t || typeof k === 'symbol') return t[k]; return map.get(String(k).startsWith('--') ? k : kebab(String(k))) || ''; },
    set(t, k, v) { if (k === 'cssText') { t.cssText = v; return true; } api.setProperty(String(k).startsWith('--') ? k : kebab(String(k)), v); return true; },
  });
}
function parseStyle(s, map) {
  for (const part of s.split(';')) { const i = part.indexOf(':'); if (i > 0) { const k = part.slice(0, i).trim(), v = part.slice(i + 1).trim(); if (k && v) map.set(k, v); } }
}
function datasetOf(elm) {
  return new Proxy({}, {
    get(t, k) { if (typeof k === 'symbol') return undefined; const v = elm.getAttribute('data-' + kebab(k)); return v == null ? undefined : v; },
    set(t, k, v) { elm.setAttribute('data-' + kebab(String(k)), String(v)); return true; },
    has(t, k) { return elm.hasAttribute('data-' + kebab(String(k))); },
    deleteProperty(t, k) { elm.removeAttribute('data-' + kebab(String(k))); return true; },
    ownKeys() { return elm.getAttributeNames().filter((n) => n.startsWith('data-')).map((n) => camel(n.slice(5))); },
    getOwnPropertyDescriptor(t, k) { const v = elm.getAttribute('data-' + kebab(String(k))); return v == null ? undefined : { value: v, enumerable: true, configurable: true, writable: true }; },
  });
}

class Element extends Node {
  constructor(doc, name, ns) {
    super(doc, 1);
    this.namespaceURI = ns || HTML_NS;
    this.localName = this.namespaceURI === HTML_NS ? String(name).toLowerCase() : String(name);
    Object.defineProperty(this, '_attrs', { value: new Map() });
    Object.defineProperty(this, '_style', { value: new Map() });
    Object.defineProperty(this, '_cl', { value: classListOf(this) });
    Object.defineProperty(this, '_st', { value: styleOf(this) });
    Object.defineProperty(this, '_ds', { value: datasetOf(this) });
  }
  get tagName() { return this.namespaceURI === HTML_NS ? this.localName.toUpperCase() : this.localName; }
  get nodeName() { return this.tagName; }
  get classList() { return this._cl; }
  get style() { return this._st; }
  set style(v) { this._st.cssText = v; }
  get dataset() { return this._ds; }
  get id() { return this.getAttribute('id') || ''; }
  set id(v) { this.setAttribute('id', v); }
  get className() { return this.getAttribute('class') || ''; }
  set className(v) { this.setAttribute('class', v == null ? '' : v); }
  _key(n) { return this.namespaceURI === HTML_NS ? String(n).toLowerCase() : String(n); }
  getAttribute(n) {
    const k = this._key(n);
    if (k === 'style') return this._style.size ? this._st.cssText : (this._attrs.has('style') ? '' : null);
    return this._attrs.has(k) ? this._attrs.get(k) : null;
  }
  setAttribute(n, v) {
    const k = this._key(n);
    if (!/^[^\s"'>/=]+$/.test(k)) throw domError('InvalidCharacterError', `'${n}' is not a valid attribute name.`);
    if (k === 'style') { this._style.clear(); parseStyle(String(v), this._style); }
    this._attrs.set(k, String(v));
  }
  removeAttribute(n) { const k = this._key(n); this._attrs.delete(k); if (k === 'style') this._style.clear(); }
  hasAttribute(n) { const k = this._key(n); return k === 'style' ? this._style.size > 0 || this._attrs.has(k) : this._attrs.has(k); }
  toggleAttribute(n, force) { const has = this.hasAttribute(n), on = force === undefined ? !has : !!force; if (on && !has) this.setAttribute(n, ''); if (!on && has) this.removeAttribute(n); return on; }
  getAttributeNames() { return [...this._attrs.keys()]; }
  get attributes() { return this.getAttributeNames().map((name) => ({ name, value: this.getAttribute(name) })); }
  get innerHTML() { return serializeKids(this); }
  set innerHTML(v) { this._clear(); for (const n of parseHTML(String(v == null ? '' : v), this.ownerDocument, this)) this._adopt(n, null); }
  get outerHTML() { return serialize(this); }
  get innerText() { return this.textContent; }
  set innerText(v) { this.textContent = v; }
  insertAdjacentHTML(pos, html) { this._insertAt(pos, parseHTML(String(html), this.ownerDocument, ['beforebegin', 'afterend'].includes(String(pos).toLowerCase()) ? this.parentNode : this)); }
  insertAdjacentElement(pos, elm) { this._insertAt(pos, [elm]); return elm; }
  insertAdjacentText(pos, s) { this._insertAt(pos, [new Text(this.ownerDocument, s)]); }
  _insertAt(pos, nodes) {
    const p = String(pos).toLowerCase();
    if (p === 'beforebegin') this.before(...nodes);
    else if (p === 'afterbegin') this.prepend(...nodes);
    else if (p === 'beforeend') this.append(...nodes);
    else if (p === 'afterend') this.after(...nodes);
    else throw domError('SyntaxError', `The value provided ('${pos}') is not one of 'beforeBegin', 'afterBegin', 'beforeEnd', or 'afterEnd'.`);
  }
  matches(sel) { return compile(sel)(this, this); }
  closest(sel) { const m = compile(sel); for (let e = this; e && e.nodeType === 1; e = e.parentNode) if (m(e, this)) return e; return null; }
  get form() { return this.closest('form'); }
  get type() {
    const t = this.getAttribute('type');
    if (this.localName === 'input') return t ? t.toLowerCase() : 'text';
    if (this.localName === 'button') return t && /^(button|reset)$/i.test(t) ? t.toLowerCase() : 'submit';
    if (this.localName === 'select') return this.multiple ? 'select-multiple' : 'select-one';
    if (this.localName === 'textarea') return 'textarea';
    return t || '';
  }
  set type(v) { this.setAttribute('type', v); }
  get tabIndex() { const v = this.getAttribute('tabindex'); return v == null ? (/^(a|button|input|select|textarea)$/.test(this.localName) ? 0 : -1) : Number(v); }
  set tabIndex(v) { this.setAttribute('tabindex', String(v)); }
  get value() {
    const n = this.localName;
    if (n === 'select') { const o = this.options[this.selectedIndex]; return o ? o.value : ''; }
    if (n === 'option') { const v = this.getAttribute('value'); return v == null ? this.textContent.trim() : v; }
    if (n === 'textarea') return this._value !== undefined ? this._value : this.textContent;
    if (n === 'input') {
      if (this._value !== undefined) return this._value;
      const v = this.getAttribute('value');
      return v == null ? (/^(checkbox|radio)$/.test(this.type) ? 'on' : '') : v;
    }
    if (n === 'button' || n === 'li' || n === 'data' || n === 'meter' || n === 'progress') return this.getAttribute('value') || '';
    return this._expandoValue;
  }
  set value(v) {
    const n = this.localName, s = v == null ? '' : String(v);
    if (n === 'select') { const i = Array.prototype.findIndex.call(this.options, (o) => o.value === s); this._selIdx = i; return; }
    if (n === 'option' || n === 'button' || n === 'li') { this.setAttribute('value', s); return; }
    if (n === 'input' || n === 'textarea') { this._value = s; this._selS = this._selE = s.length; return; }
    this._expandoValue = v;
  }
  get defaultValue() { return this.localName === 'textarea' ? this.textContent : this.getAttribute('value') || ''; }
  set defaultValue(v) { if (this.localName === 'textarea') this.textContent = v; else this.setAttribute('value', v); }
  get valueAsNumber() { const n = parseFloat(this.value); return Number.isFinite(n) ? n : NaN; }
  get checked() { return this._checked !== undefined ? this._checked : this.hasAttribute('checked'); }
  set checked(v) {
    this._checked = !!v;
    if (v && this.type === 'radio' && this.name) {
      const scope = this.form || this.getRootNode();
      if (scope.querySelectorAll) scope.querySelectorAll('input[type="radio"]').forEach((r) => { if (r !== this && r.name === this.name) r._checked = false; });
    }
  }
  get defaultChecked() { return this.hasAttribute('checked'); }
  set defaultChecked(v) { this.toggleAttribute('checked', !!v); }
  get options() { return new HTMLCollection(this.localName === 'select' ? descendants(this).filter((e) => e.localName === 'option') : []); }
  get selectedOptions() { return new HTMLCollection(Array.prototype.filter.call(this.options, (o) => o.selected)); }
  get selectedIndex() {
    if (this.localName !== 'select') return undefined;
    const opts = this.options;
    if (this._selIdx !== undefined) return this._selIdx < opts.length ? this._selIdx : -1;
    const i = Array.prototype.findIndex.call(opts, (o) => o.hasAttribute('selected'));
    return i >= 0 ? i : (opts.length && !this.multiple ? 0 : -1);
  }
  set selectedIndex(i) { this._selIdx = Number(i); }
  get selected() {
    if (this.localName !== 'option') return undefined;
    const sel = this.closest('select');
    if (!sel) return this.hasAttribute('selected');
    return Array.prototype.indexOf.call(sel.options, this) === sel.selectedIndex;
  }
  set selected(v) { const sel = this.closest('select'); if (!sel) { this.toggleAttribute('selected', !!v); return; } if (v) sel._selIdx = Array.prototype.indexOf.call(sel.options, this); else if (this.selected) sel._selIdx = -1; }
  get text() { return this.textContent; }
  set text(v) { this.textContent = v; }
  get index() { const sel = this.closest('select'); return sel ? Array.prototype.indexOf.call(sel.options, this) : 0; }
  get selectionStart() { return this._selS !== undefined ? this._selS : String(this.value || '').length; }
  set selectionStart(v) { this._selS = Number(v); }
  get selectionEnd() { return this._selE !== undefined ? this._selE : String(this.value || '').length; }
  set selectionEnd(v) { this._selE = Number(v); }
  setSelectionRange(a, b) { this._selS = Number(a); this._selE = Number(b == null ? a : b); }
  select() { this._selS = 0; this._selE = String(this.value || '').length; }
  get isContentEditable() { return this.getAttribute('contenteditable') === 'true'; }
  get labels() { return new NodeList(this.id ? descendants(this.getRootNode()).filter((e) => e.localName === 'label' && e.getAttribute('for') === this.id) : []); }
  checkValidity() { return !(this.required && !String(this.value || '').trim()); }
  reportValidity() { return this.checkValidity(); }
  setCustomValidity(m) { this._validity = String(m || ''); }
  get validationMessage() { return this._validity || ''; }
  focus() {
    const doc = this.ownerDocument;
    if (this.disabled || !doc) return;
    const was = doc.activeElement;
    if (was === this) return;
    if (was && was !== doc.body) { doc._active = null; was.dispatchEvent(new Event('blur')); was.dispatchEvent(new Event('focusout', { bubbles: true })); }
    doc._active = this;
    this.dispatchEvent(new Event('focus'));
    this.dispatchEvent(new Event('focusin', { bubbles: true }));
  }
  blur() { const doc = this.ownerDocument; if (doc && doc._active === this) { doc._active = null; this.dispatchEvent(new Event('blur')); this.dispatchEvent(new Event('focusout', { bubbles: true })); } }
  click() {
    if (this.disabled) return;
    const box = this.localName === 'input' && /^(checkbox|radio)$/.test(this.type);
    const was = box ? this.checked : null;
    if (box) this.checked = this.type === 'radio' ? true : !was;
    const ok = this.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    if (box) {
      if (!ok) { this.checked = was; return; }
      if (this.checked !== was) { this.dispatchEvent(new Event('input', { bubbles: true })); this.dispatchEvent(new Event('change', { bubbles: true })); }
      return;
    }
    if (!ok) return;
    if (this.localName === 'label') { const f = this.getAttribute('for'); const t = f ? this.ownerDocument.getElementById(f) : this.querySelector('input,select,textarea,button'); if (t && t !== this) t.click(); return; }
    const submits = (this.localName === 'button' && this.type === 'submit') || (this.localName === 'input' && this.type === 'submit');
    const f = submits && this.form;
    if (f) f.requestSubmit();
  }
  requestSubmit() { if (this.localName === 'form') this.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); }
  submit() { /* a native submit fires no event, the same as a browser */ }
  reset() { if (this.localName === 'form') this.dispatchEvent(new Event('reset', { bubbles: true, cancelable: true })); }
  showModal() { this.setAttribute('open', ''); }
  show() { this.setAttribute('open', ''); }
  close(rv) { if (rv !== undefined) this.returnValue = String(rv); if (this.hasAttribute('open')) { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); } }
  _shown() { for (let e = this; e && e.nodeType === 1; e = e.parentNode) if (e.hasAttribute('hidden') || e._style.get('display') === 'none') return false; return true; }
  getBoundingClientRect() { return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
  getClientRects() { return this.isConnected && this._shown() ? [this.getBoundingClientRect()] : []; }
  get offsetParent() { return this.isConnected && this._shown() ? this.parentElement : null; }
  scrollIntoView() {}
  scrollTo() {}
  scrollBy() {}
  animate() { return { finished: Promise.resolve(), cancel() {}, finish() {}, addEventListener() {} }; }
  getAnimations() { return []; }
  setPointerCapture() {}
  releasePointerCapture() {}
  hasPointerCapture() { return false; }
  attachShadow() { throw domError('NotSupportedError', 'the mock SDK has no shadow DOM'); }
}
const ZERO = ['offsetWidth', 'offsetHeight', 'offsetTop', 'offsetLeft', 'clientWidth', 'clientHeight', 'clientTop', 'clientLeft', 'scrollWidth', 'scrollHeight'];
for (const k of ZERO) Object.defineProperty(Element.prototype, k, { get() { return 0; }, configurable: true });
for (const k of ['scrollTop', 'scrollLeft']) Object.defineProperty(Element.prototype, k, { get() { return this['_' + k] || 0; }, set(v) { this['_' + k] = Number(v) || 0; }, configurable: true });
for (const [p, a] of Object.entries(BOOL_PROPS)) Object.defineProperty(Element.prototype, p, { get() { return this.hasAttribute(a); }, set(v) { this.toggleAttribute(a, !!v); }, configurable: true });
for (const [p, a] of Object.entries(STR_PROPS)) Object.defineProperty(Element.prototype, p, { get() { return this.getAttribute(a) || ''; }, set(v) { this.setAttribute(a, v); }, configurable: true });

class Document extends Node {
  constructor() {
    super(null, 9);
    this.ownerDocument = null;
    Object.defineProperty(this, '_errors', { value: [], writable: true });
    this._active = null; this.hidden = false; this.visibilityState = 'visible'; this.readyState = 'complete'; this.cookie = '';
    this.defaultView = null; this.title = '';
    const html = new Element(this, 'html'); html._adopt(new Element(this, 'head'), null); html._adopt(new Element(this, 'body'), null);
    this._adopt(html, null);
  }
  get nodeName() { return '#document'; }
  get documentElement() { return this._kids.find((k) => k.nodeType === 1) || null; }
  get head() { return this.documentElement.querySelector('head'); }
  get body() { return this.documentElement.querySelector('body'); }
  get activeElement() { return this._active && this._active.isConnected ? this._active : this.body; }
  createElement(t) { return new Element(this, t); }
  createElementNS(ns, t) { return new Element(this, t, ns); }
  createTextNode(s) { return new Text(this, s); }
  createComment(s) { return new Comment(this, s); }
  createDocumentFragment() { return new DocumentFragment(this); }
  createEvent() { return new Event(''); }
  getElementById(id) { return descendants(this).find((e) => e.id === String(id)) || null; }
  hasFocus() { return true; }
  elementFromPoint() { return null; }
  execCommand() { return false; }
}

// ── the parser: tolerant, the way a browser is, for the markup a plugin writes into innerHTML ──
function parseHTML(src, doc, ctx) {
  const root = new DocumentFragment(doc);
  const stack = [root];
  const nsOf = (n) => (n && n.nodeType === 1 ? n.namespaceURI : (ctx && ctx.namespaceURI) || HTML_NS);
  const top = () => stack[stack.length - 1];
  const attrRe = /\s*([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/y;
  let i = 0;
  while (i < src.length) {
    const lt = src.indexOf('<', i);
    const textEnd = lt < 0 ? src.length : lt;
    if (textEnd > i) top()._adopt(new Text(doc, decode(src.slice(i, textEnd))), null);
    if (lt < 0) break;
    i = lt;
    if (src.startsWith('<!--', i)) { const e = src.indexOf('-->', i + 4); top()._adopt(new Comment(doc, src.slice(i + 4, e < 0 ? src.length : e)), null); i = e < 0 ? src.length : e + 3; continue; }
    if (src[i + 1] === '!' || src[i + 1] === '?') { const e = src.indexOf('>', i); i = e < 0 ? src.length : e + 1; continue; }
    const close = /^<\/([A-Za-z][^\s/>]*)\s*>/.exec(src.slice(i, i + 200));
    if (close) {
      const name = close[1].toLowerCase();
      for (let k = stack.length - 1; k > 0; k--) if (stack[k].localName.toLowerCase() === name) { stack.length = k; break; }
      i += close[0].length; continue;
    }
    const open = /^<([A-Za-z][^\s/>]*)/.exec(src.slice(i, i + 200));
    if (!open) { top()._adopt(new Text(doc, '<'), null); i += 1; continue; }
    let name = open[1];
    const lower = name.toLowerCase();
    const parentNs = nsOf(top() === root ? null : top());
    const svg = lower === 'svg' || (parentNs === SVG_NS && !(top().localName === 'foreignObject'));
    if (!svg) name = lower;
    if (!svg && AUTO_CLOSE[lower] && top() !== root && AUTO_CLOSE[lower].includes(top().localName)) stack.pop();
    if (!svg && lower === 'tr') while (top() !== root && ['td', 'th', 'tr'].includes(top().localName)) stack.pop();
    const elm = new Element(doc, name, svg ? SVG_NS : HTML_NS);
    i += open[0].length;
    attrRe.lastIndex = i;
    let m;
    while ((m = attrRe.exec(src))) {
      if (m[0].trim() === '') break;
      const k = m[1];
      if (k === '/') break;
      const v = m[2] != null ? m[2] : m[3] != null ? m[3] : m[4] != null ? m[4] : '';
      if (!elm.hasAttribute(k)) elm.setAttribute(k, decode(v));
      i = attrRe.lastIndex;
    }
    const rest = /^\s*(\/?)>/.exec(src.slice(i, i + 50));
    const selfClose = rest && rest[1] === '/';
    i = rest ? i + rest[0].length : (src.indexOf('>', i) < 0 ? src.length : src.indexOf('>', i) + 1);
    top()._adopt(elm, null);
    if (!svg && RAW.has(lower)) {
      const endRe = new RegExp('</' + lower + '\\s*>', 'ig'); endRe.lastIndex = i;
      const e = endRe.exec(src);
      const raw = src.slice(i, e ? e.index : src.length);
      if (raw) elm._adopt(new Text(doc, lower === 'script' || lower === 'style' ? raw : decode(raw)), null);
      i = e ? e.index + e[0].length : src.length;
      continue;
    }
    if (VOID.has(lower) && !svg) continue;
    if (selfClose && svg) continue;
    stack.push(elm);
  }
  const out = root._kids.slice();
  root._clear();
  return out;
}
function serialize(n) {
  if (n.nodeType === 3) { const p = n.parentNode; return p && p.nodeType === 1 && (p.localName === 'script' || p.localName === 'style') ? n.data : escText(n.data); }
  if (n.nodeType === 8) return '<!--' + n.data + '-->';
  if (n.nodeType === 11) return serializeKids(n);
  const attrs = n.getAttributeNames().map((k) => ' ' + k + '="' + escAttr(n.getAttribute(k)) + '"').join('');
  const tag = n.localName;
  if (n.namespaceURI === HTML_NS && VOID.has(tag)) return '<' + tag + attrs + '>';
  return '<' + tag + attrs + '>' + serializeKids(n) + '</' + tag + '>';
}
function serializeKids(n) { return n._kids.map(serialize).join(''); }

// ── selectors: compound and complex selectors, attribute operators and the structural pseudo-classes ──
const SEL_CACHE = new Map();
function compile(sel) {
  const key = String(sel);
  if (SEL_CACHE.has(key)) return SEL_CACHE.get(key);
  const list = parseList(key);
  const fn = (e, scope) => list.some((cx) => matchComplex(cx, cx.length - 1, e, scope));
  SEL_CACHE.set(key, fn);
  return fn;
}
function bad(sel) { return domError('SyntaxError', `'${sel}' is not a valid selector.`); }
function splitTop(s, ch) {
  const out = []; let depth = 0, q = null, cur = '';
  for (const c of s) {
    if (q) { cur += c; if (c === q) q = null; continue; }
    if (c === '"' || c === "'") { q = c; cur += c; continue; }
    if (c === ch && depth === 0) { out.push(cur); cur = ''; continue; }
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    cur += c;
  }
  out.push(cur);
  return out;
}
function parseList(s) {
  const parts = splitTop(s, ',').map((p) => p.trim());
  if (!parts.length || parts.some((p) => !p)) throw bad(s);
  return parts.map((p) => parseComplex(p, s));
}
// A complex selector as [{ comb, simple }], read left to right; `comb` joins a compound to the one before it.
function parseComplex(s, whole) {
  const out = []; let i = 0, comb = null;
  const ws = () => { const st = i; while (i < s.length && /\s/.test(s[i])) i++; return i > st; };
  ws();
  if ('>+~'.includes(s[i])) { comb = s[i]; i++; ws(); out.push({ comb: null, simple: [{ t: 'scope' }] }); }
  while (i < s.length) {
    const r = parseCompound(s, i, whole);
    if (r.i === i) throw bad(whole);
    out.push({ comb: out.length ? (comb || ' ') : null, simple: r.simple });
    i = r.i; comb = null;
    const sp = ws();
    if (i < s.length && '>+~'.includes(s[i])) { comb = s[i]; i++; ws(); } else if (sp && i < s.length) comb = ' ';
    else if (i < s.length) throw bad(whole);
  }
  if (comb || !out.length) throw bad(whole);
  return out;
}
const IDENT = /^(?:\\.|[\w\u00a0-\uffff-])+/;
function parseCompound(s, i, whole) {
  const simple = [];
  const ident = (at) => { const m = IDENT.exec(s.slice(at)); return m ? m[0].replace(/\\(.)/g, '$1') : null; };
  if (s[i] === '*') { i++; } else { const t = ident(i); if (t && !/^\d/.test(t)) { simple.push({ t: 'tag', v: t.toLowerCase() }); i += IDENT.exec(s.slice(i))[0].length; } }
  for (;;) {
    const c = s[i];
    if (c === '#' || c === '.') {
      const v = ident(i + 1); if (!v) throw bad(whole);
      simple.push({ t: c === '#' ? 'id' : 'class', v }); i += 1 + IDENT.exec(s.slice(i + 1))[0].length;
    } else if (c === '[') {
      const end = splitTop(s.slice(i + 1), ']')[0];
      const m = /^\s*([^\s~|^$*!=\]]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\s\]]+))\s*([is])?)?\s*$/i.exec(end);
      if (!m) throw bad(whole);
      simple.push({ t: 'attr', k: m[1].toLowerCase(), op: m[2] || null, v: m[3] != null ? m[3] : m[4] != null ? m[4] : m[5], ci: (m[6] || '').toLowerCase() === 'i' });
      i += end.length + 2;
    } else if (c === ':') {
      const el2 = s[i + 1] === ':';
      const nm = ident(i + (el2 ? 2 : 1)); if (!nm) throw bad(whole);
      i += (el2 ? 2 : 1) + nm.length;
      let arg = null;
      if (s[i] === '(') { arg = splitTop(s.slice(i + 1), ')')[0]; i += arg.length + 2; }
      simple.push(el2 ? { t: 'never' } : pseudo(nm.toLowerCase(), arg, whole));
    } else break;
  }
  return { simple, i };
}
const PSEUDO_FLAGS = new Set(['first-child', 'last-child', 'only-child', 'first-of-type', 'last-of-type', 'only-of-type', 'checked', 'disabled', 'enabled', 'empty', 'root', 'scope', 'focus', 'focus-within', 'focus-visible', 'hover', 'active', 'visited', 'link', 'any-link', 'defined', 'required', 'optional', 'read-only', 'read-write', 'placeholder-shown', 'target', 'indeterminate', 'invalid', 'valid']);
function pseudo(nm, arg, whole) {
  if (['not', 'is', 'where', 'matches'].includes(nm)) { if (arg == null) throw bad(whole); return { t: nm === 'not' ? 'not' : 'is', list: parseList(arg) }; }
  if (nm === 'has') { if (arg == null) throw bad(whole); return { t: 'has', list: splitTop(arg, ',').map((p) => parseComplex(p.trim(), whole)) }; }
  if (/^nth-(last-)?(child|of-type)$/.test(nm)) { if (arg == null) throw bad(whole); return { t: 'nth', last: nm.includes('last'), type: nm.endsWith('of-type'), ab: nthOf(arg, whole) }; }
  if (PSEUDO_FLAGS.has(nm) && arg == null) return { t: 'flag', v: nm };
  throw bad(whole);
}
function nthOf(arg, whole) {
  const s = arg.trim().toLowerCase();
  if (s === 'odd') return [2, 1];
  if (s === 'even') return [2, 0];
  const m = /^([+-]?\d*)n\s*(?:([+-])\s*(\d+))?$/.exec(s);
  if (m) return [m[1] === '' || m[1] === '+' ? 1 : m[1] === '-' ? -1 : Number(m[1]), m[2] ? Number(m[2] + m[3]) : 0];
  if (/^[+-]?\d+$/.test(s)) return [0, Number(s)];
  throw bad(whole);
}
function matchComplex(cx, k, e, scope) {
  if (!e || e.nodeType !== 1 || !matchCompound(cx[k].simple, e, scope)) return false;
  if (k === 0) return true;
  const comb = cx[k].comb;
  if (comb === '>') return matchComplex(cx, k - 1, e.parentNode, scope);
  if (comb === '+') return matchComplex(cx, k - 1, e.previousElementSibling, scope);
  if (comb === '~') { for (let p = e.previousElementSibling; p; p = p.previousElementSibling) if (matchComplex(cx, k - 1, p, scope)) return true; return false; }
  for (let p = e.parentNode; p && p.nodeType === 1; p = p.parentNode) if (matchComplex(cx, k - 1, p, scope)) return true;
  return false;
}
function sibs(e, type) { const p = e.parentNode; const all = p ? p._kids.filter((k) => k.nodeType === 1) : [e]; return type ? all.filter((k) => k.localName === e.localName) : all; }
function matchCompound(simple, e, scope) {
  for (const s of simple) {
    switch (s.t) {
      case 'tag': if (e.localName.toLowerCase() !== s.v) return false; break;
      case 'id': if (e.id !== s.v) return false; break;
      case 'class': if (!e.classList.contains(s.v)) return false; break;
      case 'scope': if (e !== scope && !(scope && scope.nodeType !== 1 && e === e.ownerDocument.documentElement)) return false; break;
      case 'never': return false;
      case 'attr': if (!matchAttr(s, e)) return false; break;
      case 'not': if (s.list.some((cx) => matchComplex(cx, cx.length - 1, e, scope))) return false; break;
      case 'is': if (!s.list.some((cx) => matchComplex(cx, cx.length - 1, e, scope))) return false; break;
      case 'has': if (!s.list.some((cx) => {
        const pool = cx[0].simple[0] && cx[0].simple[0].t === 'scope' ? descendants(e.parentNode || e) : descendants(e);
        return pool.some((d) => d !== e && matchComplex(cx, cx.length - 1, d, e));
      })) return false; break;
      case 'nth': {
        let list = sibs(e, s.type); if (s.last) list = list.slice().reverse();
        const pos = list.indexOf(e) + 1, [a, b] = s.ab;
        if (a === 0 ? pos !== b : ((pos - b) / a < 0 || (pos - b) % a !== 0)) return false;
        break;
      }
      case 'flag': if (!matchFlag(s.v, e, scope)) return false; break;
      default: return false;
    }
  }
  return true;
}
function matchAttr(s, e) {
  const raw = e.getAttribute(s.k);
  if (raw == null) return false;
  if (!s.op) return true;
  const a = s.ci ? raw.toLowerCase() : raw, v = s.ci ? String(s.v).toLowerCase() : String(s.v);
  switch (s.op) {
    case '=': return a === v;
    case '~=': return a.split(/\s+/).includes(v);
    case '|=': return a === v || a.startsWith(v + '-');
    case '^=': return v !== '' && a.startsWith(v);
    case '$=': return v !== '' && a.endsWith(v);
    case '*=': return v !== '' && a.includes(v);
    default: return false;
  }
}
const FORM = /^(button|input|select|textarea|option|optgroup|fieldset)$/;
function matchFlag(f, e, scope) {
  const doc = e.ownerDocument;
  switch (f) {
    case 'first-child': return sibs(e)[0] === e;
    case 'last-child': { const l = sibs(e); return l[l.length - 1] === e; }
    case 'only-child': return sibs(e).length === 1;
    case 'first-of-type': return sibs(e, true)[0] === e;
    case 'last-of-type': { const l = sibs(e, true); return l[l.length - 1] === e; }
    case 'only-of-type': return sibs(e, true).length === 1;
    case 'checked': return (e.localName === 'input' && /^(checkbox|radio)$/.test(e.type) && e.checked) || (e.localName === 'option' && e.selected);
    case 'disabled': return FORM.test(e.localName) && e.disabled;
    case 'enabled': return FORM.test(e.localName) && !e.disabled;
    case 'required': return FORM.test(e.localName) && e.required;
    case 'optional': return FORM.test(e.localName) && !e.required;
    case 'read-only': return !(/^(input|textarea)$/.test(e.localName) && !e.readOnly && !e.disabled);
    case 'read-write': return /^(input|textarea)$/.test(e.localName) && !e.readOnly && !e.disabled;
    case 'placeholder-shown': return /^(input|textarea)$/.test(e.localName) && e.hasAttribute('placeholder') && !e.value;
    case 'empty': return !e._kids.some((k) => k.nodeType === 1 || (k.nodeType === 3 && k.data));
    case 'root': return doc && e === doc.documentElement;
    case 'scope': return scope && scope.nodeType === 1 ? e === scope : doc && e === doc.documentElement;
    case 'focus': return doc && doc._active === e;
    case 'focus-within': return !!(doc && doc._active && e.contains(doc._active));
    case 'defined': return true;
    case 'link': case 'any-link': return /^(a|area)$/.test(e.localName) && e.hasAttribute('href');
    case 'target': { const w = doc && doc.defaultView; return !!(w && e.id && w.location.hash === '#' + e.id); }
    case 'valid': return e.checkValidity ? e.checkValidity() : true;
    case 'invalid': return e.checkValidity ? !e.checkValidity() : false;
    default: return false;
  }
}

// ── the window a plugin's script sees as its global ──
function makeStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(String(k)) ? m.get(String(k)) : null),
    setItem: (k, v) => { m.set(String(k), String(v)); },
    removeItem: (k) => { m.delete(String(k)); },
    clear: () => m.clear(),
    key: (i) => [...m.keys()][i] || null,
    get length() { return m.size; },
  };
}
function makeWindow(doc, o) {
  const win = new EventTarget();
  const timers = new Map();
  let seq = 0;
  const loc = { pathname: o.pathname || '/admin/', search: '', origin: 'http://localhost', protocol: 'http:', host: 'localhost', hostname: 'localhost', port: '' };
  let hash = o.hash ? (String(o.hash)[0] === '#' ? String(o.hash) : '#' + o.hash) : '';
  const setHash = (h, fire) => {
    const next = h ? (String(h)[0] === '#' ? String(h) : '#' + h) : '';
    if (next === hash) return;
    const old = loc.origin + loc.pathname + hash; hash = next;
    if (fire) { const ev = new Event('hashchange'); ev.oldURL = old; ev.newURL = loc.origin + loc.pathname + hash; win.dispatchEvent(ev); }
  };
  const fromUrl = (u) => { const s = String(u == null ? '' : u); const i = s.indexOf('#'); return i < 0 ? '' : s.slice(i); };
  const location = Object.assign(loc, {
    get hash() { return hash; },
    set hash(v) { setHash(v, true); },
    get href() { return loc.origin + loc.pathname + loc.search + hash; },
    set href(v) { setHash(fromUrl(v), true); },
    assign(u) { setHash(fromUrl(u), true); },
    replace(u) { setHash(fromUrl(u), true); },
    reload() { win._reloads = (win._reloads || 0) + 1; },
    toString() { return this.href; },
  });
  const states = [null];
  const history = {
    get length() { return states.length; },
    get state() { return states[states.length - 1]; },
    pushState(st, t, url) { states.push(st == null ? null : st); if (url != null) setHash(fromUrl(url), false); },
    replaceState(st, t, url) { states[states.length - 1] = st == null ? null : st; if (url != null) setHash(fromUrl(url), false); },
    back() {}, forward() {}, go() {},
  };
  const addTimer = (fn, ms, args, every) => { const id = ++seq; timers.set(id, { fn, ms: Number(ms) || 0, args, every }); return id; };
  Object.assign(win, {
    document: doc, location, history, navigator: { language: o.locale || 'en', languages: [o.locale || 'en'], userAgent: 'ssa-mock-sdk', clipboard: { writeText: (s) => { win._clipboard = String(s); return Promise.resolve(); } } },
    localStorage: makeStorage(), sessionStorage: makeStorage(),
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1, scrollX: 0, scrollY: 0, pageXOffset: 0, pageYOffset: 0,
    setTimeout: (fn, ms, ...a) => addTimer(fn, ms, a, false), clearTimeout: (id) => { timers.delete(id); },
    setInterval: (fn, ms, ...a) => addTimer(fn, ms, a, true), clearInterval: (id) => { timers.delete(id); },
    requestAnimationFrame: (fn) => addTimer(() => fn(Date.now()), 16, [], false), cancelAnimationFrame: (id) => { timers.delete(id); },
    requestIdleCallback: (fn) => addTimer(() => fn({ didTimeout: false, timeRemaining: () => 50 }), 0, [], false), cancelIdleCallback: (id) => { timers.delete(id); },
    getComputedStyle: (e) => (e && e.style ? e.style : styleOf(new Element(doc, 'div'))),
    matchMedia: (q) => ({ matches: false, media: String(q), addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
    scrollTo() {}, scrollBy() {}, focus() {}, blur() {}, print() {},
    open: (...a) => { (win._opened = win._opened || []).push(a); return null; },
    alert: (m) => { (win._alerts = win._alerts || []).push(String(m)); },
    prompt: () => null,
    Event, CustomEvent, UIEvent, KeyboardEvent, MouseEvent, PointerEvent: MouseEvent, FocusEvent: UIEvent, InputEvent: UIEvent,
    Node, Element, HTMLElement: Element, SVGElement: Element, Text, Comment, DocumentFragment, Document, EventTarget, NodeList, HTMLCollection,
    Option: function Option(text, value, defSel, sel) { const op = doc.createElement('option'); if (text != null) op.textContent = text; if (value != null) op.setAttribute('value', value); if (defSel) op.setAttribute('selected', ''); if (sel) op.selected = true; return op; },
    MutationObserver: function MutationObserver() { this.observe = () => {}; this.disconnect = () => {}; this.takeRecords = () => []; },
    ResizeObserver: function ResizeObserver() { this.observe = () => {}; this.unobserve = () => {}; this.disconnect = () => {}; },
    IntersectionObserver: function IntersectionObserver() { this.observe = () => {}; this.unobserve = () => {}; this.disconnect = () => {}; },
    URL, URLSearchParams, TextEncoder, TextDecoder, AbortController, Blob, FormData, Headers, Response, Request,
    structuredClone, queueMicrotask, atob, btoa, Promise, console, Intl, Date, Math, JSON,
  });
  win.window = win; win.self = win; win.globalThis = win; win.top = win; win.parent = win;
  doc.defaultView = win;
  // Every pending timeout once and every interval once, in the order they were set; returns how many ran.
  win._runTimers = () => {
    let ran = 0;
    for (const [id, t] of [...timers]) {
      if (!timers.has(id)) continue;
      if (!t.every) timers.delete(id);
      ran++;
      try { const r = t.fn(...t.args); if (r && typeof r.then === 'function') r.then(null, (err) => doc._errors.push(err)); } catch (err) { doc._errors.push(err); }
    }
    return ran;
  };
  win._timers = timers;
  return win;
}

const SURFACE = {
  SSA: {
    "version": ["value",1],
    "ready": 1,
    "registerTab": 1,
    "views": "object",
    "views.mount": 3,
    "views.replace": 2,
    "views.section": 2,
    "actions": "object",
    "actions.player": 1,
    "actions.entity": 2,
    "el": 3,
    "toast": 2,
    "saved": 1,
    "notSaved": 1,
    "statusBlock": 1,
    "needsGame": 2,
    "modal": 1,
    "confirm": 2,
    "menu": 3,
    "mount": 2,
    "theme": "object",
    "theme.setTokens": 2,
    "theme.injectCss": 1,
    "i18n": "object",
    "i18n.add": 2,
    "i18n.override": 2,
    "t": 3,
    "lang": 0,
    "api": 2,
    "apiClient": 0,
    "route": "object",
    "route.client": 1,
    "apiError": 2,
    "on": 2,
    "emit": 2,
    "socket": "object",
    "socket.on": 2,
    "provide": 2,
    "consume": 1,
    "premium": 0,
    "admin": 0,
    "me": 0,
    "refreshGates": 0,
    "icon": 2,
    "cell": "object",
    "cell.player": 3,
    "cell.location": 4,
    "cell.item": 2,
    "cell.tag": 2,
    "table": 1,
    "openPlayer": 2,
    "openPlayerAdmin": 2,
    "openEntityAdmin": 2,
    "showOnMap": 3,
    "itemPreview": 2,
    "openRecord": 2,
    "showTab": 1,
    "pickItem": 1,
    "pickVehicle": 1,
    "pickPlayer": 1,
    "pickBase": 1,
    "pickChannel": 1,
    "locText": 1,
    "page": 2,
    "onMaster": 2,
    "ui": "object",
    "ui.section": 1,
    "ui.row": 1,
    "ui.switch": 1,
    "ui.notice": 3,
    "ui.empty": 2,
    "ui.depends": 1,
    "ui.bulkBar": 1,
    "ui.date": 2,
    "ui.dateText": 2,
    "ui.duration": 1,
    "ui.age": 2,
    "ui.dash": 0,
    "ui.card": 1,
    "ui.master": 1,
    "ui.dateTime": 1,
    "ui.timeZone": 1,
    "ui.schedule": 1,
    "ui.sectors": 1,
    "ui.channel": 1,
    "ui.list": 1,
    "ui.segmented": 1,
    "ui.tabs": 1,
    "ui.gate": 2,
    "ui.status": 1,
    "imageField": 1,
    "pickOnMap": 1,
    "onlinePlayers": 0,
    "itemInfo": 1,
    "searchItems": 2,
    "settingsForm": 1,
    "canOpenPlayer": 0,
    "canOpenEntityAdmin": 0,
    "canShowOnMap": 0,
    "canItemPreview": 0,
    "canPickItem": 0,
    "canOpenRecord": 0,
    "canPickOnMap": 0,
    "canMap": 0,
    "canSettingsForm": 0,
    "map": "object",
    "map.addLayer": 1,
    "map.toScreen": 2,
    "map.toWorld": 2,
    "map.view": 0,
    "map.on": 2,
    "map.onContext": 1,
    "map.cardSection": 2,
    "map.pickPosition": 1,
    "map.canPickPosition": 0,
    "map.client": 0,
    "bridgeNeeds": "object",
    "bridgeNeeds.status": 0,
    "bridgeNeeds.apply": 1,
    "bridgeNeeds.client": 0,
    "console": "object",
    "console.command": 1,
  },
  FC: {
    "version": ["value",2],
    "ready": 1,
    "registerTab": 1,
    "views": "object",
    "views.mount": 3,
    "views.replace": 2,
    "el": 3,
    "mount": 2,
    "modal": 1,
    "confirm": 2,
    "toast": 1,
    "theme": "object",
    "theme.setTokens": 2,
    "theme.injectCss": 1,
    "i18n": "object",
    "i18n.add": 2,
    "i18n.override": 2,
    "t": 3,
    "lang": 0,
    "api": 2,
    "apiClient": 0,
    "apiError": 2,
    "on": 2,
    "emit": 2,
    "provide": 2,
    "consume": 1,
    "go": 1,
    "blocks": "object",
    "blocks.register": 2,
    "site": "object",
    "site.get": 0,
    "site.page": 1,
    "map": "object",
    "map.layers": "object",
    "map.layers.add": 2,
    "style": "object",
    "style.vars": 1,
    "visitor": 0,
    "self": 0,
  },
};

const CONSTS = {
  ENTITY_KIND: {"players":"player","vehicles":"vehicle","bases":"base","chests":"chest","storage":"storage"},
  MAP_CARD_KINDS: ["players","vehicles","bases","bunkers","cargo","chests","corpses","gameevents","gardens","resources","storage","traps","turrets"],
  COLOR_RE: /^(#[0-9a-fA-F]{3,8}|rgba?\([0-9.,\s%]+\)|hsla?\([0-9.,\s%deg]+\))$/,
  VIEW_ANCHORS: ["game-settings","economy","traders"],
  VIEW_PER_PLUGIN: 3,
  CON_VERB: /^[A-Za-z][A-Za-z0-9_]{1,40}$/,
  CON_TYPES: {"text":1,"number":1,"bool":1,"player":1,"item":1,"coords":1,"enum":1},
};

// ── the mock SDK: SSA (admin panel) and FC (Field Console) over the DOM above ──
const HOST_OF = { canOpenPlayer: 'openPlayer', canOpenEntityAdmin: 'openEntityAdmin', canShowOnMap: 'openPlayerOnMap',
  canItemPreview: 'glItemPreview', canPickItem: 'openItemPicker', canOpenRecord: 'openRecordCard', canPickOnMap: 'openMapPicker', canMap: 'map',
  canSettingsForm: 'settingsForm' };
const own = (o, k) => o != null && Object.prototype.hasOwnProperty.call(o, k);
const isErr = (x) => !!x && typeof x === 'object' && typeof x.message === 'string' && typeof x.stack === 'string';
const escHtml = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fill = (s, v) => (v ? String(s).replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? String(v[k]) : m)) : String(s));
const cut = (s, n) => (s == null ? '' : String(s)).slice(0, n);
const cap = (s) => { s = String(s); return s.charAt(0).toUpperCase() + s.slice(1); };
function fmt(args) {
  return args.map((x) => {
    if (isErr(x)) return x.message;
    if (x && typeof x === 'object') { try { return JSON.stringify(x); } catch (e) { return String(x); } }
    return String(x);
  }).join(' ');
}

// A canned answer for a route: reply(404, { error: 'gone' }), reply(200, 'text', 'text/plain').
function reply(status, body, type) { return { __mockReply: true, status: status, body: body, type: type || null }; }
function toResponse(v) {
  const r = v && v.__mockReply ? v : reply(200, v);
  const type = r.type || 'application/json';
  const text = /json/.test(type) ? JSON.stringify(r.body === undefined ? {} : r.body) : String(r.body == null ? '' : r.body);
  return new Response(r.status === 204 ? null : text, { status: r.status, headers: { 'Content-Type': type } });
}

function pluginDirOf(file) {
  let d = path.dirname(path.resolve(file));
  for (let i = 0; i < 8; i++) {
    if (fs.existsSync(path.join(d, 'plugin.json'))) return d;
    const up = path.dirname(d);
    if (up === d) break;
    d = up;
  }
  return null;
}
function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return null; } }

function createMockSDK(opts) {
  const o = opts || {};
  const fx = {
    players: o.players || [], items: o.items || [], premium: !!o.premium,
    admin: own(o, 'admin') ? o.admin : { id: '76561190000000000', name: 'Admin' },
    visitor: o.visitor || null, bridgeNeeds: o.bridgeNeeds || { ok: true, needs: [] }, mapView: o.mapView || null,
    gameCommands: (o.gameCommands || []).map((c) => String(c && c.name ? c.name : c).replace(/^#/, '').toLowerCase()),
    mapVerdicts: o.mapVerdicts || {}, hosts: Object.assign({ openPlayer: true, openPlayerAdmin: true, openEntityAdmin: true,
      openPlayerOnMap: true, glItemPreview: true, openItemPicker: true, openRecordCard: true, openMapPicker: true, map: true, showTab: true, settingsForm: true }, o.hosts || {}),
    answers: Object.assign({ confirm: true, pickItem: null, pickVehicle: null, pickPlayer: null, pickOnMap: null, pickBase: null, pickChannel: null }, o.answers || {}),
    // What the plugin kit's status block and game gate read: the server and the bridge, both up unless a test says not.
    game: Object.assign({ server: true, bridge: true }, o.game || {}),
  };
  const S = { o, fx, lang: o.locale || o.lang || 'en', calls: [], fetchLog: [], unanswered: [], logs: [], warnings: [], errors: [],
    thrown: [], generic: [], stale: [], meta: {}, locales: {} };
  S.reg = {
    SSA: { tabs: [], replaces: {}, ready: [], mounts: [], sections: [], playerActions: [], entityActions: [], cardSections: {},
      layers: [], mapView: [], mapContext: [], commands: {}, menus: [], toasts: [], modals: [], css: [], services: {}, sockets: {},
      opened: [], pickers: [], refreshes: 0, needsApplied: [] },
    FC: { tabs: [], mounts: [], replaces: {}, ready: [], css: [], services: {}, toasts: [], modals: [], go: [], blocks: [], mapLayers: [] },
  };
  const pages = { SSA: makePage(S, 'SSA', '/admin/'), FC: makePage(S, 'FC', '/') };
  pages.SSA.api = build(S, pages.SSA, ssaImpl(S, pages.SSA));
  pages.FC.api = build(S, pages.FC, fcImpl(S, pages.FC));
  pages.SSA.win.SSA = pages.SSA.api;
  pages.FC.win.FC = pages.FC.api;

  const nsOf = (file, ns) => ns || (/[\\/]fc[\\/][^\\/]*$/.test(String(file)) ? 'FC' : 'SSA');
  const mock = {
    SSA: pages.SSA.api, FC: pages.FC.api, window: pages.SSA.win, document: pages.SSA.doc, fcWindow: pages.FC.win, fcDocument: pages.FC.doc,
    calls: S.calls, fetchLog: S.fetchLog, unanswered: S.unanswered, logs: S.logs, warnings: S.warnings, errors: S.errors,
    generic: S.generic, stale: S.stale, registered: S.reg, reply,
    get thrown() { return S.thrown.concat(pages.SSA.doc._errors, pages.FC.doc._errors); },
    // Run a plugin's script the way the panel does: as that plugin, in the page's global scope.
    load(file, ns) {
      const P = pages[nsOf(file, ns)];
      const dir = o.pluginDir || pluginDirOf(file);
      const json = (dir && readJson(path.join(dir, 'plugin.json'))) || {};
      const pid = o.plugin || json.id || path.basename(dir || 'plugin');
      S.meta[pid] = { dir, json, name: json.name || pid };
      const prev = P.active;
      P.active = pid;
      try { vm.runInContext(fs.readFileSync(file, 'utf8'), P.ctx, { filename: String(file) }); return true; }
      catch (e) { S.thrown.push(e); P.console.error('[' + P.ns + '] failed to load plugin script: ' + pid, e); return false; }
      finally { P.active = prev; }
    },
    // The panel finished loading: every ready() runs, as its plugin.
    boot(ns) {
      for (const n of ns ? [ns] : ['SSA', 'FC']) {
        const P = pages[n];
        if (P.booted) continue;
        P.booted = true;
        S.reg[n].ready.forEach((r) => P.withCtx(r.pluginId, () => r.fn(P.api)));
        // FC.on('site', fn) hears the site once every plugin has loaded, fetched only when somebody listens, as on the real page.
        if (n === 'FC' && P.bus.has('site')) fcSiteGet(P, '').then((s) => P.bus.emit('site', s), () => {});
      }
      return mock;
    },
    renderTab(id, ns) { return (ns === 'FC' ? renderFcTab : renderSsaTab)(S, pages[ns === 'FC' ? 'FC' : 'SSA'], id); },
    open(pid) { return openPlugin(S, pages.SSA, pid); },
    renderBlock(type, set, ctx) { return renderFcBlock(S, pages.FC, type, set, ctx); },
    drawMapLayer(id, kind) { return drawFcMapLayer(S, pages.FC, id, kind); },
    runMounts(anchor, ns) { return runMounts(S, pages[ns === 'FC' ? 'FC' : 'SSA'], anchor); },
    sections(anchor) { return pages.SSA.viewSections(anchor); },
    cardSections(kind, marker) { return pages.SSA.cardSectionsFor(kind, marker); },
    actionsFor(kind, entity) { return pages.SSA.actionsFor(kind, entity); },
    runCommand(verb, line) { return pages.SSA.conRun(verb, line); },
    socketEmit(evt, data) {
      (S.reg.SSA.sockets[evt] || []).slice().forEach((s) => pages.SSA.withCtx(s.pluginId, () => s.fn(data)));
    },
    hash(h, ns) { pages[ns === 'FC' ? 'FC' : 'SSA'].win.location.hash = h; },
    runTimers() { return pages.SSA.win._runTimers() + pages.FC.win._runTimers(); },
    async settle(rounds) { for (let i = 0; i < (rounds || 12); i++) await new Promise((r) => setImmediate(r)); return mock; },
  };
  return mock;
}

function makePage(S, ns, pathname) {
  const doc = new Document();
  const win = makeWindow(doc, { pathname, hash: S.o.hash, locale: S.lang });
  for (const m of ['addEventListener', 'removeEventListener', 'dispatchEvent']) win[m] = win[m].bind(win);
  const P = { ns, doc, win, active: null, booted: false, store: {} };
  const rec = (list, level) => function () {
    const args = Array.prototype.slice.call(arguments);
    list.push(fmt(args));
    if (level === 'error') args.filter(isErr).forEach((e) => S.thrown.push(e));
    if (S.o.echo) console[level]('[mock ' + ns + ']', ...args);
  };
  P.console = { log: rec(S.logs, 'log'), info: rec(S.logs, 'info'), debug: rec(S.logs, 'debug'), warn: rec(S.warnings, 'warn'),
    error: rec(S.errors, 'error'), trace() {}, group() {}, groupEnd() {}, table() {}, assert() {} };
  win.console = P.console;
  win.fetch = makeFetch(S, P);
  P.ctx = vm.createContext(win);
  P.curId = () => P.active || '_';
  P.withCtx = (id, fn) => {
    const prev = P.active;
    P.active = id;
    try {
      const r = fn();
      if (r && typeof r.then === 'function') r.then(null, (e) => P.console.error('[' + ns + '] plugin "' + id + '" error:', e));
      return r;
    } catch (e) { P.console.error('[' + ns + '] plugin "' + id + '" error:', e); return undefined; }
    finally { P.active = prev; }
  };
  P.asPlugin = (id, fn) => { const prev = P.active; P.active = id; try { return fn(); } finally { P.active = prev; } };
  P.t = (key, fb, vars) => translate(S, P, key, fb, vars);
  P.el = makeEl(doc);
  return P;
}

function makeEl(doc) {
  return function el(tag, props, kids) {
    const e = doc.createElement(tag);
    if (props) Object.keys(props).forEach((k) => {
      const v = props[k];
      if (k === 'class' || k === 'className') e.className = v;
      else if (k === 'html') e.innerHTML = v;
      else if (k === 'text') e.textContent = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
      else if (k.indexOf('on') === 0 && typeof v === 'function') e.addEventListener(k.slice(2).toLowerCase(), v);
      else if (v != null) e.setAttribute(k, v);
    });
    (Array.isArray(kids) ? kids : (kids != null ? [kids] : [])).forEach((c) => {
      if (c == null) return;
      e.appendChild(typeof c === 'string' ? doc.createTextNode(c) : c);
    });
    if (String(tag).toLowerCase() === 'button' && e.getAttribute('title') && !e.getAttribute('aria-label') && !String(e.textContent).trim()) {
      e.setAttribute('aria-label', e.getAttribute('title'));
    }
    return e;
  };
}

// Plugin strings: the test's own, i18n.add(), then each loaded plugin's <web.i18n>/<lang>.json, then English.
function localeFile(S, m, lang) {
  const key = m.dir + '|' + lang;
  if (!own(S.locales, key)) {
    const rel = (m.json.web && m.json.web.i18n) || 'web/i18n';
    S.locales[key] = m.dir ? readJson(path.join(m.dir, 'payload', rel, lang + '.json')) : null;
  }
  return S.locales[key];
}
function translate(S, P, key, fb, vars) {
  const files = (lang) => {
    for (const pid of Object.keys(S.meta)) { const f = localeFile(S, S.meta[pid], lang); if (f && typeof f[key] === 'string') return f[key]; }
    return null;
  };
  let v = S.o.strings && typeof S.o.strings[key] === 'string' ? S.o.strings[key] : null;
  if (v == null) v = (P.store[S.lang] || {})[key];
  if (v == null) v = files(S.lang);
  if (v == null) v = (P.store.en || {})[key];
  if (v == null) v = files('en');
  if (v == null) v = fb != null ? fb : key;
  return fill(v, vars);
}

function makeFetch(S, P) {
  const lookup = (req) => {
    const r = S.o.routes || {};
    for (const k of [req.method + ' ' + req.rel, req.rel, req.method + ' ' + req.path, req.path]) if (own(r, k)) return { hit: true, v: r[k] };
    return { hit: false };
  };
  const builtin = (req) => {
    const p = req.path; const fx = S.fx;
    if (p === '/api/bridge/players') return { ok: true, players: fx.players };
    if (p === '/api/item-info') { const want = String(req.query.codes || '').split(',').filter(Boolean); return { ok: true, items: fx.items.filter((i) => want.indexOf(i.code) >= 0) }; }
    if (p === '/api/public/items') {
      const q = String(req.query.q || '').toLowerCase();
      return { ok: true, items: fx.items.filter((i) => (!i.domain || !req.query.domain || i.domain === req.query.domain)
        && (String(i.code).toLowerCase().indexOf(q) >= 0 || String(i.name || '').toLowerCase().indexOf(q) >= 0)) };
    }
    const m = p.match(/^\/api\/plugins\/([^/]+)\/bridge-needs(\/apply)?$/);
    if (m && m[2]) { S.reg.SSA.needsApplied.push({ plugin: decodeURIComponent(m[1]), body: req.body }); return { ok: true, applied: (req.body && req.body.only) || [] }; }
    if (m) return fx.bridgeNeeds;
    if (/^\/api\/plugin-host\/ui\/used\//.test(p)) return { ok: true };
    if (p === '/api/public/site' && S.o.site) return S.o.site;
    const sp = p.match(/^\/api\/public\/site\/pages\/([^/]+)$/);
    if (sp && S.o.sitePages) { const pg = S.o.sitePages[decodeURIComponent(sp[1])]; return pg || reply(404, { error: 'not_found' }); }
    return undefined;
  };
  return async function fetch(url, init) {
    init = init || {};
    const u = new URL(String(url), 'http://localhost');
    const method = String(init.method || 'GET').toUpperCase();
    let body = init.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { /* a text body stays text */ } }
    const m = u.pathname.match(/^\/api\/plugin-(?:host|public)\/([^/]+)(\/.*)?$/);
    const req = { ns: P.ns, method, url: u.pathname + u.search, path: u.pathname, rel: m ? (m[2] || '/') : null,
      plugin: m ? decodeURIComponent(m[1]) : null, query: Object.fromEntries(u.searchParams), body, headers: Object.assign({}, init.headers) };
    S.fetchLog.push(req);
    if (typeof S.o.fetch === 'function') return S.o.fetch(String(url), init, req);
    const hit = lookup(req);
    let v = hit.hit ? hit.v : builtin(req);
    if (typeof v === 'function') v = await v(req);
    if (isErr(v)) throw new TypeError('Failed to fetch');
    if (v === undefined && !hit.hit) { S.unanswered.push(req); v = reply(404, { error: 'not_found' }); }
    return toResponse(v);
  };
}

// The namespace object, shaped by SURFACE: every function records its call, then runs its impl.
function build(S, P, impl) {
  const root = {};
  const surface = SURFACE[P.ns];
  for (const p of Object.keys(surface)) {
    const d = surface[p];
    const parts = p.split('.'); const key = parts.pop();
    const holder = parts.reduce((x, k) => x[k], root);
    if (d === 'object') holder[key] = {};
    else if (Array.isArray(d)) holder[key] = d[1];
    else {
      let fn = impl[p];
      if (typeof fn !== 'function') { S.generic.push(P.ns + '.' + p); fn = () => undefined; }
      holder[key] = recorder(S, P, p, fn, d);
    }
  }
  Object.keys(impl).forEach((p) => { if (!own(surface, p)) S.stale.push(P.ns + '.' + p); });
  return root;
}
function recorder(S, P, name, fn, arity) {
  const w = function () {
    S.calls.push({ ns: P.ns, name, plugin: P.active, args: Array.prototype.slice.call(arguments) });
    return fn.apply(this, arguments);
  };
  Object.defineProperty(w, 'length', { value: arity });
  Object.defineProperty(w, 'name', { value: name.split('.').pop() });
  return w;
}

function injectCss(S, P, key, css) {
  const id = (P.ns === 'FC' ? 'fc-css-' : 'ssa-css-') + key;
  let st = P.doc.getElementById(id);
  if (!st) { st = P.doc.createElement('style'); st.id = id; P.doc.head.appendChild(st); }
  st.textContent = String(css);
  S.reg[P.ns].css.push({ plugin: P.active, key, css: String(css) });
}

function openModal(S, P, o, pre) {
  o = o || {};
  const el = P.el; const doc = P.doc;
  const title = String(o.title || '');
  const ov = el('div', { class: pre + '-ov' });
  const dlg = el('div', { class: pre + '-dlg', role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
  const hd = el('div', { class: pre + '-dlg-hd', html: '<span>' + escHtml(title) + '</span>' });
  const x = el('button', { type: 'button', class: pre + '-dlg-x', title: P.t('common.close', 'Close'), text: '✕' });
  hd.appendChild(x);
  const bd = el('div', { class: pre + '-dlg-bd' });
  if (o.body && o.body.nodeType) bd.appendChild(o.body); else if (o.body != null) bd.innerHTML = String(o.body);
  const ft = el('div', { class: pre + '-dlg-ft' });
  let open = true;
  const onKey = (e) => { if (e.key === 'Escape' && o.dismissable !== false && entry === S.reg[P.ns].modals.filter((m) => m.isOpen()).pop()) close(); };
  const close = () => {
    if (!open) return;
    open = false; ov.remove(); doc.removeEventListener('keydown', onKey);
    if (typeof o.onClose === 'function') o.onClose();
  };
  (o.actions || []).forEach((a) => {
    const b = el('button', { type: 'button', class: pre + '-btn' + (a.primary ? ' primary' : ''), text: String(a.label || '') });
    b.addEventListener('click', () => { let keep; try { keep = a.run ? a.run() : false; } catch (e) { P.console.error(e); } if (!keep) close(); });
    ft.appendChild(b);
  });
  x.addEventListener('click', close);
  ov.addEventListener('click', (e) => { if (e.target === ov && o.dismissable !== false) close(); });
  doc.addEventListener('keydown', onKey);
  dlg.appendChild(hd); dlg.appendChild(bd); if (ft.childNodes.length) dlg.appendChild(ft);
  ov.appendChild(dlg); doc.body.appendChild(ov);
  const entry = { plugin: P.active, title, el: dlg, body: bd, close, isOpen: () => open };
  S.reg[P.ns].modals.push(entry);
  return { close, el: dlg, body: bd };
}
function openConfirm(S, P, msg, o, pre, labels) {
  o = o || {};
  return new Promise((resolve) => {
    const m = openModal(S, P, { title: o.title || labels.title, body: '<p>' + escHtml(msg) + '</p>', onClose: () => resolve(false),
      actions: [{ label: o.cancelLabel || labels.cancel, run: () => { resolve(false); } },
        { label: o.okLabel || labels.ok, primary: true, run: () => { resolve(true); } }] }, pre);
    const want = typeof S.fx.answers.confirm === 'function' ? S.fx.answers.confirm(msg, o) : S.fx.answers.confirm;
    if (want === true || want === false) {
      queueMicrotask(() => { const btns = m.el.querySelectorAll('.' + pre + '-dlg-ft button'); const b = btns[want ? 1 : 0]; if (b) b.click(); });
    }
  });
}

function svgIcon(P, id, cls) {
  const s = P.doc.createElement('span');
  s.innerHTML = '<svg class="ico' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><use href="#i-' + String(id).replace(/^i-/, '') + '"/></svg>';
  return s.firstChild;
}

function gateOk(S, P, def) {
  if (def.premium && !S.fx.premium) return false;
  const a = S.fx.admin;
  if (def.permission && a && !a.isDefault && (a.permissions || []).indexOf(def.permission) < 0) return false;
  if (typeof def.when === 'function') { try { return !!P.asPlugin(def.pluginId, def.when); } catch (e) { return false; } }
  return true;
}
function renderSsaTab(S, P, id) {
  const t = S.reg.SSA.tabs.filter((x) => x.id === id).pop();
  if (!t || !gateOk(S, P, t)) return null;
  const host = P.el('div', { class: 'pl-ws-body' });
  P.doc.body.appendChild(host);
  P.withCtx(t.pluginId, () => t.render(host));
  return host;
}
function openPlugin(S, P, pid) {
  const box = P.el('div', { class: 'pl-ws' });
  P.doc.body.appendChild(box);
  const tabs = S.reg.SSA.tabs.filter((t) => t.pluginId === pid && gateOk(S, P, t)).sort((a, b) => (a.order || 0) - (b.order || 0));
  if (!tabs.length) { box.appendChild(P.el('div', { class: 'pl-ws-empty', text: P.t('plugins.noUi', 'This plugin has no screens to show.') })); return box; }
  const body = P.el('div', { class: 'pl-ws-body' });
  const show = (t) => { body.innerHTML = ''; P.withCtx(t.pluginId, () => t.render(body)); };
  if (tabs.length > 1) {
    box.appendChild(P.el('div', { class: 'pl-ws-nav' }, tabs.map((t) => P.el('button', { type: 'button', class: 'pl-ws-tab', text: t.label, onclick: () => show(t) }))));
  }
  box.appendChild(body);
  show(tabs[0]);
  return box;
}
function renderFcTab(S, P, id) {
  const t = S.reg.FC.tabs.filter((x) => x.id === id).pop();
  if (!t) return null;
  let view = P.doc.getElementById('view-' + id);
  if (!view) { view = P.el('div', { id: 'view-' + id, class: 'view' }); P.doc.body.appendChild(view); }
  P.withCtx(t.pluginId, () => t.render(view));
  return view;
}
// A text setting in the reader's language, as the page's ctx.text(map) picks it: the reader's, then English, then any.
function fcPageText(S, map) {
  const m = map && typeof map === 'object' ? map : {};
  for (const k of [S.lang, 'en']) if (typeof m[k] === 'string' && m[k].trim()) return m[k];
  const any = Object.keys(m).find((k) => typeof m[k] === 'string' && m[k].trim());
  return any ? m[any] : '';
}
// One site block (`p-<plugin>-<id>`, or the block id alone) drawn with the owner's `set`, as the page calls it: the
// visitor's first draw, motion allowed, outside the builder. `opts` overrides any of those ctx fields.
function renderFcBlock(S, P, type, set, opts) {
  const b = S.reg.FC.blocks.filter((x) => x.type === type || x.id === type).pop();
  if (!b) return null;
  const el = P.el('div', { class: 'fcb-plugin', 'data-type': b.type });
  P.doc.body.appendChild(el);
  const ctx = Object.assign({ lang: S.lang, t: P.t, text: (map) => fcPageText(S, map), first: true, still: false, editing: false,
    data: {}, value: () => null }, opts || {}, { api: fcClientFor(P, b.plugin), plugin: b.plugin });
  P.withCtx(b.plugin, () => b.render(el, set || {}, ctx));
  return el;
}
// One FC.map.layers draw into a fresh box, over the `world` fixture's box: by default the island's calibration as
// the live map hands it, in cm, with min above max on both axes (the image's left and top are the world's +X and +Y).
function drawFcMapLayer(S, P, id, kind) {
  const L = S.reg.FC.mapLayers.filter((x) => x.id === id || x.key === id).pop();
  const k = String(kind || 'zones');
  if (!L || (L.maps && L.maps.indexOf(k) < 0)) return null;
  const w = Object.assign({ minX: 619200, maxX: -904800, minY: 619200, maxY: -904800 }, S.o.world || {});
  const el = P.el('div', { class: 'map-ovl', 'data-ovl': L.key });
  P.doc.body.appendChild(el);
  const map = { kind: k, plugin: L.plugin, lang: S.lang, world: w,
    pos: (x, y) => ({ left: ((Number(x) - w.minX) / (w.maxX - w.minX)) * 100, top: ((Number(y) - w.minY) / (w.maxY - w.minY)) * 100 }),
    size: (cm) => (Number(cm) / Math.abs(w.maxX - w.minX)) * 100, px: (n) => 'calc(' + (Number(n) || 0) + 'px * var(--mz, 1))',
    patch: (node, html) => { node.innerHTML = String(html == null ? '' : html); },
    esc: (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;') };
  P.withCtx(L.plugin, () => L.draw(el, map));
  return el;
}
function runMounts(S, P, anchor) {
  let target = P.doc.getElementById(anchor + '-screen') || P.doc.getElementById(anchor);
  if (!target) { target = P.el('div', { id: anchor + '-screen' }); P.doc.body.appendChild(target); }
  const pre = P.ns === 'FC' ? 'fc' : 'ssa';
  return S.reg[P.ns].mounts.filter((m) => m.anchor === anchor).map((m) => {
    if (m.when && !P.asPlugin(m.pluginId, m.when)) { if (m.node) m.node.remove(); m.node = null; return null; }
    if (m.node && m.node.parentNode) return m.node;
    const node = P.el('div', { class: pre + '-mount' });
    node.setAttribute('data-' + pre + '-plugin', m.pluginId);
    target.appendChild(node);
    m.node = node;
    P.withCtx(m.pluginId, () => m.render(node));
    return node;
  }).filter(Boolean);
}
function resolveTarget(P, t) { return t && t.nodeType ? t : (t ? P.doc.getElementById(t + '-screen') || P.doc.getElementById(t) : null); }
function mountInto(P, target, content) {
  const t = resolveTarget(P, target);
  if (!t) return null;
  const node = (content && content.nodeType) ? content : P.el('div', { html: String(content == null ? '' : content) });
  t.appendChild(node);
  return node;
}
function toEntry(P, def) {
  if (!def) return null;
  return { label: def.label, icon: def.icon, danger: !!def.danger, disabled: !!def.disabled, submenu: def.submenu,
    key: (typeof def.key === 'string' && def.key && def.__pid) ? 'plugin:' + def.__pid + ':' + def.key.slice(0, 64) : undefined,
    run: typeof def.run === 'function' ? () => { P.withCtx(def.__pid, def.run); } : undefined };
}
function collectActions(P, fns, args) {
  const out = [];
  fns.forEach((rec) => P.withCtx(rec.pluginId, () => {
    const r = rec.fn.apply(null, args);
    (Array.isArray(r) ? r : (r ? [r] : [])).forEach((d) => { if (d) { d.__pid = rec.pluginId; const e = toEntry(P, d); if (e) out.push(e); } });
  }));
  return out;
}

// ── the members: what each SSA and FC function does in the mock ──
const UNRESOLVED_SSA = 'this plugin called SSA.api() from asynchronous code, where the SDK no longer knows which plugin is asking. '
  + 'Capture a client with SSA.apiClient() while the plugin is loading, and call that instead.';
const UNRESOLVED_FC = 'this plugin called FC.apiClient() from asynchronous code. Call it while the plugin is loading and keep the client.';
const enc = encodeURIComponent;
const sub = (p) => (String(p).charAt(0) === '/' ? String(p) : '/' + String(p));

function bodyInit(P, opts) {
  const init = Object.assign({ credentials: 'same-origin' }, opts || {});
  if (init.body && typeof init.body === 'object' && !(init.body instanceof P.win.FormData)) {
    init.headers = Object.assign({ 'Content-Type': 'application/json' }, init.headers || {});
    init.body = JSON.stringify(init.body);
  }
  return init;
}
function readBody(r, soft) {
  const json = /json/.test(r.headers.get('content-type') || '');
  if (!soft) return json ? r.json() : r.text();
  return json ? r.json().catch(() => ({})) : r.text().catch(() => '');
}
function unresolved(P, reason) { return Object.assign(new P.Err('plugin_unresolved'), { code: 'plugin_unresolved', status: 0, reason }); }

function ssaFetch(P, id, p, opts) {
  if (!id || id === '_') return Promise.reject(unresolved(P, UNRESOLVED_SSA));
  return P.win.fetch('/api/plugin-host/' + enc(id) + sub(p), bodyInit(P, opts)).then((r) => readBody(r, true).then((body) => {
    if (r.ok) return body;
    const b = body && typeof body === 'object' ? body : {};
    const code = String(b.error || '');
    const err = new P.Err(code || 'HTTP ' + r.status);
    err.status = r.status;
    err.code = code || (r.status === 401 ? 'session_expired' : 'http_' + r.status);
    err.expired = r.status === 401;
    if (typeof b.reason === 'string' && b.reason) err.reason = b.reason;
    err.body = body;
    throw err;
  })).catch((e) => {
    if (e && typeof e === 'object' && e.status == null) { e.status = 0; e.code = e.code || 'network'; }
    throw e;
  });
}
function fcRaw(P, id, p, opts) {
  return P.win.fetch('/api/plugin-public/' + enc(id) + sub(p), bodyInit(P, opts))
    .then((r) => readBody(r, false).then((body) => ({ ok: r.ok, status: r.status, body })));
}
function fcClientFor(P, id) {
  return function (p, opts) {
    if (!id || id === '_') return Promise.reject(unresolved(P, UNRESOLVED_FC));
    return fcRaw(P, id, p, opts).then((x) => {
      if (x.ok) return x.body;
      const b = x.body && typeof x.body === 'object' ? x.body : {};
      const code = String(b.error || '');
      const err = new P.Err(code || 'HTTP ' + x.status);
      err.status = x.status;
      err.code = code || (x.status === 401 ? 'login_required' : 'http_' + x.status);
      if (typeof b.reason === 'string' && b.reason) err.reason = b.reason;
      err.body = x.body;
      throw err;
    }, (e) => { throw Object.assign(new P.Err('network'), { code: 'network', status: 0, cause: e }); });
  };
}
function fcSiteGet(P, p) {
  return P.win.fetch('/api/public/site' + p, { credentials: 'same-origin' }).then((r) => readBody(r, false).then((b) => {
    if (r.ok) return b;
    const code = (b && b.error) || 'http_' + r.status;
    throw Object.assign(new P.Err((b && b.error) || 'HTTP ' + r.status), { status: r.status, code });
  }));
}
function getJson(P, url, init) { return P.win.fetch(url, Object.assign({ credentials: 'same-origin' }, init || {})).then((r) => r.json()); }

function makeBus(P) {
  const bus = {};
  return {
    on(evt, fn) {
      const l = bus[evt] || (bus[evt] = []);
      l.push(fn);
      return () => { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); };
    },
    emit(evt, payload) { (bus[evt] || []).slice().forEach((f) => { try { f(payload); } catch (e) { P.console.error(e); } }); },
    has(evt) { return !!(bus[evt] && bus[evt].length); },
  };
}
function addI18n(P, lang, dict) {
  if (!lang || !dict || typeof dict !== 'object') return;
  P.store[lang] = Object.assign(P.store[lang] || {}, dict);
}
function setTokens(S, P, seq, map, o) {
  const sel = (o && o.selector) || ':root';
  const css = sel + '{' + Object.keys(map || {}).map((k) => k + ':' + map[k]).join(';') + '}';
  injectCss(S, P, P.curId() + '-tokens' + (o && o.selector ? '-' + (seq.n++) : ''), css);
}
function registerTab(P, list, opts, ssa) {
  if (!opts || !opts.id) return;
  const t = { pluginId: P.curId(), id: String(opts.id), label: opts.label || opts.id, icon: opts.icon || null, order: opts.order,
    render: typeof opts.render === 'function' ? opts.render : () => {}, realized: false };
  if (ssa) Object.assign(t, { permission: opts.permission || null, premium: !!opts.premium, when: opts.when || null, renderedOnce: false });
  list.push(t);
}
function viewMount(P, list, anchor, render, o) {
  const rec = { pluginId: P.curId(), anchor, render, when: (o && o.when) || null, node: null };
  list.push(rec);
  return () => { if (rec.node) rec.node.remove(); rec.node = null; rec.render = () => {}; };
}
function readyFn(P, list, fn) {
  const r = { pluginId: P.curId(), fn };
  list.push(r);
  if (P.booted) P.withCtx(r.pluginId, () => r.fn(P.api));
}
function routeClient(P) {
  const id = P.curId(); const loc = P.win.location;
  const base = '#plugins/p/' + enc(id);
  const subOf = (h) => (h === base ? '' : (h.indexOf(base + '/') === 0 ? h.slice(base.length + 1) : null));
  const fns = [];
  let last = subOf(loc.hash);
  const check = () => {
    const s = subOf(loc.hash);
    if (s === null) { last = null; return; }
    if (s === last) return;
    last = s;
    fns.slice().forEach((f) => P.withCtx(id, () => f(s)));
  };
  P.win.addEventListener('hashchange', check);
  P.win.addEventListener('popstate', check);
  return {
    href: (s) => base + (s ? '/' + String(s) : ''),
    get: () => { const s = subOf(loc.hash); return s === null ? '' : s; },
    go(s, o) {
      const want = base + (s ? '/' + String(s) : '');
      last = s ? String(s) : '';
      if (loc.hash === want) return;
      try { P.win.history[o && o.replace ? 'replaceState' : 'pushState'](null, '', loc.pathname + loc.search + want); } catch (e) { /* no history */ }
    },
    onChange(fn) { if (typeof fn === 'function') fns.push(fn); },
  };
}
function ssaApiError(err, fallback) {
  if (!err) return fallback || 'That did not work.';
  if (typeof err.reason === 'string' && err.reason) return err.reason.charAt(0).toUpperCase() + err.reason.slice(1);
  if (err.expired || err.status === 401) return 'Your session has expired — sign in again, then reload this page.';
  if (err.status === 403) return 'This account is not allowed to do that.';
  if (err.code === 'plugin_unresolved') return 'This plugin asked the panel for data without saying who it was. That is a bug in the plugin, not something you have set.';
  if (err.status === 404) return 'The manager has no such route. This plugin\'s backend is not running, or it is a version older than this screen.';
  if (err.status >= 500) return 'The manager could not complete that. Its log has the reason.';
  if (!err.status) return 'Could not reach the manager. It may have stopped, or the connection dropped.';
  const code = String(err.code || err.message || '').replace(/_/g, ' ').trim();
  return code ? ('The manager refused that: ' + code + '.') : (fallback || 'That did not work.');
}

function ssaImpl(S, P) {
  P.Err = vm.runInContext('Error', P.ctx);
  const bus = makeBus(P); P.bus = bus;
  const R = S.reg.SSA; const fx = S.fx; const el = P.el; const T = (k, fb, v) => P.t(k, fb, v);
  const seq = { n: 0 };
  const opened = (what, args) => { R.opened.push({ plugin: P.active, what, args: Array.prototype.slice.call(args) }); };
  const can = (h) => !!fx.hosts[h];
  const impl = {
    ready: (fn) => readyFn(P, R.ready, fn),
    registerTab: (opts) => registerTab(P, R.tabs, opts, true),
    'views.mount': (anchor, render, o) => viewMount(P, R.mounts, anchor, render, o),
    'views.replace': (tabId, render) => { R.replaces[String(tabId)] = { pluginId: P.curId(), render, done: false }; },
    'views.section': (anchor, opts) => viewSection(S, P, P.curId(), anchor, opts),
    'actions.player': (fn) => { R.playerActions.push({ pluginId: P.curId(), fn }); },
    'actions.entity': (kind, fn) => { R.entityActions.push({ pluginId: P.curId(), kind: kind || null, fn }); },
    el: (tag, props, kids) => el(tag, props, kids),
    toast: (msg, kind) => { R.toasts.push({ plugin: P.active, msg: String(msg), kind: kind === 'error' || kind === 'err' ? 'err' : 'ok' }); },
    modal: (o) => openModal(S, P, o, 'ssa'),
    confirm: (msg, o) => openConfirm(S, P, msg, o, 'ssa', { title: T('dlg.confirmTitle', 'Confirm'), cancel: T('dlg.cancel', 'Cancel'), ok: T('dlg.ok', 'OK') }),
    menu: (title, entries, opts) => { R.menus.push({ plugin: P.active, anchor: title, items: entries, opts: opts || {} }); },
    mount: (target, content) => mountInto(P, target, content),
    'theme.setTokens': (map, o) => setTokens(S, P, seq, map, o),
    'theme.injectCss': (css) => injectCss(S, P, P.curId() + '-c' + (seq.n++), css),
    'i18n.add': (lang, dict) => addI18n(P, lang, dict),
    'i18n.override': (lang, dict) => addI18n(P, lang, dict),
    t: (key, fb, vars) => P.t(key, fb, vars),
    lang: () => S.lang,
    api: (p, opts) => ssaFetch(P, P.curId(), p, opts),
    apiClient: () => { const id = P.curId(); return (p, opts) => ssaFetch(P, id, p, opts); },
    'route.client': () => routeClient(P),
    apiError: (err, fallback) => ssaApiError(err, fallback),
    on: (evt, fn) => bus.on(evt, fn),
    emit: (evt, payload) => bus.emit(evt, payload),
    'socket.on': (evt, fn) => { (R.sockets[evt] || (R.sockets[evt] = [])).push({ pluginId: P.curId(), fn }); },
    provide: (name, api) => { R.services[name] = { pluginId: P.curId(), api }; },
    consume: (name) => (R.services[name] ? R.services[name].api : null),
    premium: () => !!fx.premium,
    admin: () => fx.admin || null,
    me: () => {
      const a = fx.admin;
      if (!a || typeof a !== 'object') return null;
      try { return { id: a.id == null ? null : String(a.id), name: a.name == null ? '' : String(a.name) }; } catch (e) { return null; }
    },
    refreshGates: () => { R.refreshes++; },
    icon: (id, cls) => svgIcon(P, id, cls),
    'cell.player': (name, steamId) => cellPlayer(P, fx, opened, name, steamId),
    'cell.location': (x, y, z) => cellLocation(P, fx, opened, x, y, z),
    'cell.item': (code, label) => cellItem(P, fx, opened, code, label),
    'cell.tag': (text, kind) => el('span', { class: tagClass(kind) }, text == null ? '' : String(text)),
    table: (opts) => nativeTable(P, opts || {}),
    openPlayer: function () { if (can('openPlayer')) opened('openPlayer', arguments); },
    openPlayerAdmin: function () { if (can('openPlayerAdmin')) opened('openPlayerAdmin', arguments); },
    openEntityAdmin: function () { if (can('openEntityAdmin')) opened('openEntityAdmin', arguments); return Promise.resolve(can('openEntityAdmin')); },
    showOnMap: function () { if (can('openPlayerOnMap')) opened('showOnMap', arguments); },
    itemPreview: function () { if (can('glItemPreview')) opened('itemPreview', arguments); },
    openRecord: (code, opts) => { if (can('openRecordCard')) opened('openRecord', [code, { domain: (opts && opts.domain) || 'items' }]); },
    showTab: function () { if (can('showTab')) opened('showTab', arguments); },
    settingsForm: (el) => { if (!can('settingsForm')) return Promise.resolve(false); opened('settingsForm', [el]); return Promise.resolve(true); },
    pickItem: (o) => pick(S, P, 'pickItem', o || {}),
    pickVehicle: (o) => pick(S, P, 'pickVehicle', Object.assign({ domain: 'vehicles' }, o || {})),
    pickPlayer: (o) => answer(S, P, 'pickPlayer', o || {}, 'openPlayer'),
    // The plugin kit (panel/sdk/kit.js): its save toasts, the status block and the game gate read `fx.game`.
    saved: (detail) => { R.toasts.push({ plugin: P.active, msg: T('sdk.saved', 'Saved'), kind: 'ok', detail: detail ? String(detail) : '' }); },
    notSaved: (why) => {
      const w = why && typeof why === 'object' ? ssaApiError(why) : String(why || '');
      R.toasts.push({ plugin: P.active, msg: T('set.notSaved', 'Not saved. {why}', { why: w }).trim(), kind: 'err' });
    },
    statusBlock: (o) => kitStatus(S, P, o || {}),
    needsGame: (ctrl, o) => kitGate(S, P, ctrl, o || {}),
    pickBase: (o) => { S.reg.SSA.pickers.push({ plugin: P.active, kind: 'pickBase', opts: o || {} }); return answerOf(S, 'pickBase', o || {}).then((v) => (v == null ? null : v)); },
    // The Discord picker in a dialog: the mock has no bot, so `answers.pickChannel` is what the owner chose (null: closed).
    pickChannel: (o) => { S.reg.SSA.pickers.push({ plugin: P.active, kind: 'pickChannel', opts: o || {} }); return answerOf(S, 'pickChannel', o || {}).then((v) => (v == null ? null : v)); },
    onMaster: (node, fn) => masterListen(P, node, fn),
    locText: (o) => locTextEditor(S, P, o || {}),
    imageField: (o) => imageField(P, o || {}),
    pickOnMap: (o) => answer(S, P, 'pickOnMap', o || {}, 'openMapPicker'),
    onlinePlayers: () => getJson(P, '/api/bridge/players').then((d) => (d && d.players) || []).catch(() => []),
    itemInfo: (codes) => {
      const list = (Array.isArray(codes) ? codes : [codes]).filter(Boolean).map(String);
      if (!list.length) return Promise.resolve([]);
      return getJson(P, '/api/item-info?codes=' + enc(list.join(','))).then((d) => (d && d.items) || []);
    },
    searchItems: (q, o) => {
      o = o || {};
      const url = '/api/public/items?domain=' + enc(o.domain || 'items') + '&q=' + enc(q == null ? '' : q) + '&lang=' + enc(S.lang);
      const run = P.win.fetch(url, { credentials: 'same-origin' }).then((r) => {
        if (!r.ok) throw new P.Err('http_' + r.status);
        return r.json();
      }).then((d) => (d && d.items) || []);
      return o.reject ? run : run.catch(() => []);
    },
    'bridgeNeeds.status': () => needs(S, P, P.curId(), null),
    'bridgeNeeds.apply': (only) => needs(S, P, P.curId(), only),
    'bridgeNeeds.client': () => { const id = P.curId(); return { status: () => needs(S, P, id, null), apply: (only) => needs(S, P, id, only) }; },
    'console.command': (def) => conCommand(S, P, def),
  };
  Object.keys(HOST_OF).forEach((k) => { impl[k] = () => can(HOST_OF[k]); });
  Object.assign(impl, mapImpl(S, P));
  Object.assign(impl, pageImpl(S, P));
  P.viewSections = (anchor) => viewSections(S, P, anchor);
  P.cardSectionsFor = (kind, m) => cardSectionsFor(S, P, kind, m);
  P.actionsFor = (kind, entity) => {
    if (kind === 'player') return collectActions(P, R.playerActions, [entity]);
    const mapped = CONSTS.ENTITY_KIND[kind] || kind;
    return collectActions(P, R.entityActions.filter((r) => !r.kind || r.kind === mapped || r.kind === kind), [entity, mapped]);
  };
  P.conRun = (verb, line) => conRun(S, P, verb, line);
  return impl;
}

function needs(S, P, id, only) {
  if (!id || id === '_') return Promise.reject(unresolved(P, UNRESOLVED_SSA));
  const url = '/api/plugins/' + enc(id) + '/bridge-needs';
  if (only === null) return getJson(P, url);
  return getJson(P, url + '/apply', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ only: only || null }) });
}
function answerOf(S, kind, o) { const a = S.fx.answers[kind]; return Promise.resolve(typeof a === 'function' ? a(o) : a); }
// SSA.onMaster as panel/sdk/page.js has it: fn(on) when the master switch of the plugin owning `node` flips, heard as the
// page's `ssa:master` event (a test sends it: document.dispatchEvent(new CustomEvent('ssa:master', { detail: { plugin, on } }))).
function masterListen(P, node, fn) {
  if (typeof fn !== 'function') return () => {};
  let id = P.active;
  const h = (e) => {
    const d = (e && e.detail) || {};
    if (node && node.isConnected === false) { P.doc.removeEventListener('ssa:master', h); return; }
    const w = node && node.closest ? node.closest('[data-ssa-plugin]') : null;
    if (w) id = w.getAttribute('data-ssa-plugin') || id;
    if (d.plugin !== id) return;
    try { fn(!!d.on); } catch (err) { P.console.error('[SSA] plugin "' + id + '": its master listener threw:', err); }
  };
  P.doc.addEventListener('ssa:master', h);
  return () => { P.doc.removeEventListener('ssa:master', h); };
}
// The first fact the kit would name for `needs`, from the mock's `game` option (the server first, as the panel says it).
function kitFact(S, P, needs) {
  const g = S.fx.game;
  if (needs.includes('server') && !g.server) return { kind: 'warn', key: 'server', title: P.t('bridge.reach.stoppedTitle', 'The game server is not running'), sub: P.t('sdk.st.serverSub', 'Start it on the Dashboard.') };
  if (needs.includes('bridge') && !g.bridge) return { kind: 'err', key: 'bridge', title: P.t('bridge.offlineTitle', 'SSA Bridge is offline'), sub: '' };
  return null;
}
function kitStatus(S, P, o) {
  const needs = Array.isArray(o.needs) ? o.needs.map(String) : ['bridge'];
  const box = o.el || P.el('div', { class: 'ssa-status' });
  let state = null;
  const refresh = () => {
    state = kitFact(S, P, needs);
    box.textContent = state ? `${state.title}${state.sub ? ' ' + state.sub : ''}` : '';
    if (state) box.removeAttribute('hidden'); else box.setAttribute('hidden', '');
    return Promise.resolve(state);
  };
  refresh();
  return { el: box, refresh, state: () => state, stop: () => {} };
}
function kitGate(S, P, ctrl, o) {
  if (!ctrl) return { refresh: () => {}, stop: () => {} };
  const refresh = () => {
    const f = kitFact(S, P, o.need === 'server' ? ['server'] : ['server', 'bridge']);
    const why = f ? (f.sub || f.title) : '';
    ctrl.disabled = !!why; ctrl.title = why;
  };
  refresh();
  return { refresh, stop: () => {} };
}
function answer(S, P, kind, o, host) {
  S.reg.SSA.pickers.push({ plugin: P.active, kind, opts: o });
  if (!S.fx.hosts[host]) return Promise.resolve(null);
  return answerOf(S, kind, o).then((v) => (v == null ? null : v));
}
function pick(S, P, kind, o) {
  S.reg.SSA.pickers.push({ plugin: P.active, kind, opts: o });
  if (!S.fx.hosts.openItemPicker) return Promise.resolve(null);
  const norm = (x) => {
    if (x == null) return null;
    if (typeof x === 'string') x = { id: x, name: x };
    const id = String(x.id || x.code || '');
    return { id, code: id, name: x.name || id, image: x.image || null, count: x.count || 1 };
  };
  return answerOf(S, kind, o).then((v) => {
    const out = (o.multi || o.cart) ? (v == null ? null : (Array.isArray(v) ? v : [v]).map(norm).filter(Boolean)) : norm(Array.isArray(v) ? v[0] : v);
    if (out == null) { if (typeof o.onCancel === 'function') o.onCancel(); } else if (typeof o.onPick === 'function') o.onPick(out);
    return out;
  });
}

function tagClass(kind) {
  if (kind === 'ok') return 'gl-tag-ok';
  if (kind === 'bad') return 'gl-tag-bad';
  if (kind === 'warn') return 'gl-tag-2';
  if (kind === 'muted' || kind == null) return 'gl-dim';
  return 'gl-tag-' + (Math.abs(Number(kind) || 0) % 6);
}
function cellPlayer(P, fx, opened, name, steamId) {
  const doc = P.doc; const el = P.el;
  if (!(fx.hosts.openPlayer && (name || steamId))) {
    const f = doc.createDocumentFragment();
    f.appendChild(doc.createTextNode(String(name || steamId || P.t('sdk.playerUnknown', 'Unknown player'))));
    if (name && steamId) { f.appendChild(doc.createTextNode(' ')); f.appendChild(el('span', { class: 'gl-sid gl-dim' }, String(steamId))); }
    return f;
  }
  const a = el('a', { href: '#', class: 'gl-player' + (name ? '' : ' gl-sid') }, [svgIcon(P, 'user', 'gl-ic'), String(name || steamId)]);
  a.addEventListener('click', (e) => {
    e.preventDefault();
    if (name || /^\d{17}$/.test(String(steamId || ''))) opened('openPlayer', [name, steamId]); else opened('openPlayerAdmin', [steamId]);
  });
  if (!(name && steamId)) return a;
  const f = doc.createDocumentFragment();
  f.appendChild(a); f.appendChild(doc.createTextNode(' ')); f.appendChild(el('span', { class: 'gl-sid gl-dim' }, String(steamId)));
  return f;
}
function cellLocation(P, fx, opened, x, y, z) {
  if (x == null || y == null) return P.doc.createTextNode('');
  const r = (n) => Math.round(Number(n));
  const label = 'X=' + r(x) + ' Y=' + r(y);
  if (!fx.hosts.openPlayerOnMap) return P.el('span', { class: 'gl-dim' }, label);
  const a = P.el('a', { href: '#', class: 'gl-loc', title: P.t('logv.viewMap', 'Open on the Live Map') }, [svgIcon(P, 'map', 'gl-ic'), label]);
  a.addEventListener('click', (e) => { e.preventDefault(); opened('showOnMap', [r(x), r(y), z == null ? undefined : r(z)]); });
  return a;
}
function cellItem(P, fx, opened, code, label) {
  if (!code) return P.doc.createTextNode(String(label || ''));
  if (!fx.hosts.glItemPreview) return P.doc.createTextNode(String(label || code));
  const a = P.el('a', { href: '#', class: 'gl-item', 'data-code': String(code), title: P.t('logv.itemPreview', 'Preview') }, String(label || code));
  a.addEventListener('click', (e) => { e.preventDefault(); opened('itemPreview', [code]); });
  return a;
}

function nativeTable(P, opts) {
  const el = P.el; const T = (k, fb, v) => P.t(k, fb, v);
  const cols = Array.isArray(opts.columns) ? opts.columns : [];
  const pageSize = Number(opts.pageSize) || 20;
  const st = { q: '', sort: opts.sort ? { key: opts.sort.key, dir: opts.sort.dir || 'asc' } : null, page: 0 };
  const search = el('input', { type: 'text', placeholder: opts.searchPlaceholder || T('common.search', 'Search…'), autocomplete: 'off' });
  const count = el('span', { class: 'roster-count' });
  const bar = el('div', { class: 'roster-bar' }, [el('label', { class: 'player-search' }, [svgIcon(P, 'search'), search]), count]);
  (Array.isArray(opts.toolbar) ? opts.toolbar : []).forEach((n) => { if (n) bar.insertBefore(n, count); });
  if (typeof opts.onRefresh === 'function') {
    bar.appendChild(el('button', { type: 'button', class: 'secondary btn-icon', title: T('common.refresh', 'Refresh'), onclick: () => opts.onRefresh() }, [svgIcon(P, 'refresh')]));
  }
  const thead = el('thead'); const tbody = el('tbody'); const pager = el('div', { class: 'roster-pager' });
  const root = el('div', {}, [bar, el('div', { class: 'table-wrap' }, [el('table', { class: 'data-table' }, [thead, tbody])]), pager]);
  search.addEventListener('input', () => { st.q = search.value.trim().toLowerCase(); st.page = 0; refresh(); });
  thead.addEventListener('click', (e) => {
    const th = e.target && e.target.closest ? e.target.closest('.th-sort') : null;
    if (!th) return;
    const k = th.getAttribute('data-sortkey');
    st.sort = st.sort && st.sort.key === k ? { key: k, dir: st.sort.dir === 'asc' ? 'desc' : 'asc' } : { key: k, dir: 'asc' };
    refresh();
  });
  function head() {
    thead.innerHTML = '';
    thead.appendChild(el('tr', {}, cols.map((c) => {
      if (!c.sort && !c.sortVal) return el('th', { class: c.thClass || null }, String(c.label || ''));
      const on = st.sort && st.sort.key === c.key;
      return el('th', { class: 'th-sort' + (on ? ' active' : ''), 'data-sortkey': c.key, 'aria-sort': on ? (st.sort.dir === 'desc' ? 'descending' : 'ascending') : 'none' },
        [el('button', { type: 'button', class: 'th-sort-btn' }, [el('span', { class: 'th-sort-in' }, [String(c.label || ''), el('span', { class: 'th-arrow', 'aria-hidden': 'true' }, on && st.sort.dir === 'desc' ? '▼' : '▲')])])]);
    })));
  }
  function rows() {
    let list = typeof opts.rows === 'function' ? opts.rows() : opts.rows;
    list = Array.isArray(list) ? list.slice() : [];
    if (st.q && typeof opts.search === 'function') list = list.filter((r) => String(opts.search(r) || '').toLowerCase().indexOf(st.q) >= 0);
    const c = st.sort && cols.filter((x) => x.key === st.sort.key)[0];
    if (c) {
      const val = (r) => (typeof c.sortVal === 'function' ? c.sortVal(r) : r[c.key]);
      list.sort((a, b) => { const x = val(a); const y = val(b); const d = x < y ? -1 : x > y ? 1 : 0; return st.sort.dir === 'desc' ? -d : d; });
    }
    return list;
  }
  function refresh() {
    head();
    const all = rows();
    const pages = Math.max(1, Math.ceil(all.length / pageSize));
    if (st.page >= pages) st.page = pages - 1;
    const from = st.page * pageSize; const page = all.slice(from, from + pageSize);
    tbody.innerHTML = '';
    if (!page.length) {
      const empty = st.q ? T('map.noMatches', 'No matches.') : (typeof opts.empty === 'function' ? opts.empty() : (opts.empty || T('sdk.nothing', 'Nothing to show.')));
      tbody.appendChild(el('tr', {}, [el('td', { class: 'dim', colspan: String(cols.length || 1) }, empty && empty.nodeType ? empty : String(empty))]));
    } else {
      page.forEach((r) => tbody.appendChild(el('tr', {}, cols.map((c) => {
        const v = typeof c.render === 'function' ? c.render(r) : r[c.key];
        return el('td', { class: c.tdClass || null }, [v == null ? '' : (v.nodeType ? v : String(v))]);
      }))));
    }
    count.textContent = T('sdk.rows', '{n} rows', { n: all.length });
    pager.innerHTML = '';
    if (pages <= 1) { pager.className = 'roster-pager hidden'; return; }
    pager.className = 'roster-pager';
    const prev = el('button', { type: 'button', class: 'secondary', text: T('common.prev', '‹ Prev') });
    const next = el('button', { type: 'button', class: 'secondary', text: T('common.next', 'Next ›') });
    prev.disabled = st.page === 0; next.disabled = st.page >= pages - 1;
    prev.addEventListener('click', () => { if (st.page > 0) { st.page--; refresh(); } });
    next.addEventListener('click', () => { if (st.page < pages - 1) { st.page++; refresh(); } });
    pager.appendChild(prev);
    pager.appendChild(el('span', { class: 'roster-pager-info' }, T('sdk.pageOf', '{from}–{to} of {total}', { from: from + 1, to: from + page.length, total: all.length })));
    pager.appendChild(next);
  }
  refresh();
  return { el: root, refresh, search: (q) => { search.value = q == null ? '' : String(q); st.q = search.value.trim().toLowerCase(); st.page = 0; refresh(); } };
}

function viewSection(S, P, pid, anchor, opts) {
  const none = () => {}; const o = opts || {}; const W = P.console.warn;
  if (typeof o.render !== 'function') { W('[SSA] SSA.views.section needs { title, render }.'); return none; }
  if (CONSTS.VIEW_ANCHORS.indexOf(anchor) < 0) { W('[SSA] SSA.views.section: "' + anchor + '" is not an anchor (' + CONSTS.VIEW_ANCHORS.join(', ') + ').'); return none; }
  if (!pid || pid === '_') {
    W('[SSA] SSA.views.section was called from asynchronous code, where the SDK no longer knows which plugin is asking, so it was ignored. Call it while the plugin loads.');
    return none;
  }
  const list = S.reg.SSA.sections;
  if (list.filter((s) => s.pluginId === pid && s.anchor === anchor).length >= CONSTS.VIEW_PER_PLUGIN) {
    W('[SSA] plugin "' + pid + '": SSA.views.section refused, it already holds ' + CONSTS.VIEW_PER_PLUGIN + ' sections at "' + anchor + '".');
    return none;
  }
  const rec = { pluginId: pid, anchor, title: String(o.title == null ? '' : o.title).slice(0, 80), render: o.render };
  const tell = () => { try { P.doc.dispatchEvent(new CustomEvent('ssa:viewsections', { detail: { anchor } })); } catch (e) { /* no screen */ } };
  list.push(rec); tell();
  return () => { const i = list.indexOf(rec); if (i >= 0) { list.splice(i, 1); tell(); } };
}
const nameOfPlugin = (S, pid) => (S.meta[pid] && S.meta[pid].name) || pid;
function viewSections(S, P, anchor) {
  const order = S.reg.SSA.sections.filter((s) => s.anchor === anchor).map((s, i) => ({ s, i }));
  order.sort((a, b) => (a.s.pluginId < b.s.pluginId ? -1 : a.s.pluginId > b.s.pluginId ? 1 : a.i - b.i));
  return order.map(({ s }) => {
    const pid = s.pluginId; const name = nameOfPlugin(S, pid);
    try {
      const r = mapCardShape(P.asPlugin(pid, () => s.render(anchor)));
      return r ? { plugin: pid, pluginName: name, title: r.title || s.title, rows: r.rows, text: r.text, failed: false } : null;
    } catch (e) {
      P.console.error('[SSA] plugin "' + pid + '": its section at ' + anchor + ' threw: ' + ((e && e.message) || e));
      return { plugin: pid, pluginName: name, title: s.title, rows: [], text: '', failed: true };
    }
  }).filter(Boolean);
}
function mapCardShape(r) {
  if (r == null || r === false) return null;
  if (typeof r !== 'object') return { title: '', rows: [], text: cut(r, 500) };
  const rows = (Array.isArray(r.rows) ? r.rows : []).slice(0, 12).map((x) => (Array.isArray(x)
    ? { label: cut(x[0], 60), value: cut(x[1], 200) } : { label: cut(x && x.label, 60), value: cut(x && x.value, 200) }))
    .filter((x) => x.label || x.value);
  const out = { title: cut(r.title, 80), rows, text: cut(r.text, 500) };
  return (out.title || out.rows.length || out.text) ? out : null;
}
function mapCardCopy(m) { try { return JSON.parse(JSON.stringify(m, (k, v) => (typeof v === 'function' ? undefined : v))); } catch (e) { return {}; } }
function cardSectionsFor(S, P, kind, m) {
  const reg = S.reg.SSA.cardSections[kind] || {};
  return Object.keys(reg).sort().map((pid) => {
    const name = nameOfPlugin(S, pid);
    try {
      const r = mapCardShape(P.asPlugin(pid, () => reg[pid](mapCardCopy(m), kind)));
      return r ? { plugin: pid, pluginName: name, title: r.title, rows: r.rows, text: r.text, failed: false } : null;
    } catch (e) {
      P.console.error('[SSA] plugin "' + pid + '": its map card section for ' + kind + ' threw: ' + ((e && e.message) || e));
      return { plugin: pid, pluginName: name, title: '', rows: [], text: '', failed: true };
    }
  }).filter(Boolean);
}

// ── SSA.map: layers, listeners and card sections are recorded; the view is a linear projection of opts.mapView ──
const ASYNC_MAP = ' was called from asynchronous code, where the SDK no longer knows which plugin is asking, so it was ignored. ';
function mapImpl(S, P) {
  const R = S.reg.SSA; const fx = S.fx; const used = {}; const W = (m) => P.console.warn(m);
  const verdict = (pid, word) => {
    const m = fx.mapVerdicts[pid]; const v = m && m[word === 'map:layers' ? 'layers' : 'actions'];
    return v === 'refused' || v === 'undeclared' ? v : 'ok';
  };
  const gate = (pid, word, what) => {
    if (!pid || pid === '_') { W('[SSA] SSA.map.' + what + ASYNC_MAP + 'Capture SSA.map.client() while the plugin is loading and call that instead.'); return false; }
    const v = verdict(pid, word); const k = pid + '|' + word;
    if (!used[k]) {
      used[k] = true;
      P.win.fetch('/api/plugin-host/ui/used/' + enc(pid) + '/' + enc(word), { credentials: 'same-origin' }).catch(() => {});
      if (v === 'refused') W('[SSA] plugin "' + pid + '": SSA.map.' + what + ' was refused. Its plugin.json "capabilities" does not declare "' + word + '" and this manager enforces capabilities.');
      else if (v === 'undeclared') W('[SSA] plugin "' + pid + '": SSA.map.' + what + ' uses "' + word + '", which its plugin.json "capabilities" does not declare. It works; with capabilities enforced it would be refused.');
    }
    return v !== 'refused';
  };
  const view = () => (fx.hosts.map && fx.mapView ? fx.mapView : null);
  const toScreen = (x, y) => {
    const v = view(); const nx = Number(x); const ny = Number(y);
    if (!v || !isFinite(nx) || !isFinite(ny)) return null;
    const s = Number(v.scale) || 1;
    return { left: (nx - (Number(v.x) || 0)) * s, top: (ny - (Number(v.y) || 0)) * s };
  };
  const toWorld = (l, t) => {
    const v = view(); const nl = Number(l); const nt = Number(t);
    if (!v || !isFinite(nl) || !isFinite(nt)) return null;
    const s = Number(v.scale) || 1;
    return { x: nl / s + (Number(v.x) || 0), y: nt / s + (Number(v.y) || 0) };
  };
  const viewNow = () => {
    const v = view();
    if (!v) return null;
    const s = Number(v.scale) || 1;
    return { scale: s, x: Number(v.x) || 0, y: Number(v.y) || 0, width: Number(v.width) || 0, height: Number(v.height) || 0, dpr: 1,
      toScreen, toWorld, cmToPx: (cm) => Number(cm) * s };
  };
  const color = (c, fb) => (typeof c === 'string' && CONSTS.COLOR_RE.test(c.trim()) ? c.trim() : fb);
  const noHandle = () => { const r = () => {}; r.remove = r; r.update = () => r; r.redraw = () => r; r.visible = () => false; return r; };
  const listen = (list, rec) => { list.push(rec); return () => { const i = list.indexOf(rec); if (i >= 0) list.splice(i, 1); }; };
  const addLayer = (pid, def) => {
    if (!def || typeof def !== 'object' || !def.id) { W('[SSA] SSA.map.addLayer needs { id, label }.'); return noHandle(); }
    if (!gate(pid, 'map:layers', 'addLayer')) return noHandle();
    const id = String(def.id).slice(0, 64); const key = pid + ':' + id;
    for (let i = R.layers.length - 1; i >= 0; i--) if (R.layers[i].key === key) R.layers.splice(i, 1);
    const L = { key, pluginId: pid, id, label: String(def.label || id).slice(0, 80), color: color(def.color, '#ff6a1a'), def,
      data: Object.assign({}, def), on: def.visible !== false, redraws: 0 };
    R.layers.push(L);
    const h = () => { const i = R.layers.indexOf(L); if (i >= 0) R.layers.splice(i, 1); };
    h.remove = h;
    h.update = (data) => { if (data && typeof data === 'object') L.data = Object.assign({}, L.data, data); L.redraws++; return h; };
    h.redraw = () => { L.redraws++; return h; };
    h.visible = () => !!L.on && R.layers.indexOf(L) >= 0;
    return h;
  };
  const cardSection = (pid, kind, fn) => {
    const none = () => {};
    if (typeof fn !== 'function') return none;
    if (CONSTS.MAP_CARD_KINDS.indexOf(kind) < 0) { W('[SSA] SSA.map.cardSection: "' + kind + '" is not a marker kind (' + CONSTS.MAP_CARD_KINDS.join(', ') + ').'); return none; }
    if (!pid || pid === '_') { W('[SSA] SSA.map.cardSection' + ASYNC_MAP + 'Call it while the plugin loads, or through SSA.map.client().'); return none; }
    const by = R.cardSections[kind] || (R.cardSections[kind] = {});
    by[pid] = fn;
    return () => { if (by[pid] === fn) delete by[pid]; };
  };
  const api = (pidOf) => ({
    addLayer: (def) => addLayer(pidOf(), def),
    toScreen, toWorld, view: viewNow,
    on: (ev, fn) => (ev !== 'view' || typeof fn !== 'function' ? () => {} : listen(R.mapView, { pluginId: pidOf(), fn })),
    onContext: (fn) => {
      if (typeof fn !== 'function') return () => {};
      const pid = pidOf();
      return gate(pid, 'map:actions', 'onContext') ? listen(R.mapContext, { pluginId: pid, fn }) : () => {};
    },
    cardSection: (kind, fn) => cardSection(pidOf(), kind, fn),
    pickPosition: (o) => answer(S, P, 'pickOnMap', o || {}, 'openMapPicker'),
    canPickPosition: () => !!fx.hosts.openMapPicker,
    client: () => { const id = pidOf(); return api(() => id); },
  });
  const live = api(P.curId);
  const out = {};
  Object.keys(live).forEach((k) => { out['map.' + k] = function () { return live[k].apply(null, arguments); }; });
  return out;
}

// ── SSA.console.command: the panel's checks, ported; a registered verb runs through runCommand() ──
function conNo(P, code, reason) {
  P.console.warn('[SSA] console.command refused (' + code + '): ' + reason);
  return { ok: false, code, reason };
}
function conArgs(list) {
  if (list == null) return [];
  if (!Array.isArray(list) || list.length > 8) return null;
  const out = []; const seen = {}; let optional = false;
  for (const raw of list) {
    const a = raw || {}; const name = String(a.name || ''); const type = String(a.type || 'text');
    if (!/^[A-Za-z][A-Za-z0-9_]{0,30}$/.test(name) || seen[name] || !own(CONSTS.CON_TYPES, type)) return null;
    let opts = null;
    if (type === 'enum') {
      if (!Array.isArray(a.options) || !a.options.length || a.options.length > 40) return null;
      opts = a.options.map(String);
      if (opts.some((x) => !x || /\s/.test(x))) return null;
    }
    if (a.required === true && optional) return null;
    if (a.required !== true) optional = true;
    seen[name] = 1;
    out.push({ name, label: String(a.label || name).slice(0, 60), type, required: a.required === true, options: opts });
  }
  return out;
}
function conCommand(S, P, def) {
  const pid = P.curId(); const R = S.reg.SSA.commands;
  if (pid === '_') return conNo(P, 'plugin_unresolved', 'call SSA.console.command() while the plugin loads');
  def = def || {};
  const verb = String(def.verb == null ? '' : def.verb).replace(/^#/, '');
  if (!CONSTS.CON_VERB.test(verb)) return conNo(P, 'verb_invalid', 'a verb is a letter, then 1 to 40 letters, digits or underscores');
  const key = verb.toLowerCase();
  if (S.fx.gameCommands.indexOf(key) >= 0) return conNo(P, 'verb_taken_game', '#' + verb + ' is a game command');
  const held = R[key];
  if (held && held.pluginId !== pid) return conNo(P, 'verb_taken_plugin', '#' + verb + ' belongs to the plugin "' + nameOfPlugin(S, held.pluginId) + '"');
  const args = conArgs(def.args);
  if (!args) return conNo(P, 'args_invalid', 'args is up to 8 fields { name, label, type, required, options }, required ones first');
  const run = String(def.run == null ? '' : def.run).replace(/^\//, '');
  if (!/^[A-Za-z0-9][A-Za-z0-9/_.-]{0,80}$/.test(run) || run.indexOf('..') >= 0) return conNo(P, 'run_invalid', 'run is a path of this plugin\'s own backend routes');
  R[key] = { pluginId: pid, verb, label: String(def.label || verb).slice(0, 120), args, run };
  return { ok: true };
}
function conParse(P, params, line) {
  const s = String(line || '').replace(/(?:^|\s)Location\s+"X=(\S+)\s+Y=(\S+)\s+Z=(\S+?)"/gi, ' $1 $2 $3').trim();
  const tok = s ? s.split(/\s+/) : []; const out = {}; let i = 0;
  const bad = (field) => ({ error: P.t('bridge.pluginArgBad', '“{field}” is not a value this command takes.', { field }) });
  for (let p = 0; p < params.length; p++) {
    const a = params[p];
    if (i >= tok.length) {
      if (a.required) return { error: P.t('bridge.needFields', 'Still needed: {list}.', { list: a.label }) };
      continue;
    }
    if (a.type === 'coords') {
      const xyz = tok.slice(i, i + 3).map(Number); i += 3;
      if (xyz.length !== 3 || xyz.some((n) => !isFinite(n))) return { error: P.t('bridge.partialCoords', '“{field}” needs all three of X, Y and Z, or none of them.', { field: a.label }) };
      out[a.name] = { x: xyz[0], y: xyz[1], z: xyz[2] };
    } else if (a.type === 'text' && p === params.length - 1) { out[a.name] = tok.slice(i).join(' '); i = tok.length; } else {
      const t = tok[i++];
      if (a.type === 'number') { if (!isFinite(Number(t))) return bad(a.label); out[a.name] = Number(t); } else if (a.type === 'bool') {
        if (!/^(true|false)$/i.test(t)) return bad(a.label);
        out[a.name] = /^true$/i.test(t);
      } else if (a.type === 'enum' && a.options.indexOf(t) < 0) return bad(a.label);
      else out[a.name] = t;
    }
  }
  if (i < tok.length) return bad(tok[i]);
  return { args: out };
}
function conRun(S, P, verb, line) {
  const v = S.reg.SSA.commands[String(verb || '').toLowerCase()];
  if (!v) return Promise.resolve({ ok: false, reason: 'unknown_verb' });
  const p = conParse(P, v.args, line);
  if (p.error) return Promise.resolve({ ok: false, reason: p.error });
  return ssaFetch(P, v.pluginId, v.run, { method: 'POST', body: { verb: v.verb, args: p.args } }).then((d) => {
    if (d && typeof d === 'object' && d.ok === false) return { ok: false, reason: String(d.reason || d.error || 'refused') };
    const lines = d && typeof d === 'object' ? d.lines : (d ? [d] : []);
    return { ok: true, lines: (Array.isArray(lines) ? lines : []).slice(0, 200).map(String) };
  }, (e) => ({ ok: false, reason: String((e && (e.reason || e.code || e.message)) || 'failed') }));
}

// ── window.FC: the field console's SDK ──
function fcImpl(S, P) {
  P.Err = vm.runInContext('Error', P.ctx);
  const bus = makeBus(P); P.bus = bus;
  const R = S.reg.FC; const seq = { n: 0 };
  const apiError = (err, fallback) => {
    if (err && typeof err.reason === 'string' && err.reason) return err.reason.charAt(0).toUpperCase() + err.reason.slice(1);
    if (err && err.status === 401) return P.t('common.signedOut', 'You have been signed out. Sign in again to see this.');
    if (fallback) return fallback;
    return P.t('common.serverBusy', 'The server could not answer just now. Try again in a moment.');
  };
  const impl = {
    ready: (fn) => readyFn(P, R.ready, fn),
    registerTab: (opts) => registerTab(P, R.tabs, opts, false),
    'views.mount': (anchor, render, o) => viewMount(P, R.mounts, anchor, render, o),
    'views.replace': (id, render) => { R.replaces[String(id)] = { pluginId: P.curId(), render, done: false }; },
    el: (tag, props, kids) => P.el(tag, props, kids),
    mount: (target, content) => mountInto(P, target, content),
    modal: (o) => openModal(S, P, o, 'fc'),
    confirm: (msg, o) => openConfirm(S, P, msg, o, 'fc', { title: 'Confirm', cancel: P.t('common.no', 'Cancel'), ok: P.t('common.yes', 'OK') }),
    toast: (msg) => {
      R.toasts.push({ plugin: P.active, msg: String(msg) });
      const t = P.el('div', { class: 'fc-toast', text: msg });
      P.doc.body.appendChild(t);
      P.win.setTimeout(() => t.remove(), 2600);
    },
    'theme.setTokens': (map, o) => setTokens(S, P, seq, map, o),
    'theme.injectCss': (css) => injectCss(S, P, P.curId() + '-c' + (seq.n++), css),
    'i18n.add': (lang, dict) => addI18n(P, lang, dict),
    'i18n.override': (lang, dict) => addI18n(P, lang, dict),
    t: (key, fb, vars) => P.t(key, fb, vars),
    lang: () => S.lang,
    api: (p, opts) => fcRaw(P, P.curId(), p, opts).then((x) => x.body),
    apiClient: () => fcClientFor(P, P.curId()),
    apiError,
    on: (evt, fn) => bus.on(evt, fn),
    emit: (evt, payload) => bus.emit(evt, payload),
    provide: (name, api) => { R.services[name] = { pluginId: P.curId(), api }; },
    consume: (name) => (R.services[name] ? R.services[name].api : null),
    go: (viewId) => { R.go.push(viewId); },
    // Site blocks (version 2): recorded under registered.FC.blocks; m.renderBlock(type, set, ctx?) draws one.
    'blocks.register': (id, def) => {
      if (!id || !def || typeof def.render !== 'function') return;
      const pid = P.curId();
      if (pid === '_') { P.console.error('[FC] FC.blocks.register("' + id + '") was called outside a plugin script.'); return; }
      R.blocks.push({ plugin: pid, id: String(id), type: 'p-' + pid.toLowerCase() + '-' + String(id), render: def.render,
        tick: typeof def.tick === 'function' ? def.tick : null });
    },
    // The site as data: answered from the `site` and `sitePages` fixtures, or a route of the same path.
    'site.get': () => fcSiteGet(P, ''),
    'site.page': (id) => fcSiteGet(P, '/pages/' + encodeURIComponent(String(id))),
    // Map layers: recorded under registered.FC.mapLayers; m.drawMapLayer(id, kind) runs one draw over a linear world.
    'map.layers.add': (id, def) => {
      const none = () => {};
      if (!id || !def || typeof def.draw !== 'function') return none;
      const pid = P.curId();
      if (pid === '_') { P.console.error('[FC] FC.map.layers.add("' + id + '") was called outside a plugin script.'); return none; }
      const key = 'p-' + pid.toLowerCase() + '-' + String(id);
      const drop = () => { for (let i = R.mapLayers.length - 1; i >= 0; i--) if (R.mapLayers[i].key === key) R.mapLayers.splice(i, 1); };
      drop();
      R.mapLayers.push({ plugin: pid, id: String(id), key, draw: def.draw, legend: def.legend, maps: Array.isArray(def.maps) ? def.maps.map(String) : null });
      return drop;
    },
    // No CSS here: each colour is the `styleVars` fixture's, or ''.
    'style.vars': (names) => {
      const fx = S.o.styleVars || {}; const out = {};
      (names && names.length ? names : ['--bg', '--panel', '--panel-2', '--line', '--text', '--muted', '--accent'])
        .forEach((n) => { out[n] = own(fx, n) ? String(fx[n]) : ''; });
      return out;
    },
    visitor: () => S.fx.visitor || null,
    self: () => {
      const id = P.curId();
      return { id, registerTab: (o) => P.withCtx(id, () => P.api.registerTab(o)), api: (p, o) => fcRaw(P, id, p, o).then((x) => x.body),
        apiClient: () => fcClientFor(P, id) };
    },
  };
  return impl;
}

// ── SSA.locText and SSA.imageField: the panel's editors, ported onto the mock page ──
function locTextEditor(S, P, o) {
  const el = P.el; const T = (k, fb, v) => P.t(k, fb, v);
  const langs = (Array.isArray(o.languages) && o.languages.length ? o.languages : (S.o.languages || [{ code: 'en', name: 'English' }])).slice();
  const srv = String(o.serverLang || S.o.serverLang || 'en');
  if (!langs.some((l) => l.code === srv)) langs.unshift({ code: srv, name: srv });
  langs.sort((a, b) => (a.code === srv ? 0 : 1) - (b.code === srv ? 0 : 1));
  // `raw` holds only what the owner changed: a box still reading its default is stored blank.
  let defs = (o.defaults && typeof o.defaults === 'object') ? o.defaults : {};
  const dflt = (code) => (typeof defs[code] === 'string' ? defs[code] : '');
  const same = (a, b) => String(a || '').trim() === String(b || '').trim();
  let raw = {}; let emptied = {};
  function load(value, map) {
    raw = {}; emptied = {};
    raw[srv] = value == null ? '' : String(value);
    if (dflt(srv) && same(raw[srv], dflt(srv))) raw[srv] = '';
    langs.forEach((l) => {
      if (l.code === srv) return;
      const v = typeof map[l.code] === 'string' ? map[l.code] : '';
      raw[l.code] = (dflt(l.code) && same(v, dflt(l.code))) ? '' : v;
    });
  }
  load(o.value, (o.i18n && typeof o.i18n === 'object') ? o.i18n : {});
  const srvCustom = () => !!String(raw[srv] || '').trim();
  const shownDefault = (code) => (code === srv ? dflt(srv) : (srvCustom() ? '' : dflt(code)));
  const display = (code) => (String(raw[code] || '').trim() ? raw[code] : shownDefault(code));
  let active = srv;
  const minRows = Math.max(3, Number(o.rows) || 3);
  const max = Number(o.maxLength) > 0 ? Number(o.maxLength) : 0;
  const nameOf = (code) => { const l = langs.filter((x) => x.code === code)[0]; return l ? (l.name || code) : code; };

  const root = el('div', { class: 'ssa-loctext' });
  if (o.label) root.appendChild(el('div', { class: 'ssa-lt-label', text: String(o.label) }));
  if (o.help) root.appendChild(el('div', { class: 'ssa-lt-help', text: String(o.help) }));
  const tabs = el('div', { class: 'ssa-lt-tabs', role: 'tablist' });
  const ta = el('textarea', { class: 'ssa-lt-text', rows: String(minRows) });
  if (max) ta.setAttribute('maxlength', String(max));
  const chips = el('div', { class: 'ssa-lt-chips' });
  const chipNote = el('div', { class: 'ssa-lt-tnote' });
  const tokNote = el('div', { class: 'ssa-lt-tnote ssa-lt-unknown', hidden: '' });
  let known = null;
  const foot = el('div', { class: 'ssa-lt-foot' });
  const note = el('span', { class: 'ssa-lt-note' });
  const reset = el('button', { type: 'button', class: 'secondary ssa-lt-reset', text: T('lt.reset', 'Reset to default') });
  const count = el('span', { class: 'ssa-lt-count' });
  foot.appendChild(note); foot.appendChild(reset); foot.appendChild(count);
  const btns = {};
  langs.forEach((l) => {
    const b = el('button', { type: 'button', class: 'ssa-lt-tab', role: 'tab', 'data-lang': l.code });
    b.appendChild(el('span', { class: 'ssa-lt-dot', 'aria-hidden': 'true' }));
    b.appendChild(el('span', { class: 'ssa-lt-name', text: l.name || l.code }));
    if (l.code === srv) b.appendChild(el('span', { class: 'ssa-lt-def', text: T('lt.default', 'Default') }));
    b.addEventListener('click', () => { show(l.code); ta.focus(); });
    btns[l.code] = b; tabs.appendChild(b);
  });
  let expanded = false;
  const more = el('button', { type: 'button', class: 'ssa-lt-more' });
  more.addEventListener('click', () => { expanded = !expanded; paint(); });
  tabs.appendChild(more);
  function drawChips(list, why) {
    chips.textContent = '';
    known = Array.isArray(list) && list.length ? list.filter((tk) => tk && tk.token).map((tk) => String(tk.token)) : null;
    (Array.isArray(list) ? list : []).forEach((tk) => {
      if (!tk || !tk.token) return;
      const c = el('button', { type: 'button', class: 'ssa-lt-chip' + (tk.kind ? ' is-' + tk.kind : ''), title: tk.title || tk.label || tk.token, 'data-token': tk.token });
      if (tk.label && tk.label !== tk.token) {
        c.appendChild(el('span', { class: 'ssa-lt-chip-l', text: tk.label }));
        c.appendChild(el('code', { class: 'ssa-lt-chip-t', text: tk.token }));
      } else c.appendChild(P.doc.createTextNode(tk.token));
      c.addEventListener('click', () => {
        const a = ta.selectionStart == null ? ta.value.length : ta.selectionStart;
        const z = ta.selectionEnd == null ? a : ta.selectionEnd;
        ta.value = ta.value.slice(0, a) + tk.token + ta.value.slice(z);
        const p = a + tk.token.length;
        ta.focus(); try { ta.setSelectionRange(p, p); } catch (e) { /* no selection */ }
        edited();
      });
      chips.appendChild(c);
    });
    if (chips.childNodes.length) chips.removeAttribute('hidden'); else chips.setAttribute('hidden', '');
    chipNote.textContent = why ? String(why) : '';
    if (why) chipNote.removeAttribute('hidden'); else chipNote.setAttribute('hidden', '');
  }
  drawChips(o.tokens, o.tokenNote);
  [tabs, chips, chipNote, ta, tokNote, foot].forEach((n) => root.appendChild(n));

  function pair() {
    const i18n = {};
    langs.forEach((l) => { if (l.code !== srv && raw[l.code] && raw[l.code].trim()) i18n[l.code] = raw[l.code]; });
    return { value: raw[srv] || '', i18n };
  }
  function paint() {
    let hiddenN = 0; let filledN = 0;
    langs.forEach((l) => {
      const b = btns[l.code];
      const filled = !!(raw[l.code] && raw[l.code].trim());
      if (filled && l.code !== srv) filledN++;
      b.classList.toggle('is-filled', filled);
      b.classList.toggle('is-active', l.code === active);
      b.setAttribute('aria-selected', l.code === active ? 'true' : 'false');
      if (expanded || l.code === srv || l.code === active || filled) b.removeAttribute('hidden'); else { b.setAttribute('hidden', ''); hiddenN++; }
    });
    if (langs.length <= 1) more.setAttribute('hidden', ''); else more.removeAttribute('hidden');
    more.textContent = expanded ? T('lt.fewer', 'Fewer languages') : T('lt.more', 'Other languages ({n})', { n: hiddenN });
    more.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    more.title = T('lt.translated', '{n} of {total} languages have their own text', { n: filledN, total: Math.max(0, langs.length - 1) });
    const n = (ta.value || '').length;
    count.textContent = max ? (n + ' / ' + max) : T('lt.chars', 'Characters: {len}', { len: n });
    const mine = !!(raw[active] && raw[active].trim());
    if (!mine && emptied[active] && shownDefault(active)) note.textContent = T('lt.cleared', 'Empty: players get the built-in text.');
    else if (!mine && shownDefault(active)) note.textContent = T('lt.builtIn', 'Built-in text. Edit it to write your own.');
    else if (active !== srv && !mine) note.textContent = T('lt.empty', 'Empty: players reading {lang} get the default text.', { lang: nameOf(active) });
    else note.textContent = '';
    if ((mine || emptied[active]) && dflt(active)) reset.removeAttribute('hidden'); else reset.setAttribute('hidden', '');
    const bad = [];
    if (known) (String(ta.value || '').match(/\{[A-Za-z0-9_.]+\}/g) || []).forEach((tk) => { if (known.indexOf(tk) < 0 && bad.indexOf(tk) < 0) bad.push(tk); });
    tokNote.textContent = bad.length ? T('lt.unknownPlaceholders', 'Not a placeholder here: {list}', { list: bad.join(', ') }) : '';
    if (bad.length) tokNote.removeAttribute('hidden'); else tokNote.setAttribute('hidden', '');
  }
  function show(code) {
    active = code;
    ta.value = emptied[code] ? '' : display(code);
    ta.placeholder = code === srv ? (o.placeholder || '') : (raw[srv] || dflt(srv) || o.placeholder || '');
    ta.setAttribute('lang', code);
    paint();
  }
  function changed() {
    paint();
    if (typeof o.onChange === 'function') {
      const p = pair();
      const cl = Object.keys(emptied).filter((k) => emptied[k]);
      try { o.onChange(p.value, p.i18n, { cleared: !!emptied[srv], clearedLangs: cl }); } catch (e) { P.console.error(e); }
    }
    try { root.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) { /* no listener */ }
  }
  function edited() {
    const d = shownDefault(active);
    raw[active] = (d && same(ta.value, d)) ? '' : ta.value;
    emptied[active] = !!d && !String(ta.value || '').trim();
    changed();
  }
  reset.addEventListener('click', () => { raw[active] = ''; emptied[active] = false; ta.value = display(active); changed(); ta.focus(); });
  ta.addEventListener('input', edited);
  show(srv);
  return {
    el: root,
    get: pair,
    set: (value, i18n) => { load(value, (i18n && typeof i18n === 'object') ? i18n : {}); show(active); },
    setDefaults: (map) => { const p = pair(); defs = (map && typeof map === 'object') ? map : {}; load(p.value, p.i18n); show(active); },
    setTokens: (list, why) => drawChips(list, why),
  };
}

// The page has no FileReader of its own; a Blob is read through its arrayBuffer().
function readDataUrl(f) {
  return Promise.resolve(f.arrayBuffer()).then((b) => 'data:' + (f.type || 'application/octet-stream') + ';base64,' + Buffer.from(b).toString('base64'));
}
function imageField(P, o) {
  const el = P.el; const T = (k, fb, v) => P.t(k, fb, v);
  const input = o.input || el('input', { type: 'text', class: 'img-field-url' });
  if (!o.input) input.value = o.value == null ? '' : String(o.value);
  if (!input.placeholder) input.placeholder = o.placeholder || 'https://…';
  if (o.label && !input.getAttribute('aria-label')) input.setAttribute('aria-label', o.label);
  const box = el('div', { class: 'img-upload' });
  const file = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', class: 'img-upload-file' });
  file.style.display = 'none';
  const btn = el('button', { type: 'button', class: 'img-upload-btn' });
  btn.innerHTML = '<svg class="ico"><use href="#i-ext"/></svg> ' + escHtml(T('img.upload', 'Upload'));
  const stat = el('span', { class: 'img-upload-status' });
  stat.setAttribute('aria-live', 'polite');
  const prev = el('img', { class: 'img-upload-prev', alt: '' });
  const note = el('span', { class: 'ini-desc img-upload-note' });
  note.hidden = true;
  const pub = () => { try { return String((typeof o.publicUrl === 'function' ? o.publicUrl() : o.publicUrl) || '').trim(); } catch (e) { return ''; } };
  function sync() {
    const u = String(input.value || '').trim();
    if (u) { prev.src = u; prev.style.display = 'block'; } else { prev.removeAttribute('src'); prev.style.display = 'none'; }
    note.hidden = !(o.publicUrl !== undefined && /^\/uploads\//.test(u) && !pub());
    if (!note.hidden) note.textContent = T('img.needsPublicUrl', 'Discord cannot fetch an uploaded picture until the Public URL is set.');
  }
  prev.addEventListener('error', () => { prev.style.display = 'none'; });
  input.addEventListener('input', () => { sync(); if (o.onChange) o.onChange(String(input.value || '').trim()); });
  btn.addEventListener('click', () => file.click());
  file.addEventListener('change', () => {
    const f = file.files && file.files[0]; file.value = '';
    if (!f) return undefined;
    if (f.size > 3 * 1024 * 1024) { stat.textContent = T('img.tooLarge', 'Too large (max 3 MB)'); return undefined; }
    stat.textContent = T('img.uploading', 'Uploading…');
    btn.disabled = true;
    return readDataUrl(f)
      .then((dataUrl) => P.win.fetch('/api/config/upload-image', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dataUrl }) })
        .then((res) => res.json().catch(() => ({})).then((d) => ({ res, d }))))
      .then((r) => {
        const d = r.d || {};
        if (!r.res.ok || !d.url) {
          stat.textContent = d.error === 'too_large' ? T('img.tooLarge', 'Too large (max 3 MB)')
            : d.error === 'invalid_image' ? T('img.invalid', 'Only PNG, JPEG, WebP or GIF pictures.')
              : r.res.status === 403 ? T('img.forbidden', 'Your account may not upload pictures.') : T('img.uploadFailed', 'Upload failed');
          return;
        }
        input.value = d.url;
        sync();
        stat.textContent = T('img.uploaded', 'Uploaded ✓');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })
      .catch(() => { stat.textContent = T('img.uploadFailed', 'Upload failed'); })
      .then(() => { btn.disabled = false; });
  });
  [btn, stat, prev, file, note].forEach((n) => box.appendChild(n));
  sync();
  return {
    el: o.input ? box : el('div', { class: 'img-field' }, [input, box]),
    input,
    get: () => String(input.value || '').trim(),
    set: (v) => { input.value = v == null ? '' : String(v); sync(); },
    refresh: sync,
  };
}

// ── SSA.page and SSA.ui: the panel's one plugin-page skeleton, ported onto the mock page ──
function pageImpl(S, P) {
  const R = S.reg.SSA; const T = (k, fb, v) => P.t(k, fb, v);
  const el = (tag, props, kids) => P.el(tag, props, kids);
  const toast = (msg) => { R.toasts.push({ plugin: P.active, msg: String(msg), kind: 'err' }); };
  const kids = (node, list) => {
    (Array.isArray(list) ? list : (list != null ? [list] : [])).forEach((c) => {
      if (c == null || c === false) return;
      node.appendChild(c.nodeType ? c : P.doc.createTextNode(String(c)));
    });
    return node;
  };
  const actBtn = (a, cls) => el('button', { type: 'button', class: cls || 'secondary', text: String(a.label), onclick: () => { if (a.run) a.run(); } });
  function uiSwitch(o) {
    o = o || {};
    const input = el('input', { type: 'checkbox' });
    input.checked = !!o.checked;
    if (o.disabled) input.disabled = true;
    const lab = el('label', { class: 'switch ssa-sw' + (o.label ? '' : ' is-bare'), title: o.title || null });
    lab.appendChild(input);
    if (o.label) lab.appendChild(el('span', { class: 'ssa-sw-l', text: String(o.label) }));
    else input.setAttribute('aria-label', String(o.title || ''));
    if (typeof o.onChange === 'function') input.addEventListener('change', () => o.onChange(input.checked, input));
    return lab;
  }
  function uiSection(o) {
    o = o || {};
    const s = el('section', { class: 'ssa-sec' });
    if (o.title || (o.actions && o.actions.length)) {
      const hd = el('div', { class: 'ssa-sec-hd' });
      if (o.title) hd.appendChild(el('h3', { class: 'ssa-sec-t', text: String(o.title) }));
      if (o.actions && o.actions.length) hd.appendChild(kids(el('div', { class: 'ssa-sec-act' }), o.actions));
      s.appendChild(hd);
    }
    if (o.hint) s.appendChild(el('p', { class: 'ssa-sec-hint', text: String(o.hint) }));
    return kids(s, o.body);
  }
  function uiRow(o) {
    o = o || {};
    const r = el('div', { class: 'ssa-row' }); const l = el('div', { class: 'ssa-row-l' });
    const id = o.control && o.control.id;
    l.appendChild(el(id ? 'label' : 'span', { class: 'ssa-row-t', text: String(o.label == null ? '' : o.label), for: id || null }));
    if (o.hint) l.appendChild(el('span', { class: 'ssa-row-h', text: String(o.hint) }));
    r.appendChild(l);
    const c = kids(el('div', { class: 'ssa-row-c' }), o.control);
    if (o.unit) c.appendChild(el('span', { class: 'ssa-row-u', text: String(o.unit) }));
    r.appendChild(c);
    return r;
  }
  const NOTE_ICON = { ok: 'check', warn: 'alert', err: 'alert', info: 'bulb' };
  const noteKind = (k) => (k === 'bad' || k === 'error' ? 'err' : (NOTE_ICON[k] ? k : 'info'));
  function uiNotice(kind, content, o) {
    const k = noteKind(kind);
    const n = el('div', { class: 'notice ssa-note is-' + k, role: k === 'err' ? 'alert' : 'note' }, [svgIcon(P, NOTE_ICON[k])]);
    const t = el('span', { class: 'ssa-note-x' });
    if (o && o.title) t.appendChild(el('b', { text: String(o.title) + ' ' }));
    n.appendChild(kids(t, content));
    if (o && o.action && o.action.label) n.appendChild(actBtn(o.action, 'secondary ssa-note-act'));
    return n;
  }
  function uiEmpty(text, o) {
    const e = el('div', { class: 'empty ssa-empty' }, [svgIcon(P, (o && o.icon) || 'box'), el('p', { text: String(text == null ? '' : text) })]);
    if (o && o.action && o.action.label) e.appendChild(actBtn(o.action));
    return e;
  }
  function uiDepends(o) {
    o = o || {};
    const g = kids(el('div', { class: 'dep-group ssa-dep' }, [el('p', { class: 'dep-note', text: String(o.note || '') })]), o.body);
    const api = { el: g, set: (on) => { g.classList.toggle('is-parent-off', !on); return api; } };
    if (o.on !== undefined) api.set(o.on);
    return api;
  }
  function uiBulkBar(o) {
    o = o || {};
    const count = el('span', { class: 'ssa-bulk-n', 'aria-live': 'polite' });
    const bar = el('div', { class: 'ssa-bulk', hidden: '' }, [count]);
    (o.actions || []).forEach((a) => { if (a && a.label) bar.appendChild(actBtn(a, a.danger ? 'danger' : 'secondary')); });
    if (typeof o.onClear === 'function') bar.appendChild(actBtn({ label: T('sdk.bulkClear', 'Clear selection'), run: o.onClear }, 'secondary ssa-bulk-x'));
    return {
      el: bar,
      set: (n) => {
        n = Number(n) || 0;
        count.textContent = T('sdk.bulkSelected', 'Selected: {n}', { n });
        if (n > 0) bar.removeAttribute('hidden'); else bar.setAttribute('hidden', '');
      },
    };
  }
  const toMs = (ts) => {
    const t = ts instanceof Date ? ts.getTime() : (typeof ts === 'string' && !/^\d+$/.test(ts) ? Date.parse(ts) : Number(ts));
    if (!isFinite(t) || t <= 0) return NaN;
    return t < 1e11 ? t * 1000 : t;
  };
  function dateText(ts, o) {
    const t = toMs(ts);
    if (!isFinite(t)) return '';
    const d = new Date(t); const lang = S.lang || 'en';
    try {
      if (o && o.absolute) return d.toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' });
      const diff = (t - Date.now()) / 1000; const a = Math.abs(diff);
      if (a < 7 * 86400) {
        const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });
        if (a < 45) return rtf.format(0, 'second');
        if (a < 3600) return rtf.format(Math.round(diff / 60), 'minute');
        if (a < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
        return rtf.format(Math.round(diff / 86400), 'day');
      }
      const opt = { day: 'numeric', month: 'short' };
      if (d.getFullYear() !== new Date().getFullYear()) opt.year = 'numeric';
      return d.toLocaleDateString(lang, opt);
    } catch (e) { return d.toISOString().slice(0, 16).replace('T', ' '); }
  }
  function uiDate(ts, o) {
    const t = toMs(ts);
    if (!isFinite(t)) return el('span', { class: 'ssa-date is-none', text: '—' });
    return el('time', { class: 'ssa-date', datetime: new Date(t).toISOString(), title: dateText(t, { absolute: true }), text: dateText(t, o) });
  }
  return {
    page: (root, o) => pageSkeleton(S, P, { el, T, kids, uiSwitch, uiNotice, toast }, root, o || {}),
    'ui.section': uiSection, 'ui.row': uiRow, 'ui.switch': uiSwitch, 'ui.notice': uiNotice, 'ui.empty': uiEmpty,
    'ui.depends': uiDepends, 'ui.bulkBar': uiBulkBar, 'ui.date': uiDate, 'ui.dateText': dateText,
    'ui.status': (o) => kitStatus(S, P, o || {}),
    ...kitUi(S, P, { el, T, uiSection, uiSwitch, toMs, dateText }),
  };
}

// ── SSA.ui's formatters and the plugin kit's controls (panel/sdk/ui.js, page.js, kit.js), on the mock page ──
function kitUi(S, P, H) {
  const { el, T } = H;
  const TV = (k, fb, v) => P.t(k, fb, v);
  const lang = () => S.lang || 'en';
  const unit = (v, u) => { try { return new Intl.NumberFormat(lang(), { style: 'unit', unit: u, unitDisplay: 'short' }).format(v).replace(/[ \u202f]/g, '\u00a0'); } catch (e) { return v + '\u00a0' + u.charAt(0); } };
  function duration(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    const d = Math.floor(s / 86400); const h = Math.floor((s % 86400) / 3600); const m = Math.floor((s % 3600) / 60); const r = s % 60;
    if (d) return h ? `${unit(d, 'day')} ${unit(h, 'hour')}` : unit(d, 'day');
    if (h) return m ? `${unit(h, 'hour')} ${unit(m, 'minute')}` : unit(h, 'hour');
    if (m) return r ? `${unit(m, 'minute')} ${unit(r, 'second')}` : unit(m, 'minute');
    return unit(r, 'second');
  }
  function age(ts, now) {
    const t = H.toMs(ts); if (!isFinite(t)) return '\u2014';
    const s = Math.round(((now || Date.now()) - t) / 1000); const a = Math.abs(s);
    if (a < 45) return T('time.justNow', 'just now');
    const vu = a < 3600 ? [s / 60, 'minute'] : a < 86400 ? [s / 3600, 'hour'] : a < 86400 * 45 ? [s / 86400, 'day'] : a < 86400 * 365 ? [s / 2592000, 'month'] : [s / 31536000, 'year'];
    try { return new Intl.RelativeTimeFormat(lang(), { numeric: 'always', style: 'short' }).format(-Math.round(vu[0]), vu[1]); } catch (e) { return H.dateText(t); }
  }
  function master(o) {
    o = o || {};
    const lbl = String(o.label || T('sdk.pageEnabled', 'Plugin enabled'));
    const row = el('div', { class: 'master-row' + (o.on ? '' : ' is-off') });
    row.appendChild(el('div', { class: 'master-txt' }, [el('span', { class: 'master-l', text: lbl }),
      el('p', { class: 'master-d', text: String(o.hint || T('sdk.pageEnabledHint', 'Off stops everything this plugin does. Its settings are kept.')) })]));
    row.appendChild(H.uiSwitch({ checked: !!o.on, title: lbl, disabled: o.disabled, onChange: (v, input) => { row.classList.toggle('is-off', !v); if (typeof o.onChange === 'function') o.onChange(v, input); } }));
    return row;
  }
  function timeZone(o) {
    o = o || {};
    const sel = el('select', { class: 'ssa-tz', 'aria-label': o.label || T('sdk.tz', 'Time zone') });
    const want = o.value || 'UTC';
    const zones = new Set();
    const add = (z) => { if (!zones.has(z)) { zones.add(z); sel.appendChild(el('option', { value: z, text: z })); } };
    add(want); add('UTC');
    sel.value = want;
    if (typeof o.onChange === 'function') sel.addEventListener('change', () => o.onChange(sel.value));
    return { el: sel, value: () => sel.value, set: (z) => { add(z); sel.value = z; } };
  }
  function schedule(o) {
    o = o || {};
    let v = Object.assign({ days: [], time: '04:00', tz: '' }, o.value || {});
    v.days = v.days.slice();
    const wrap = el('div', { class: 'ssa-sched ui-fgrid' });
    const sum = el('p', { class: 'ui-field-help ssa-sched-sum ui-wide' });
    const btns = [1, 2, 3, 4, 5, 6, 7].map((n) => {
      const b = el('button', { type: 'button', class: 'ssa-chip', 'aria-pressed': 'false', text: String(n) });
      b.addEventListener('click', () => { const i = v.days.indexOf(n); if (i >= 0) v.days.splice(i, 1); else v.days.push(n); v.days.sort(); paint(); fire(); });
      wrap.appendChild(b); return { n, b };
    });
    const timeIn = el('input', { type: 'time', class: 'ssa-sched-time', value: v.time });
    timeIn.addEventListener('change', () => { v.time = timeIn.value; paint(); fire(); });
    wrap.appendChild(timeIn);
    const tz = o.zone !== false ? timeZone({ value: v.tz || undefined, onChange: (z) => { v.tz = z; paint(); fire(); } }) : null;
    if (tz) { v.tz = tz.value(); wrap.appendChild(tz.el); }
    wrap.appendChild(sum);
    function paint() {
      btns.forEach((x) => { const on = v.days.includes(x.n); x.b.classList.toggle('on', on); x.b.setAttribute('aria-pressed', String(on)); });
      const which = v.days.length === 0 || v.days.length === 7 ? T('sdk.schedEvery', 'Every day') : v.days.join(', ');
      sum.textContent = TV('sdk.schedSum', '{dayList} at {time}', { dayList: which, time: v.time || '\u2014' }) + (v.tz ? ` (${v.tz})` : '');
    }
    const api = { el: wrap, value: () => ({ days: v.days.slice(), time: v.time, tz: v.tz }),
      set: (nv) => { v = Object.assign({ days: [], time: '04:00', tz: v.tz }, nv || {}); v.days = v.days.slice(); timeIn.value = v.time; if (tz && v.tz) tz.set(v.tz); paint(); } };
    function fire() { if (typeof o.onChange === 'function') o.onChange(api.value()); }
    paint();
    return api;
  }
  // The live map's 5x5 grid, D4 top left to Z0 bottom right, as the panel orders it.
  const ROWS = ['D', 'C', 'B', 'A', 'Z']; const COLS = ['4', '3', '2', '1', '0'];
  const sortSec = (list) => list.slice().sort((a, b) => (ROWS.indexOf(a[0]) * 5 + COLS.indexOf(a[1])) - (ROWS.indexOf(b[0]) * 5 + COLS.indexOf(b[1])));
  function sectors(o) {
    o = o || {};
    const multi = o.multi !== false;
    let chosen = (Array.isArray(o.value) ? o.value : (o.value ? [o.value] : [])).map((s) => String(s).toUpperCase());
    const grid = el('div', { class: 'ssa-secgrid', role: 'group', 'aria-label': o.label || T('sdk.sectors', 'Sectors') });
    const sum = el('p', { class: 'ui-field-help ssa-secgrid-sum' });
    const cells = [];
    for (const r of ROWS) for (const c of COLS) {
      const id = r + c;
      const b = el('button', { type: 'button', class: 'ssa-sec-cell', 'aria-pressed': 'false', text: id });
      b.addEventListener('click', () => { const i = chosen.indexOf(id); if (i >= 0) chosen.splice(i, 1); else { if (!multi) chosen = []; chosen.push(id); } paint(); if (typeof o.onChange === 'function') o.onChange(api.value()); });
      cells.push({ id, b }); grid.appendChild(b);
    }
    function paint() {
      cells.forEach((x) => { const on = chosen.includes(x.id); x.b.classList.toggle('on', on); x.b.setAttribute('aria-pressed', String(on)); });
      sum.textContent = chosen.length ? TV('sdk.sectorsSum', 'Chosen: {list}', { list: sortSec(chosen).join(', ') }) : T('sdk.sectorsNone', 'No sector chosen');
    }
    const api = { el: el('div', { class: 'ssa-secpick' }, [grid, sum]), value: () => sortSec(chosen),
      set: (list) => { chosen = (Array.isArray(list) ? list : []).map((s) => String(s).toUpperCase()); paint(); } };
    paint();
    return api;
  }
  // The Discord picker: the mock has no bot, so the id box is open for a paste, as the panel's is with the bot offline.
  function channel(o) {
    o = o || {};
    const input = el('input', { type: 'text', class: 'dp-id', inputmode: 'numeric', 'aria-label': T('sdk.channelId', 'Channel id') });
    input.value = o.value == null ? '' : String(Array.isArray(o.value) ? o.value.join(',') : o.value);
    const note = el('p', { class: 'ui-field-help ssa-dp-off', text: T('dp.offline', 'The Discord bot is not connected. Start it, or paste the id by hand.') });
    const api = { el: el('div', { class: 'ssa-dp-wrap' }, [el('div', { class: 'dp-box ssa-dp' }, [input]), note]), input,
      value: () => { const s = String(input.value || '').trim(); return o.multi ? s.split(/[\n,]/).map((x) => x.trim()).filter(Boolean) : s; },
      set: (val) => { input.value = val == null ? '' : String(Array.isArray(val) ? val.join(',') : val); } };
    input.addEventListener('change', () => { if (typeof o.onChange === 'function') o.onChange(api.value()); });
    return api;
  }
  return {
    'ui.duration': duration, 'ui.age': age, 'ui.dash': () => el('span', { class: 'dim ui-dash', text: '\u2014' }),
    'ui.card': (o) => H.uiSection(Object.assign({}, o || {}, { card: true })), 'ui.master': master,
    'ui.dateTime': (ts) => { const t = H.toMs(ts); return isFinite(t) ? H.dateText(t, { absolute: true }) : '\u2014'; },
    'ui.timeZone': timeZone, 'ui.schedule': schedule, 'ui.sectors': sectors, 'ui.channel': channel,
    'ui.gate': (ctrl, why) => { if (!ctrl) return; ctrl.disabled = !!why; ctrl.title = why || ''; },
    ...kitChoices(S, P, H),
  };
}

// ── SSA.ui.segmented, SSA.ui.tabs and SSA.ui.list (panel/sdk/kit.js), on the mock page: same classes, same events ──
function kitChoices(S, P, H) {
  const { el, T } = H;
  const tell = (fn, v) => { if (typeof fn === 'function') { try { fn(v); } catch (e) { P.console.error(e); } } };
  const swap = (node, list) => { node.replaceChildren(...list); };
  function segmented(o) {
    o = o || {};
    const opts = (o.options || []).map((x) => (x && typeof x === 'object' ? x : { value: x, label: String(x) }));
    let cur = o.value;
    const root = el('div', { class: 'cs-seg ssa-seg', role: 'radiogroup', 'aria-label': o.label ? String(o.label) : null });
    const btns = opts.map((x) => {
      const b = el('button', { type: 'button', class: 'cs-seg-b', role: 'radio', title: x.title ? String(x.title) : null, text: String(x.label == null ? x.value : x.label) });
      if (x.disabled) b.disabled = true;
      b.addEventListener('click', () => pick(x.value, true));
      root.appendChild(b);
      return b;
    });
    function paint() {
      const at = opts.findIndex((x) => x.value === cur);
      const stop = at >= 0 ? at : opts.findIndex((x) => !x.disabled);
      btns.forEach((b, i) => { b.setAttribute('aria-checked', i === at ? 'true' : 'false'); b.tabIndex = i === stop ? 0 : -1; });
    }
    function pick(v, say) { if (v === cur) return; cur = v; paint(); if (say) tell(o.onChange, v); }
    root.addEventListener('keydown', (e) => {
      const i = btns.indexOf(P.doc.activeElement); if (i < 0) return;
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      const n = btns.length; let to = -1;
      if (step) { for (let k = 1; k <= n; k++) { const j = (i + step * k + n * k) % n; if (!btns[j].disabled) { to = j; break; } } }
      else if (e.key === 'Home' || e.key === 'End') {
        const order = btns.map((b, j) => j); if (e.key === 'End') order.reverse();
        const f = order.find((j) => !btns[j].disabled); to = f == null ? -1 : f;
      } else return;
      e.preventDefault();
      if (to < 0) return;
      btns[to].focus(); pick(opts[to].value, true);
    });
    paint();
    return { el: root, get: () => cur, set: (v) => { cur = v; paint(); } };
  }
  function tabs(o) {
    o = o || {};
    const list = (o.tabs || []).filter((t) => t && t.id != null);
    let cur = o.active != null ? String(o.active) : (list[0] ? String(list[0].id) : '');
    const root = el('div', { class: 'ui-subtabs scroll-strip ssa-tabs', role: 'tablist', 'aria-label': o.label ? String(o.label) : null });
    const btns = list.map((t) => {
      const id = String(t.id);
      const href = typeof o.href === 'function' ? o.href(t.id) : null;
      const b = el(href ? 'a' : 'button', { class: 'ui-subtab', role: 'tab', href: href || null, type: href ? null : 'button', title: t.title ? String(t.title) : null, 'data-tab': id });
      if (t.icon) b.appendChild(el('span', { class: 'ssa-ic', 'aria-hidden': 'true', text: String(t.icon) }));
      b.appendChild(el('span', { text: String(t.label == null ? t.id : t.label) }));
      if (t.count != null && t.count !== '') b.appendChild(el('span', { class: 'ui-subtab-n', text: String(t.count) }));
      if (t.disabled) { if (href) b.setAttribute('aria-disabled', 'true'); else b.disabled = true; }
      b.addEventListener('click', (e) => {
        if (href && (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1)) return;
        e.preventDefault();
        if (!t.disabled) pick(id, true);
      });
      root.appendChild(b);
      return b;
    });
    function paint() {
      btns.forEach((b) => { const on = b.getAttribute('data-tab') === cur; b.classList.toggle('active', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); b.tabIndex = on ? 0 : -1; });
    }
    function pick(id, say) { if (id === cur) return; cur = id; paint(); if (say) tell(o.onChange, id); }
    root.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
      const row = btns.filter((b) => !b.disabled && b.getAttribute('aria-disabled') !== 'true');
      const i = row.indexOf(P.doc.activeElement);
      if (i < 0 || !row.length) return;
      e.preventDefault();
      const fwd = (e.key === 'ArrowRight') !== (P.doc.documentElement.getAttribute('dir') === 'rtl');
      const j = e.key === 'Home' ? 0 : e.key === 'End' ? row.length - 1 : (i + (fwd ? 1 : -1) + row.length) % row.length;
      row[j].focus(); pick(row[j].getAttribute('data-tab'), true);
    });
    paint();
    return { el: root, get: () => cur, set: (id) => { cur = id == null ? '' : String(id); paint(); } };
  }
  function rowsList(o) {
    o = o || {};
    let items = Array.isArray(o.items) ? o.items.slice() : [];
    let openAt = -1;
    const root = el('div', { class: 'ssa-elist' });
    const rows = el('div', { class: 'ssa-el-rows', role: 'list' });
    const empty = el('div', { class: 'ssa-el-empty' });
    root.appendChild(rows); root.appendChild(empty);
    const told = () => tell(o.onChange, items.slice());
    const summary = (item, i) => {
      const s = typeof o.render === 'function' ? o.render(item, i) : String(item == null ? '' : item);
      return s && s.nodeType ? s : el('span', { class: 'ssa-el-sum-t', text: String(s == null ? '' : s) });
    };
    const ib = (cls, label, glyph, run, off) => {
      const b = el('button', { type: 'button', class: 'secondary btn-icon ssa-el-b ' + cls, title: label, 'aria-label': label }, [el('span', { 'aria-hidden': 'true', text: glyph })]);
      if (off) b.disabled = true;
      b.addEventListener('click', run);
      return b;
    };
    function move(i, by) {
      const j = i + by;
      if (j < 0 || j >= items.length) return;
      const t = items[i]; items[i] = items[j]; items[j] = t;
      if (openAt === i) openAt = j; else if (openAt === j) openAt = i;
      draw(); told();
    }
    function remove(i) {
      const go = () => { items.splice(i, 1); if (openAt === i) openAt = -1; else if (openAt > i) openAt--; draw(); told(); };
      if (!o.confirmRemove) return go();
      const q = typeof o.confirmRemove === 'string' ? o.confirmRemove : T('sdk.listRemoveAsk', 'Remove this row?');
      openConfirm(S, P, q, { act: 'remove', okLabel: T('common.remove', 'Remove') }, 'ssa',
        { title: T('dlg.confirmTitle', 'Confirm'), cancel: T('dlg.cancel', 'Cancel'), ok: T('dlg.ok', 'OK') }).then((ok) => { if (ok) go(); });
    }
    function draw() {
      swap(rows, items.map((item, i) => {
        const r = el('div', { class: 'ssa-el-row' + (openAt === i ? ' is-open' : ''), role: 'listitem' });
        const head = el('div', { class: 'ssa-el-hd' });
        const sum = el(o.edit ? 'button' : 'div', { class: 'ssa-el-sum' }, [summary(item, i)]);
        if (o.edit) {
          sum.setAttribute('type', 'button');
          sum.setAttribute('aria-expanded', String(openAt === i));
          sum.addEventListener('click', () => { openAt = openAt === i ? -1 : i; draw(); });
        }
        head.appendChild(sum);
        const acts = el('div', { class: 'ssa-el-acts' });
        if (o.reorder !== false) {
          acts.appendChild(ib('ssa-el-up', T('sdk.listUp', 'Move up'), '\u25b2', () => move(i, -1), i === 0));
          acts.appendChild(ib('ssa-el-down', T('sdk.listDown', 'Move down'), '\u25bc', () => move(i, 1), i === items.length - 1));
        }
        if (o.edit) acts.appendChild(ib('ssa-el-edit', T('sdk.listEdit', 'Edit'), '\u270e', () => { openAt = openAt === i ? -1 : i; draw(); }));
        acts.appendChild(ib('ssa-el-del', T('common.remove', 'Remove'), '\u2715', () => remove(i)));
        head.appendChild(acts);
        r.appendChild(head);
        if (o.edit && openAt === i) {
          const change = (patch) => {
            if (patch && typeof patch === 'object' && items[i] && typeof items[i] === 'object') Object.assign(items[i], patch);
            else if (patch !== undefined) items[i] = patch;
            swap(sum, [summary(items[i], i)]);
            told();
          };
          const ed = o.edit(item, change, i);
          if (ed) r.appendChild(el('div', { class: 'ssa-el-ed' }, [ed.nodeType ? ed : el('div', { html: String(ed) })]));
        }
        return r;
      }));
      empty.textContent = items.length ? '' : (o.empty || T('sdk.listEmpty', 'Nothing here yet.'));
      empty.hidden = !!items.length;
    }
    if (typeof o.add === 'function') {
      root.appendChild(el('div', { class: 'ssa-el-foot' }, [el('button', { type: 'button', class: 'secondary', text: o.addLabel || T('sdk.listAdd', 'Add'), onclick: () => {
        Promise.resolve(o.add()).then((it) => {
          if (it === undefined || it === null) return;
          items.push(it); openAt = o.edit ? items.length - 1 : -1; draw(); told();
        });
      } })]));
    }
    draw();
    return {
      el: root,
      items: () => items.slice(),
      set: (list) => { items = Array.isArray(list) ? list.slice() : []; openAt = -1; draw(); },
      open: (i) => { openAt = i == null ? -1 : i; draw(); },
    };
  }
  return { 'ui.segmented': segmented, 'ui.tabs': tabs, 'ui.list': rowsList };
}

// The page itself: header switch, tabs, status line, keyed notices, body and the save bar.
function pageSkeleton(S, P, H, root, o) {
  const { el, T, kids, uiSwitch, uiNotice, toast } = H;
  const page = el('div', { class: 'ssa-pg' }); const head = el('div', { class: 'ssa-pg-head' });
  if (o.intro) head.appendChild(el('p', { class: 'ssa-pg-intro', text: String(o.intro) }));
  let sw = null; const en = o.enabled && typeof o.enabled.get === 'function' ? o.enabled : null;
  function paintEnabled() {
    if (!en) return;
    const on = !!en.get();
    const nsw = uiSwitch({ checked: on, label: en.label || T('sdk.pageEnabled', 'Plugin enabled'), onChange: flip });
    nsw.classList.add('ssa-pg-on');
    if (sw && sw.parentNode) sw.parentNode.replaceChild(nsw, sw); else head.appendChild(nsw);
    sw = nsw;
    page.classList.toggle('is-off', !on);
  }
  function flip(v) {
    const back = (why) => { paintEnabled(); if (why) toast(why); };
    let r;
    try { r = en.set(v); } catch (e) { back(ssaApiError(e)); return; }
    Promise.resolve(r).then((x) => {
      if (x === false || (x && x.ok === false)) { back(ssaApiError(x && (x.error || x))); return; }
      paintEnabled();
    }, (e) => back(ssaApiError(e)));
  }
  const stat = el('div', { class: 'ssa-pg-stat scroll-strip', hidden: '' });
  const notes = el('div', { class: 'ssa-pg-notes' }); const noteMap = {};
  const tabs = Array.isArray(o.tabs) ? o.tabs.filter((t) => t && t.id != null) : [];
  let active = o.active != null ? String(o.active) : (tabs[0] ? String(tabs[0].id) : '');
  const tabsEl = tabs.length > 1 ? el('nav', { class: 'ssa-pg-tabs scroll-strip', 'aria-label': T('sdk.pageTabs', 'Screens of this plugin') }) : null;
  const body = el('div', { class: 'ssa-pg-body' });
  let foot = null, state = null, saveBtn = null, discardBtn = null, dirty = false, result = '', resultKind = '', timer = null;
  function paintTabs() {
    if (!tabsEl) return;
    tabsEl.textContent = '';
    tabs.forEach((t) => {
      const on = String(t.id) === active;
      const href = typeof o.href === 'function' ? o.href(t.id) : null;
      const b = el(href ? 'a' : 'button', { class: 'ssa-pg-tab' + (on ? ' active' : ''), href: href || null, type: href ? null : 'button', 'aria-current': on ? 'page' : null, 'data-tab': String(t.id) });
      if (t.icon) b.appendChild(svgIcon(P, String(t.icon).replace(/^#?i-/, '')));
      b.appendChild(el('span', { text: String(t.label == null ? t.id : t.label) }));
      if (t.count != null && t.count !== '') b.appendChild(el('span', { class: 'ssa-pg-tab-n', text: String(t.count) }));
      b.addEventListener('click', (e) => {
        if (href && e && (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1)) return;
        if (e && e.preventDefault) e.preventDefault();
        if (String(t.id) === active) return;
        setTab(t.id);
        if (typeof o.onTab === 'function') o.onTab(t.id);
      });
      tabsEl.appendChild(b);
    });
  }
  const readOnly = () => { const t = tabs.filter((x) => String(x.id) === active)[0]; return !!(t && t.readOnly); };
  function paintFoot() {
    if (!foot) return;
    const show = dirty || (!!result && !readOnly());
    if (show) foot.removeAttribute('hidden'); else foot.setAttribute('hidden', '');
    foot.classList.toggle('is-shown', show);
    page.classList.toggle('is-dirty', dirty);
    page.classList.toggle('has-foot', show);
    state.textContent = dirty ? T('set.unsaved', 'Unsaved changes') : (result || T('set.noChanges', 'No changes'));
    state.classList.toggle('is-saved', !dirty && resultKind === 'ok');
    state.classList.toggle('is-error', resultKind === 'err');
    saveBtn.disabled = !dirty;
    if (discardBtn) discardBtn.disabled = !dirty;
  }
  if (o.save && typeof o.save.run === 'function') {
    state = el('span', { class: 'set-foot-state', role: 'status' });
    saveBtn = el('button', { type: 'button', class: 'set-save', text: o.save.label || T('common.save', 'Save') });
    foot = el('div', { class: 'set-foot ssa-pg-foot', hidden: '' }, [state]);
    if (typeof o.save.discard === 'function') {
      discardBtn = el('button', { type: 'button', class: 'secondary set-discard', text: T('set.discard', 'Discard') });
      discardBtn.addEventListener('click', () => {
        if (!dirty) return;
        const labels = { title: T('set.discard', 'Discard'), cancel: T('dlg.cancel', 'Cancel'), ok: T('set.discard', 'Discard') };
        openConfirm(S, P, T('set.discardAsk', 'Throw away the changes on this screen?'), {}, 'ssa', labels).then((yes) => {
          if (!yes) return;
          try { o.save.discard(); } catch (e) { P.console.error(e); }
          dirty = false; result = ''; resultKind = ''; paintFoot();
        });
      });
      foot.appendChild(discardBtn);
    }
    foot.appendChild(saveBtn);
    saveBtn.addEventListener('click', () => { api.save(); });
  }
  function setTab(id) { active = String(id); paintTabs(); paintFoot(); }
  kids(page, [head, tabsEl, stat, notes, body, foot]);
  root.appendChild(page);
  paintEnabled(); paintTabs(); paintFoot();
  const api = {
    el: page, head, body,
    tab: (id) => { if (id != null && String(id) !== active) setTab(id); return active; },
    status: (items) => {
      const next = el('div');
      (Array.isArray(items) ? items : []).forEach((it) => {
        if (!it || it.label == null) return;
        const p = el('span', { class: 'ssa-pg-pill' + (it.tone ? ' is-' + it.tone : ''), title: it.title || null });
        if (it.value != null && it.value !== '') p.appendChild(el('b', { text: String(it.value) }));
        p.appendChild(el('span', { text: String(it.label) }));
        next.appendChild(p);
      });
      if (next.innerHTML === stat.innerHTML) return;
      stat.textContent = '';
      while (next.firstChild) stat.appendChild(next.firstChild);
      if (stat.childNodes.length) stat.removeAttribute('hidden'); else stat.setAttribute('hidden', '');
    },
    notice: (key, kind, content, no) => {
      const k = String(key); const had = noteMap[k];
      if (content == null || content === '') { if (had && had.parentNode) had.parentNode.removeChild(had); delete noteMap[k]; return null; }
      const n = uiNotice(kind, content, no);
      n.setAttribute('data-key', k);
      if (had && !(no && no.action) && had.outerHTML === n.outerHTML) return had;
      if (had && had.parentNode) had.parentNode.replaceChild(n, had); else notes.appendChild(n);
      noteMap[k] = n;
      return n;
    },
    dirty: (on) => {
      if (on === undefined) return dirty;
      dirty = !!on;
      if (dirty) { result = ''; resultKind = ''; }
      paintFoot();
      return dirty;
    },
    refreshEnabled: paintEnabled,
    save: () => {
      if (!saveBtn) return Promise.resolve(false);
      saveBtn.disabled = true; state.textContent = T('common.saving', 'Saving…');
      const fail = (why) => {
        dirty = true; result = T('sdk.notSaved', 'Not saved: {why}', { why }); resultKind = 'err';
        paintFoot(); state.textContent = result;
        return false;
      };
      let r;
      try { r = o.save.run(); } catch (e) { return Promise.resolve(fail(ssaApiError(e))); }
      return Promise.resolve(r).then((x) => {
        if (x === false || (x && x.ok === false)) return fail(ssaApiError(x && (x.error || x)));
        dirty = false; result = T('sdk.saved', 'Saved'); resultKind = 'ok'; paintFoot();
        P.win.clearTimeout(timer);
        timer = P.win.setTimeout(() => { if (!dirty) { result = ''; resultKind = ''; paintFoot(); } }, 4000);
        return true;
      }, (e) => fail(ssaApiError(e)));
    },
  };
  return api;
}

module.exports = { createMockSDK, reply, SURFACE };
