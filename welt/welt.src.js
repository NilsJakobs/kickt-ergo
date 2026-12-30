/* 3D-Landschaft für echte Strecken. Wird von index.html nur geladen, wenn 3D eingeschaltet ist.
   Gelände: Höhenkacheln (Terrarium) aus dem AWS-Bestand „Terrain Tiles“. Wald, Wasser, Häuser, Wege: OpenStreetMap über OpenFreeMap.
   Bauen: siehe welt/README.md. Achsen: x Ost, y oben, z Süd, in Metern ab dem Start der Strecke. */
import {
  AmbientLight, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, ConeGeometry, CylinderGeometry, DirectionalLight, DoubleSide,
  FogExp2, Group, HemisphereLight, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, PerspectiveCamera, PlaneGeometry,
  Quaternion, RepeatWrapping, Scene, ShaderMaterial, ShapeUtils, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector2, Vector3, WebGLRenderer
} from 'three';

const CIRC = 40075016.686, ZV = 14, ZH = 12, ZF = 10;           // Zoomstufen: Karte, Höhen nah, Höhen und Wald fern
const CH = 320, CELLS = 32, TEX = 384;                           // Geländestück: Kantenlänge in m, Raster, Bildpunkte der Bodentextur
const FARW = 14000, FARN = 100;                                  // ferne Landschaft: Breite in m, Raster
const AHEAD = 1500, BEHIND = 160, SIDE = 560;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), lerp = (a, b, t) => a + (b - a) * t, smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const mercX = lo => (lo + 180) / 360, mercY = la => .5 - Math.log(Math.tan(Math.PI / 4 + la * Math.PI / 360)) / 2 / Math.PI;
const rng = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/* ---------- Vektorkacheln lesen (Mapbox Vector Tile) ---------- */
const WANT = new Set(['landcover', 'landuse', 'park', 'water', 'waterway', 'transportation', 'building']);
export function readTile(buf) {
  const b = new Uint8Array(buf), dv = new DataView(b.buffer, b.byteOffset, b.byteLength), dec = new TextDecoder(), out = {};
  let p = 0;
  const vi = () => { let r = 0, m = 1, c; do { c = b[p++]; r += (c & 127) * m; m *= 128; } while (c > 127 && p < b.length); return r; };
  const skip = w => { if (w === 0) vi(); else if (w === 1) p += 8; else if (w === 2) { const n = vi(); p += n; } else if (w === 5) p += 4; else throw new Error('Kachel nicht lesbar'); };
  const each = (end, f) => { while (p < end) { const t = vi(); f(t >> 3, t & 7); } };
  each(b.length, (k, w) => {
    if (k !== 3) return skip(w);
    const end = vi() + p, L = { name: '', keys: [], vals: [], ext: 4096, raw: [] };
    each(end, (k, w) => {
      if (k === 1) { const n = vi(); L.name = dec.decode(b.subarray(p, p + n)); p += n; }
      else if (k === 2) { const n = vi(); L.raw.push([p, p + n]); p += n; }
      else if (k === 3) { const n = vi(); L.keys.push(dec.decode(b.subarray(p, p + n))); p += n; }
      else if (k === 4) {
        const e = vi() + p; let v = null;
        each(e, (k, w) => {
          if (k === 1) { const n = vi(); v = dec.decode(b.subarray(p, p + n)); p += n; } else if (k === 2) { v = dv.getFloat32(p, true); p += 4; } else if (k === 3) { v = dv.getFloat64(p, true); p += 8; }
          else if (k === 4 || k === 5) v = vi(); else if (k === 6) { const n = vi(); v = n % 2 ? -(n + 1) / 2 : n / 2; } else if (k === 7) v = !!vi(); else skip(w);
        }); L.vals.push(v);
      } else if (k === 5) L.ext = vi(); else skip(w);
    });
    if (!WANT.has(L.name)) { p = end; return; }
    const list = out[L.name] = [];
    for (const [a, e] of L.raw) {
      p = a; let type = 0, tags = [], g = [];
      each(e, (k, w) => { if (k === 2) { const n = vi() + p; while (p < n) tags.push(vi()); } else if (k === 3) type = vi(); else if (k === 4) { const n = vi() + p; while (p < n) g.push(vi()); } else skip(w); });
      const pr = {}; for (let i = 0; i + 1 < tags.length; i += 2) pr[L.keys[tags[i]]] = L.vals[tags[i + 1]];
      const parts = []; let cur = null, x = 0, y = 0;
      for (let i = 0; i < g.length;) {
        const c = g[i++], id = c & 7, n = c >> 3;
        if (id === 7) continue;
        for (let j = 0; j < n; j++) { const dx = g[i++], dy = g[i++]; x += (dx >> 1) ^ -(dx & 1); y += (dy >> 1) ^ -(dy & 1); if (id === 1) parts.push(cur = []); cur.push(x / L.ext, y / L.ext); }
      }
      list.push({ type, pr, parts });
    }
    p = end;
  });
  return out;
}

const ROAD = { motorway: 9, trunk: 8.5, primary: 7.6, secondary: 6.8, tertiary: 6.2, minor: 5, service: 3.8, track: 3, path: 2.4, cycleway: 2.8, busway: 5, raceway: 7 };
const PENALTY = { path: 5, service: 4, motorway: 30, trunk: 6, rail: 99, transit: 99, ferry: 99, pier: 20 };

