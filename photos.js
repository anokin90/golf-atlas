// Aerial photos behind the hole map. Only services whose licence allows this use are listed: New South Wales is
// Creative Commons Attribution; Queensland and Tasmania are for non-commercial use, so this app must stay free.
// Victoria's service needs a paid licence, and no open one was found for SA, WA or the NT.
const Photos = (() => {
  const arc = b => (z, x, y) => `${b}/tile/${z}/${y}/${x}`;
  const SRC = [
    { id: 'nsw', st: ['NSW', 'ACT'], max: 20, url: arc('https://maps.six.nsw.gov.au/arcgis/rest/services/public/NSW_Imagery/MapServer'), by: '© State of New South Wales (Spatial Services), CC BY' },
    { id: 'qld', st: ['QLD'], max: 20, url: arc('https://spatial-img.information.qld.gov.au/arcgis/rest/services/Basemaps/LatestStateProgram_AllUsers/ImageServer'), by: '© State of Queensland, © Planet Labs, CC BY-NC' },
    { id: 'tas', st: ['TAS'], max: 19, url: arc('https://services.thelist.tas.gov.au/arcgis/rest/services/Basemaps/Orthophoto/MapServer'), by: '© State of Tasmania, CC BY-NC-ND 3.0 AU' }
  ];
  // The copy that runs inside claude.ai is not allowed to load pictures from other sites, so it keeps the drawn map
  const source = st => (typeof window !== 'undefined' && window.claude) ? null : SRC.find(s => s.st.includes(st)) || null;
  const KY = 110600, kx = lat => 111320 * Math.cos(lat * Math.PI / 180);
  const tx = (lon, z) => (lon + 180) / 360 * 2 ** z, ty = (lat, z) => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** z;
  const lonOf = (x, z) => x / 2 ** z * 360 - 180, latOf = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI;
  // Every tile that touches a box of local metres [west, south, east, north] around the course centre c
  function cover(c, [w, s, e, n], z) {
    const k = kx(c[0]), x0 = Math.floor(tx(c[1] + w / k, z)), x1 = Math.floor(tx(c[1] + e / k, z)), y0 = Math.floor(ty(c[0] + n / KY, z)), y1 = Math.floor(ty(c[0] + s / KY, z)), o = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) o.push([z, x, y]);
    return o;
  }
  class Layer {
    constructor(src, c, redraw) { Object.assign(this, { src, c, k: kx(c[0]), redraw, t: new Map(), good: 0, bad: 0 }); }
    get dead() { return !this.good && this.bad > 3; }
    get(z, x, y, ask) {
      const id = z + '/' + x + '/' + y; let e = this.t.get(id);
      if (e) { this.t.delete(id); this.t.set(id, e); } else if (ask) {
        const im = new Image(); im.crossOrigin = 'anonymous'; im.decoding = 'async'; e = { im, ok: false };
        im.onload = () => { e.ok = true; this.good++; this.redraw(); };
        im.onerror = () => { this.bad++; e.bad = true; setTimeout(() => this.t.delete(id), 20000); this.redraw(); };
        im.src = this.src.url(z, x, y); this.t.set(id, e);
        if (this.t.size > 420) this.t.delete(this.t.keys().next().value);
      }
      return e?.ok ? e.im : null;
    }
    // v is the pan and zoom view. Its world is local metres with north up the screen, so y is negated
    draw(g, v) {
      const p = [[0, 0], [v.w, 0], [0, v.h], [v.w, v.h]].map(q => v.inv(...q)), xs = p.map(q => q[0]), ys = p.map(q => -q[1]), b = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      let z = Math.min(this.src.max, Math.max(11, Math.round(Math.log2(156543.03 * Math.cos(this.c[0] * Math.PI / 180) * v.k * 1.6)))), a = cover(this.c, b, z);
      while (a.length > 90 && z > 11) a = cover(this.c, b, --z);
      const at = (x, y) => v.at((lonOf(x, z) - this.c[1]) * this.k, -(latOf(y, z) - this.c[0]) * KY), mid = v.inv(v.w / 2, v.h / 2), cx = tx(this.c[1] + mid[0] / this.k, z), cy = ty(this.c[0] - mid[1] / KY, z);
      a.sort((m, n) => Math.hypot(m[1] + .5 - cx, m[2] + .5 - cy) - Math.hypot(n[1] + .5 - cx, n[2] + .5 - cy));
      let full = 0;
      for (const [, x, y] of a) {
        let im = this.get(z, x, y, true), d = 0; if (im) full++;
        // While a tile loads, stretch the nearest coarser one that has already arrived
        while (!im && ++d < 6) im = this.get(z - d, x >> d, y >> d, false);
        if (!im) continue;
        const o = at(x, y), r = at(x + 1, y), s = at(x, y + 1), n = 256 / 2 ** d, m = 2 ** d, f = 256 / 255.4;
        g.save(); g.transform((r[0] - o[0]) / 256 * f, (r[1] - o[1]) / 256 * f, (s[0] - o[0]) / 256 * f, (s[1] - o[1]) / 256 * f, o[0], o[1]);
        g.drawImage(im, (x % m) * n, (y % m) * n, n, n, 0, 0, 256, 256); g.restore();
      }
      return full / a.length;
    }
    // Fetch a whole course so the photos are there without signal. The service worker keeps them
    async save(box, z = 18) {
      z = Math.min(z, this.src.max); let a = cover(this.c, box, z); while (a.length > 260) a = cover(this.c, box, --z);
      const q = [...cover(this.c, box, z - 2), ...a].map(t => this.src.url(...t)); let bad = 0;
      await Promise.all(Array.from({ length: 5 }, async () => { while (q.length && bad < 6) { try { const r = await fetch(q.shift(), { mode: 'cors' }); if (!r.ok) bad++; else await r.blob(); } catch { bad++; } } }));
      return !bad;
    }
  }
  return { source, Layer, cover, SRC, tx, ty };
})();
if (typeof module !== 'undefined') module.exports = { Photos };
