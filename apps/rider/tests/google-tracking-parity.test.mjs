import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const read = name => readFileSync(new URL('../public/' + name, import.meta.url), 'utf8');
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

function harness() {
  let now = Date.parse('2026-11-26T15:00:00Z'), seq = 0;
  const callbacks = new Map(), elements = new Map(), timers = new Map(), circles = [], calls = [];
  const bind = (key, fn) => callbacks.set(key, [...(callbacks.get(key) || []), fn]);
  const emit = (type, detail) => { for (const fn of callbacks.get(type) || []) fn({type, detail}); };
  const node = () => ({
    style: {}, textContent: '', hidden: false, addEventListener(type, fn) { this[type] = fn; },
    getElement() { return this; }, classList: {toggle() {}}, setAttribute() {}, remove() {},
    append(...children) { for (const n of children) if (n.id) elements.set(n.id, n); },
    querySelector() { return node(); },
  });
  for (const key of ['map', 'live-map']) elements.set(key, node());
  const map = {getCenter: () => ({lat: 24.7, lng: 46.6}), getZoom: () => 13, on() {},
    setView() {}, fitBounds() {}, getSize: () => ({y: 400}), invalidateSize() {}, panInside() {}};
  const c = {
    Date: class extends Date { static now() { return now; } },
    navigator: {onLine: true}, performance: {now: () => now}, matchMedia: () => ({matches: true}),
    validPoint: p => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng),
    setInterval(fn, delay) { const id = ++seq; timers.set(id, {fn, delay, at: now + delay}); return id; },
    clearInterval: id => timers.delete(id), cancelAnimationFrame() {},
    Event: class { constructor(type) { this.type = type; } },
    dispatchEvent: e => emit(e.type, e.detail), addEventListener: bind, liveMap: map,
    document: {hidden: false, body: node(), head: node(), createElement: node,
      addEventListener: (key, fn) => bind('doc:' + key, fn), getElementById: id => elements.get(id),
      querySelector: selector => selector === '.mobile-nav' ? node() : null},
    L: {divIcon: arg => arg, marker([lat, lng]) {
      const el = node();
      return {addTo() { return this; }, bindTooltip() { return this; }, getElement: () => el,
        remove() {}, getLatLng: () => ({lat, lng}), setLatLng() {}};
    }, control: () => ({addTo() {}, remove() {}})},
    fetch: async url => {
      calls.push(url); assert.equal(url, '/api/map-config');
      return {ok: true, json: async () => ({googleMapsBrowserKey: 'AIza' + 'fixture'.repeat(5)})};
    },
    google: {maps: {Map: class { addListener() {} getZoom() { return 13; }
      getCenter() { return {lat: () => 24.7, lng: () => 46.6}; } },
    Circle: class {
      constructor(options) { this.options = options; circles.push(this); }
      setOptions(next) { this.options = {...this.options, ...next}; }
      setMap(map) { this.options.map = map; }
    }}},
  };
  c.window = c;
  vm.createContext(c);
  vm.runInContext(read('captain-tracking.js'), c);
  vm.runInContext(read('mishwar-google-map.js'), c);
  return {
    c, emit, calls, elements, circles,
    live: () => circles.find(x => x.options.map),
    trip: (extra = {}) => ({
      id: 'trip-a', driver_id: 'driver-a', status: 'arriving',
      driverLocation: {lat: 24.71, lng: 46.61, fresh: true, at: new Date(now).toISOString()}, ...extra,
    }),
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const next = [...timers.entries()].sort(([,a], [,b]) => a.at - b.at)[0];
        if (!next || next[1].at > end) break;
        const [,timer] = next; now = timer.at; timer.at += timer.delay; timer.fn();
      }
      now = end;
    },
  };
}

test('Google overlay keeps the accepted captain position and shares Leaflet freshness rules', async () => {
  const h = harness();
  const original = h.trip();
  h.emit('mishwar-trip-updated', original);
  await flush();
  h.elements.get('mishwar-map-provider').click();
  await flush();
  assert.equal(h.elements.get('live-map').style.visibility, 'hidden');
  assert.ok(h.live(), 'Captain location remains visible when personal Leaflet map is hidden');
  assert.equal(h.live().options.center.lat, 24.71);
  assert.equal(h.elements.get('mishwar-google-captain-status').textContent, 'موقع الكابتن المباشر');
  h.emit('mishwar-trip-updated', {...original, driverLocation: {...original.driverLocation, lat: 24.72}});
  assert.equal(h.live().options.center.lat, 24.71, 'conflicting equal-time location is ignored');
  h.c.navigator.onLine = false; h.emit('offline');
  assert.equal(h.elements.get('mishwar-google-captain-status').textContent, 'آخر موقع للكابتن: 18:00 بتوقيت الرياض');
  h.c.navigator.onLine = true; h.emit('online');
  h.emit('mishwar-trip-updated', original);
  assert.match(h.elements.get('mishwar-google-captain-status').textContent, /آخر موقع/);
  h.advance(1000);
  h.emit('mishwar-trip-updated', h.trip());
  assert.equal(h.elements.get('mishwar-google-captain-status').textContent, 'موقع الكابتن المباشر');
  h.advance(30000);
  assert.match(h.elements.get('mishwar-google-captain-status').textContent, /آخر موقع/);
  assert.notEqual(h.live().options.fillColor, '#7c3aed');
  assert.deepEqual(h.calls, ['/api/map-config']);
});

test('Google overlay removes a prior captain location immediately on trip or account change', async () => {
  const h = harness();
  await flush(); h.elements.get('mishwar-map-provider').click(); await flush();
  const original = h.trip();
  h.emit('mishwar-trip-updated', original); assert.ok(h.live());
  h.emit('mishwar-trip-updated', h.trip({id: 'trip-b', driverLocation: null}));
  assert.equal(h.live(), undefined);
  assert.equal(h.elements.get('mishwar-google-captain-status').textContent, '');
  h.emit('mishwar-trip-updated', h.trip({id: 'trip-b'})); assert.ok(h.live());
  h.emit('mishwar-trip-updated', h.trip({id: 'trip-b', status: 'completed'}));
  assert.equal(h.live(), undefined);
  h.emit('mishwar-trip-updated', original); assert.ok(h.live());
  h.c.document.hidden = true; h.emit('doc:visibilitychange');
  h.emit('mishwar-account-reset');
  assert.equal(h.live(), undefined, 'an account reset also clears a background map');
  assert.equal(h.elements.get('mishwar-google-captain-status').textContent, '');
  h.c.document.hidden = false; h.emit('doc:visibilitychange'); h.advance(1500);
  assert.equal(h.live(), undefined);
  h.elements.get('mishwar-map-provider').click();
  assert.equal(h.elements.get('live-map').style.visibility, '');
});