export class World {
  /* o: {canvas, line:[[Breite,Länge],…] im Abstand step, step, len, names:[[s,Text],…], dusk, get(url)→Promise<ArrayBuffer>} */
  constructor(o) {
    this.o = o; this.n = o.line.length; this.step = o.step; this.len = o.len; this.dusk = !!o.dusk; this.dead = false; this.q = 0; this.progress = 0; this.ready = false; this.fail = 0;
    const [la, lo] = o.line[0]; this.mx = mercX(lo); this.my = mercY(la); this.k = CIRC * Math.cos(la * Math.PI / 180);
    const bx = this.bx = new Float64Array(this.n), bz = this.bz = new Float64Array(this.n), X = o.line.map(q => (mercX(q[1]) - this.mx) * this.k), Z = o.line.map(q => (mercY(q[0]) - this.my) * this.k);
    for (let i = 0; i < this.n; i++) { let a = 0, b = 0, w = 0; for (let j = -2; j <= 2; j++) { const k = clamp(i + j, 0, this.n - 1), g = [.4, .24, .06][Math.abs(j)]; a += X[k] * g; b += Z[k] * g; w += g; } bx[i] = a / w; bz[i] = b / w; } // Zittern des GPS dämpfen
    this.x = new Float64Array(this.n); this.z = new Float64Array(this.n); this.y = new Float32Array(this.n); this.hw = new Float32Array(this.n); this.un = new Uint8Array(this.n); // endgültige Lage der Straße
    this.fin = new Uint8Array(this.n); this.raw = new Uint8Array(this.n); this.ox = new Float32Array(this.n); this.oz = new Float32Array(this.n); this.ow = new Float32Array(this.n); this.rh = new Float32Array(this.n); this.rw = new Float32Array(this.n); this.ru = new Uint8Array(this.n);
    this.vt = new Map(); this.dem = new Map(); this.busy = 0; this.wait = []; this.chunks = new Map(); this.roads = new Map(); this.jobs = []; this.far = null;
    const R = this.r = new WebGLRenderer({ canvas: o.canvas, antialias: true, powerPreference: 'high-performance' }); R.outputColorSpace = SRGBColorSpace;
    this.sc = new Scene(); this.cam = new PerspectiveCamera(60, 1, .3, 16000); this.lookY = null;
    this.look(); this.mats(); this.me = this.cyclist(false); this.foe = this.cyclist(true); this.foe.visible = false; this.sc.add(this.me, this.foe);
    this.size(o.canvas.clientWidth || 300, o.canvas.clientHeight || 150);
  }
  look() {
    const d = this.dusk; this.pal = d
      ? { top: '#28486b', mid: '#a88f8a', low: '#f3c08d', fog: '#c9a68c', sun: '#ffd09a', sunI: 2.7, hemi: '#c3cbdc', gnd: '#7a6c55', hemiI: 1.9 }
      : { top: '#3f83c4', mid: '#8fbfe4', low: '#dcebf2', fog: '#c9dce4', sun: '#fff2d8', sunI: 2.3, hemi: '#cfe4f5', gnd: '#8f8b6c', hemiI: 1.85 };
    const p = this.pal; this.sc.fog = new FogExp2(p.fog, .00023);
    const dir = this.sunDir = new Vector3(d ? -.8 : -.45, d ? .3 : .75, d ? -.45 : .5).normalize();
    const sun = new DirectionalLight(p.sun, p.sunI); sun.position.copy(dir); this.sc.add(sun, new HemisphereLight(p.hemi, p.gnd, p.hemiI), new AmbientLight('#ffffff', .12));
    this.sky = new Mesh(new SphereGeometry(9000, 24, 14), new ShaderMaterial({
      side: BackSide, depthWrite: false, fog: false, uniforms: { a: { value: new Color(p.top) }, b: { value: new Color(p.mid) }, c: { value: new Color(p.low) }, s: { value: dir }, g: { value: new Color(p.sun) } },
      vertexShader: 'varying vec3 v;void main(){v=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec3 v;uniform vec3 a,b,c,s,g;
        float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
        float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
        void main(){vec3 d=normalize(v);float y=max(d.y,0.);vec3 k=mix(c,b,smoothstep(0.,.22,y));k=mix(k,a,smoothstep(.12,.75,y));
          float q=max(dot(d,s),0.);k+=g*(pow(q,900.)*1.2+pow(q,18.)*.22);
          if(d.y>.03){vec2 u=d.xz/(d.y+.12)*1.4;float m=n(u*1.3)*.55+n(u*2.9)*.3+n(u*6.1)*.15;k=mix(k,mix(g,vec3(1.),.6),smoothstep(.52,.8,m)*.75*smoothstep(.03,.2,d.y));}
          gl_FragColor=vec4(k,1.);
          #include <colorspace_fragment>
        }` }));
    this.sky.frustumCulled = false; this.sc.add(this.sky);
  }
  mats() {
    const L = c => new MeshLambertMaterial(c), cv = (w, h, f) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 4; return t; }, r = rng(7);
    this.tx = {
      wall: cv(64, 64, (g, w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.fillStyle = '#d9d9d9'; g.fillRect(18, 14, 28, 36); g.fillStyle = '#5d6f7c'; g.fillRect(21, 17, 22, 30); g.fillStyle = '#e8e8e8'; g.fillRect(31, 17, 2, 30); }),
      asphalt: cv(128, 128, (g, w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); for (let i = 0; i < 2600; i++) { const v = 226 + r() * 29 | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(r() * w, r() * h, 1.6, 1.6); } }),
      grain: null
    };
    this.fine = m => { m.onBeforeCompile = S => {
      S.vertexShader = S.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 wP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nwP=(modelMatrix*vec4(position,1.)).xyz;');
      S.fragmentShader = S.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 wP;float hh(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x*37.);}
        float nn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hh(i),hh(i+vec2(1,0)),f.x),mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x),f.y);}`)
        .replace('#include <map_fragment>', `#include <map_fragment>
        {float D=distance(wP,cameraPosition);vec2 q=mod(wP.xz,512.);float k=nn(q*.33)*.5+nn(q*1.7)*.3*(1.-smoothstep(60.,220.,D))+nn(q*7.)*.35*(1.-smoothstep(12.,50.,D));float m=.25+.15*(1.-smoothstep(60.,220.,D))+.175*(1.-smoothstep(12.,50.,D));diffuseColor.rgb*=1.+(k-m)*.62;}`);
    }; return m; };
    this.m = {
      wall: L({ vertexColors: true, map: this.tx.wall }), plain: L({ vertexColors: true, side: DoubleSide }), road: L({ vertexColors: true, map: this.tx.asphalt }),
      line: L({ color: '#f3f4f0', polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), tree: L({ vertexColors: true, flatShading: true })
    };
    const col = (g, f) => { const p = g.attributes.position, c = new Float32Array(p.count * 3), k = new Color(); for (let i = 0; i < p.count; i++) { k.set(f(p.getY(i))); c.set([k.r, k.g, k.b], i * 3); } g.setAttribute('color', new BufferAttribute(c, 3)); return g; };
    const join = l => { const P = [], N = [], C = []; for (let g of l) { if (g.index) g = g.toNonIndexed(); P.push(...g.attributes.position.array); N.push(...g.attributes.normal.array); C.push(...g.attributes.color.array); } const o = new BufferGeometry(); o.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); o.setAttribute('normal', new BufferAttribute(new Float32Array(N), 3)); o.setAttribute('color', new BufferAttribute(new Float32Array(C), 3)); return o; };
    const trunk = (h, w) => col(new CylinderGeometry(w * .7, w, h, 5, 1, true).translate(0, h / 2, 0), () => '#5a4632');
    this.geo = {
      fir: join([trunk(.14, .022), col(new ConeGeometry(.2, .52, 7, 1, true).translate(0, .36, 0), () => '#d5d5d5'), col(new ConeGeometry(.15, .5, 7, 1, true).translate(0, .75, 0), () => '#ffffff')]),
      oak: join([trunk(.36, .03), col(new IcosahedronGeometry(.25, 1).scale(1, 1.15, 1).translate(0, .62, 0), y => y > .75 ? '#ffffff' : y > .5 ? '#e2e2e2' : '#bdbdbd'), col(new IcosahedronGeometry(.17, 0).translate(.15, .48, .08), () => '#d2d2d2'), col(new IcosahedronGeometry(.15, 0).translate(-.13, .55, -.1), () => '#dadada')]),
      post: join([col(new BoxGeometry(.12, .9, .1).translate(0, .45, 0), () => '#f2f2ee'), col(new BoxGeometry(.125, .16, .105).translate(0, .72, 0), () => '#22282b')])
    };
  }
  size(w, h) { this.w = Math.max(2, w); this.h = Math.max(2, h); this.r.setPixelRatio(Math.min(window.devicePixelRatio || 1, [2, 1.5, 1, .75][this.q])); this.r.setSize(this.w, this.h, false); const a = this.w / this.h; this.cam.aspect = a; this.cam.fov = a >= 1.2 ? 55 : clamp(2 * Math.atan(Math.tan(27 * Math.PI / 180) / a) * 180 / Math.PI, 55, 78); this.cam.updateProjectionMatrix(); }
  quality(q) { q = clamp(q, 0, 3); if (q === this.q) return; this.q = q; this.size(this.w, this.h); for (const c of this.chunks.values()) this.thin(c); }
  thin(c) { for (const t of c.trees || []) t.count = Math.ceil(t.userData.all * [1, .7, .45, .25][this.q]); }

