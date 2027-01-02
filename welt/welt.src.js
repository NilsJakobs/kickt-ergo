/* 3D-Landschaft für echte Strecken. Wird von index.html nur geladen, wenn 3D eingeschaltet ist.
   Gelände: Höhenkacheln (Terrarium) aus dem AWS-Bestand „Terrain Tiles“. Wald, Wasser, Häuser, Wege: OpenStreetMap über OpenFreeMap.
   Bauen: siehe welt/README.md. Achsen: x Ost, y oben, z Süd, in Metern ab dem Start der Strecke. */
import {
  AmbientLight, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, ConeGeometry, CylinderGeometry, DirectionalLight, DoubleSide,
  EqualStencilFunc, FogExp2, Group, HemisphereLight, IcosahedronGeometry, IncrementStencilOp, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, PerspectiveCamera,
  PCFShadowMap, Quaternion, Scene, ShaderMaterial, ShapeUtils, SphereGeometry, SRGBColorSpace, Vector2, Vector3, WebGLRenderer
} from 'three';
import { makeRider } from './rider.js';
import { Life, cow } from './leben.js';
import { F, NOISE, col, facades, houseMat, join, leafMat, leafTex, roadMat, trees, tuft } from './detail.js';

const CIRC = 40075016.686, ZV = 14, ZH = 12, ZF = 10;           // Zoomstufen: Karte, Höhen nah, Höhen und Wald fern
const CH = 320, CELLS = 32, TEX = 384;                           // Geländestück: Kantenlänge in m, Raster, Bildpunkte der Bodentextur
const FARW = 14000, FARN = 100;                                  // ferne Landschaft: Breite in m, Raster
const NEAR = 62, CLOSE = 380;                                     // Bäume bis hier von der Straße und Stücke bis hier vom Fahrer werden fein gezeichnet
const PAVED = /residential|suburb|quarter|neighbourhood|commercial|retail/;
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
    const R = this.r = new WebGLRenderer({ canvas: o.canvas, antialias: true, stencil: true, powerPreference: 'high-performance' }); R.outputColorSpace = SRGBColorSpace; R.shadowMap.enabled = true; R.shadowMap.type = PCFShadowMap; R.shadowMap.autoUpdate = false; R.info.autoReset = false; this.clock = { value: 0 };
    this.sc = new Scene(); this.cam = new PerspectiveCamera(60, 1, .3, 16000); this.lookY = null;
    this.look(); this.mats(); this.me = makeRider(false); this.foe = makeRider(true); this.life = new Life(this); this.foe.visible = false; this.sc.add(this.me, this.foe);
    this.size(o.canvas.clientWidth || 300, o.canvas.clientHeight || 150);
  }
  look() {
    const d = this.dusk; this.pal = d
      ? { top: '#28486b', mid: '#a88f8a', low: '#f3c08d', fog: '#c9a68c', sun: '#ffd09a', sunI: 2.7, hemi: '#c3cbdc', gnd: '#7a6c55', hemiI: 1.9 }
      : { top: '#3f83c4', mid: '#8fbfe4', low: '#dcebf2', fog: '#c9dce4', sun: '#fff2d8', sunI: 2.3, hemi: '#cfe4f5', gnd: '#8f8b6c', hemiI: 1.85 };
    const p = this.pal; this.sc.fog = new FogExp2(p.fog, .00023);
    const dir = this.sunDir = new Vector3(d ? -.8 : -.45, d ? .3 : .75, d ? -.45 : .5).normalize();
    const sun = new DirectionalLight(p.sun, p.sunI); sun.position.copy(dir); this.sun = sun; const sh = sun.shadow, C = sh.camera; C.left = C.bottom = -130; C.right = C.top = 130; C.near = 20; C.far = 900; sh.mapSize.set(2048, 2048); sh.bias = -.0006; sh.normalBias = .25; sun.castShadow = true; this.sc.add(sun, sun.target, new HemisphereLight(p.hemi, p.gnd, p.hemiI), new AmbientLight('#ffffff', .12));
    this.sky = new Mesh(new SphereGeometry(9000, 24, 14), new ShaderMaterial({
      side: BackSide, depthWrite: false, fog: false, uniforms: { a: { value: new Color(p.top) }, b: { value: new Color(p.mid) }, c: { value: new Color(p.low) }, s: { value: dir }, g: { value: new Color(p.sun) }, t: { value: 0 } },
      vertexShader: 'varying vec3 v;void main(){v=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec3 v;uniform vec3 a,b,c,s,g;uniform float t;
        float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
        float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
        void main(){vec3 d=normalize(v);float y=max(d.y,0.);vec3 k=mix(c,b,smoothstep(0.,.22,y));k=mix(k,a,smoothstep(.12,.75,y));
          float q=max(dot(d,s),0.);k+=g*(pow(q,900.)*1.2+pow(q,18.)*.22);
          if(d.y>.02){vec2 u=d.xz/(d.y+.24)*1.9+vec2(t*.0045,t*.0021);float w=n(u*.9+3.)*.6,m=n(u*1.3+w)*.52+n(u*2.9-t*.004)*.27+n(u*6.1+w)*.14+n(u*13.)*.07;
            vec2 e=s.xz*.16;float m2=n((u+e)*1.3+w)*.52+n((u+e)*2.9-t*.004)*.27+n((u+e)*6.1+w)*.14;float c0=smoothstep(.50,.74,m),li=clamp(.62+(m-m2)*3.2,0.,1.);
            vec3 hell=mix(g,vec3(1.),.72),dun=mix(b,c,.45)*.86;k=mix(k,mix(dun,hell,li)+g*pow(q,24.)*.35,c0*.9*smoothstep(.0,.13,d.y));}
          k=mix(k,c,.5*(1.-smoothstep(0.,.05,y)));
          gl_FragColor=vec4(k,1.);
          #include <colorspace_fragment>
        }` }));
    this.sky.frustumCulled = false; this.sc.add(this.sky);
  }
  wind(m, code) { m.onBeforeCompile = S => { S.uniforms.clock = this.clock; S.vertexShader = S.vertexShader.replace('#include <common>', '#include <common>\nuniform float clock;').replace('#include <begin_vertex>', '#include <begin_vertex>\n' + code); }; m.customProgramCacheKey = () => code; return m; }
  mats() {
    const L = c => new MeshLambertMaterial(c); this.tx = { fac: facades(rng), leaf: leafTex(rng) };
    const grain = `{float D=distance(wP,cameraPosition);vec2 q=mod(wP.xz,512.);float k=nn(q*.33)*.5+nn(q*1.7)*.3*(1.-smoothstep(60.,220.,D))+nn(q*7.)*.35*(1.-smoothstep(12.,50.,D));float m=.25+.15*(1.-smoothstep(60.,220.,D))+.175*(1.-smoothstep(12.,50.,D));float wa=smoothstep(.10,.2,diffuseColor.b-diffuseColor.r);diffuseColor.rgb*=1.+(k-m)*.62*(1.-wa);
      if(wa>.01){float f=1.-smoothstep(60.,700.,D);vec2 qw=mod(wP.xz,4096.),a=qw*.55+vec2(clock*.4,clock*.25),b=qw*1.6-vec2(clock*.55,-clock*.6);vec3 N=normalize(vec3((nn(a)-nn(a+vec2(.6,0.)))*.17+(nn(b)-nn(b+vec2(.5,0.)))*.13,1.,(nn(a)-nn(a+vec2(0.,.6)))*.17+(nn(b)-nn(b+vec2(0.,.5)))*.13)*vec3(.35+.65*f,1.,.35+.65*f)),V=normalize(cameraPosition-wP),H=reflect(-V,N);
        float fr=.06+.94*pow(1.-max(dot(V,N),0.),4.);vec3 tief=diffuseColor.rgb*.42,hi=mix(skyL*.82,skyM,smoothstep(0.,.42,max(H.y,0.)));diffuseColor.rgb=mix(diffuseColor.rgb,tief*(1.-fr*.8),wa);glanz=wa*(hi*fr*.72+sunC*pow(max(dot(H,sunD),0.),160.)*2.2);}}`;
    const fine = (m, code) => { m.onBeforeCompile = S => {
      Object.assign(S.uniforms, { clock: this.clock, sunD: { value: this.sunDir }, sunC: { value: new Color(this.pal.sun) }, skyL: { value: new Color(this.pal.low) }, skyM: { value: new Color(this.pal.top) } });
      S.vertexShader = S.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 wP;').replace('#include <project_vertex>', '#include <project_vertex>\nvec4 wq=vec4(transformed,1.);\n#ifdef USE_INSTANCING\nwq=instanceMatrix*wq;\n#endif\nwP=(modelMatrix*wq).xyz;');
      S.fragmentShader = S.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 wP;uniform float clock;uniform vec3 sunD,sunC,skyL,skyM;${NOISE}`).replace('#include <map_fragment>', 'vec3 glanz=vec3(0.);\n#include <map_fragment>\n' + code).replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=glanz;');
    }; m.customProgramCacheKey = () => code; return m; };
    this.fine = m => fine(m, grain);
    this.m = {
      house: houseMat(this.tx.fac, this.dusk), road: roadMat(), leaf: leafMat(this.tx.leaf, this.clock), plain: L({ vertexColors: true, side: DoubleSide }), halm: this.wind(L({ vertexColors: true, side: DoubleSide }), 'vec2 g=instanceMatrix[3].xz;float b=sin(clock*1.7+g.x*.35+g.y*.22)+.5*sin(clock*3.9+g.x*1.3);transformed.xz+=vec2(.16,.09)*b*position.y*position.y;'), kuh: this.wind(L({ vertexColors: true }), 'float i=float(gl_InstanceID),w=smoothstep(.7,1.2,position.z);transformed.y+=w*(sin(clock*.35+i*2.1)*.5+.32)*.55*max(0.,sin(clock*.11+i));transformed.x+=w*sin(clock*.5+i)*.05;'), lamp: new MeshBasicMaterial({ color: this.dusk ? '#ffe3a8' : '#eef2f2' }),
      tree: fine(L({ vertexColors: true, flatShading: true }), 'diffuseColor.rgb*=.72+.56*nn(mod(wP.xz,512.)*1.9+wP.y*1.3);')
    };
    const trunk = (h, w) => col(new CylinderGeometry(w * .7, w, h, 5, 1, true).translate(0, h / 2, 0), () => '#5a4632'), box = (x, y, z, a, b, c, k) => col(new BoxGeometry(a, b, c).translate(x, y, z), () => k);
    this.geo = {
      fir: join([trunk(.14, .022), col(new ConeGeometry(.2, .52, 7, 1, true).translate(0, .36, 0), () => '#d5d5d5'), col(new ConeGeometry(.15, .5, 7, 1, true).translate(0, .75, 0), () => '#ffffff')]),
      oak: join([trunk(.36, .03), col(new IcosahedronGeometry(.25, 1).scale(1, 1.15, 1).translate(0, .62, 0), y => y > .75 ? '#ffffff' : y > .5 ? '#e2e2e2' : '#bdbdbd'), col(new IcosahedronGeometry(.17, 0).translate(.15, .48, .08), () => '#d2d2d2'), col(new IcosahedronGeometry(.15, 0).translate(-.13, .55, -.1), () => '#dadada')]),
      post: join([box(0, .45, 0, .12, .9, .1, '#f2f2ee'), box(0, .72, 0, .125, .16, .105, '#22282b'), box(0, .72, 0, .05, .11, .112, '#d8dde0')]),
      mast: join([col(new CylinderGeometry(.045, .075, 6, 7, 1, true).translate(0, 3, 0), () => '#59646a'), box(0, 5.98, .55, .06, .06, 1.2, '#59646a'), box(0, 5.98, 1.2, .2, .09, .55, '#59646a')]),
      bulb: new BoxGeometry(.15, .04, .46).translate(0, 5.92, 1.2), kuh: cow(), grass: tuft(rng, false), flower: tuft(rng, true)
    };
    this.kind = trees(rng);
  }
  size(w, h) { this.w = Math.max(2, w); this.h = Math.max(2, h); this.r.setPixelRatio(Math.min(window.devicePixelRatio || 1, [1.8, 1.5, 1.1, .8][this.q])); this.r.setSize(this.w, this.h, false); const a = this.w / this.h; this.cam.aspect = a; this.cam.fov = a >= 1.2 ? 55 : clamp(2 * Math.atan(Math.tan(27 * Math.PI / 180) / a) * 180 / Math.PI, 55, 78); this.cam.updateProjectionMatrix(); }
  quality(q) { q = clamp(q, 0, 3); if (q === this.q) return; this.q = q; this.size(this.w, this.h); this.sun.castShadow = q < 2; this.shade = null; this.lodAt = null; for (const c of this.chunks.values()) this.thin(c); }
  thin(c) { // Menge nach Leistung, Form nach Entfernung
    for (const t of c.trees || []) { const u = t.userData; t.count = Math.ceil(u.all * [1, .7, .45, .25][this.q]); t.visible = u.lod === undefined || (u.lod === 1) === !!(c.close && this.q < 3); }
  }
  detail(X, Z) { // feine Bäume nur um den Fahrer, Gras nur direkt davor
    for (const c of this.chunks.values()) { const d = Math.hypot((c.cx + .5) * CH - X, (c.cz + .5) * CH - Z), n = d < CLOSE + (c.close ? 50 : 0); if (n !== !!c.close) { c.close = n; this.thin(c); this.shade = null; } }
  }
  shadow(o) { // Schattenkarte nur neu rechnen, wenn der Fahrer weiter ist; auf ganze Bildpunkte gerastet, damit Kanten nicht flimmern
    if (this.q > 1) return; const near = [...this.chunks.values()].filter(c => c.full && c.close).length; if (this.shade && this.shade[2] === near && Math.hypot(o.x - this.shade[0], o.z - this.shade[1]) < 7) return; this.shade = [o.x, o.z, near];
    const D = this.sunDir, R = new Vector3(0, 1, 0).cross(D).normalize(), U = D.clone().cross(R), T = new Vector3(o.x + o.dx * 85, o.y, o.z + o.dz * 85), t = 260 / 2048, a = Math.round(T.dot(R) / t) * t, b = Math.round(T.dot(U) / t) * t, c = T.dot(D);
    T.set(0, 0, 0).addScaledVector(R, a).addScaledVector(U, b).addScaledVector(D, c); this.sun.target.position.copy(T); this.sun.position.copy(T).addScaledVector(D, 420); this.r.shadowMap.needsUpdate = true;
  }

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
      f.parts = f.parts.map(p => { const o = new Float32Array(p.length); let A = 1e9, B = 1e9, C = -1e9, E = -1e9; for (let i = 0; i < p.length; i += 2) { const x = o[i] = ax + p[i] * s, z = o[i + 1] = az + p[i + 1] * s; if (x < A) A = x; if (x > C) C = x; if (z < B) B = z; if (z > E) E = z; } o.bb = [A, B, C, E]; if (A < a) a = A; if (B < b) b = B; if (C > c) c = C; if (E > e) e = E; return o; });
      f.bb = [a, b, c, e];
    } return d;
  }
  px(z, gx, gy) { const tx = gx >> 8, ty = gy >> 8, t = this.dem.get(z + '/' + tx + '/' + ty); return t && t.h ? t.h[(gy & 255) * 256 + (gx & 255)] : NaN; }
  demAt(x, z, zoom = ZH) { // Höhe über Null oder NaN
    const n = 2 ** zoom * 256, gx = (x / this.k + this.mx) * n - .5, gy = (z / this.k + this.my) * n - .5, i = Math.floor(gx), j = Math.floor(gy), u = gx - i, v = gy - j;
    const a = this.px(zoom, i, j), b = this.px(zoom, i + 1, j), c = this.px(zoom, i, j + 1), d = this.px(zoom, i + 1, j + 1), h = (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
    if (h === h) return h; for (const q of [a, b, c, d]) if (q === q) return q; return NaN;
  }
  need(s, dir = 1) { // Kacheln rund um den Fahrer und die nächsten Kilometer anfordern
    const i0 = clamp(Math.floor(s / this.step), 0, this.n - 1), i1 = clamp(i0 + dir * Math.ceil(3200 / this.step), 0, this.n - 1);
    const mark = (x, z, r, p) => { for (const [dx, dz] of [[0, 0], [r, r], [r, -r], [-r, r], [-r, -r], [r, 0], [-r, 0], [0, r], [0, -r]]) { const [a, b] = this.tileOf(x + dx, z + dz, ZV); this.vtile(a, b, p + (dx || dz ? 3 : 0)); const [c, d] = this.tileOf(x + dx * 1.3, z + dz * 1.3, ZH); this.dtile(ZH, c, d, p); } };
    for (let i = i0; dir > 0 ? i <= i1 : i >= i1; i += dir * Math.max(1, Math.round(160 / this.step))) mark(this.bx[i], this.bz[i], 900, Math.abs(i - i0) * this.step / 200);
    const X = this.bx[i0], Z = this.bz[i0], F = FARW / 2 + 1600; for (const dx of [-F, 0, F]) for (const dz of [-F, 0, F]) { const [a, b] = this.tileOf(X + dx, Z + dz, ZF); this.dtile(ZF, a, b, 6); this.want(this.vt, 'f' + a + '/' + b, this.o.vector.replace('{z}', ZF).replace('{x}', a).replace('{y}', b), (t, u) => { t.d = this.toWorld(readTile(u), a, b, ZF); }, 7); }
    this.pump();
    // weit entfernte Kacheln wieder freigeben
    if (this.vt.size > 70) for (const [k, t] of this.vt) if (t.st && k[0] !== 'f') { const [a, b] = k.split('/').map(Number), n = 2 ** ZV, x = ((a + .5) / n - this.mx) * this.k, z = ((b + .5) / n - this.my) * this.k; if (Math.hypot(x - X, z - Z) > 7000) this.vt.delete(k); }
  }

  /* ---------- Straße: auf die Wege der Karte rücken, Höhe aus dem Gelände ---------- */
  settle(s, dir = 1) {
    const i0 = Math.max(0, Math.floor((s - (dir > 0 ? 900 : 3400)) / this.step)), i1 = Math.min(this.n - 1, Math.ceil((s + (dir > 0 ? 3400 : 900)) / this.step)), todo = new Set(), ok = new Map();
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
  /* Gefahren wird ab Meter o.from über o.leg Meter, auf Wunsch mehrmals hin und zurück (o.total). d zählt alle gefahrenen Meter, s ist die Stelle auf der Straße. */
  way(d) {
    const L = this.o.leg || this.len, F = this.o.from || 0, last = Math.round((this.o.total || L) / L) - 1; if (last < 1) return { s: F + clamp(d, 0, L), dir: 1, u: null, left: 1e9 };
    const n = clamp(Math.floor(d / L), 0, last), f = clamp(d - n * L, 0, L), T = 9; return { s: F + (n % 2 ? L - f : f), dir: n % 2 ? -1 : 1, u: n < last && L - f < T ? f - L : n > 0 && f < T ? f : null, left: n < last ? L - f : 1e9, n };
  }
  pos(d, side = 0, o = {}) { // Lage des Fahrers: auf seiner Straßenseite, an der Wende im Bogen
    const w = this.way(d); this.at(w.s, o); o.s = w.s; o.dir = w.dir; o.turn = w.u !== null; o.dx *= w.dir; o.dz *= w.dir; o.g *= w.dir;
    if (w.u !== null) { const t = smooth(-9, 9, w.u), a = -Math.PI * (w.u < 0 ? t : t - 1), c = Math.cos(a), e = Math.sin(a), x = o.dx, z = o.dz; o.dx = x * c - z * e; o.dz = x * e + z * c; o.g *= Math.abs(c); }
    const k = Math.min(1, o.w * .36) + side; o.x += -o.dz * k; o.z += o.dx * k; return o;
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
    this.jobs.push([c, this.steps(this.land(c, x0, z0, L, tiles))], [c, this.steps(this.houses(c, x0, z0, L, tiles))], [c, this.steps(this.streets(c, x0, z0, L, tiles))], [c, this.steps(this.woods(c, x0, z0, L))]);
  }
  steps(g) { return () => !g.next().done; } // wahr: noch nicht fertig, im nächsten Bild weiter
  tilesIn(x0, z0, x1, z1) { const [a, b] = this.tileOf(x0, z0, ZV), [c, d] = this.tileOf(x1, z1, ZV), l = []; for (let x = a; x <= c; x++) for (let y = b; y <= d; y++) { const t = this.vt.get(x + '/' + y); if (t) l.push(t); else return null; } return l; }
  canBuild(cx, cz) {
    const x0 = cx * CH, z0 = cz * CH, t = this.tilesIn(x0, z0, x0 + CH, z0 + CH); if (!t || t.some(q => !q.st)) return false;
    for (const [x, z] of [[x0, z0], [x0 + CH, z0], [x0, z0 + CH], [x0 + CH, z0 + CH]]) { const [a, b] = this.tileOf(x, z, ZH), d = this.dem.get(ZH + '/' + a + '/' + b); if (!d || !d.st) return false; }
    for (let i = 0; i < this.n; i++) if (!this.fin[i] && this.bx[i] > x0 - 130 && this.bx[i] < x0 + CH + 130 && this.bz[i] > z0 - 130 && this.bz[i] < z0 + CH + 130) return false; return true;
  }
  *paint(g, S, x0, z0, W, tiles, mask) { // Boden malen; mask: Kennfarben statt schöner Farben, daraus entstehen die Bäume
    const s = S / W, X = x => (x - x0) * s, Z = z => (z - z0) * s, hit = f => f.bb[0] < x0 + W + 10 && f.bb[2] > x0 - 10 && f.bb[1] < z0 + W + 10 && f.bb[3] > z0 - 10;
    let w = 0; const area = f => { g.beginPath(); for (const p of f.parts) { if (!hit(p)) continue; w += p.length; for (let i = 0; i < p.length; i += 2) i ? g.lineTo(X(p[i]), Z(p[i + 1])) : g.moveTo(X(p[0]), Z(p[1])); g.closePath(); } g.fill('evenodd'); };
    const path = (f, w) => { g.lineWidth = w * s; g.beginPath(); for (const p of f.parts) { if (!hit(p)) continue; w += p.length; for (let i = 0; i < p.length; i += 2) i ? g.lineTo(X(p[i]), Z(p[i + 1])) : g.moveTo(X(p[0]), Z(p[1])); } g.stroke(); };
    const all = function* (n, fn) { for (const t of tiles) for (const f of t.d && t.d[n] || []) if (hit(f)) { fn(f); w += 30; if (w > 1100) { w = 0; yield; } } }, K = mask || { base: '#7f9a4c' };
    g.fillStyle = K.base; g.fillRect(0, 0, S, S); g.lineCap = g.lineJoin = 'round';
    const FIELD = ['#a3a655', '#8fa04c', '#b7a75e', '#85a04a', '#9c9a56', '#7c9747'];
    yield* all('landuse', f => { const c = f.pr.class; if (/residential|suburb|quarter|neighbourhood/.test(c)) g.fillStyle = mask ? mask.town : '#8a9d63'; else if (/industrial|commercial|retail|railway|garages/.test(c)) g.fillStyle = mask ? mask.none : '#a4a38f'; else if (/cemetery/.test(c)) g.fillStyle = mask ? mask.town : '#6f8f4c'; else if (/pitch|playground|stadium|track/.test(c)) g.fillStyle = mask ? mask.none : '#6fa24b'; else return; area(f); });
    yield* all('landcover', f => { const c = f.pr.class, u = f.pr.subclass; if (c === 'wood') g.fillStyle = mask ? mask.wood : '#4c6a34'; else if (c === 'farmland') g.fillStyle = mask ? mask.base : /orchard|vineyard/.test(u) ? '#7d9445' : FIELD[Math.abs(Math.round(f.bb[0] * 3 + f.bb[1] * 7)) % 6]; else if (c === 'grass') g.fillStyle = mask ? /park|garden|recreation|village/.test(u) ? mask.town : mask.base : '#7da04c'; else if (c === 'wetland') g.fillStyle = mask ? mask.base : '#6f8a52'; else if (c === 'rock') g.fillStyle = mask ? mask.none : '#9a958a'; else if (c === 'sand') g.fillStyle = mask ? mask.none : '#cfc08d'; else if (c === 'ice') g.fillStyle = mask ? mask.none : '#eef4f6'; else return; area(f); });
    yield* all('water', f => { if (f.pr.brunnel === 'tunnel') return; g.fillStyle = mask ? mask.none : this.dusk ? '#5c86b0' : '#4f8fb8'; area(f); if (!mask) { g.strokeStyle = '#8c9b63'; path(f, 1.6); } });
    yield* all('waterway', f => { if (f.pr.brunnel === 'tunnel') return; g.strokeStyle = mask ? mask.none : this.dusk ? '#5c86b0' : '#4f8fb8'; path(f, f.pr.class === 'river' ? 9 : f.pr.class === 'canal' ? 7 : 2); });
    if (!mask) yield* all('building', f => { g.fillStyle = 'rgb(60 66 44/.4)'; g.strokeStyle = 'rgb(60 66 44/.25)'; area(f); path(f, 3); });
    const roads = []; yield* all('transportation', f => { if (f.type === 2 && f.pr.brunnel !== 'tunnel') roads.push(f); });
    if (mask) { let u = 0; for (const f of roads) { g.strokeStyle = mask.none; path(f, (ROAD[f.pr.class] || 3) + 3); if (++u % 50 === 0) yield; } yield* all('building', f => { g.fillStyle = mask.none; area(f); g.strokeStyle = mask.none; path(f, 5); }); return; }
    let u = 0; for (const pass of [0, 1]) for (const f of roads) { if (++u % 40 === 0) yield; const c = f.pr.class; if (/ferry|pier/.test(c)) continue; if (/rail|transit/.test(c)) { if (pass) { g.strokeStyle = '#7d766c'; path(f, 3.4); g.strokeStyle = '#b9b7b2'; path(f, .7); } continue; } const walk = c === 'path', un = f.pr.surface === 'unpaved' || (c === 'track' && f.pr.surface !== 'paved'), w = walk ? 1.7 : ROAD[c] || 4; if (walk && !pass) continue; g.strokeStyle = pass ? un ? '#a99a74' : walk ? '#969a72' : '#74787a' : un ? '#8a9058' : '#8d9a62'; path(f, pass ? walk ? 1.1 : w : w + 1); }
  }
  *land(c, x0, z0, L, tiles) {
    const n = CELLS + 1, P = new Float32Array(n * n * 3), U = new Float32Array(n * n * 2), I = new Uint16Array(CELLS * CELLS * 6), d = CH / CELLS; c.H = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = j * n + i, h = this.ground(x0 + i * d, z0 + j * d, L); c.H[k] = h; P.set([i * d, h, j * d], k * 3); U.set([i / CELLS, 1 - j / CELLS], k * 2); if (i === CELLS && j % 8 === 7) yield; }
    let q = 0; for (let j = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) { const a = j * n + i, b = a + 1, e = a + n, f = e + 1; I.set((i + j) % 2 ? [a, e, b, b, e, f] : [a, e, f, a, f, b], q); q += 6; }
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(P, 3)); g.setAttribute('uv', new BufferAttribute(U, 2)); g.setIndex(new BufferAttribute(I, 1)); g.computeVertexNormals();
    const cv = document.createElement('canvas'); cv.width = cv.height = TEX; const x = cv.getContext('2d'); yield; yield* this.paint(x, TEX, x0, z0, CH, tiles); yield;
    const r = rng(c.cx * 7919 + c.cz * 104729); for (let i = 0; i < 1500; i++) { x.fillStyle = r() < .5 ? 'rgb(255 255 220/.07)' : 'rgb(20 40 0/.08)'; const s = 2 + r() * 7; x.fillRect(r() * TEX, r() * TEX, s, s); } // etwas Struktur
    const t = new CanvasTexture(cv); t.colorSpace = SRGBColorSpace; t.anisotropy = 4; const m = this.fine(new MeshLambertMaterial({ map: t })); c.own.push(g, t, m); const ld = new Mesh(g, m); ld.receiveShadow = true; c.g.add(ld); c.base = true; this.farDirty = true;
  }
  hAt(c, x, z) { const f = clamp(x / CH * CELLS, 0, CELLS - .001), e = clamp(z / CH * CELLS, 0, CELLS - .001), i = Math.floor(f), j = Math.floor(e), u = f - i, v = e - j, n = CELLS + 1, H = c.H, k = j * n + i; return (H[k] * (1 - u) + H[k + 1] * u) * (1 - v) + (H[k + n] * (1 - u) + H[k + n + 1] * u) * v; }
  hTri(c, x, z) { // Höhe genau auf den Dreiecken des Geländes
    const f = clamp(x / CH * CELLS, 0, CELLS - .001), e = clamp(z / CH * CELLS, 0, CELLS - .001), i = Math.floor(f), j = Math.floor(e), u = f - i, v = e - j, n = CELLS + 1, H = c.H, k = j * n + i, A = H[k], B = H[k + 1], E = H[k + n], G = H[k + n + 1];
    if ((i + j) % 2) return u + v <= 1 ? A + u * (B - A) + v * (E - A) : G + (1 - u) * (E - G) + (1 - v) * (B - G); return u > v ? A + u * (B - A) + v * (G - B) : A + v * (E - A) + u * (G - E);
  }
  *houses(c, x0, z0, L, tiles) {
    const P = [], N = [], K = [], T = [], col = new Color(), dim = new Color(), WALL = ['#f1ead9', '#ead9b4', '#f5f2ea', '#e6c9a0', '#dfe0da', '#edd3c0', '#d9c6a6', '#e9e4c8', '#d6dcd2'], ROOF = ['#b05a42', '#9c4a37', '#bd6a4c', '#7d5548', '#8a4a3c', '#66605c', '#a4604a'], seen = new Set(); let count = 0;
    const tri = (a, b, d, k, l, ua, ub, ud, up) => { // up: Fläche soll nach oben zeigen
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const q = Math.hypot(nx, ny, nz) || 1; nx /= q; ny /= q; nz /= q;
      if (up && ny < 0) { nx = -nx; ny = -ny; nz = -nz; P.push(a[0], a[1], a[2], d[0], d[1], d[2], b[0], b[1], b[2]); T.push(ua[0], ua[1], l, ud[0], ud[1], l, ub[0], ub[1], l); } else { P.push(a[0], a[1], a[2], b[0], b[1], b[2], d[0], d[1], d[2]); T.push(ua[0], ua[1], l, ub[0], ub[1], l, ud[0], ud[1], l); }
      N.push(nx, ny, nz, nx, ny, nz, nx, ny, nz); for (let i = 0; i < 3; i++) K.push(k.r, k.g, k.b);
    };
    const quad = (a, b, d, e, k, l, u0, v0, u1, v1) => { tri(a, b, d, k, l, [u0, v0], [u0, v1], [u1, v1]); tri(a, d, e, k, l, [u0, v0], [u1, v1], [u1, v0]); }; // a unten, b darüber, d oben gegenüber, e unten gegenüber
    for (const t of tiles) for (const f of t.d && t.d.building || []) {
      if (f.pr.hide_3d || f.bb[2] < x0 || f.bb[0] > x0 + CH || f.bb[3] < z0 || f.bb[1] > z0 + CH) continue;
      for (const Q of f.parts) {
        let m = Q.length / 2; if (m > 3 && Q[0] === Q[2 * m - 2] && Q[1] === Q[2 * m - 1]) m--; if (m < 3) continue;
        let A = 0, sx = 0, sz = 0; for (let i = 0; i < m; i++) { const j = (i + 1) % m; A += Q[2 * i] * Q[2 * j + 1] - Q[2 * j] * Q[2 * i + 1]; sx += Q[2 * i]; sz += Q[2 * i + 1]; } A /= 2; sx /= m; sz /= m;
        if (A < 12 || sx < x0 || sx >= x0 + CH || sz < z0 || sz >= z0 + CH) continue; // negativ: Innenhof
        const id = Math.round(sx * 2) + '/' + Math.round(sz * 2); if (seen.has(id)) continue; seen.add(id);
        let hit = false; if (L.length) for (let i = 0; i < m && !hit; i++) hit = this.dist(Q[2 * i], Q[2 * i + 1], L) < this.dw + 1.4; const away = L.length ? this.dist(sx, sz, L) : 1e9; if (hit || away < this.dw + 3) continue; // steht rechnerisch auf der Straße
        if (++count % 14 === 0) yield;
        const r = rng(Math.round(sx * 13 + sz * 31)), h0 = Math.max(3, f.pr.render_height || 6), near = away < 130, pt = []; let lo = 1e9; for (let i = 0; i < m; i++) { const x = Q[2 * i] - x0, z = Q[2 * i + 1] - z0; pt.push([x, z]); lo = Math.min(lo, this.hAt(c, x, z)); }
        // kleinstes Rechteck entlang der längsten Seite
        let bl = 0, ax = 1, az = 0; for (let i = 0; i < m; i++) { const q = pt[(i + 1) % m], ex = q[0] - pt[i][0], ez = q[1] - pt[i][1], l = Math.hypot(ex, ez); if (l > bl) { bl = l; ax = ex / l; az = ez / l; } }
        let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (const [x, z] of pt) { const u = x * ax + z * az, v = -x * az + z * ax; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
        const du = u1 - u0, dv = v1 - v0, small = Math.min(du, dv), box = A / (du * dv) > .86 && [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].every(([u, v]) => pt.some(([x, z]) => Math.hypot(x * ax + z * az - u, -x * az + z * ax - v) < Math.min(1.6, small * .2))), pitched = box && small < 17 && h0 < 19 && !(h0 > 13 && r() < .35), shed = A < 45 && h0 < 5, hall = !pitched && A > 700 && h0 < 14;
        const rise = pitched ? Math.min(small * (.36 + r() * .12), h0 * .75) : 0, wall = Math.max(shed ? 2.1 : 2.5, h0 - rise * .6), base = lo - .6, top = lo + wall, tone = r(); let up, gr;
        if (shed) up = gr = r() < .5 ? F.holz : F.putz; else if (hall) { up = F.halle; gr = F.tor; } else if (h0 > 20 || (!pitched && r() < .55)) { up = F.neu; gr = F.neuE; } else if (h0 > 10.5) { up = F.stadt; gr = A > 160 && r() < .6 ? F.stadtE : F.landE; } else { up = r() < .5 ? F.land : F.landB; gr = F.landE; }
        const given = f.pr.colour && /^#[0-9a-f]{6}$/i.test(f.pr.colour); col.set(given ? f.pr.colour : up === F.holz ? '#c9a27c' : hall ? ['#b9c3c6', '#a9b7a8', '#c9c4b4', '#9fb0bd'][tone * 4 | 0] : up === F.neu ? ['#e4e4df', '#d3d5d2', '#efe9dc', '#cdbfb0'][tone * 4 | 0] : WALL[tone * WALL.length | 0]);
        const nv = Math.max(1, Math.round(wall / (hall ? 5 : 2.9))), fh = wall / nv;
        for (let i = 0; i < m; i++) { // Wände: Erdgeschoss und Obergeschosse getrennt
          const a = pt[i], b = pt[(i + 1) % m], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < .05) continue; const tiny = l < 2.1, nu = tiny ? 1 : Math.max(1, Math.round(l / 3.2)), o = (r() * 4 | 0) / 4, w = tiny ? l / 12.8 : nu / 4, y1 = lo + fh, pl = tiny ? F.putz : gr, pu = tiny ? F.putz : up;
          quad([a[0], base, a[1]], [a[0], lo, a[1]], [b[0], lo, b[1]], [b[0], base, b[1]], dim.copy(col).multiplyScalar(.62), F.putz, o, 0, o + w, .1); quad([a[0], lo, a[1]], [a[0], y1, a[1]], [b[0], y1, b[1]], [b[0], lo, b[1]], col, pl, o, 0, o + w, .5);
          if (nv > 1) quad([a[0], y1, a[1]], [a[0], top, a[1]], [b[0], top, b[1]], [b[0], y1, b[1]], col, pu, o, .5, o + w, nv / 2);
        }
        const V = (u, v, y) => [u * ax - v * az, y, u * az + v * ax], wallC = col.clone();
        if (pitched) {
          const along = du >= dv, G = along ? (a, b, y) => V(a, b, y) : (a, b, y) => V(b, a, y), a0 = along ? u0 : v0, a1 = along ? u1 : v1, b0 = along ? v0 : u0, b1 = along ? v1 : u1, len = a1 - a0, mid = (b0 + b1) / 2, half = (b1 - b0) / 2, hip = !shed && r() < .28 && len > half * 2.3, e = shed ? .2 : .5, k = rise / half, ye = top - e * k, yr = top + rise, in0 = hip ? half * .8 : -e * .7, slope = Math.hypot(half + e, rise + e * k), R = new Color(ROOF[r() * ROOF.length | 0]).multiplyScalar(.9 + r() * .2), dark = new Color(up === F.holz ? '#5c4632' : '#efe9dc').multiplyScalar(.8);
          const A0 = a0 - e * .7, A1 = a1 + e * .7, r0 = a0 + in0, r1 = a1 - in0, vv = slope / 3.2; // 8 Ziegelreihen auf 3,2 m, 20 Ziegel auf 5 m
          for (const [b, s] of [[b0 - e, 1], [b1 + e, -1]]) { const p = G(A0, b, ye), q = G(A1, b, ye), x = G(r1, mid, yr), y = G(r0, mid, yr), U = a => (a - A0) / 5; tri(p, q, x, R, F.ziegel, [U(A0), 0], [U(A1), 0], [U(r1), vv], 1); tri(p, x, y, R, F.ziegel, [U(A0), 0], [U(r1), vv], [U(r0), vv], 1); if (near) { quad(G(A0, b, ye - .2), p, q, G(A1, b, ye - .2), dark, F.putz, 0, 0, 1, .02); quad(G(A0, b, ye - .16), G(A0, b + s * e, ye - .16 + e * k * .2), G(A1, b + s * e, ye - .16 + e * k * .2), G(A1, b, ye - .16), dim.copy(dark).multiplyScalar(.7), F.putz, 0, 0, 1, .02); } }
          if (hip) for (const [a, x] of [[A0, r0], [A1, r1]]) tri(G(a, b0 - e, ye), G(a, b1 + e, ye), G(x, mid, yr), R, F.ziegel, [0, 0], [(b1 - b0 + 2 * e) / 5, 0], [(half + e) / 5, vv], 1);
          else for (const [a, o] of [[a0, A0], [a1, A1]]) { const win = !shed && rise > 1.9 && half > 2.6, l = win ? F.giebel : shed ? up : F.putz, s = 1 / 12.8, m0 = .125, vb = win ? .58 - Math.max(0, .1 - rise * .02) : 0; tri(G(a, b0, top), G(a, b1, top), G(a, mid, yr - .05), wallC, l, [m0 - half * s, vb], [m0 + half * s, vb], [m0, vb + rise / 5.8]); if (near) for (const b of [b0 - e, b1 + e]) quad(G(o, b, ye - .2), G(o, b, ye), G(o, mid, yr), G(o, mid, yr - .2), dark, F.putz, 0, 0, .3, .02); }
          if (near && !shed) {
            const at = b => yr - Math.abs(b - mid) * k, rect = (a, b, wa, wb, y, hh, C, l, tu, tv) => { const c4 = [[a - wa, b - wb], [a + wa, b - wb], [a + wa, b + wb], [a - wa, b + wb]]; c4.forEach((p, i) => { const q = c4[(i + 1) % 4]; quad(G(p[0], p[1], y), G(p[0], p[1], y + hh), G(q[0], q[1], y + hh), G(q[0], q[1], y), C, l, 0, 0, tu, tv); }); const z = c4.map(p => G(p[0], p[1], y + hh)); tri(z[0], z[1], z[2], dim.set('#6d6a66'), F.flach, [0, 0], [.1, 0], [.1, .1], 1); tri(z[0], z[2], z[3], dim, F.flach, [0, 0], [.1, .1], [0, .1], 1); };
            const ch = 1 + (len > 16 ? 1 : 0); for (let i = 0; i < ch; i++) { const a = lerp(r0, r1, ch > 1 ? .25 + i * .5 : .3 + r() * .4), b = mid + (r() < .5 ? -1 : 1) * half * .25; rect(a, b, .38, .3, at(b) - .5, 1.75, dim.set(tone < .5 ? '#c98d74' : '#d8d2c6').clone(), tone < .5 ? F.stein : F.putz, .1, .4); }
            if (!hip && rise > 2.6 && len > 9 && r() < .6) { const n = len > 15 ? 2 : 1; for (const s of [-1, 1]) for (let i = 0; i < n; i++) { // Gauben
              const a = lerp(a0, a1, n > 1 ? .3 + i * .4 : .5), b = mid + s * half * .72, y = at(b), w = .95, hh = 1.35, back = mid + s * half * .2, yb = y + hh; const p0 = G(a - w, b, y), p1 = G(a - w, b, yb), p2 = G(a + w, b, yb), p3 = G(a + w, b, y); quad(p0, p1, p2, p3, wallC, F.landB, .07, .52, .183, .875); const bk = mid + s * (yr - yb) / k; for (const q of [-w, w]) tri(G(a + q, b, y), G(a + q, b, yb), G(a + q, bk, yb), wallC, F.putz, [0, 0], [0, .2], [.2, .2]);
              const f = b + s * .25, yt = Math.min(yr - .1, yb + .75), bt = mid + s * Math.max(0, (yr - yt) / k), W1 = w + .2; for (const q of [-1, 1]) { const g = [G(a + q * W1, f, yb - .1), G(a, f, yt), G(a, bt, yt), G(a + q * W1, bk, yb - .1)]; tri(g[0], g[1], g[2], R, F.ziegel, [0, 0], [0, .45], [.7, .45], 1); tri(g[0], g[2], g[3], R, F.ziegel, [0, 0], [.7, .45], [.7, 0], 1); } tri(p1, p2, G(a, b, yt - .05), wallC, F.putz, [0, 0], [.2, 0], [.1, .1]); } }
          }
        } else {
          // Flachdach, bei kleineren verwinkelten Häusern ein Walm aus der eingerückten Grundfläche
          const ins = d => { const o = []; for (let i = 0; i < m; i++) { const p = pt[(i + m - 1) % m], q = pt[i], s = pt[(i + 1) % m]; let ax = q[0] - p[0], az = q[1] - p[1], bx = s[0] - q[0], bz = s[1] - q[1]; const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1; ax /= la; az /= la; bx /= lb; bz /= lb; const mx = -az - bz, mz = ax + bx, k = mx * mx + mz * mz; if (k < .3) return null; o.push([q[0] + mx * d * 2 / k, q[1] + mz * d * 2 / k]); } let B = 0; for (let i = 0; i < m; i++) { const a = o[i], b = o[(i + 1) % m], p = pt[i], q = pt[(i + 1) % m]; if ((b[0] - a[0]) * (q[0] - p[0]) + (b[1] - a[1]) * (q[1] - p[1]) < 0) return null; B += a[0] * b[1] - b[0] * a[1]; } return B > 0 && Math.abs(B / 2) < Math.abs(A) ? o : null; };
          const cap = (p, y, C, l) => { const sh = p.map(q => new Vector2(q[0], q[1])); for (const q of ShapeUtils.triangulateShape(sh, [])) { const g = q.map(i => [p[i][0], y, p[i][1]]), u = q.map(i => [p[i][0] / 12.8, p[i][1] / 6.4]); tri(g[0], g[1], g[2], C, l, u[0], u[1], u[2], 1); } }, tile = !hall && h0 < 19 && up !== F.neu && m < 40, d = Math.min(2.6, small * .22), inr = tile ? ins(d) : null, out = tile ? ins(-.4) : null;
          if (inr && out) { const R = new Color(ROOF[tone * ROOF.length | 0]), y0 = top - .3, y1 = top + d * .85, sl = (d + .4) * 1.35 / 3.2; for (let i = 0; i < m; i++) { const j = (i + 1) % m, a = out[i], b = out[j], g = inr[i], e = inr[j], l = Math.hypot(b[0] - a[0], b[1] - a[1]) / 5; tri([a[0], y0, a[1]], [b[0], y0, b[1]], [e[0], y1, e[1]], R, F.ziegel, [0, 0], [l, 0], [l * .9, sl], 1); tri([a[0], y0, a[1]], [e[0], y1, e[1]], [g[0], y1, g[1]], R, F.ziegel, [0, 0], [l * .9, sl], [l * .1, sl], 1); } cap(inr, y1, dim.copy(R).multiplyScalar(.72), F.flach); }
          else {
            const pa = hall ? .35 : .7; if (near || h0 > 12) { for (let i = 0; i < m; i++) { const a = pt[i], b = pt[(i + 1) % m], l = Math.hypot(b[0] - a[0], b[1] - a[1]); quad([a[0], top, a[1]], [a[0], top + pa, a[1]], [b[0], top + pa, b[1]], [b[0], top, b[1]], dim.copy(wallC).multiplyScalar(.86), F.putz, 0, 0, l / 12.8, .1); } }
            cap(pt, top + .05, dim.set(hall ? '#a5a8a6' : '#9b9a93'), F.flach);
            if ((near || h0 > 15) && A > 120) { const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2, a = 1.6 + r() * 1.4, b = 1.4 + r(), q = [[-a, -b], [a, -b], [a, b], [-a, b]].map(([u, v]) => V(cu + u, cv + v, 0)); if (box) { for (let i = 0; i < 4; i++) { const s = q[i], e = q[(i + 1) % 4]; quad([s[0], top, s[2]], [s[0], top + 2.4, s[2]], [e[0], top + 2.4, e[2]], [e[0], top, e[2]], dim.set('#b8bbb8'), F.putz, 0, 0, .2, .3); } cap(q.map(p => [p[0], p[2]]), top + 2.4, dim.set('#8b8d8a'), F.flach); } }
          }
        }
      }
    }
    if (P.length) { yield; const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(N), 3)); g.setAttribute('color', new BufferAttribute(new Float32Array(K), 3)); g.setAttribute('fuv', new BufferAttribute(new Float32Array(T), 3)); c.own.push(g); const M = new Mesh(g, this.m.house); M.castShadow = M.receiveShadow = true; c.g.add(M); }
    c.nb = P.length;
  }
  ways(x0, z0, x1, z1, tiles) { // Wege in einem Rechteck als [Punkte, halbe Breite, Art, Klasse]
    const o = []; for (const t of tiles || []) for (const f of t.d && t.d.transportation || []) { const c = f.pr.class; if (f.type !== 2 || f.pr.brunnel === 'tunnel' || f.bb[2] < x0 || f.bb[0] > x1 || f.bb[3] < z0 || f.bb[1] > z1 || /ferry|pier|rail|transit/.test(c)) continue; const un = f.pr.surface === 'unpaved' || (c === 'track' && f.pr.surface !== 'paved'); for (const p of f.parts) o.push([p, (c === 'path' ? 1.8 : ROAD[c] || 4) / 2, un ? 5 : c === 'path' ? 4 : 0, c]); } return o;
  }
  strip() { // Sammler für Straßenflächen
    const P = [], N = [], R = [], S = [], I = []; return {
      quad: (a, b, c, d, n) => { const k = P.length / 3; for (const q of [a, b, c, d]) { P.push(q[0], q[1], q[2]); N.push(n[0], n[1], n[2]); R.push(q[3], q[4], q[5], q[6]); S.push(q[7]); } I.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }, // a, b vorn links und rechts, c, d hinten
      mesh: m => { if (!I.length) return null; const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(N), 3)); g.setAttribute('rd', new BufferAttribute(new Float32Array(R), 4)); g.setAttribute('sm', new BufferAttribute(new Float32Array(S), 1)); g.setIndex(I); const M = new Mesh(g, m); M.receiveShadow = true; return M; } };
  }
  *streets(c, x0, z0, L, tiles) { // Seitenstraßen und Wege nahe der Strecke als eigene Fläche statt nur gemalt
    if (!L.length) return; const b = this.strip(); let n = 0;
    for (const [p, w, art, cl] of this.ways(x0, z0, x0 + CH, z0 + CH, tiles)) {
      const lift = art === 0 ? .1 + w * .004 : art === 5 ? .085 : .07; let last = null, run = 0;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const ex = p[i + 2] - p[i], ez = p[i + 3] - p[i + 1], l = Math.hypot(ex, ez); if (l < .01) continue; const dx = ex / l, dz = ez / l, k = Math.max(1, Math.ceil(l / 3));
        if (Math.max(p[i], p[i + 2]) < x0 || Math.min(p[i], p[i + 2]) > x0 + CH || Math.max(p[i + 1], p[i + 3]) < z0 || Math.min(p[i + 1], p[i + 3]) > z0 + CH) { last = null; run += l; continue; }
        for (let j = last ? 1 : 0; j <= k; j++) {
          const x = p[i] + ex * j / k, z = p[i + 1] + ez * j / k; if (x < x0 || x >= x0 + CH || z < z0 || z >= z0 + CH) { last = null; continue; } const d = this.dist(x, z, L), mw = this.dw; if (d > 105 || d < mw - .4) { last = null; continue; }
          if (++n % 90 === 0) yield; const nx = -dz, nz = dx, up = .3 * (1 - smooth(mw, mw + 11, d)), s = run + l * j / k, e = side => { const X = x + nx * w * side - x0, Z = z + nz * w * side - z0; return [X, this.hTri(c, X, Z) + lift + up, Z, w * side, w, art, art === 0 && /primary|secondary|tertiary|trunk/.test(cl) ? 1 : 2, s]; }, q = [e(-1), e(1)], hm = this.hTri(c, x - x0, z - z0) + lift + up, g = [x - x0, Math.max(hm, (q[0][1] + q[1][1]) / 2 - .05), z - z0, 0, w, art, q[0][6], s];
          const now = [q[0], g, q[1]]; if (last) { const h = Math.hypot(g[0] - last[1][0], g[2] - last[1][2]) || 1, v = (g[1] - last[1][1]) / h, N = [-dx * v, 1, -dz * v]; b.quad(last[0], last[1], now[0], now[1], N); b.quad(last[1], last[2], now[1], now[2], N); } last = now;
        } run += l;
      }
    }
    const M = b.mesh(this.m.road); if (M) { c.own.push(M.geometry); c.g.add(M); }
  }
  *woods(c, x0, z0, L) {
    const S = 128, cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d', { willReadFrequently: true }); yield* this.paint(g, S, x0, z0, CH, this.tilesIn(x0, z0, x0 + CH, z0 + CH) || [], { base: '#000000', wood: '#ff0000', town: '#00ff00', none: '#0000ff' });
    const D = g.getImageData(0, 0, S, S).data, r = rng(c.cx * 73856093 ^ c.cz * 19349663), far = { fir: [], oak: [] }, near = { fir: [], oak: [], tall: [], birch: [], bush: [] }, G = 46, d = CH / G, mix = .5 + .5 * Math.sin(c.cx * .7 + c.cz * 1.3); yield;
    const px = (x, z) => ((clamp(z / CH * S | 0, 0, S - 1)) * S + clamp(x / CH * S | 0, 0, S - 1)) * 4;
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      if (!i && j % 7 === 6) yield; const x = (i + r()) * d, z = (j + r()) * d, k = px(x, z), a = D[k] > 150, t = D[k + 1] > 150, no = D[k + 2] > 90, u = r(), v = r(), w = r(), e = L.length ? this.dist(x + x0, z + z0, L) : 1e9; if (no || e < this.dw + 2.6) continue;
      const thin = e > 170 ? .1 : e > 75 ? .3 : 1, p = a ? .92 * thin : t ? .07 * (e > 75 ? .5 : 1) : .006; if (u > p) continue;
      const big = a && thin < 1 ? (thin < .2 ? 1.9 : 1.35) : 1, h = (a ? 13 + v * 11 : 5 + v * 6) * (big > 1.5 ? 1.1 : 1), soft = !(a ? w < mix * .8 : w < .15), b = [x, z, h, big, v]; if (e > NEAR) (soft ? far.oak : far.fir).push(b); else near[!soft ? 'fir' : v < .22 ? 'birch' : v < .45 ? 'tall' : 'oak'].push(b);
    }
    if (L.length) for (let i = 0; i < 900; i++) { if (i % 180 === 179) yield; const x = r() * CH, z = r() * CH, k = px(x, z), a = D[k] > 150, t = D[k + 1] > 150, v = r(); if (D[k + 2] > 90 || r() > (a ? .8 : t ? .3 : .04)) continue; const e = this.dist(x + x0, z + z0, L); if (e < this.dw + 2.2 || e > 34) continue; near.bush.push([x, z, (a ? 1.1 : .9) + v * 1.3, 1, v]); } // Unterholz und Sträucher
    yield; const M = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0), p = new Vector3(), s = new Vector3(), col = new Color(), TF = ['#2f5a35', '#3a6638', '#284f33'], TO = ['#5c8238', '#6d8f3e', '#4d7534', '#7c9442'], NF = ['#47754a', '#527f4c', '#3d6a47'], NO = ['#7da24a', '#8fb04e', '#6b9444', '#9bb055'], NB = ['#9fbc58', '#aac463', '#93b254'];
    const plant = (l, geo, mat, tone, lod, sink, shade) => { if (!l.length) return; const im = new InstancedMesh(geo, mat, l.length); l.forEach(([x, z, h, b, v], i) => { M.compose(p.set(x, this.hAt(c, x, z) - sink, z), q.setFromAxisAngle(up, v * 40), s.set(h * b * .95, h, h * b * .95)); im.setMatrixAt(i, M); im.setColorAt(i, col.set(tone[Math.floor(v * 97) % tone.length]).multiplyScalar(.85 + v * .3)); }); im.castShadow = shade; im.userData = { all: l.length, lod }; im.computeBoundingSphere(); c.trees.push(im); c.g.add(im); c.own.push(im); };
    for (const l of [...Object.values(far), ...Object.values(near)]) for (let i = l.length - 1; i > 0; i--) { const j = r() * (i + 1) | 0;[l[i], l[j]] = [l[j], l[i]]; }
    plant(far.fir, this.geo.fir, this.m.tree, TF, undefined, .3, false); plant(far.oak, this.geo.oak, this.m.tree, TO, undefined, .3, false); plant(near.fir, this.geo.fir, this.m.tree, TF, 0, .3, false); plant([...near.oak, ...near.tall, ...near.birch], this.geo.oak, this.m.tree, TO, 0, .3, false); yield;
    for (const [k, t] of [['fir', NF], ['oak', NO], ['tall', NO], ['birch', NB], ['bush', NO]]) plant(near[k], this.kind[k], this.m.leaf, t, 1, k === 'bush' ? .15 : .25, true);
    if (L.length && r() < .55) { // eine kleine Herde auf freiem Feld neben der Strecke
      const herd = []; for (let n = 0; n < 40 && !herd.length; n++) { const x = 20 + r() * (CH - 40), z = 20 + r() * (CH - 40), e = this.dist(x + x0, z + z0, L); if (e < this.dw + 16 || e > 70) continue; const l = []; for (let i = 0; i < 9; i++) { const u = x + (r() - .5) * 34, v = z + (r() - .5) * 34, k = px(clamp(u, 0, CH - 1), clamp(v, 0, CH - 1)); if (u < 2 || v < 2 || u > CH - 2 || v > CH - 2 || D[k] > 60 || D[k + 1] > 60 || D[k + 2] > 40 || this.dist(u + x0, v + z0, L) < this.dw + 9 || l.some(q => Math.hypot(q[0] - u, q[1] - v) < 3.5)) continue; l.push([u, v]); } if (l.length > 4) herd.push(...l); }
      if (herd.length) { const im = new InstancedMesh(this.geo.kuh, this.m.kuh, herd.length); herd.forEach(([x, z], i) => { im.setMatrixAt(i, M.compose(p.set(x, this.hTri(c, x, z), z), q.setFromAxisAngle(up, r() * 6.28), s.setScalar(.92 + r() * .16))); im.setColorAt(i, col.set(['#ffffff', '#ffe9d2', '#e9d8c4'][r() * 3 | 0])); }); im.castShadow = true; im.computeBoundingSphere(); im.userData = { all: herd.length, lod: undefined }; c.trees.push(im); c.g.add(im); c.own.push(im); }
    }
    this.thin(c); c.full = true;
  }
  drop(k, c) { this.sc.remove(c.g); for (const o of c.own) o.dispose(); this.chunks.delete(k); this.jobs = this.jobs.filter(j => j[0] !== c); this.farDirty = true; }

  /* ---------- Fahrbahn in Stücken von 200 m ---------- */
  town(x, z) { // liegt der Punkt in einem Wohn- oder Geschäftsgebiet?
    const [a, b] = this.tileOf(x, z, ZV), t = this.vt.get(a + '/' + b); for (const f of t && t.d && t.d.landuse || []) { if (!PAVED.test(f.pr.class) || x < f.bb[0] || x > f.bb[2] || z < f.bb[1] || z > f.bb[3]) continue; let inn = false; for (const p of f.parts) for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > z) !== (p[j + 1] > z) && x < (p[j] - p[i]) * (z - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) inn = !inn; if (inn) return true; } return false;
  }
  pave(k) {
    const s0 = k * 200, s1 = Math.min(this.len, s0 + 200), o = this.at(s0, {}), O = [o.x, o.z], b = this.strip(), q = {}, posts = [], lamps = [], r = rng(k * 911 + 5); if (s1 - s0 < 1) return null;
    const n = Math.ceil((s1 - s0) / 3.3), A = []; for (let i = 0; i <= n; i++) { const s = lerp(s0, s1, i / n); this.at(s, q); if (!q.ok) return null; A.push({ ...q, s: s - s0, nx: -q.dz, nz: q.dx, gap: [false, false] }); }
    let X0 = 1e9, X1 = -1e9, Z0 = 1e9, Z1 = -1e9; for (const p of A) { X0 = Math.min(X0, p.x); X1 = Math.max(X1, p.x); Z0 = Math.min(Z0, p.z); Z1 = Math.max(Z1, p.z); }
    // Einmündungen: wo ein anderer Weg den Straßenrand kreuzt, gibt es weder Bankett noch Gehweg
    const cut = (ax, az, bx, bz, cx, cz, dx, dz) => { const f = (px, pz, qx, qz, rx, rz) => (qx - px) * (rz - pz) - (qz - pz) * (rx - px); return f(ax, az, bx, bz, cx, cz) * f(ax, az, bx, bz, dx, dz) < 0 && f(cx, cz, dx, dz, ax, az) * f(cx, cz, dx, dz, bx, bz) < 0; };
    for (const [p, w, art] of this.ways(X0 - 12, Z0 - 12, X1 + 12, Z1 + 12, this.tilesIn(X0 - 12, Z0 - 12, X1 + 12, Z1 + 12))) if (art === 0) for (let j = 0; j + 3 < p.length; j += 2) { // Fuß- und Feldwege laufen einfach über den Rand
      const cx = p[j], cz = p[j + 1], dx = p[j + 2], dz = p[j + 3]; if (Math.max(cx, dx) < X0 - 9 || Math.min(cx, dx) > X1 + 9 || Math.max(cz, dz) < Z0 - 9 || Math.min(cz, dz) > Z1 + 9) continue; const l = Math.hypot(dx - cx, dz - cz) || 1;
      for (let i = 0; i < n; i++) { const a = A[i], c = A[i + 1]; if (Math.abs((dx - cx) * a.dz - (dz - cz) * a.dx) / l < .3) continue; for (const [h, e] of [[0, -1], [1, 1]]) { const u = e * (a.w + .9); if (cut(a.x + a.nx * u, a.z + a.nz * u, c.x + c.nx * u, c.z + c.nz * u, cx, cz, dx, dz)) { const m = Math.max(0, Math.round((w + 1) / 3.3 - .3)); for (let g = Math.max(0, i - m); g <= Math.min(n, i + 1 + m); g++) A[g].gap[h] = true; } } }
    }
    const wide = p => !p.un && p.w >= 2.2; for (let i = 0; i <= n; i += 5) { const t = wide(A[i]) && this.town(A[i].x, A[i].z); for (let j = i; j < Math.min(n + 1, i + 5); j++) A[j].town = t; }
    const V = (p, e, dy, art, x, w = p.w) => [p.x + p.nx * e - O[0], p.y + dy, p.z + p.nz * e - O[1], e, w, art, x, p.s];
    for (let i = 0; i < n; i++) {
      const a = A[i], c = A[i + 1], l = Math.hypot(c.x - a.x, c.z - a.z) || 1, g = (c.y - a.y) / l, N = [-a.dx * g, 1, -a.dz * g], town = a.town && c.town, art = a.un ? 5 : 0, mark = town || a.gap[0] && a.gap[1] ? 1 : 0, half = town ? .3 : 0;
      b.quad(V(a, -a.w, .02, art, mark), V(a, a.w, .02, art, mark), V(c, -c.w, .02, art, mark), V(c, c.w, .02, art, mark), N);
      for (const h of [0, 1]) {
        const e = h ? 1 : -1, gap = a.gap[h] && c.gap[h], Q = (p0, p1, d0, d1, A2, x0, x1, nn) => { const v = [V(a, e * (a.w + p0), d0, A2, x0), V(a, e * (a.w + p1), d1, A2, x1), V(c, e * (c.w + p0), d0, A2, x0), V(c, e * (c.w + p1), d1, A2, x1)]; h ? b.quad(v[0], v[1], v[2], v[3], nn) : b.quad(v[1], v[0], v[3], v[2], nn); }, side = [N[0] + a.nx * e * .3, 1, N[2] + a.nz * e * .3];
        if (gap) { Q(-.05, 1.2, .015, -.02, 0, 2, 2, N); Q(1.2, 2.6, -.02, -.75, 0, 2, 2, side); }
        else if (town) { Q(0, .02, .02, .13, 3, 0, 0, [-a.nx * e, .4, -a.nz * e]); Q(.02, .16, .13, .13, 3, 0, 0, N); Q(.16, 1.35, .13, .14, 2, 0, 0, N); Q(1.35, 2.5, .14, -.75, 1, .5, 2.4, side); }
        else Q(0, 2.4, .02, -.75, 1, 0, 2.4, side);
      }
      if (!town && i % 15 === 7 && a.w >= 2.9 && !a.un) for (const h of [0, 1]) if (!a.gap[h] && !A[Math.max(0, i - 1)].gap[h]) posts.push([a, h ? 1 : -1]);
      if (town && i % 10 === 4) { const h = Math.floor(i / 10) % 2; if (!a.gap[h]) lamps.push([a, h ? 1 : -1]); }
    }
    const G = new Group(), own = [], M = b.mesh(this.m.road); own.push(M.geometry); G.add(M);
    const mx = new Matrix4(), Q = new Quaternion(), up = new Vector3(0, 1, 0), P = new Vector3(), S = new Vector3(1, 1, 1), put = (geo, mat, l, f, into = G, tone) => { if (!l.length) return null; const im = new InstancedMesh(geo, mat, l.length), cc = new Color(); l.forEach((x, i) => { f(x); im.setMatrixAt(i, mx.compose(P, Q, S)); if (tone) im.setColorAt(i, cc.set(tone(x))); }); im.computeBoundingSphere(); own.push(im); into.add(im); return im; }, at = (p, e, dy) => P.set(p.x + p.nx * e - O[0], p.y + dy, p.z + p.nz * e - O[1]);
    const po = put(this.geo.post, this.m.plain, posts, ([p, e]) => { at(p, e * (p.w + .9), -.3); Q.setFromAxisAngle(up, Math.atan2(p.dx, p.dz)); }); if (po) po.castShadow = true;
    const mast = ([p, e]) => { at(p, e * (p.w + 1.05), .1); Q.setFromAxisAngle(up, Math.atan2(-p.nx * e, -p.nz * e)); }, la = put(this.geo.mast, this.m.plain, lamps, mast); if (la) { la.castShadow = true; put(this.geo.bulb, this.m.lamp, lamps, mast); }
    // Gras und Blumen am Rand, nur nahe beim Fahrer sichtbar
    const gr = [], fl = []; for (let i = 0; i < n; i++) for (const h of [0, 1]) { const a = A[i], c = A[i + 1]; if (a.gap[h] || c.gap[h]) continue; const m = a.town ? 1 : 9; for (let j = 0; j < m; j++) { const u = r(), t = a.town ? 1.5 + r() * .7 : .42 + Math.pow(r(), .8) * 1.8, v = r(); (v < .07 && !a.town ? fl : gr).push([a, c, u, h ? 1 : -1, t, v]); } }
    const F = new Group(), tuftAt = ([a, c, u, e, t, v]) => { const w = lerp(a.w, c.w, u), x = e * (w + t), dy = a.town ? .14 - (t - 1.35) / 1.15 * .89 : .02 - t / 2.4 * .77; P.set(lerp(a.x + a.nx * x, c.x + c.nx * x, u) - O[0], lerp(a.y, c.y, u) + dy - .02, lerp(a.z + a.nz * x, c.z + c.nz * x, u) - O[1]); Q.setFromAxisAngle(up, v * 90); const s = .2 + (v * 37 % 1) * .3; S.set(s * 1.2, s, s * 1.2); };
    put(this.geo.grass, this.m.halm, gr, tuftAt, F, x => ['#8aa548', '#7b9a42', '#9aad55', '#a8ad62'][x[5] * 131 % 4 | 0]); put(this.geo.flower, this.m.halm, fl, x => { tuftAt(x); S.multiplyScalar(1.1); }, F, x => ['#ffffff', '#f7d648', '#f3f0ff', '#d98fc0'][x[5] * 997 % 4 | 0]); S.set(1, 1, 1); F.visible = false; G.add(F); this.lodAt = null;
    for (const [s, t] of this.o.names || []) if (s >= s0 && (s < s1 || (s1 >= this.len && s <= s1))) G.add(this.gate(s, t, O, own));
    G.position.set(O[0], 0, O[1]); this.sc.add(G); return { G, own, fine: F };
  }
  gate(s, text, O, own) {
    const q = this.at(clamp(s, 1, this.len - 1), {}), g = new Group(), w = q.w + 1.3, grey = new MeshLambertMaterial({ color: '#dfe5e6' }), c = document.createElement('canvas'); c.width = 512; c.height = 96; const x = c.getContext('2d'); x.fillStyle = '#ffbf47'; x.fillRect(0, 0, 512, 96); x.fillStyle = '#1d1a10'; x.font = '700 66px system-ui,-apple-system,sans-serif'; x.textAlign = 'center'; x.fillText(text, 256, 72);
    const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; const m = new MeshBasicMaterial({ map: t }), post = new CylinderGeometry(.12, .12, 5.6, 8), sign = new BoxGeometry(2 * w, 1.3 * Math.min(1, w / 4 + .3), .16); for (const e of [-w, w]) { const p = new Mesh(post, grey); p.position.set(e, 2.4, 0); g.add(p); } const b = new Mesh(sign, [grey, grey, grey, grey, m, m]); b.position.y = 5; g.add(b); g.traverse(q => { q.castShadow = true; });
    g.position.set(q.x - O[0], q.y, q.z - O[1]); g.rotation.y = Math.atan2(-q.dx, -q.dz); own.push(grey, t, m, post, sign); return g;
  }

  /* ---------- Ferne: grobes Gelände bis 7 km, unter den nahen Stücken abgesenkt ---------- */
  farUp(X, Z) {
    const cx = Math.round(X / 2000) * 2000, cz = Math.round(Z / 2000) * 2000, n = FARN + 1, d = FARW / FARN, fresh = !this.far || this.far.cx !== cx || this.far.cz !== cz;
    if (fresh) {
      const F = FARW / 2, H = new Float32Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const h = this.demAt(cx - F + i * d, cz - F + j * d, ZF); if (h !== h && ![...this.dem.values()].every(t => t.st)) return; H[j * n + i] = h === h ? h : 0; }
      const tl = [...this.vt].filter(([k]) => k[0] === 'f'); if (tl.some(([, t]) => !t.st)) return; if (this.far) { this.sc.remove(this.far.m); for (const o of this.far.own) o.dispose(); }
      const P = new Float32Array(n * n * 3), U = new Float32Array(n * n * 2), I = []; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = j * n + i; P.set([i * d - F, H[k], j * d - F], k * 3); U.set([i / FARN, 1 - j / FARN], k * 2); if (i < FARN && j < FARN) I.push(k, k + n, k + 1, k + 1, k + n, k + n + 1); }
      const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(P, 3)); g.setAttribute('uv', new BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals(); const S = 1024, cv = document.createElement('canvas'); cv.width = cv.height = S; const x = cv.getContext('2d'); for (const _ of this.paint(x, S, cx - F, cz - F, FARW, tl.map(q => q[1])));
      const t = new CanvasTexture(cv); t.colorSpace = SRGBColorSpace; t.anisotropy = 4; const m = this.fine(new MeshLambertMaterial({ map: t })), M = new Mesh(g, m); M.position.set(cx, 0, cz); M.frustumCulled = false; this.sc.add(M); this.far = { cx, cz, H, g, m: M, own: [g, t, m] };
    }
    if (fresh || this.farDirty) {
      this.farDirty = false; const f = this.far, p = f.g.attributes.position, F = FARW / 2; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = j * n + i, x = f.cx - F + i * d, z = f.cz - F + j * d; let near = false; for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) { const c = this.chunks.get(Math.floor((x + a * d * .75) / CH) + '/' + Math.floor((z + b * d * .75) / CH)); if (c && c.base) near = true; } p.setY(k, f.H[k] - (near ? 45 : 5)); } p.needsUpdate = true;
    }
  }

  /* ---------- Fahrer ---------- */
  place(g, d, side, st) { // Fahrer hinstellen; Krümmung aus der Lage kurz davor und dahinter
    const q = this.pos(d, side), a = this.pos(Math.max(0, d - 3.5), side), b = this.pos(d + 3.5, side); let k = Math.atan2(b.dx, b.dz) - Math.atan2(a.dx, a.dz); k = Math.atan2(Math.sin(k), Math.cos(k)) / 7;
    g.position.set(q.x, q.y + .02, q.z); g.rotation.set(-Math.atan(q.g), Math.atan2(q.dx, q.dz), 0, 'YXZ'); g.userData.pose({ ...st, way: d, g: q.g, turn: k, t: this.clock.value }); q.k = k; return q;
  }

  /* ---------- Ein Bild. d: gefahrene Meter, ph: Kurbelwinkel, foe: Meter des Gegners oder null, budget: ms für den Aufbau,
     x: {v Tempo in m/s, cad Trittfrequenz, p Anteil der FTP, view Blick 0 bis 3} ---------- */
  frame(d, dt, ph, foe, budget = 9, x = {}) {
    if (this.dead) return false; this.r.info.reset(); const t0 = performance.now(), W = this.way(d), s = W.s, dir = W.dir, e0 = W.left < 700 || dir < 0 ? AHEAD : BEHIND, e1 = dir < 0 ? W.left < 700 ? AHEAD : BEHIND : AHEAD;
    if (this.needAt === undefined || Math.abs(s - this.needAt) > 120) { this.needAt = s; this.need(s, dir); }
    this.settle(s, dir); const here = this.pos(d), i = clamp(Math.floor(s / this.step), 0, this.n - 1), X = here.ok ? here.x : this.bx[i], Z = here.ok ? here.z : this.bz[i];
    // welche Stücke gehören ins Bild?
    if (this.dirty || this.lastS === undefined || Math.abs(s - this.lastS) > 25) {
      this.dirty = false; this.lastS = s; const want = new Map(), q = {}, add = (x, z, r, p) => { for (let a = Math.floor((x - r) / CH); a <= Math.floor((x + r) / CH); a++) for (let b = Math.floor((z - r) / CH); b <= Math.floor((z + r) / CH); b++) { const mx = (a + .5) * CH - x, mz = (b + .5) * CH - z; if (Math.hypot(mx, mz) > r + CH * .5) continue; const k = a + '/' + b, v = p + Math.hypot(mx, mz) * .6; if (!want.has(k) || want.get(k)[2] > v) want.set(k, [a, b, v]); } };
      add(X, Z, SIDE, 0); for (let e = 0; e <= AHEAD; e += 160) { if (s + dir * e > this.len || s + dir * e < 0) break; const j = clamp(Math.round((s + dir * e) / this.step), 0, this.n - 1); add(this.fin[j] ? this.x[j] : this.bx[j], this.fin[j] ? this.z[j] : this.bz[j], e < 900 ? 380 : 260, e); }
      for (const [k, c] of this.chunks) if (!want.has(k) && Math.hypot((c.cx + .5) * CH - X, (c.cz + .5) * CH - Z) > SIDE + CH) this.drop(k, c);
      this.queue = [...want.values()].filter(([a, b]) => !this.chunks.has(a + '/' + b)).sort((a, b) => a[2] - b[2]); this.total = want.size;
      const k0 = Math.max(0, Math.floor((s - e0) / 200)), k1 = Math.floor(Math.min(this.len - 1, s + e1) / 200); for (const [k, r] of this.roads) if (k < k0 || k > k1) { this.sc.remove(r.G); for (const o of r.own) o.dispose(); this.roads.delete(k); }
      const km = clamp(Math.floor(s / 200), k0, k1); for (const [a, b] of [[km, 1], [km - 1, -1]]) for (let k = a; k >= k0 && k <= k1; k += b) if (!this.roads.has(k)) { const r = this.pave(k); if (r) this.roads.set(k, r); else break; }
      this.farUp(X, Z);
    }
    while (performance.now() - t0 < budget) { if (this.jobs.length) { const j = this.jobs[0]; if (j[1]() !== true) this.jobs.splice(this.jobs.indexOf(j), 1); continue; } const j = (this.queue || []).findIndex(([a, b]) => this.canBuild(a, b)); if (j < 0) break; const [[a, b]] = this.queue.splice(j, 1); this.build(a, b); }
    if (this.farDirty && this.far) this.farUp(X, Z);
    const near = [...this.chunks.values()].filter(c => c.full).length; this.progress = this.ready ? 1 : clamp((near + (this.far ? 2 : 0) + Math.min(6, (this.good || 0) * .4)) / 18, 0, .99);
    if (!this.ready && here.ok && this.far && this.roads.size > 1 && near >= Math.min(10, this.total - 2)) this.ready = true;
    if (!here.ok) return false;
    // Fahrer und Gegner
    const v = x.v ?? 8, st = { ph, v, cad: x.cad ?? 85, p: x.p ?? .7, dt }; this.clock.value = (this.clock.value + dt) % 6283.18; const Q = this.place(this.me, d, 0, st);
    if (!this.lodAt || Math.hypot(X - this.lodAt[0], Z - this.lodAt[1]) > 12 || this.lodAt[2] !== near) { this.lodAt = [X, Z, near]; this.detail(X, Z); const k = Math.floor(s / 200); for (const [i, r] of this.roads) if (r.fine) r.fine.visible = this.q < 2 && i >= k - 1 && i <= k + 1; } this.shadow(here);
    this.foe.visible = foe != null && Math.abs(foe - d) < 900 && this.pos(foe).ok; if (this.foe.visible) { const fv = this.foeAt === undefined || !dt ? v : clamp((foe - this.foeAt) / dt, 0, 25); this.foeV = lerp(this.foeV ?? v, fv, Math.min(1, dt * 2)); this.foePh = ((this.foePh ?? 1) + dt * 8.9 * (this.foeV > .5 ? 1 : 0)) % 6.28318; this.place(this.foe, foe, Math.abs(foe - d) < 7 ? -1.1 : 0, { ...st, ph: this.foePh, v: this.foeV, cad: this.foeV > .5 ? 85 : 0, p: .75 }); } this.foeAt = foe ?? undefined;
    this.life.step(d, dt, here); this.camera(d, dt, Q, v, x.view || 0);
    this.sky.position.copy(this.cam.position); this.sky.material.uniforms.t.value = this.clock.value; this.r.render(this.sc, this.cam); this.ground2(Q); return true;
  }
  /* ---------- Kamera: gedämpfte Feder, blickt in die Kurve, legt sich leicht hinein. 0 hinten, 1 nah, 2 seitlich, 3 von oben ---------- */
  camera(d, dt, Q, v, view) {
    const C = this.cs || (this.cs = { yaw: null, h: 0, roll: 0, fov: 60, near: 0, a: new Float32Array(4), view }), all = this.o.total || this.o.leg || this.len, A = this.pos(Math.min(all, d + 9 + v * 1.3)), e = k => C.yaw === null ? 1 : 1 - Math.exp(-dt * k), wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
    const yaw = Math.atan2(Q.dx, Q.dz), to = A.turn || Q.turn ? yaw : yaw + wrap(Math.atan2(A.x - Q.x, A.z - Q.z) - yaw) * .62; C.yaw = C.yaw === null ? to : C.yaw + wrap(to - C.yaw) * e(2.6); const first = C.h === 0; if (first || Math.abs(C.h - Q.y) > 40) C.h = Q.y; C.h += (Q.y - C.h) * (first ? 1 : 1 - Math.exp(-dt * 9)); C.g = first ? Q.g : C.g + (Q.g - C.g) * (1 - Math.exp(-dt * 2));
    for (let i = 0; i < 4; i++) C.a[i] += ((i === view ? 1 : 0) - C.a[i]) * (first ? 1 : 1 - Math.exp(-dt * 2.4));
    const n = C.a[0] + C.a[1] + C.a[2] + C.a[3] || 1, mix = (a, b, c, f) => (a * C.a[0] + b * C.a[1] + c * C.a[2] + f * C.a[3]) / n, fast = clamp((v - 5) / 12, 0, 1), T = this.clock.value;
    const back = mix(5.9 + fast * 1.1, 3.7, 5.2, 9.5), high = mix(2.35, 1.72, 1.35, 9), side = mix(.25, .35, 1, 0), turn = mix(0, .10, Math.PI * .5, .35), ahead = mix(9, 7, .1, 4), aim = mix(.72, .55, 1.25, .6);
    const ya = C.yaw + turn, sx = Math.sin(ya), sz = Math.cos(ya), dx = Math.sin(C.yaw), dz = Math.cos(C.yaw), sw = v > .5 ? 1 : .3, bx = .05 * sw * Math.sin(T * .9) + .03 * Math.sin(T * 1.7), by = .035 * sw * Math.sin(T * 1.3 + 1);
    this.camP = this.camP || new Vector3(); this.tgt = this.tgt || new Vector3(); this.camP.set(Q.x - sx * back + -dz * (side * .6 + bx), C.h + high - C.g * back * .55 * (1 - C.a[2]) + by, Q.z - sz * back + dx * (side * .6 + bx));
    const gh = this.groundAt(this.camP.x, this.camP.z); if (gh !== null && this.camP.y < gh + .9) this.camP.y = gh + .9; // nicht im Hang verschwinden
    this.tgt.set(Q.x + dx * ahead, C.h + aim + C.g * ahead * .7, Q.z + dz * ahead); this.cam.position.copy(this.camP); this.cam.lookAt(this.tgt); C.roll += (this.me.userData.lean() * .22 * (1 - C.a[2]) * (1 - C.a[3]) - C.roll) * e(3); this.cam.rotateZ(C.roll);
    const wide = this.cam.aspect < 1 ? 64 : 54, f = mix(wide + fast * 9, wide + 6 + fast * 9, wide - 6, wide - 4); if (Math.abs(f - C.fov) > .02) { C.fov = f; this.cam.fov = f; this.cam.updateProjectionMatrix(); }
  }
  groundAt(x, z) { const c = this.chunks.get(Math.floor(x / CH) + '/' + Math.floor(z / CH)); return c && c.H ? this.hAt(c, x - c.cx * CH, z - c.cz * CH) : null; }
  /* Schatten des Fahrers: sein Körper, entlang der Sonne auf die Straße gedrückt */
  ground2(Q) {
    if (this.q > 2) return; if (!this.sh) { const m = new MeshBasicMaterial({ color: '#0a1216', transparent: true, opacity: this.dusk ? .34 : .42, side: DoubleSide, depthWrite: false, fog: false, stencilWrite: true, stencilFunc: EqualStencilFunc, stencilRef: 0, stencilZPass: IncrementStencilOp }); this.sh = { sc: new Scene(), g: new Group(), m }; this.sh.g.matrixAutoUpdate = false; this.sh.sc.add(this.sh.g); this.sh.sc.overrideMaterial = m; }
    const S = this.sh, D = this.sunDir, N = this.nv = this.nv || new Vector3(); N.set(-Q.dx * Q.g, 1, -Q.dz * Q.g).normalize(); const P0 = N.x * Q.x + N.y * (Q.y + .045) + N.z * Q.z, k = D.dot(N); if (k < .05) return;
    S.g.matrix.set(k - D.x * N.x, -D.x * N.y, -D.x * N.z, D.x * P0, -D.y * N.x, k - D.y * N.y, -D.y * N.z, D.y * P0, -D.z * N.x, -D.z * N.y, k - D.z * N.z, D.z * P0, 0, 0, 0, k); S.g.matrixWorldNeedsUpdate = true;
    const R = this.r, a = R.autoClear; R.autoClear = false; S.g.add(this.me); R.render(S.sc, this.cam); R.autoClear = a; this.sc.add(this.me);
  }
  get idle() { return !this.busy && !this.wait.length && !this.jobs.length && !(this.queue || []).some(([a, b]) => this.canBuild(a, b)) && !this.dirty; }
  dispose() { this.dead = true; for (const o of [...this.me.userData.own, ...this.foe.userData.own, ...this.life.own]) o.dispose(); if (this.sh) this.sh.m.dispose(); this.wait = []; for (const [k, c] of [...this.chunks]) this.drop(k, c); for (const r of this.roads.values()) for (const o of r.own) o.dispose(); if (this.far) for (const o of this.far.own) o.dispose(); for (const m of Object.values(this.m)) m.dispose(); for (const g of [...Object.values(this.geo), ...Object.values(this.kind), ...Object.values(this.tx)]) g.dispose(); this.r.dispose(); this.r.forceContextLoss(); }
}
export const SOURCE = { json: 'https://tiles.openfreemap.org/planet', height: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png' };
export async function openWorld(o) {
  const get = async u => { const c = new AbortController(), t = setTimeout(() => c.abort(), 20000); try { const r = await fetch(u, { signal: c.signal }); if (r.status === 404 || r.status === 204) return u.endsWith('png') ? Promise.reject(new Error('keine Höhen')) : new ArrayBuffer(0); if (!r.ok) throw new Error('Fehler ' + r.status); return await r.arrayBuffer(); } finally { clearTimeout(t); } };
  const j = JSON.parse(new TextDecoder().decode(await get(SOURCE.json))), v = j.tiles && j.tiles[0]; if (!/^https:\/\/tiles\.openfreemap\.org\//.test(v || '')) throw new Error('Kartenquelle nicht lesbar');
  return new World({ ...o, get, vector: v, height: SOURCE.height });
}
