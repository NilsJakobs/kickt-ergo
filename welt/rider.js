/* Radfahrer: Rad und Körper aus glatten Querschnitten, Beine und Arme folgen Pedal und Lenker. Blickrichtung +z, Maße in m. */
import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, CylinderGeometry, DoubleSide, Group, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshPhongMaterial, RingGeometry,
  SphereGeometry, SRGBColorSpace, TorusGeometry, TubeGeometry, Vector3
} from 'three';
import { join } from './detail.js';
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), lerp = (a, b, t) => a + (b - a) * t, V = (x, y, z) => new Vector3(x, y, z);
export const paint = (g, c) => { const n = g.attributes.position.count, a = new Float32Array(n * 3), k = new Color(c); for (let i = 0; i < n; i++) a.set([k.r, k.g, k.b], i * 3); g.setAttribute('color', new BufferAttribute(a, 3)); return g; };
/* Körper aus Querschnitten: [y, halbe Breite, halbe Tiefe, Versatz z, Farbe]. e > 2 macht die Querschnitte kantiger */
export function loft(rows, n = 16, e = 2.3) {
  const P = [], C = [], U = [], I = [], k = new Color(), y0 = rows[0][0], y1 = rows.at(-1)[0], R = rows.length;
  rows.forEach(([y, a, b, z, c], j) => { k.set(c); for (let i = 0; i <= n; i++) { const t = i / n * Math.PI * 2, x = Math.sin(t), w = -Math.cos(t), s = v => Math.sign(v) * Math.pow(Math.abs(v), 2 / e); P.push(s(x) * a, y, s(w) * b + z); C.push(k.r, k.g, k.b); U.push(i / n, (y - y0) / (y1 - y0)); } });
  for (let j = 0; j < R - 1; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + n + 1; I.push(a, b, a + 1, b, b + 1, a + 1); }
  for (const [j, d] of [[0, -1], [R - 1, 1]]) { const m = P.length / 3, r = rows[j]; k.set(r[4]); P.push(0, r[0] + d * Math.min(r[1], r[2]) * .35, r[3]); C.push(k.r, k.g, k.b); U.push(.5, d > 0 ? 1 : 0); for (let i = 0; i < n; i++) { const a = j * (n + 1) + i; d > 0 ? I.push(a, m, a + 1) : I.push(a + 1, m, a); } }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('color', new BufferAttribute(new Float32Array(C), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.setIndex(I); g.computeVertexNormals();
  const N = g.attributes.normal; for (let j = 0; j < R; j++) { const a = j * (n + 1), b = a + n, x = N.getX(a) + N.getX(b), y = N.getY(a) + N.getY(b), z = N.getZ(a) + N.getZ(b), l = Math.hypot(x, y, z) || 1; N.setXYZ(a, x / l, y / l, z / l); N.setXYZ(b, x / l, y / l, z / l); } // Naht glätten
  return g;
}
const tube = (pts, r, c, n = 12, m = 8) => paint(new TubeGeometry(new CatmullRomCurve3(pts.map(p => V(...p))), n, r, m, false), c);
export const bar = (a, b, r, c, r2 = r, m = 10) => { const A = V(...a), B = V(...b), l = A.distanceTo(B), g = new CylinderGeometry(r2, r, l, m, 1); g.translate(0, l / 2, 0); const y = B.sub(A).normalize(), x = V(1, 0, 0); if (Math.abs(y.x) > .9) x.set(0, 0, 1); const z = x.clone().cross(y).normalize(); x.copy(y).cross(z); g.applyMatrix4(new Matrix4().makeBasis(x, y, z)); g.translate(...a); return paint(g, c); };
export const box = (x, y, z, a, b, c, k) => paint(new BoxGeometry(a, b, c).translate(x, y, z), k), ball = (x, y, z, r, k, s = [1, 1, 1], n = 14) => paint(new SphereGeometry(r, n, n - 4).scale(...s).translate(x, y, z), k);
const flat = g => { g = g.index ? g.toNonIndexed() : g; return g; };

const BB = .275, CRANK = .172, AXR = -.41, AXF = .585, WR = .336, STEER = [0, .70, .445], TH = .445, CA = .435, UA = .30, FA = .275;
function jersey(main, band, dark) { // Trikot und Hose als Bild: u läuft um den Körper, .5 ist die Brust, 0 und 1 der Rücken
  const c = document.createElement('canvas'); c.width = 512; c.height = 512; const g = c.getContext('2d'), Y = v => 512 * (1 - v), R = (k, a, b, x = 0, w = 512) => { g.fillStyle = k; g.fillRect(x, Y(b), w, Y(a) - Y(b)); };
  R(dark, 0, 1); R(main, .2, 1); R('rgb(0 0 0/.16)', .2, .215); R(band, .60, .655); R(dark, .655, .68); R(band, .69, .70); R(dark, .93, 1);
  for (const x of [0, 512]) { g.strokeStyle = 'rgb(0 0 0/.28)'; g.lineWidth = 2.5; for (const e of [-78, -26, 26, 78]) { g.beginPath(); g.moveTo(x + e, Y(.225)); g.lineTo(x + e, Y(.42)); g.stroke(); } g.beginPath(); g.moveTo(x - 78, Y(.42)); g.quadraticCurveTo(x, Y(.40), x + 78, Y(.42)); g.stroke(); g.fillStyle = 'rgb(0 0 0/.10)'; g.fillRect(x - 78, Y(.42), 156, Y(.225) - Y(.42)); g.fillStyle = dark; g.fillRect(x - 20, Y(.47), 40, 15); }
  R('rgb(255 255 255/.85)', .25, .9, 254, 4); g.fillStyle = 'rgb(0 0 0/.12)'; for (const x of [128, 384]) g.fillRect(x - 20, Y(.9), 40, Y(.2) - Y(.9)); for (let i = 0; i < 26; i++) { g.strokeStyle = `rgb(0 0 0/${.03 + i % 3 * .02})`; g.lineWidth = 3; const y = Y(.24 + i * .026), x = (i * 97) % 512; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 50, y + 9, x + 96, y - 3); g.stroke(); }
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 4; return t;
}
function blur() { // verwischte Speichen
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); for (let i = 0; i < 90; i++) { g.strokeStyle = `rgb(215 224 228/${.05 + (i * 37 % 10) / 90})`; g.lineWidth = 1.5; const a = i / 90 * 6.2832; g.beginPath(); g.moveTo(64 + 6 * Math.cos(a), 64 + 6 * Math.sin(a)); g.lineTo(64 + 62 * Math.cos(a), 64 + 62 * Math.sin(a)); g.stroke(); }
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t;
}
export function makeRider(ghost) {
  const K = ghost ? { main: '#ffd98a', band: '#fff3d6', dark: '#8a6a35', bike: '#ffffff', skin: '#e6c9a0', white: '#ffffff', tyre: '#6b5a40', metal: '#efe3cc' } : { main: '#3fb4d4', band: '#f6fafb', dark: '#14252d', bike: '#ffb52e', skin: '#c8926d', white: '#f5f8f8', tyre: '#17191b', metal: '#aeb8bc' };
  const see = ghost ? { transparent: true, opacity: .46 } : {}, own = [], keep = x => { own.push(x); return x; };
  const M = { cloth: keep(new MeshLambertMaterial({ vertexColors: true, ...see })), gloss: keep(new MeshPhongMaterial({ vertexColors: true, shininess: 70, specular: '#8a9499', side: DoubleSide, ...see })), shirt: keep(new MeshLambertMaterial({ map: keep(jersey(K.main, K.band, K.dark)), ...see })), lamp: keep(new MeshBasicMaterial({ color: '#ff3524', ...see })) };
  const root = new Group(), tilt = new Group(), bike = new Group(), front = new Group(), man = new Group(); root.add(tilt); tilt.add(bike, man); bike.add(front);
  const add = (to, l, m) => { const q = new Mesh(keep(Array.isArray(l) ? join(l.map(flat)) : l), m); to.add(q); return q; };
  // Rahmen, Sattel, Flaschen
  const sadd = loft([[-.15, .018, .018, .004, K.dark], [-.06, .024, .022, 0, K.dark], [.03, .045, .024, 0, K.dark], [.09, .07, .026, .004, K.dark], [.125, .058, .018, .008, K.dark]], 12).rotateX(-Math.PI / 2).translate(0, .972, -.165);
  add(bike, [bar([0, BB, 0], [0, .80, -.152], .0165, K.bike), bar([0, BB, 0], [0, .645, .463], .027, K.bike, .023), bar([0, .775, -.144], [0, .758, .427], .0165, K.bike, .019), bar([0, .62, .471], [0, .785, .421], .022, K.bike),
    ...[-1, 1].flatMap(x => [tube([[x * .022, BB, -.03], [x * .05, .30, -.2], [x * .062, .336, AXR]], .0105, K.bike), tube([[x * .012, .70, -.125], [x * .04, .56, -.22], [x * .062, .336, AXR]], .0075, K.bike)]),
    bar([0, .80, -.152], [0, .955, -.20], .0135, K.dark), sadd, bar([-.045, BB, 0], [.045, BB, 0], .024, K.dark), bar([0, .42, .145], [0, .565, .30], .036, K.white, .036, 12), bar([0, .57, .305], [0, .60, .337], .02, K.dark), bar([0, .43, -.035], [0, .60, -.088], .036, K.main, .036, 12), box(-.055, .30, -.41, .02, .1, .03, K.dark),
    ...[[.0, .0, .052], [.012, .0, .046], [.024, .0, .040], [.036, 0, .034]].map(([x, , r]) => paint(new CylinderGeometry(r, r, .004, 20).rotateZ(Math.PI / 2).translate(-.03 - x * .5, .336, AXR), K.metal)), bar([-.045, .365, 0], [-.04, .385, -.41], .004, K.dark), bar([-.045, .182, 0], [-.055, .262, -.41], .004, K.dark)], M.gloss);
  const tail = add(bike, [box(0, .86, -.205, .03, .05, .014, '#ffffff')], M.lamp);
  // Gabel, Lenker mit Griffen, Vorbau
  const H = .845; front.position.set(...STEER); const fr = new Group(); fr.position.set(-STEER[0], -STEER[1], -STEER[2]); front.add(fr);
  add(fr, [...[-1, 1].map(x => tube([[x * .012, .64, .468], [x * .05, .58, .487], [x * .056, .45, .53], [x * .056, .336, AXF]], .0125, K.bike)), bar([0, .785, .421], [0, .825, .409], .018, K.dark), bar([0, .815, .412], [0, H - .012, .505], .017, K.dark), bar([-.2, H, .51], [.2, H, .51], .0125, K.dark),
    ...[-1, 1].map(x => tube([[x * .19, H, .51], [x * .212, H, .53], [x * .214, H - .004, .60], [x * .214, .80, .635], [x * .216, .735, .61], [x * .218, .715, .55], [x * .218, .715, .49]], .0145, K.dark, 22)), ...[-1, 1].map(x => bar([x * .214, H - .004, .59], [x * .212, H + .035, .675], .019, K.dark, .015)), ...[-1, 1].map(x => tube([[x * .212, H + .01, .665], [x * .214, .80, .675], [x * .216, .755, .655]], .006, K.metal)), box(0, H + .018, .51, .045, .012, .07, K.dark)], M.gloss);
  // Räder
  const rim = [paint(new TorusGeometry(WR - .012, .0135, 8, 40).rotateY(Math.PI / 2), K.tyre), paint(new TorusGeometry(WR - .033, .012, 6, 40).rotateY(Math.PI / 2).scale(.8, 1, 1), ghost ? K.tyre : '#2c3338'), paint(new CylinderGeometry(.02, .02, .1, 10).rotateZ(Math.PI / 2), K.metal), paint(new RingGeometry(.05, .078, 24).rotateY(Math.PI / 2).translate(-.045, 0, 0), K.metal), box(0, WR - .045, 0, .012, .03, .012, K.metal)];
  const sp = []; for (let i = 0; i < 20; i++) { const a = i / 20 * 6.2832, x = (i % 2 ? 1 : -1) * .03, b = a + (i % 4 < 2 ? .28 : -.28); sp.push(bar([x, Math.cos(b) * .022, Math.sin(b) * .022], [0, Math.cos(a) * .305, Math.sin(a) * .305], .0013, K.metal, .0013, 3)); }
  const spG = keep(join(sp.map(flat))), rimG = keep(join(rim.map(flat))), bt = keep(blur()), wheel = (to, y, z) => { const w = new Group(), d = new Mesh(keep(new RingGeometry(.02, .30, 30).rotateY(Math.PI / 2)), keep(new MeshBasicMaterial({ map: bt, transparent: true, depthWrite: false, side: DoubleSide, opacity: 0 }))), s = new Mesh(spG, M.gloss); w.add(new Mesh(rimG, M.gloss), s, d); w.position.set(0, y, z); to.add(w); return { w, s, d }; };
  const wh = [wheel(bike, WR, AXR), wheel(fr, WR, AXF)];
  // Kurbel: Winkel 0 heißt linkes Pedal oben (x > 0 ist links, die Kette läuft rechts)
  const crank = new Group(); crank.position.set(0, BB, 0); bike.add(crank); add(crank, [paint(new CylinderGeometry(.095, .095, .005, 32, 1, true).rotateZ(Math.PI / 2).translate(-.045, 0, 0), K.dark), paint(new RingGeometry(.072, .096, 32).rotateY(-Math.PI / 2).translate(-.047, 0, 0), K.metal), ...[0, 1, 2, 3].map(i => { const a = i * Math.PI / 2 + .4; return bar([-.046, 0, 0], [-.046, Math.cos(a) * .08, Math.sin(a) * .08], .006, K.dark); }), bar([.05, 0, 0], [.066, CRANK, 0], .012, K.dark, .009), bar([-.05, 0, 0], [-.066, -CRANK, 0], .012, K.dark, .009)], M.gloss);
  // Körper
  const torso = new Group(); man.add(torso); const T = [[-.07, .125, .105, -.01], [-.02, .156, .128, -.018], [.05, .158, .128, -.016], [.12, .146, .114, -.008], [.20, .138, .106, 0], [.28, .148, .112, -.004], [.36, .166, .118, -.014], [.43, .180, .116, -.022], [.475, .170, .102, -.024], [.51, .125, .082, -.014], [.535, .075, .065, 0]].map(q => [...q, '#ffffff']); add(torso, loft(T, 24, 2.35), M.shirt);
  const neck = add(man, loft([[0, .056, .06, 0, K.skin], [.06, .052, .056, 0, K.skin], [.13, .05, .056, .004, K.skin]], 12, 2), M.cloth);
  // Kopf mit Helm: Rippen und Öffnungen laufen von vorn nach hinten
  const head = new Group(); man.add(head); const hg = new SphereGeometry(1, 48, 26), hp = hg.attributes.position, hc = new Float32Array(hp.count * 3), c0 = new Color(K.white), c1 = new Color('#1a2226'), c2 = new Color(K.main), cc = new Color();
  for (let i = 0; i < hp.count; i++) { let x = hp.getX(i), y = hp.getY(i), z = hp.getZ(i); const low = y < -.12, rib = Math.cos(x * 15.5), v = !low && rib < -.15 && y > .1 && Math.abs(x) < .86 && z < .86 ? 1 : 0, back = Math.max(0, -z), r = 1 - v * .075 + (low ? 0 : .02); cc.copy(v ? c1 : Math.abs(x) < .17 && z > -.5 ? c2 : c0); if (low) cc.copy(c1); y = Math.max(y, -.14 - .22 * back); hp.setXYZ(i, x * .096 * r, y * .112 * r + .012 * back, z * .138 * r - .018 * back * back); hc.set([cc.r, cc.g, cc.b], i * 3); }
  hg.setAttribute('color', new BufferAttribute(hc, 3)); hg.computeVertexNormals(); hg.translate(0, .05, 0);
  add(head, [ball(0, .012, .006, .078, K.skin, [.94, 1.22, 1.08]), ball(0, -.055, .035, .045, K.skin, [1, .8, 1]), ball(0, .0, -.03, .077, ghost ? K.dark : '#4a3423', [.95, .95, .8]), ball(.076, .0, .0, .018, K.skin, [.5, 1.2, .8], 8), ball(-.076, .0, .0, .018, K.skin, [.5, 1.2, .8], 8), ball(0, .02, .085, .014, K.skin, [1, 1.3, 1.2], 8)], M.cloth); add(head, [hg, box(0, .028, .073, .128, .032, .028, '#20282c'), ...[-1, 1].map(x => bar([x * .083, .02, .0], [x * .05, -.085, .03], .004, K.dark))], M.gloss);
  const Sk = K.skin, Da = K.dark, Wh = K.white, limb = (rows, n = 12) => keep(loft(rows, n, 2));
  const thG = limb([[-.03, .082, .088, 0, Da], [.05, .088, .094, .004, Da], [.14, .086, .092, .008, Da], [.24, .076, .082, .008, Da], [.315, .067, .071, .005, Da], [.318, .068, .072, .005, K.main], [.335, .067, .071, .004, K.main], [.337, .063, .067, .004, Sk], [.39, .056, .060, .003, Sk], [TH, .052, .056, .004, Sk]], 14), caG = limb([[-.01, .050, .054, .004, Sk], [.04, .051, .056, -.004, Sk], [.10, .055, .062, -.014, Sk], [.16, .053, .060, -.016, Sk], [.24, .043, .048, -.010, Sk], [.30, .036, .039, -.004, Sk], [.302, .039, .042, -.004, Wh], [.38, .034, .037, 0, Wh], [CA, .035, .038, .002, Wh]], 14);
  const uaG = limb([[-.03, .052, .056, 0, K.main], [.04, .054, .057, 0, K.main], [.13, .050, .052, 0, K.main], [.185, .048, .049, 0, K.main], [.187, .049, .050, 0, K.band], [.20, .048, .049, 0, K.band], [.202, .042, .043, 0, Sk], [.25, .039, .040, 0, Sk], [UA, .038, .039, 0, Sk]]), faG = limb([[-.01, .039, .040, 0, Sk], [.05, .041, .043, 0, Sk], [.13, .036, .037, 0, Sk], [.21, .028, .030, 0, Sk], [FA, .026, .030, 0, Sk]]);
  const shG = keep(join([loft([[-.085, .030, .034, .010, Wh], [-.04, .036, .040, .012, Wh], [.03, .037, .034, .002, Wh], [.10, .045, .027, -.008, Wh], [.15, .042, .022, -.012, Wh], [.178, .026, .016, -.014, Wh]], 12, 2.4).rotateX(Math.PI / 2).translate(0, .045, 0), box(0, .008, .055, .062, .014, .225, K.dark), box(0, -.012, .105, .085, .02, .06, K.dark), box(.0, .078, .03, .078, .008, .02, K.main)].map(flat)));
  const haG = keep(join([ball(0, 0, 0, .04, ghost ? K.dark : '#22343c', [.85, .7, 1.25], 10), ...[0, 1, 2, 3].map(i => bar([-.018 + i * .0, -.008, .036 - i * .019], [.014, -.034, .040 - i * .019], .0095, i % 2 ? Sk : Sk, .008, 6))].map(flat)));
  const mk = (g, m = M.cloth) => { const q = new Mesh(g, m); q.matrixAutoUpdate = false; man.add(q); return q; }, legs = [1, -1].map(x => ({ x, a: mk(thG), b: mk(caG), f: mk(shG, M.gloss) })), arms = [1, -1].map(x => ({ x, a: mk(uaG), b: mk(faG), h: mk(haG) }));
  // Glied zwischen zwei Punkten, mit Ausrichtung quer
  const X = V(), Y = V(), Z = V(), A = V(), B = V(), C = V(), D = V(), E = V(), mm = new Matrix4(), q0 = { s: 0, t: 0, lean: 0, w: 0, coast: 0, k: 0, stop: 0, head: 0 };
  const between = (m, a, b, len, side) => { Y.copy(b).sub(a); const l = Y.length() || 1; Y.divideScalar(l); X.copy(side).addScaledVector(Y, -side.dot(Y)).normalize(); Z.copy(X).cross(Y); m.matrix.makeBasis(X, Y.multiplyScalar(l / len), Z).setPosition(a); };
  const bend = (a, b, l1, l2, pole, out) => { D.copy(b).sub(a); let d = D.length(); const mx = (l1 + l2) * .9985; if (d > mx) { D.multiplyScalar(mx / d); d = mx; b.copy(a).add(D); } D.divideScalar(d); const c = (l1 * l1 + d * d - l2 * l2) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - c * c)); E.copy(pole).addScaledVector(D, -pole.dot(D)).normalize(); return out.copy(a).addScaledVector(D, c).addScaledVector(E, h); };
  const roll = (p, a) => { const c = Math.cos(a), e = Math.sin(a), x = p.x * c - p.y * e; p.y = p.x * e + p.y * c; p.x = x; return p; };
  /* st: {ph Kurbelwinkel, way Meter, v Tempo m/s, cad U/min, p Anteil der FTP, g Steigung, turn Krümmung 1/m, dt, t Zeit} */
  const pose = st => {
    const dt = st.dt || 0, e = k => st.jump ? 1 : 1 - Math.exp(-dt * k), v = st.v || 0, go = (st.cad ?? 80) > 8, hard = clamp(st.p ?? .7, 0, 2), t = st.t || 0;
    const up = !st.calm && go && v > 1.2 && ((st.g > .085 && hard > .75) || hard > 1.45 || (st.g > .045 && hard > .7 && (t % 95) < 11)) ? 1 : 0; // Wiegetritt: sehr steil, sehr kräftig oder ab und zu am Berg
    q0.s += (up - q0.s) * e(1.6); q0.t += ((v > 11.5 && st.g < -.015 ? 1 : 0) - q0.t) * e(1.3); q0.coast += ((go ? 0 : 1) - q0.coast) * e(4); q0.k += (hard - q0.k) * e(2); q0.stop += ((v < .25 ? 1 : 0) - q0.stop) * e(3);
    const turn = st.turn || 0; q0.lean += (clamp(-Math.atan(v * v * turn / 9.81), -.42, .42) - q0.lean) * e(3.5); q0.head += (clamp(turn * 9, -.5, .5) - q0.head) * e(3); q0.w += (clamp(turn * (v < 4 ? 2.2 : 1.1), -.5, .5) - q0.w) * e(5);
    const S = q0.s * (1 - q0.coast), U = q0.t, ph = st.ph + q0.coast * (1 - q0.stop) * Math.asin(Math.cos(st.ph)) * Math.sign(Math.sin(st.ph) || 1), s1 = Math.sin(ph), sway = S * .115 * s1 + (1 - S) * .006 * s1 * (.4 + q0.k), rest = q0.stop;
    tilt.rotation.z = q0.lean + rest * .05; bike.rotation.z = sway; front.rotation.y = q0.w - S * .03 * s1; crank.rotation.x = ph;
    const spin = st.way / WR, fast = clamp((v - 3.5) / 4, 0, 1); for (const w of wh) { w.w.rotation.x = spin % 6.28318; w.s.visible = fast < .95; w.d.material.opacity = fast * (ghost ? .25 : .55); w.d.visible = fast > .02; }
    tail.visible = ghost || (t * 2.2) % 1 < .55;
    // Beim Rollen stehen die Kurbeln waagerecht. Becken und Rumpf
    const bob = S * .022 * Math.cos(2 * ph) + (1 - S) * .0035 * Math.cos(2 * ph) * q0.k, px = S * .035 * s1 + (1 - S) * .006 * s1, py = lerp(1.035, 1.125, S) + bob - U * .01, pz = lerp(-.175, .015, S) - U * .015, lean = lerp(lerp(1.0, .93, S), 1.27, U) + .012 * Math.sin(t * 1.9) + S * .02 * Math.cos(2 * ph);
    torso.position.set(px, py, pz); torso.rotation.set(lean, S * .05 * s1, (1 - S) * .022 * s1 * (.5 + q0.k) - S * .03 * s1, 'YXZ'); torso.updateMatrix(); const bs = 1 + .012 * Math.sin(t * 2.6) * (.5 + q0.k); torso.scale.set(1, 1, bs);
    A.set(0, .515, -.008).applyMatrix4(torso.matrix); neck.position.copy(A); neck.rotation.set(lean * .55 - .05, 0, 0); head.position.copy(A).add(B.set(0, lerp(.118, .10, U), lerp(.088, .11, U))); head.rotation.set(lerp(.10, .02, U) - S * .04 + .01 * Math.sin(t * .7) + .012 * q0.k * Math.cos(2 * ph), q0.head + .05 * Math.sin(t * .23) * Math.sin(t * .11), -q0.lean * .55, 'YXZ');
    // Arme: an den Griffen, in der Abfahrt unten am Lenker
    for (const a of arms) {
      A.set(a.x * .168, .452, -.02).applyMatrix4(torso.matrix); B.set(a.x * .214, lerp(H + .032, .745, U), lerp(.612, .575, U)); B.x -= STEER[0]; B.z -= STEER[2]; { const c = Math.cos(front.rotation.y), q = Math.sin(front.rotation.y), x = B.x * c + B.z * q; B.z = B.z * c - B.x * q; B.x = x; } B.z += STEER[2]; roll(B, sway); D.set(a.x * .72, -.62, -.28); const wri = E.clone().copy(B).add(V(0, .018, -.045)); const el = bend(A, wri, UA, FA, D.clone().normalize(), C).clone(); X.set(1, 0, 0); between(a.a, A, el, UA, V(1, 0, 0)); between(a.b, el, wri, FA, V(1, 0, 0));
      a.h.matrix.makeRotationX(lerp(-.28, .25, U)).setPosition(B.x, B.y + .008, B.z - .004); if (a.x > 0) a.h.matrix.multiply(mm.makeScale(-1, 1, 1));
    }
    // Beine
    for (const l of legs) {
      const a = ph + (l.x > 0 ? 0 : Math.PI), zP = Math.sin(a) * CRANK, yP = BB + Math.cos(a) * CRANK; B.set(l.x * .108, yP, zP); roll(B, sway);
      const fl = .16 - .20 * Math.sin(a - .4) + S * .12 - q0.coast * .1, cf = Math.cos(fl), sf = Math.sin(fl); // Ferse: vorn tief, hinten hoch
      // Ballen auf dem Pedal, Knöchel .105 dahinter und .085 darüber
      const foot = V(B.x, B.y + .020 * cf + .105 * sf, B.z - .105 * cf + .020 * sf), ank = V(B.x, foot.y + .075 * cf, foot.z + .075 * sf);
      if (rest > .02 && l.x < 0) { foot.lerp(V(-.27, .012, .06), rest); ank.lerp(V(-.27, .09, .055), rest); } // im Stand ein Fuß am Boden
      A.set(l.x * .088 + px, py - .01 - (1 - S) * l.x * .004 * s1, pz + .012); const knee = bend(A, ank, TH, CA, D.set(l.x * .06 + (rest > .02 && l.x < 0 ? -.5 * rest : 0), .25, 1).normalize(), C).clone(); between(l.a, A, knee, TH, V(1, 0, 0)); between(l.b, knee, ank, CA, V(1, 0, 0));
      const ff = rest > .02 && l.x < 0 ? lerp(fl, 0, rest) : fl; l.f.matrix.makeRotationX(ff).setPosition(foot);
    }
  };
  root.userData = { pose, own, lean: () => q0.lean, stand: () => q0.s }; if (!ghost) root.traverse(q => { q.receiveShadow = true; }); pose({ ph: 0, way: 0, v: 8, cad: 85, p: .7, g: 0, turn: 0, dt: 0, t: 1, jump: 1 }); return root;
}