  /* ---------- Kacheln holen: höchstens 4 zugleich, die nächsten zuerst ---------- */
  want(map, key, url, use, prio) {
    let t = map.get(key); if (t) { t.prio = Math.min(t.prio, prio); return t; }
    t = { st: 0, prio, url, use, key }; map.set(key, t); this.wait.push(t); return t;
  }
  pump() {
    if (this.dead) return; this.wait.sort((a, b) => b.prio - a.prio);
    while (this.busy < 4 && this.wait.length) {
      const t = this.wait.pop(); this.busy++; let tries = 0;
      const go = () => this.o.get(t.url).then(b => t.use(t, b)).then(() => { t.st = 1; this.good = (this.good || 0) + 1; }, e => { if (++tries < 3 && !this.dead) return new Promise(r => setTimeout(r, 700 * tries)).then(go); t.st = 2; this.fail++; });
      go().finally(() => { this.busy--; if (!this.dead) { this.dirty = true; this.pump(); } });
    }
  }
  tileOf(x, z, zoom) { const n = 2 ** zoom; return [Math.floor((x / this.k + this.mx) * n), Math.floor((z / this.k + this.my) * n)]; }
  vtile(tx, ty, prio) { return this.want(this.vt, tx + '/' + ty, this.o.vector.replace('{z}', ZV).replace('{x}', tx).replace('{y}', ty), (t, b) => { t.d = this.toWorld(readTile(b), tx, ty, ZV); }, prio); }
  dtile(z, tx, ty, prio) { return this.want(this.dem, z + '/' + tx + '/' + ty, this.o.height.replace('{z}', z).replace('{x}', tx).replace('{y}', ty), async (t, b) => { t.h = await this.png(b); }, prio); }
  async png(b) {
    const u = URL.createObjectURL(new Blob([b], { type: 'image/png' }));
    try { const i = new Image(); i.src = u; await i.decode(); const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(i, 0, 0, 256, 256); const d = g.getImageData(0, 0, 256, 256).data, h = new Float32Array(65536); for (let j = 0; j < 65536; j++) h[j] = d[j * 4] * 256 + d[j * 4 + 1] + d[j * 4 + 2] / 256 - 32768; return h; } finally { URL.revokeObjectURL(u); }
  }
  toWorld(d, tx, ty, zoom) {
    const n = 2 ** zoom, ax = (tx / n - this.mx) * this.k, az = (ty / n - this.my) * this.k, s = this.k / n;
    for (const l in d) for (const f of d[l]) {
      let a = 1e9, b = 1e9, c = -1e9, e = -1e9;
      f.parts = f.parts.map(p => { const o = new Float32Array(p.length); for (let i = 0; i < p.length; i += 2) { const x = o[i] = ax + p[i] * s, z = o[i + 1] = az + p[i + 1] * s; if (x < a) a = x; if (x > c) c = x; if (z < b) b = z; if (z > e) e = z; } return o; });
      f.bb = [a, b, c, e];
    } return d;
  }
  px(z, gx, gy) { const tx = gx >> 8, ty = gy >> 8, t = this.dem.get(z + '/' + tx + '/' + ty); return t && t.h ? t.h[(gy & 255) * 256 + (gx & 255)] : NaN; }
  demAt(x, z, zoom = ZH) { // Höhe über Null oder NaN
    const n = 2 ** zoom * 256, gx = (x / this.k + this.mx) * n - .5, gy = (z / this.k + this.my) * n - .5, i = Math.floor(gx), j = Math.floor(gy), u = gx - i, v = gy - j;
    const a = this.px(zoom, i, j), b = this.px(zoom, i + 1, j), c = this.px(zoom, i, j + 1), d = this.px(zoom, i + 1, j + 1), h = (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
    if (h === h) return h; for (const q of [a, b, c, d]) if (q === q) return q; return NaN;
  }
  need(s) { // Kacheln rund um den Fahrer und die nächsten Kilometer anfordern
    const i0 = clamp(Math.floor(s / this.step), 0, this.n - 1), i1 = Math.min(this.n - 1, i0 + Math.ceil(3200 / this.step));
    const mark = (x, z, r, p) => { for (const [dx, dz] of [[0, 0], [r, r], [r, -r], [-r, r], [-r, -r], [r, 0], [-r, 0], [0, r], [0, -r]]) { const [a, b] = this.tileOf(x + dx, z + dz, ZV); this.vtile(a, b, p + (dx || dz ? 3 : 0)); const [c, d] = this.tileOf(x + dx * 1.3, z + dz * 1.3, ZH); this.dtile(ZH, c, d, p); } };
    for (let i = i0; i <= i1; i += Math.max(1, Math.round(160 / this.step))) mark(this.bx[i], this.bz[i], 900, (i - i0) * this.step / 200);
    const X = this.bx[i0], Z = this.bz[i0], F = FARW / 2 + 1600; for (const dx of [-F, 0, F]) for (const dz of [-F, 0, F]) { const [a, b] = this.tileOf(X + dx, Z + dz, ZF); this.dtile(ZF, a, b, 6); this.want(this.vt, 'f' + a + '/' + b, this.o.vector.replace('{z}', ZF).replace('{x}', a).replace('{y}', b), (t, u) => { t.d = this.toWorld(readTile(u), a, b, ZF); }, 7); }
    this.pump();
    // weit entfernte Kacheln wieder freigeben
    if (this.vt.size > 70) for (const [k, t] of this.vt) if (t.st && k[0] !== 'f') { const [a, b] = k.split('/').map(Number), n = 2 ** ZV, x = ((a + .5) / n - this.mx) * this.k, z = ((b + .5) / n - this.my) * this.k; if (Math.hypot(x - X, z - Z) > 7000) this.vt.delete(k); }
  }

  /* ---------- Straße: auf die Wege der Karte rücken, Höhe aus dem Gelände ---------- */
  settle(s) {
    const i0 = Math.max(0, Math.floor((s - 900) / this.step)), i1 = Math.min(this.n - 1, Math.ceil((s + 3400) / this.step)), todo = new Set(), ok = new Map();
    for (let i = i0; i <= i1; i++) if (!this.raw[i]) { const [a, b] = this.tileOf(this.bx[i], this.bz[i], ZV), k = a + '/' + b, t = this.vt.get(k), [c, d] = this.tileOf(this.bx[i], this.bz[i], ZH), h = this.dem.get(ZH + '/' + c + '/' + d); if (t && t.st && h && h.st) ok.set(k, (ok.get(k) ?? true)); else ok.set(k, false); }
    for (const [k, v] of ok) if (v) todo.add(k);
    for (const k of todo) { this.match(k); break; } // eine Kachel je Bild
    const done = i => i < 0 || i >= this.n || this.raw[i];
    for (let i = 0; i < this.n; i++) {
      if (this.fin[i] || !this.raw[i]) continue; let all = true; for (let j = -6; j <= 6 && all; j++) all = done(i + j); if (!all) continue;
      let a = 0, b = 0, w = .25, h = 0, hh = 0, q = 0, qq = 0;
      for (let j = -6; j <= 6; j++) { const k = i + j; if (k < 0 || k >= this.n) continue; const g = Math.exp(-j * j / 9); a += g * this.ow[k] * this.ox[k]; b += g * this.ow[k] * this.oz[k]; w += g * this.ow[k]; h += g * this.rh[k]; hh += g; q += g * this.rw[k]; qq += g; }
      this.x[i] = this.bx[i] + a / w; this.z[i] = this.bz[i] + b / w; this.y[i] = h / hh; this.hw[i] = q / qq / 2; this.un[i] = this.ru[i]; this.fin[i] = 1; this.dirty = true;
    }
  }
  match(key) { // alle Streckenpunkte in dieser Kachel dem nächsten passenden Weg zuordnen
    const t = this.vt.get(key), segs = [];
    for (const f of t.d && t.d.transportation || []) { if (f.type !== 2 || (PENALTY[f.pr.class] || 0) > 50) continue; for (const p of f.parts) segs.push([p, f]); }
    for (let i = 0; i < this.n; i++) {
      if (this.raw[i]) continue; const [a, b] = this.tileOf(this.bx[i], this.bz[i], ZV); if (a + '/' + b !== key) continue;
      const x = this.bx[i], z = this.bz[i], p = Math.max(0, i - 1), q = Math.min(this.n - 1, i + 1); let dx = this.bx[q] - this.bx[p], dz = this.bz[q] - this.bz[p]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      let best = 24, hit = null;
      for (const [P, f] of segs) {
        const B = f.bb; if (x < B[0] - 20 || x > B[2] + 20 || z < B[1] - 20 || z > B[3] + 20) continue; const pen = PENALTY[f.pr.class] || 0;
        for (let j = 0; j + 3 < P.length; j += 2) { const ex = P[j + 2] - P[j], ez = P[j + 3] - P[j + 1], m = ex * ex + ez * ez; if (!m) continue; const u = clamp(((x - P[j]) * ex + (z - P[j + 1]) * ez) / m, 0, 1), cx = P[j] + ex * u, cz = P[j + 1] + ez * u, d = Math.hypot(cx - x, cz - z); if (d > 20 || d + pen >= best || Math.abs(ex * dz - ez * dx) / Math.sqrt(m) > .5) continue; best = d + pen; hit = [cx - x, cz - z, f]; }
      }
      if (hit) { this.ox[i] = hit[0]; this.oz[i] = hit[1]; this.ow[i] = 1; } const c = hit && hit[2].pr, w = c ? ROAD[c.class] || 5 : 5; this.rw[i] = w; this.ru[i] = c && (c.surface === 'unpaved' || (c.class === 'track' && c.surface !== 'paved')) ? 1 : 0;
      const h = this.demAt(x + (hit ? hit[0] : 0), z + (hit ? hit[1] : 0)); this.rh[i] = h === h ? h : this.lastH || 0; this.lastH = this.rh[i]; /* fehlt eine Höhenkachel, bleibt die Straße eben */ this.raw[i] = 1;
    }
  }
  at(s, o = {}) { // Lage auf der Straße nach s Metern, als glatte Kurve durch die Punkte
    const f = clamp(s / this.step, 0, this.n - 1.0001), i = Math.floor(f), t = f - i, k = j => clamp(i + j, 0, this.n - 1), a = k(-1), b = i, c = k(1), d = k(2), t2 = t * t, t3 = t2 * t;
    const cr = A => .5 * (2 * A[b] + (A[c] - A[a]) * t + (2 * A[a] - 5 * A[b] + 4 * A[c] - A[d]) * t2 + (3 * A[b] - A[a] - 3 * A[c] + A[d]) * t3), dv = A => .5 * ((A[c] - A[a]) + 2 * (2 * A[a] - 5 * A[b] + 4 * A[c] - A[d]) * t + 3 * (3 * A[b] - A[a] - 3 * A[c] + A[d]) * t2);
    o.x = cr(this.x); o.y = cr(this.y); o.z = cr(this.z); const ex = dv(this.x), ez = dv(this.z), l = Math.hypot(ex, ez) || 1; o.dx = ex / l; o.dz = ez / l; o.g = dv(this.y) / l; o.w = lerp(this.hw[b], this.hw[c], t); o.un = this.un[b]; o.ok = this.fin[a] && this.fin[b] && this.fin[c] && this.fin[d]; return o;
  }
  near(x0, z0, x1, z1, r) { const l = []; for (let i = 0; i + 1 < this.n; i++) if (this.fin[i] && this.fin[i + 1] && this.x[i] > x0 - r && this.x[i] < x1 + r && this.z[i] > z0 - r && this.z[i] < z1 + r) l.push(i); return l; }
  dist(x, z, l) { // Abstand zur Straße, dazu Höhe und halbe Breite dort
    let best = 1e18, h = 0, w = 3; for (const i of l) { const ax = this.x[i], az = this.z[i], ex = this.x[i + 1] - ax, ez = this.z[i + 1] - az, m = ex * ex + ez * ez || 1, u = clamp(((x - ax) * ex + (z - az) * ez) / m, 0, 1), dx = ax + ex * u - x, dz = az + ez * u - z, d = dx * dx + dz * dz; if (d < best) { best = d; h = lerp(this.y[i], this.y[i + 1], u); w = this.hw[i]; } }
    this.dh = h; this.dw = w; return Math.sqrt(best);
  }
  ground(x, z, l) { let b = this.demAt(x, z); if (b !== b) b = this.demAt(x, z, ZF); const d = l.length ? this.dist(x, z, l) : 1e9; if (b !== b) b = d < 1e8 ? this.dh : 0; if (d > 95) return b; const w = 1 - smooth(17, 95, d); return b + (this.dh - b) * w - .38 * (1 - smooth(20, 40, d)); }

  /* ---------- Geländestück ---------- */
  build(cx, cz) {
    const x0 = cx * CH, z0 = cz * CH, tiles = this.tilesIn(x0, z0, x0 + CH, z0 + CH), c = { cx, cz, g: new Group(), trees: [], own: [] }; c.g.position.set(x0, 0, z0); c.g.matrixAutoUpdate = false; c.g.updateMatrix();
    const L = this.near(x0, z0, x0 + CH, z0 + CH, 115); this.sc.add(c.g); this.chunks.set(cx + '/' + cz, c);
    this.jobs.push([c, () => this.land(c, x0, z0, L, tiles)], [c, () => this.houses(c, x0, z0, L, tiles)], [c, () => this.woods(c, x0, z0, L)]);
  }
  tilesIn(x0, z0, x1, z1) { const [a, b] = this.tileOf(x0, z0, ZV), [c, d] = this.tileOf(x1, z1, ZV), l = []; for (let x = a; x <= c; x++) for (let y = b; y <= d; y++) { const t = this.vt.get(x + '/' + y); if (t) l.push(t); else return null; } return l; }
  canBuild(cx, cz) {
    const x0 = cx * CH, z0 = cz * CH, t = this.tilesIn(x0, z0, x0 + CH, z0 + CH); if (!t || t.some(q => !q.st)) return false;
    for (const [x, z] of [[x0, z0], [x0 + CH, z0], [x0, z0 + CH], [x0 + CH, z0 + CH]]) { const [a, b] = this.tileOf(x, z, ZH), d = this.dem.get(ZH + '/' + a + '/' + b); if (!d || !d.st) return false; }
    for (let i = 0; i < this.n; i++) if (!this.fin[i] && this.bx[i] > x0 - 130 && this.bx[i] < x0 + CH + 130 && this.bz[i] > z0 - 130 && this.bz[i] < z0 + CH + 130) return false; return true;
  }
  paint(g, S, x0, z0, W, tiles, mask) { // Boden malen; mask: Kennfarben statt schöner Farben, daraus entstehen die Bäume
    const s = S / W, X = x => (x - x0) * s, Z = z => (z - z0) * s, hit = f => f.bb[0] < x0 + W + 10 && f.bb[2] > x0 - 10 && f.bb[1] < z0 + W + 10 && f.bb[3] > z0 - 10;
    const area = f => { g.beginPath(); for (const p of f.parts) { for (let i = 0; i < p.length; i += 2) i ? g.lineTo(X(p[i]), Z(p[i + 1])) : g.moveTo(X(p[0]), Z(p[1])); g.closePath(); } g.fill('evenodd'); };
    const path = (f, w) => { g.lineWidth = w * s; g.beginPath(); for (const p of f.parts) for (let i = 0; i < p.length; i += 2) i ? g.lineTo(X(p[i]), Z(p[i + 1])) : g.moveTo(X(p[0]), Z(p[1])); g.stroke(); };
    const all = (n, fn) => { for (const t of tiles) for (const f of t.d && t.d[n] || []) if (hit(f)) fn(f); }, K = mask || { base: '#7f9a4c' };
    g.fillStyle = K.base; g.fillRect(0, 0, S, S); g.lineCap = g.lineJoin = 'round';
    const FIELD = ['#a3a655', '#8fa04c', '#b7a75e', '#85a04a', '#9c9a56', '#7c9747'];
    all('landuse', f => { const c = f.pr.class; if (/residential|suburb|quarter|neighbourhood/.test(c)) g.fillStyle = mask ? mask.town : '#8a9d63'; else if (/industrial|commercial|retail|railway|garages/.test(c)) g.fillStyle = mask ? mask.none : '#a4a38f'; else if (/cemetery/.test(c)) g.fillStyle = mask ? mask.town : '#6f8f4c'; else if (/pitch|playground|stadium|track/.test(c)) g.fillStyle = mask ? mask.none : '#6fa24b'; else return; area(f); });
    all('landcover', f => { const c = f.pr.class, u = f.pr.subclass; if (c === 'wood') g.fillStyle = mask ? mask.wood : '#4c6a34'; else if (c === 'farmland') g.fillStyle = mask ? mask.base : /orchard|vineyard/.test(u) ? '#7d9445' : FIELD[Math.abs(Math.round(f.bb[0] * 3 + f.bb[1] * 7)) % 6]; else if (c === 'grass') g.fillStyle = mask ? /park|garden|recreation|village/.test(u) ? mask.town : mask.base : '#7da04c'; else if (c === 'wetland') g.fillStyle = mask ? mask.base : '#6f8a52'; else if (c === 'rock') g.fillStyle = mask ? mask.none : '#9a958a'; else if (c === 'sand') g.fillStyle = mask ? mask.none : '#cfc08d'; else if (c === 'ice') g.fillStyle = mask ? mask.none : '#eef4f6'; else return; area(f); });
    all('water', f => { if (f.pr.brunnel === 'tunnel') return; g.fillStyle = mask ? mask.none : this.dusk ? '#7f8e9d' : '#5b93b4'; area(f); if (!mask) { g.strokeStyle = '#8c9b63'; path(f, 1.6); } });
    all('waterway', f => { if (f.pr.brunnel === 'tunnel') return; g.strokeStyle = mask ? mask.none : this.dusk ? '#7f8e9d' : '#5b93b4'; path(f, f.pr.class === 'river' ? 9 : f.pr.class === 'canal' ? 7 : 2); });
    if (!mask) all('building', f => { g.fillStyle = 'rgb(60 66 44/.4)'; g.strokeStyle = 'rgb(60 66 44/.25)'; area(f); path(f, 3); });
    const roads = []; all('transportation', f => { if (f.type === 2 && f.pr.brunnel !== 'tunnel') roads.push(f); });
    if (mask) { g.strokeStyle = mask.none; for (const f of roads) path(f, (ROAD[f.pr.class] || 3) + 3); all('building', f => { g.fillStyle = mask.none; area(f); g.strokeStyle = mask.none; path(f, 5); }); return; }
    for (const pass of [0, 1]) for (const f of roads) { const c = f.pr.class; if (/ferry|pier/.test(c)) continue; if (/rail|transit/.test(c)) { if (pass) { g.strokeStyle = '#7d766c'; path(f, 3.4); g.strokeStyle = '#b9b7b2'; path(f, .7); } continue; } const walk = c === 'path', un = f.pr.surface === 'unpaved' || (c === 'track' && f.pr.surface !== 'paved'), w = walk ? 1.7 : ROAD[c] || 4; if (walk && !pass) continue; g.strokeStyle = pass ? un ? '#a99a74' : walk ? '#a7a596' : '#777b7e' : un ? '#8a9058' : '#a3a68c'; path(f, pass ? w : w + 1.4); }
  }
  land(c, x0, z0, L, tiles) {
    const n = CELLS + 1, P = new Float32Array(n * n * 3), U = new Float32Array(n * n * 2), I = new Uint16Array(CELLS * CELLS * 6), d = CH / CELLS; c.H = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = j * n + i, h = this.ground(x0 + i * d, z0 + j * d, L); c.H[k] = h; P.set([i * d, h, j * d], k * 3); U.set([i / CELLS, 1 - j / CELLS], k * 2); }
    let q = 0; for (let j = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) { const a = j * n + i, b = a + 1, e = a + n, f = e + 1; I.set((i + j) % 2 ? [a, e, b, b, e, f] : [a, e, f, a, f, b], q); q += 6; }
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(P, 3)); g.setAttribute('uv', new BufferAttribute(U, 2)); g.setIndex(new BufferAttribute(I, 1)); g.computeVertexNormals();
    const cv = document.createElement('canvas'); cv.width = cv.height = TEX; const x = cv.getContext('2d'); this.paint(x, TEX, x0, z0, CH, tiles);
    const r = rng(c.cx * 7919 + c.cz * 104729); for (let i = 0; i < 1500; i++) { x.fillStyle = r() < .5 ? 'rgb(255 255 220/.07)' : 'rgb(20 40 0/.08)'; const s = 2 + r() * 7; x.fillRect(r() * TEX, r() * TEX, s, s); } // etwas Struktur
    const t = new CanvasTexture(cv); t.colorSpace = SRGBColorSpace; t.anisotropy = 4; const m = this.fine(new MeshLambertMaterial({ map: t })); c.own.push(g, t, m); c.g.add(new Mesh(g, m)); c.base = true; this.farDirty = true;
  }
  hAt(c, x, z) { const f = clamp(x / CH * CELLS, 0, CELLS - .001), e = clamp(z / CH * CELLS, 0, CELLS - .001), i = Math.floor(f), j = Math.floor(e), u = f - i, v = e - j, n = CELLS + 1, H = c.H, k = j * n + i; return (H[k] * (1 - u) + H[k + 1] * u) * (1 - v) + (H[k + n] * (1 - u) + H[k + n + 1] * u) * v; }
  houses(c, x0, z0, L, tiles) {
    const W = { p: [], n: [], c: [], u: [] }, B = { p: [], n: [], c: [] }, col = new Color(), WALL = ['#f1ead9', '#e9dcc0', '#f5f2ea', '#e3cfae', '#dfe0da', '#ecd9c8', '#d8c9b2'], ROOF = ['#9a4b38', '#87402f', '#a85b44', '#6f4a40', '#7a3f33'], seen = new Set();
    const tri = (o, a, b, d, col, uv) => { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l; for (const [i, q] of [a, b, d].entries()) { o.p.push(...q); o.n.push(nx, ny, nz); o.c.push(col.r, col.g, col.b); if (uv) o.u.push(...uv[i]); } };
    for (const t of tiles) for (const f of t.d && t.d.building || []) {
      if (f.pr.hide_3d || f.bb[2] < x0 || f.bb[0] > x0 + CH || f.bb[3] < z0 || f.bb[1] > z0 + CH) continue;
      for (const P of f.parts) {
        let m = P.length / 2; if (m > 3 && P[0] === P[2 * m - 2] && P[1] === P[2 * m - 1]) m--; if (m < 3) continue;
        let A = 0, sx = 0, sz = 0; for (let i = 0; i < m; i++) { const j = (i + 1) % m; A += P[2 * i] * P[2 * j + 1] - P[2 * j] * P[2 * i + 1]; sx += P[2 * i]; sz += P[2 * i + 1]; } A /= 2; sx /= m; sz /= m;
        if (A < 12 || sx < x0 || sx >= x0 + CH || sz < z0 || sz >= z0 + CH) continue; // negativ: Innenhof
        const id = Math.round(sx * 2) + '/' + Math.round(sz * 2); if (seen.has(id)) continue; seen.add(id);
        let hit = false; if (L.length) for (let i = 0; i < m && !hit; i++) hit = this.dist(P[2 * i], P[2 * i + 1], L) < this.dw + 1.4; if (hit || (L.length && this.dist(sx, sz, L) < this.dw + 3)) continue; // steht rechnerisch auf der Straße
        const r = rng(Math.round(sx * 13 + sz * 31)), h0 = Math.max(3, f.pr.render_height || 6), pt = []; let lo = 1e9; for (let i = 0; i < m; i++) { const x = P[2 * i] - x0, z = P[2 * i + 1] - z0; pt.push([x, z]); lo = Math.min(lo, this.hAt(c, x, z)); }
        // kleinstes Rechteck entlang der längsten Seite
        let bl = 0, ax = 1, az = 0; for (let i = 0; i < m; i++) { const q = pt[(i + 1) % m], ex = q[0] - pt[i][0], ez = q[1] - pt[i][1], l = Math.hypot(ex, ez); if (l > bl) { bl = l; ax = ex / l; az = ez / l; } }
        let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (const [x, z] of pt) { const u = x * ax + z * az, v = -x * az + z * ax; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
        const du = u1 - u0, dv = v1 - v0, gable = A / (du * dv) > .8 && Math.min(du, dv) < 16 && h0 < 16, rise = gable ? Math.min(du, dv) * .42 : 0, wall = Math.max(2.4, h0 - rise * .6), base = lo - .6, top = lo + wall; col.set(f.pr.colour && /^#[0-9a-f]{6}$/i.test(f.pr.colour) ? f.pr.colour : h0 > 18 ? '#c9ccca' : WALL[r() * WALL.length | 0]);
        for (let i = 0; i < m; i++) { const a = pt[i], b = pt[(i + 1) % m], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < .05) continue; const nu = Math.max(1, Math.round(l / 3.2)), nv = Math.max(1, Math.round(wall / 2.9)), bv = -.6 / 2.9, A0 = [a[0], base, a[1]], B0 = [b[0], base, b[1]], A1 = [a[0], top, a[1]], B1 = [b[0], top, b[1]]; tri(W, A0, A1, B1, col, [[0, bv], [0, nv], [nu, nv]]); tri(W, A0, B1, B0, col, [[0, bv], [nu, nv], [nu, bv]]); }
        const V = (u, v, y) => [u * ax - v * az, y, u * az + v * ax];
        if (gable) {
          col.set(ROOF[r() * ROOF.length | 0]); const e = .45, along = du >= dv, a0 = u0 - e, a1 = u1 + e, b0 = v0 - e, b1 = v1 + e, y0 = top - .25, y1 = top + rise, mid = along ? (v0 + v1) / 2 : (u0 + u1) / 2;
          const q = along ? [V(a0, b0, y0), V(a1, b0, y0), V(a1, mid, y1), V(a0, mid, y1), V(a0, b1, y0), V(a1, b1, y0)] : [V(a1, b0, y0), V(a1, b1, y0), V(mid, b1, y1), V(mid, b0, y1), V(a0, b0, y0), V(a0, b1, y0)];
          const up = (a, b, d) => { const ny = (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]); ny > 0 ? tri(B, a, b, d, col) : tri(B, a, d, b, col); };
          up(q[0], q[1], q[2]); up(q[0], q[2], q[3]); up(q[4], q[5], q[2]); up(q[4], q[2], q[3]);
          col.set('#e9e1d0'); const gv = along ? [[V(u0, v0, top), V(u0, v1, top), V(u0, mid, y1 - .1)], [V(u1, v0, top), V(u1, v1, top), V(u1, mid, y1 - .1)]] : [[V(u0, v0, top), V(u1, v0, top), V(mid, v0, y1 - .1)], [V(u0, v1, top), V(u1, v1, top), V(mid, v1, y1 - .1)]]; for (const [a, b, d] of gv) tri(B, a, b, d, col);
        } else { col.set(h0 > 12 ? '#8d8f8c' : '#94705e'); const sh = pt.map(q => new Vector2(q[0], q[1])); for (const [a, b, d] of ShapeUtils.triangulateShape(sh, [])) { const q = [a, b, d].map(i => [pt[i][0], top, pt[i][1]]), ny = (q[1][2] - q[0][2]) * (q[2][0] - q[0][0]) - (q[1][0] - q[0][0]) * (q[2][2] - q[0][2]); ny > 0 ? tri(B, q[0], q[1], q[2], col) : tri(B, q[0], q[2], q[1], col); } }
      }
    }
    for (const [o, m] of [[W, this.m.wall], [B, this.m.plain]]) { if (!o.p.length) continue; const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(o.p), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(o.n), 3)); g.setAttribute('color', new BufferAttribute(new Float32Array(o.c), 3)); if (o.u) g.setAttribute('uv', new BufferAttribute(new Float32Array(o.u), 2)); c.own.push(g); c.g.add(new Mesh(g, m)); }
    c.nb = B.p.length;
  }
  woods(c, x0, z0, L) {
    const S = 128, cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d', { willReadFrequently: true }); this.paint(g, S, x0, z0, CH, this.tilesIn(x0, z0, x0 + CH, z0 + CH) || [], { base: '#000000', wood: '#ff0000', town: '#00ff00', none: '#0000ff' });
    const D = g.getImageData(0, 0, S, S).data, r = rng(c.cx * 73856093 ^ c.cz * 19349663), fir = [], oak = [], G = 46, d = CH / G, mix = .5 + .5 * Math.sin(c.cx * .7 + c.cz * 1.3);
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      const x = (i + r()) * d, z = (j + r()) * d, k = ((z / CH * S | 0) * S + (x / CH * S | 0)) * 4, a = D[k] > 150, t = D[k + 1] > 150, no = D[k + 2] > 90, u = r(), v = r(), w = r(), e = L.length ? this.dist(x + x0, z + z0, L) : 1e9; if (no || e < this.dw + 2.6) continue;
      const far = e > 170 ? .1 : e > 75 ? .3 : 1, p = a ? .92 * far : t ? .07 * (e > 75 ? .5 : 1) : .006; if (u > p) continue;
      const big = a && far < 1 ? (far < .2 ? 1.9 : 1.35) : 1, h = (a ? 13 + v * 11 : 5 + v * 6) * (big > 1.5 ? 1.1 : 1); (a ? w < mix * .8 : w < .15) ? fir.push([x, z, h, big, v]) : oak.push([x, z, h, big, v]);
    }
    const M = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0), p = new Vector3(), s = new Vector3(), col = new Color();
    for (const [l, geo, tone] of [[fir, this.geo.fir, ['#2f5a35', '#3a6638', '#284f33']], [oak, this.geo.oak, ['#5c8238', '#6d8f3e', '#4d7534', '#7c9442']]]) {
      if (!l.length) continue; for (let i = l.length - 1; i > 0; i--) { const j = r() * (i + 1) | 0;[l[i], l[j]] = [l[j], l[i]]; }
      const im = new InstancedMesh(geo, this.m.tree, l.length); l.forEach(([x, z, h, b, v], i) => { M.compose(p.set(x, this.hAt(c, x, z) - .3, z), q.setFromAxisAngle(up, v * 40), s.set(h * b * .95, h, h * b * .95)); im.setMatrixAt(i, M); im.setColorAt(i, col.set(tone[Math.floor(v * 97) % tone.length]).multiplyScalar(.85 + v * .3)); });
      im.userData.all = l.length; im.computeBoundingSphere(); c.trees.push(im); c.g.add(im); c.own.push(im);
    } this.thin(c); c.full = true;
  }
  drop(k, c) { this.sc.remove(c.g); for (const o of c.own) o.dispose(); this.chunks.delete(k); this.jobs = this.jobs.filter(j => j[0] !== c); this.farDirty = true; }

  /* ---------- Fahrbahn in Stücken von 200 m ---------- */
  pave(k) {
    const s0 = k * 200, s1 = Math.min(this.len, s0 + 200), P = [], U = [], C = [], I = [], LP = [], LI = [], q = {}, tar = new Color('#6f7376'), dirt = new Color('#b09c74'), green = new Color('#74904a'), o = this.at(s0, {}), O = [o.x, o.z]; if (s1 - s0 < 1) return null;
    const n = Math.ceil((s1 - s0) / 4), posts = [];
    for (let i = 0; i <= n; i++) {
      this.at(lerp(s0, s1, i / n), q); if (!q.ok) return null; const nx = -q.dz, nz = q.dx, w = q.w, c = q.un ? dirt : tar, x = q.x - O[0], z = q.z - O[1], v = lerp(s0, s1, i / n) / 5;
      for (const [e, dy, k] of [[-w - 2.4, -.75, green], [-w, .02, green], [-w, .02, c], [w, .02, c], [w, .02, green], [w + 2.4, -.75, green]]) { P.push(x + nx * e, q.y + dy, z + nz * e); U.push(e / 5, v); C.push(k.r, k.g, k.b); }
      if (i < n) { const a = i * 6, b = a + 6; for (const j of [0, 2, 4]) I.push(a + j, a + j + 1, b + j, a + j + 1, b + j + 1, b + j); }
      if (!q.un && w >= 2.9) { const l = (x, z, y, e, h) => LP.push(x + nx * (e - h), y + .03, z + nz * (e - h), x + nx * (e + h), y + .03, z + nz * (e + h)); l(x, z, q.y, 0, .06); l(x, z, q.y, -w + .22, .06); l(x, z, q.y, w - .22, .06); } else for (let j = 0; j < 18; j++) LP.push(0);
      if (i < n && !q.un && w >= 2.9) { const a = i * 6, b = a + 6; if (i % 3 === 0) LI.push(a, a + 1, b, a + 1, b + 1, b); if (w >= 3.3) for (const j of [2, 4]) LI.push(a + j, a + j + 1, b + j, a + j + 1, b + j + 1, b + j); }
      if (i % 12 === 6 && w >= 2.9 && !q.un) for (const e of [-1, 1]) posts.push([x + nx * (w + .9) * e, q.y - .2, z + nz * (w + .9) * e, Math.atan2(q.dx, q.dz)]);
    }
    const G = new Group(), own = [], add = (p, idx, m, u, c) => { const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3)); if (u) g.setAttribute('uv', new BufferAttribute(new Float32Array(u), 2)); if (c) g.setAttribute('color', new BufferAttribute(new Float32Array(c), 3)); g.setIndex(idx); g.computeVertexNormals(); own.push(g); G.add(new Mesh(g, m)); };
    add(P, I, this.m.road, U, C); if (LI.length) add(LP, LI, this.m.line);
    if (posts.length) { const im = new InstancedMesh(this.geo.post, this.m.tree, posts.length), M = new Matrix4(), Q = new Quaternion(), up = new Vector3(0, 1, 0); posts.forEach((p, i) => { im.setMatrixAt(i, M.compose(new Vector3(p[0], p[1], p[2]), Q.setFromAxisAngle(up, p[3]), new Vector3(1, 1, 1))); }); own.push(im); G.add(im); }
    for (const [s, t] of this.o.names || []) if (s >= s0 && (s < s1 || (s1 >= this.len && s <= s1))) G.add(this.gate(s, t, O, own));
    G.position.set(O[0], 0, O[1]); this.sc.add(G); return { G, own };
  }
  gate(s, text, O, own) {
    const q = this.at(clamp(s, 1, this.len - 1), {}), g = new Group(), w = q.w + 1.3, grey = new MeshLambertMaterial({ color: '#dfe5e6' }), c = document.createElement('canvas'); c.width = 512; c.height = 96; const x = c.getContext('2d'); x.fillStyle = '#ffbf47'; x.fillRect(0, 0, 512, 96); x.fillStyle = '#1d1a10'; x.font = '700 66px system-ui,-apple-system,sans-serif'; x.textAlign = 'center'; x.fillText(text, 256, 72);
    const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; const m = new MeshBasicMaterial({ map: t }), post = new CylinderGeometry(.12, .12, 5.6, 8), sign = new BoxGeometry(2 * w, 1.3 * Math.min(1, w / 4 + .3), .16); for (const e of [-w, w]) { const p = new Mesh(post, grey); p.position.set(e, 2.4, 0); g.add(p); } const b = new Mesh(sign, [grey, grey, grey, grey, m, m]); b.position.y = 5; g.add(b);
    g.position.set(q.x - O[0], q.y, q.z - O[1]); g.rotation.y = Math.atan2(-q.dx, -q.dz); own.push(grey, t, m, post, sign); return g;
  }

  /* ---------- Ferne: grobes Gelände bis 7 km, unter den nahen Stücken abgesenkt ---------- */
  farUp(X, Z) {
    const cx = Math.round(X / 2000) * 2000, cz = Math.round(Z / 2000) * 2000, n = FARN + 1, d = FARW / FARN, fresh = !this.far || this.far.cx !== cx || this.far.cz !== cz;
    if (fresh) {
      const F = FARW / 2, H = new Float32Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const h = this.demAt(cx - F + i * d, cz - F + j * d, ZF); if (h !== h && ![...this.dem.values()].every(t => t.st)) return; H[j * n + i] = h === h ? h : 0; }
      const tl = [...this.vt].filter(([k]) => k[0] === 'f'); if (tl.some(([, t]) => !t.st)) return; if (this.far) { this.sc.remove(this.far.m); for (const o of this.far.own) o.dispose(); }
      const P = new Float32Array(n * n * 3), U = new Float32Array(n * n * 2), I = []; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = j * n + i; P.set([i * d - F, H[k], j * d - F], k * 3); U.set([i / FARN, 1 - j / FARN], k * 2); if (i < FARN && j < FARN) I.push(k, k + n, k + 1, k + 1, k + n, k + n + 1); }
      const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(P, 3)); g.setAttribute('uv', new BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals(); const S = 1024, cv = document.createElement('canvas'); cv.width = cv.height = S; const x = cv.getContext('2d'); this.paint(x, S, cx - F, cz - F, FARW, tl.map(q => q[1]));
      const t = new CanvasTexture(cv); t.colorSpace = SRGBColorSpace; t.anisotropy = 4; const m = new MeshLambertMaterial({ map: t }), M = new Mesh(g, m); M.position.set(cx, 0, cz); M.frustumCulled = false; this.sc.add(M); this.far = { cx, cz, H, g, m: M, own: [g, t, m] };
    }
    if (fresh || this.farDirty) {
      this.farDirty = false; const f = this.far, p = f.g.attributes.position, F = FARW / 2; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = j * n + i, x = f.cx - F + i * d, z = f.cz - F + j * d; let near = false; for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) { const c = this.chunks.get(Math.floor((x + a * d * .75) / CH) + '/' + Math.floor((z + b * d * .75) / CH)); if (c && c.base) near = true; } p.setY(k, f.H[k] - (near ? 45 : 5)); } p.needsUpdate = true;
    }
  }

  /* ---------- Fahrer ---------- */
  cyclist(ghost) {
    const g = new Group(), L = c => new MeshLambertMaterial(ghost ? { color: c, transparent: true, opacity: .5 } : { color: c }), M = { jersey: L(ghost ? '#ffd27a' : '#7fdcf5'), dark: L('#1b2b32'), skin: L('#c98f6b'), white: L('#f4f7f7'), bike: L(ghost ? '#ffffff' : '#ffbf47'), tyre: L('#15191b') };
    const rod = (m, r) => { const q = new Mesh(new CylinderGeometry(r, r, 1, 7), m); g.add(q); return q; }, A = new Vector3(), B = new Vector3(), Y = new Vector3(0, 1, 0), set = (q, a, b) => { A.fromArray(a); B.fromArray(b); q.position.copy(A).add(B).multiplyScalar(.5); const l = A.distanceTo(B); q.scale.set(1, l, 1); q.quaternion.setFromUnitVectors(Y, B.sub(A).normalize()); };
    const fix = (m, r, a, b) => set(rod(m, r), a, b), wheel = z => { const w = new Group(), t = new Mesh(new TorusGeometry(.335, .018, 6, 26), M.tyre); t.rotation.y = Math.PI / 2; w.add(t); for (let i = 0; i < 6; i++) { const s = new Mesh(new BoxGeometry(.008, .64, .008), M.white); s.rotation.x = i * Math.PI / 6; w.add(s); } w.position.set(0, .345, z); g.add(w); return w; };
    // Blickrichtung +z, Maße in m
    const wh = [wheel(-.42), wheel(.58)]; fix(M.bike, .021, [0, .3, 0], [0, .84, -.13]); fix(M.bike, .024, [0, .3, 0], [0, .78, .46]); fix(M.bike, .019, [0, .8, -.12], [0, .82, .44]); for (const x of [-.04, .04]) { fix(M.bike, .011, [x, .345, -.42], [x * .5, .3, 0]); fix(M.bike, .01, [x, .345, -.42], [0, .78, -.12]); fix(M.bike, .013, [x, .345, .58], [x * .6, .76, .46]); }
    fix(M.dark, .012, [0, .84, -.13], [0, .96, -.16]); const sad = new Mesh(new BoxGeometry(.14, .05, .27), M.dark); sad.position.set(0, .98, -.15); g.add(sad); fix(M.dark, .015, [-.21, .93, .5], [.21, .93, .5]); for (const x of [-.21, .21]) fix(M.dark, .015, [x, .93, .48], [x, .92, .62]);
    const body = new Mesh(new CylinderGeometry(.17, .145, .56, 10), M.jersey); body.scale.set(1.12, 1, .8); body.position.set(0, 1.21, .06); body.rotation.x = .82; g.add(body); const hip = new Mesh(new SphereGeometry(.165, 10, 8), M.dark); hip.scale.set(1.05, .85, 1); hip.position.set(0, 1.02, -.13); g.add(hip);
    fix(M.skin, .05, [0, 1.38, .27], [0, 1.47, .34]); const head = new Mesh(new SphereGeometry(.1, 10, 8), M.skin); head.position.set(0, 1.5, .37); g.add(head); const hel = new Mesh(new SphereGeometry(.125, 12, 8, 0, 7, 0, 1.75), M.white); hel.scale.set(.92, .95, 1.2); hel.position.set(0, 1.53, .35); hel.rotation.x = .12; g.add(hel);
    for (const x of [-1, 1]) { fix(M.jersey, .05, [.18 * x, 1.36, .22], [.23 * x, 1.17, .34]); fix(M.skin, .036, [.23 * x, 1.17, .34], [.21 * x, .96, .56]); }
    const legs = [-1, 1].map(x => ({ x, a: rod(M.dark, .072), b: rod(M.skin, .046), f: new Mesh(new BoxGeometry(.085, .07, .25), M.white), c: rod(M.dark, .012) })); for (const l of legs) g.add(l.f);
    g.userData.pose = (ph, dist) => {
      for (const w of wh) w.rotation.x = dist / .345 % 6.2832;
      for (const l of legs) { const a = ph + (l.x > 0 ? 0 : Math.PI), py = .3 - Math.cos(a) * .172, pz = Math.sin(a) * .172, ax = l.x * .1, hy = 1.0, hz = -.12, fy = py + .1, fz = pz - .05, dy = fy - hy, dz = fz - hz, D = Math.min(.87, Math.hypot(dy, dz)), T = .45, S = .43, c = (T * T + D * D - S * S) / (2 * T * D), base = Math.atan2(dz, -dy), k = base + Math.acos(clamp(c, -1, 1)), kn = [ax * 1.15, hy - Math.cos(k) * T, hz + Math.sin(k) * T]; set(l.a, [l.x * .09, hy, hz], kn); set(l.b, kn, [ax, fy, fz]); l.f.position.set(ax * 1.1, py + .05, pz + .02); set(l.c, [l.x * .06, .3, 0], [l.x * .07, py, pz]); }
    };
    const sh = new Mesh(new PlaneGeometry(.7, 1.9), new ShaderMaterial({ transparent: true, depthWrite: false, vertexShader: 'varying vec2 u;void main(){u=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: `varying vec2 u;void main(){gl_FragColor=vec4(0.,0.,0.,${ghost ? '.18' : '.42'}*(1.-smoothstep(.2,1.,length(u))));}` })); sh.rotation.x = -Math.PI / 2; sh.position.set(0, .06, .08); g.add(sh); g.userData.pose(0, 0); return g;
  }
  place(g, s, side, ph) { const q = this.at(s, {}), nx = -q.dz, nz = q.dx; g.position.set(q.x + nx * side, q.y + .02, q.z + nz * side); g.rotation.set(0, 0, 0); g.rotation.order = 'YXZ'; g.rotation.y = Math.atan2(q.dx, q.dz); g.rotation.x = -Math.atan(q.g); g.userData.pose(ph, s); return q; }

  /* ---------- Ein Bild. s: Meter auf der Strecke, foe: Meter des Gegners oder null, budget: ms für den Aufbau ---------- */
  frame(s, dt, ph, foe, budget = 9) {
    if (this.dead) return false; const t0 = performance.now();
    if (this.needAt === undefined || Math.abs(s - this.needAt) > 120) { this.needAt = s; this.need(s); }
    this.settle(s); const here = this.at(s, {}), i = clamp(Math.floor(s / this.step), 0, this.n - 1), X = here.ok ? here.x : this.bx[i], Z = here.ok ? here.z : this.bz[i];
    // welche Stücke gehören ins Bild?
    if (this.dirty || this.lastS === undefined || Math.abs(s - this.lastS) > 25) {
      this.dirty = false; this.lastS = s; const want = new Map(), q = {}, add = (x, z, r, p) => { for (let a = Math.floor((x - r) / CH); a <= Math.floor((x + r) / CH); a++) for (let b = Math.floor((z - r) / CH); b <= Math.floor((z + r) / CH); b++) { const mx = (a + .5) * CH - x, mz = (b + .5) * CH - z; if (Math.hypot(mx, mz) > r + CH * .5) continue; const k = a + '/' + b, v = p + Math.hypot(mx, mz) * .6; if (!want.has(k) || want.get(k)[2] > v) want.set(k, [a, b, v]); } };
      add(X, Z, SIDE, 0); for (let e = 0; e <= AHEAD; e += 160) { if (s + e > this.len) break; const j = clamp(Math.round((s + e) / this.step), 0, this.n - 1); add(this.fin[j] ? this.x[j] : this.bx[j], this.fin[j] ? this.z[j] : this.bz[j], e < 900 ? 380 : 260, e); }
      for (const [k, c] of this.chunks) if (!want.has(k) && Math.hypot((c.cx + .5) * CH - X, (c.cz + .5) * CH - Z) > SIDE + CH) this.drop(k, c);
      this.queue = [...want.values()].filter(([a, b]) => !this.chunks.has(a + '/' + b)).sort((a, b) => a[2] - b[2]); this.total = want.size;
      const k0 = Math.max(0, Math.floor((s - BEHIND) / 200)), k1 = Math.floor(Math.min(this.len - 1, s + AHEAD) / 200); for (const [k, r] of this.roads) if (k < k0 || k > k1) { this.sc.remove(r.G); for (const o of r.own) o.dispose(); this.roads.delete(k); }
      for (let k = k0; k <= k1; k++) if (!this.roads.has(k)) { const r = this.pave(k); if (r) this.roads.set(k, r); else break; }
      this.farUp(X, Z);
    }
    while (performance.now() - t0 < budget) { if (this.jobs.length) { this.jobs.shift()[1](); continue; } const j = (this.queue || []).findIndex(([a, b]) => this.canBuild(a, b)); if (j < 0) break; const [[a, b]] = this.queue.splice(j, 1); this.build(a, b); }
    if (this.farDirty && this.far) this.farUp(X, Z);
    const near = [...this.chunks.values()].filter(c => c.full).length; this.progress = this.ready ? 1 : clamp((near + (this.far ? 2 : 0) + Math.min(6, (this.good || 0) * .4)) / 18, 0, .99);
    if (!this.ready && here.ok && this.far && this.roads.size > 1 && near >= Math.min(10, this.total - 2)) this.ready = true;
    if (!here.ok) return false;
    // Fahrer, Gegner, Kamera
    this.place(this.me, s, 0, ph); this.foe.visible = foe != null && Math.abs(foe - s) < 900 && this.at(foe, {}).ok; if (this.foe.visible) this.place(this.foe, foe, Math.abs(foe - s) < 7 ? 1.1 : .9, ph + 1);
    const back = this.at(Math.max(0, s - 6.6), {}), a = this.at(Math.min(this.len, s + 16), {}), short = 6.6 - Math.min(6.6, s), bx = back.x - here.dx * short, bz = back.z - here.dz * short, cy = Math.max(back.y, here.y - 1.2) + 2.55, ly = lerp(here.y, a.y, .6) + 1.15; const e = this.camP ? 1 - Math.exp(-dt * 5) : 1; this.camP = this.camP || new Vector3(bx, cy, bz); if (Math.hypot(this.camP.x - bx, this.camP.z - bz) > 30) this.camP.set(bx, cy, bz); this.camP.lerp(new Vector3(bx, cy, bz), e);
    const f = Math.hypot(this.camP.x - here.x, this.camP.z - here.z); if (f > 9 || f < 4) { this.camP.x = here.x + (this.camP.x - here.x) / (f || 1) * clamp(f, 4, 9); this.camP.z = here.z + (this.camP.z - here.z) / (f || 1) * clamp(f, 4, 9); }
    const lx = lerp(here.x, a.x, .75), lz = lerp(here.z, a.z, .75); this.tgt = this.tgt || new Vector3(lx, ly, lz); if (Math.hypot(this.tgt.x - lx, this.tgt.z - lz) > 40) this.tgt.set(lx, ly, lz); this.tgt.lerp(new Vector3(lx, ly, lz), this.first ? 1 - Math.exp(-dt * 4) : 1); this.first = true;
    this.cam.position.copy(this.camP); this.cam.lookAt(this.tgt); this.sky.position.copy(this.camP); this.r.render(this.sc, this.cam); return true;
  }
  get idle() { return !this.busy && !this.wait.length && !this.jobs.length && !(this.queue || []).some(([a, b]) => this.canBuild(a, b)) && !this.dirty; }
  dispose() { this.dead = true; this.wait = []; for (const [k, c] of [...this.chunks]) this.drop(k, c); for (const r of this.roads.values()) for (const o of r.own) o.dispose(); if (this.far) for (const o of this.far.own) o.dispose(); for (const m of Object.values(this.m)) m.dispose(); for (const g of Object.values(this.geo)) g.dispose(); this.r.dispose(); this.r.forceContextLoss(); }
}
export const SOURCE = { json: 'https://tiles.openfreemap.org/planet', height: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png' };
export async function openWorld(o) {
  const get = async u => { const c = new AbortController(), t = setTimeout(() => c.abort(), 20000); try { const r = await fetch(u, { signal: c.signal }); if (r.status === 404 || r.status === 204) return u.endsWith('png') ? Promise.reject(new Error('keine Höhen')) : new ArrayBuffer(0); if (!r.ok) throw new Error('Fehler ' + r.status); return await r.arrayBuffer(); } finally { clearTimeout(t); } };
  const j = JSON.parse(new TextDecoder().decode(await get(SOURCE.json))), v = j.tiles && j.tiles[0]; if (!/^https:\/\/tiles\.openfreemap\.org\//.test(v || '')) throw new Error('Kartenquelle nicht lesbar');
  return new World({ ...o, get, vector: v, height: SOURCE.height });
}
