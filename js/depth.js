// Seabed depths from the saved CHS survey grid (about 100 m between points). Works offline.
const Depth = (() => {
  const NONE = -32768; let W = 0, H = 0, west, north, step, v = null;
  async function load() {
    const r = await fetch('data/depth.bin'); if (!r.ok) throw new Error('depth');
    const b = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(), d = new DataView(b);
    west = d.getFloat64(0, true); north = d.getFloat64(8, true); step = d.getFloat64(16, true); W = d.getInt32(24, true); H = d.getInt32(28, true);
    const n = d.getInt32(32, true), nb = (W * H + 7) >> 3, bits = new Uint8Array(b, 40, nb), lo = new Uint8Array(b, 40 + nb, n), hi = new Uint8Array(b, 40 + nb + n, n);
    const g = new Int16Array(W * H).fill(NONE);
    for (let y = 0, k = 0; y < H; y++) for (let x = 0, p = 0, i = y * W; x < W; x++, i++) if (bits[i >> 3] >> (i & 7) & 1) { const z = lo[k] | hi[k++] << 8; g[i] = p += (z >>> 1) ^ -(z & 1); }
    v = g;
  }
  // depth in tenths of a metre at a grid position, or null; needs at least two of the four corners
  function mix(fx, fy) {
    const x = Math.floor(fx), y = Math.floor(fy); if (x < 0 || y < 0 || x >= W - 1 || y >= H - 1) return null;
    const i = y * W + x, a = fx - x, b = fy - y, A = v[i], B = v[i + 1], C = v[i + W], D = v[i + W + 1];
    if (A !== NONE && B !== NONE && C !== NONE && D !== NONE) return (A * (1 - a) + B * a) * (1 - b) + (C * (1 - a) + D * a) * b;
    let s = 0, w = 0, n = 0;
    if (A !== NONE) { const q = (1 - a) * (1 - b); s += A * q; w += q; n++; } if (B !== NONE) { const q = a * (1 - b); s += B * q; w += q; n++; }
    if (C !== NONE) { const q = (1 - a) * b; s += C * q; w += q; n++; } if (D !== NONE) { const q = a * b; s += D * q; w += q; n++; }
    return n > 1 && w > .35 ? s / w : null;
  }
  const at = (lat, lon) => { if (!v) return null; const d = mix((lon - west) / step, (north - lat) / step); return d === null ? null : d / 10; };

  const STOPS = [[-5, 176, 196, 140], [0, 205, 222, 175], [.1, 236, 248, 238], [5, 206, 238, 232], [10, 174, 224, 228], [20, 138, 204, 222], [40, 104, 178, 212], [70, 76, 150, 198], [120, 54, 120, 178], [200, 40, 90, 152], [350, 28, 62, 118], [700, 18, 38, 80], [1600, 10, 20, 46]];
  const shade = (() => { const t = new Uint8Array(17001 * 3); for (let i = 0, s = 0; i <= 17000; i++) { const d = i / 10 - 5; while (s < STOPS.length - 2 && d > STOPS[s + 1][0]) s++; const p = STOPS[s], q = STOPS[s + 1], k = Math.min(1, Math.max(0, (d - p[0]) / (q[0] - p[0]))); for (let c = 0; c < 3; c++) t[i * 3 + c] = p[c + 1] + (q[c + 1] - p[c + 1]) * k; } return t; })();
  // which contour lines to draw, in metres; more as you zoom in
  const lines = z => z >= 13 ? [0, 2, 5, 10, 15, 20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 120, 140, 160, 180, 200, 250, 300, 350, 400, 500, 600] : z >= 11 ? [0, 5, 10, 20, 30, 50, 75, 100, 150, 200, 300, 400, 500, 600] : z >= 9 ? [0, 20, 50, 100, 200, 400] : [];
  const bandOf = z => { const l = lines(z), t = new Uint8Array(17001); for (let i = 0, b = 0; i <= 17000; i++) { while (b < l.length && i / 10 - 5 >= l[b]) b++; t[i] = b; } return t; };
  const bands = {};

  const Layer = L.GridLayer.extend({
    createTile(c, done) {
      const S = this.getTileSize().x, R = devicePixelRatio > 1 ? 2 : 1, N = S * R, el = L.DomUtil.create('canvas', 'leaflet-tile'); el.width = el.height = N;
      setTimeout(() => { try { if (v) paint(el, c, S, R, N); done(null, el); } catch (e) { done(e, el); } }, 0);
      return el;
    }
  });
  function paint(el, c, S, R, N) {
    const world = S * 2 ** c.z, lonAt = px => px / world * 360 - 180, latAt = py => Math.atan(Math.sinh(Math.PI * (1 - 2 * py / world))) * 180 / Math.PI;
    const X = i => (lonAt(c.x * S + i / R) - west) / step, Y = j => (north - latAt(c.y * S + j / R)) / step;
    if (X(N) < 0 || X(0) > W || Y(N) < 0 || Y(0) > H) return;
    const g = el.getContext('2d'), im = g.createImageData(N, N), p = im.data, band = bands[c.z] ??= bandOf(c.z), M = N + 1, d = new Int16Array(M * M), xs = new Float64Array(M); let any = false;
    for (let i = 0; i < M; i++) xs[i] = X(i + .5);
    for (let j = 0; j < M; j++) { const y = Y(j + .5); for (let i = 0; i < M; i++) { const m = mix(xs[i], y); if (m === null) d[j * M + i] = -1; else { any = true; d[j * M + i] = Math.max(0, Math.min(17000, Math.round(m) + 50)); } } }
    if (!any) return;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * M + i, m = d[k]; if (m < 0) continue; const o = (j * N + i) * 4, r = d[k + 1], b = d[k + M], q = band[m];
      const line = r >= 0 && band[r] !== q || b >= 0 && band[b] !== q, f = line ? (m < 1500 ? .66 : 1.55) : 1;
      p[o] = Math.min(255, shade[m * 3] * f); p[o + 1] = Math.min(255, shade[m * 3 + 1] * f); p[o + 2] = Math.min(255, shade[m * 3 + 2] * f); p[o + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    if (c.z < 10) return;
    g.font = `600 ${11 * R}px -apple-system, "Segoe UI", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const a of [43, 128, 213]) for (const b of [43, 128, 213]) { // measured at the middle of each number
      const m = mix(X(a * R), Y(b * R)); if (m === null) continue; const t = m / 10;
      g.fillStyle = t > 45 ? '#fff' : '#12343f'; g.fillText(t < 10 ? t.toFixed(1) : Math.round(t), a * R, b * R);
    }
  }
  return { load, at, ready: () => !!v, layer: o => new Layer(o) };
})();
