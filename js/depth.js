// Seabed depths from the saved CHS survey grids: about 100 m between points, and 10 m in some squares. Works offline.
const Depth = (() => {
  const NONE = -32768, GAP = -900, UNSURE = 100; let base = null, fine = [];
  async function grid(file) {
    const r = await fetch('data/' + file); if (!r.ok) throw new Error(file);
    const b = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(), d = new DataView(b);
    const G = { west: d.getFloat64(0, true), north: d.getFloat64(8, true), step: d.getFloat64(16, true), W: d.getInt32(24, true), H: d.getInt32(28, true) }, { W, H } = G;
    const n = d.getInt32(32, true), nb = (W * H + 7) >> 3, bits = new Uint8Array(b, 40, nb), lo = new Uint8Array(b, 40 + nb, n), hi = new Uint8Array(b, 40 + nb + n, n);
    const g = G.v = new Int16Array(W * H).fill(NONE);
    for (let y = 0, k = 0; y < H; y++) for (let x = 0, p = 0, i = y * W; x < W; x++, i++) if (bits[i >> 3] >> (i & 7) & 1) { const z = lo[k] | hi[k++] << 8; g[i] = p += (z >>> 1) ^ -(z & 1); }
    return G;
  }
  const load = async () => { base = await grid('depth.bin'); };
  // the 10 m squares, one at a time so the phone stays responsive; a square that fails just leaves the 100 m depths showing
  async function loadFine() {
    const r = await fetch('data/depth10.json'); if (!r.ok) return 0;
    for (const f of await r.json()) try { const G = await grid('depth10/' + f); G.relief = relief(G); fine.push(G); } catch {}
    return fine.length;
  }
  // light from the north-west, so ledges and humps stand out: 128 is flat
  function relief({ W, H, v, north, step }) {
    const o = new Uint8Array(W * H).fill(128), my = step * 111200 * 20, mx = my * Math.cos(north * Math.PI / 180); // tenths of a metre across two steps
    for (let y = 1; y < H - 1; y++) for (let x = 1, i = y * W + 1; x < W - 1; x++, i++) {
      const a = v[i - 1], b = v[i + 1], c = v[i - W], e = v[i + W]; if (a === NONE || b === NONE || c === NONE || e === NONE) continue;
      const sx = (b - a) / mx, sy = (e - c) / my, s = (sx + sy) * -.7071 / Math.sqrt(1 + sx * sx + sy * sy); // seabed that falls away from the light is in shade
      o[i] = 128 + 120 * Math.max(-1, Math.min(1, s * 2.2));
    }
    return o;
  }
  // depth in tenths of a metre at a grid position, null when unknown, GAP when in the water but not surveyed; needs at least two of the four corners
  function mix({ W, H, v }, fx, fy) {
    const x = Math.floor(fx), y = Math.floor(fy); if (x < 0 || y < 0 || x >= W - 1 || y >= H - 1) return null;
    const i = y * W + x, a = fx - x, b = fy - y, A = v[i], B = v[i + 1], C = v[i + W], D = v[i + W + 1];
    if (A === GAP || B === GAP || C === GAP || D === GAP) return near(a, b, A, B, C, D);
    if (A !== NONE && B !== NONE && C !== NONE && D !== NONE) return (A * (1 - a) + B * a) * (1 - b) + (C * (1 - a) + D * a) * b;
    let s = 0, w = 0, n = 0;
    if (A !== NONE) { const q = (1 - a) * (1 - b); s += A * q; w += q; n++; } if (B !== NONE) { const q = a * (1 - b); s += B * q; w += q; n++; }
    if (C !== NONE) { const q = (1 - a) * b; s += C * q; w += q; n++; } if (D !== NONE) { const q = a * b; s += D * q; w += q; n++; }
    return n > 1 && w > .35 ? s / w : null;
  }
  // beside a gap: the nearest corner decides, and gives its own depth rather than a blend
  const near = (a, b, A, B, C, D) => { const q = b < .5 ? (a < .5 ? A : B) : a < .5 ? C : D; return q === NONE ? null : q; };
  // a hole in a 10 m square: the 100 m grid may only stand in where it is deeper than 10 m, as shallower holes are often rocks
  const standIn = m => m !== null && m < UNSURE ? GAP : m;
  const inside = (G, lat, lon) => lon >= G.west && lon <= G.west + (G.W - 1) * G.step && lat <= G.north && lat >= G.north - (G.H - 1) * G.step;
  const on = (G, lat, lon) => mix(G, (lon - G.west) / G.step, (G.north - lat) / G.step);
  const best = (lat, lon) => { for (const G of fine) { const d = on(G, lat, lon); if (d !== null) return d; } const m = base ? on(base, lat, lon) : null; return fine.some(G => inside(G, lat, lon)) ? standIn(m) : m; };
  const at = (lat, lon) => { const d = best(lat, lon); return d === null || d === GAP ? null : d / 10; };
  const gap = (lat, lon) => best(lat, lon) === GAP;
  const detailed = (lat, lon) => fine.some(G => on(G, lat, lon) !== null);
  const STOPS = [[-5, 176, 196, 140], [0, 205, 222, 175], [.1, 236, 248, 238], [5, 206, 238, 232], [10, 174, 224, 228], [20, 138, 204, 222], [40, 104, 178, 212], [70, 76, 150, 198], [120, 54, 120, 178], [200, 40, 90, 152], [350, 28, 62, 118], [700, 18, 38, 80], [1600, 10, 20, 46]];
  const shade = (() => { const t = new Uint8Array(17001 * 3); for (let i = 0, s = 0; i <= 17000; i++) { const d = i / 10 - 5; while (s < STOPS.length - 2 && d > STOPS[s + 1][0]) s++; const p = STOPS[s], q = STOPS[s + 1], k = Math.min(1, Math.max(0, (d - p[0]) / (q[0] - p[0]))); for (let c = 0; c < 3; c++) t[i * 3 + c] = p[c + 1] + (q[c + 1] - p[c + 1]) * k; } return t; })();
  // which contour lines to draw, in metres; more as you zoom in
  const lines = z => z >= 14 ? [0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 14, 16, 18, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 220, 240, 260, 280, 300, 320, 340, 360, 380, 400, 450, 500, 600] : z >= 13 ? [0, 2, 5, 10, 15, 20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 120, 140, 160, 180, 200, 250, 300, 350, 400, 500, 600] : z >= 11 ? [0, 5, 10, 20, 30, 50, 75, 100, 150, 200, 300, 400, 500, 600] : z >= 9 ? [0, 20, 50, 100, 200, 400] : [];
  const bandOf = z => { const l = lines(z), t = new Uint8Array(17001); for (let i = 0, b = 0; i <= 17000; i++) { while (b < l.length && i / 10 - 5 >= l[b]) b++; t[i] = b; } return t; };
  const bands = {};

  const Layer = L.GridLayer.extend({
    createTile(c, done) {
      const S = this.getTileSize().x, R = devicePixelRatio > 1 ? 2 : 1, N = S * R, el = L.DomUtil.create('canvas', 'leaflet-tile'); el.width = el.height = N;
      setTimeout(() => { try { if (base) paint(el, c, S, R, N); done(null, el); } catch (e) { done(e, el); } }, 0);
      return el;
    }
  });
  function glow({ W, relief: o }, fx, fy) { const x = fx | 0, y = fy | 0, a = fx - x, b = fy - y, i = y * W + x; return (o[i] * (1 - a) + o[i + 1] * a) * (1 - b) + (o[i + W] * (1 - a) + o[i + W + 1] * a) * b; }
  function paint(el, c, S, R, N) {
    const world = S * 2 ** c.z, lonAt = px => px / world * 360 - 180, latAt = py => Math.atan(Math.sinh(Math.PI * (1 - 2 * py / world))) * 180 / Math.PI;
    const lon = i => lonAt(c.x * S + i / R), lat = j => latAt(c.y * S + j / R), hits = G => lon(N) > G.west && lon(0) < G.west + G.W * G.step && lat(N) < G.north && lat(0) > G.north - G.H * G.step;
    const sharp = c.z >= 12 ? fine.filter(hits) : []; if (!hits(base) && !sharp.length) return;
    const g = el.getContext('2d'), im = g.createImageData(N, N), p = im.data, band = bands[c.z] ??= bandOf(c.z), M = N + 1, d = new Int16Array(M * M), xs = new Float64Array(M), lit = sharp.length ? new Uint8Array(M * M).fill(128) : null; let any = false;
    for (let i = 0; i < M; i++) xs[i] = lon(i + .5);
    for (let j = 0; j < M; j++) { const y = lat(j + .5), by = (base.north - y) / base.step; for (let i = 0; i < M; i++) { let m = null, in10 = false; for (const G of sharp) { if (!inside(G, y, xs[i])) continue; in10 = true; const fx = (xs[i] - G.west) / G.step, fy = (G.north - y) / G.step; m = mix(G, fx, fy); if (m !== null) { lit[j * M + i] = glow(G, fx, fy); break; } } if (m === null) { m = mix(base, (xs[i] - base.west) / base.step, by); if (in10) m = standIn(m); } if (m === null) d[j * M + i] = -1; else if (m === GAP) { any = true; d[j * M + i] = -2; } else { any = true; d[j * M + i] = Math.max(0, Math.min(17000, Math.round(m) + 50)); } } }
    if (!any) return;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * M + i, m = d[k], o = (j * N + i) * 4; if (m === -1) continue;
      if (m === -2) { const s = c.z >= 12 && (i + j) % (8 * R) < 3 * R; p[o] = s ? 96 : 196; p[o + 1] = s ? 98 : 194; p[o + 2] = s ? 100 : 186; p[o + 3] = 255; continue; } // not surveyed: grey stripes, plain grey from far out
      const r = d[k + 1], b = d[k + M], q = band[m];
      const line = r >= 0 && band[r] !== q || b >= 0 && band[b] !== q, f = (line ? (m < 1500 ? .66 : 1.55) : 1) * (lit ? .45 + lit[k] / 128 * .55 : 1);
      p[o] = Math.min(255, shade[m * 3] * f); p[o + 1] = Math.min(255, shade[m * 3 + 1] * f); p[o + 2] = Math.min(255, shade[m * 3 + 2] * f); p[o + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    if (c.z < 10) return;
    g.font = `600 ${11 * R}px -apple-system, "Segoe UI", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const a of [43, 128, 213]) for (const b of [43, 128, 213]) { // measured at the middle of each number
      const m = (sharp.length ? best : (y, x) => on(base, y, x))(lat(b * R), lon(a * R)); if (m === null || m === GAP) continue; const t = m / 10;
      g.fillStyle = t > 45 ? '#fff' : '#12343f'; g.fillText(t < 10 ? t.toFixed(1) : Math.round(t), a * R, b * R);
    }
  }
  return { load, loadFine, at, gap, detailed, ready: () => !!base, layer: o => new Layer(o) };
})();
