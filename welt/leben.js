/* Leben in der Landschaft: Vögel, wenige Autos auf der Gegenfahrbahn oder beim Überholen, Kühe auf der Weide. */
import { BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, DynamicDrawUsage, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshPhongMaterial, PlaneGeometry, ShaderMaterial } from 'three';
import { join } from './detail.js';
import { ball, bar, box, loft, paint } from './rider.js';
const lerp = (a, b, t) => a + (b - a) * t, flat = g => g.index ? g.toNonIndexed() : g;
const CARS = ['#8f2f2b', '#e6e8e6', '#2f4f73', '#3b4043', '#b9bfc2', '#4f6b4a', '#c9a23c'];
export class Life {
  constructor(w) {
    this.w = w; this.own = []; this.cars = []; this.next = 12; const keep = x => { this.own.push(x); return x; }, rnd = this.rnd = Math.random;
    // Vögel: zwei Flügel, der Schlag steckt im Shader
    const P = [0, 0, .28, 0, 0, -.22, .46, .05, .02, .46, .05, .02, 0, 0, -.22, .95, 0, -.12, 0, 0, -.22, 0, 0, .28, -.46, .05, .02, 0, 0, -.22, -.46, .05, .02, -.95, 0, -.12, -.06, 0, .2, .06, 0, .2, 0, .02, -.4], g = keep(new BufferGeometry()); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(P.length).map((_, i) => i % 3 === 1 ? 1 : 0), 3));
    const m = keep(new MeshLambertMaterial({ color: w.dusk ? '#3a3a42' : '#3d4448', side: DoubleSide })); m.onBeforeCompile = S => { S.uniforms.clock = w.clock; S.vertexShader = S.vertexShader.replace('#include <common>', '#include <common>\nuniform float clock;').replace('#include <begin_vertex>', `#include <begin_vertex>
      float fl=clock*9.+float(gl_InstanceID)*2.3,gl=smoothstep(-.2,.5,sin(clock*.6+float(gl_InstanceID)*1.7));transformed.y+=abs(position.x)*(sin(fl-abs(position.x)*1.2)*.75*gl+.12);`); };
    this.birds = new InstancedMesh(g, m, 16); this.birds.instanceMatrix.setUsage(DynamicDrawUsage); this.birds.frustumCulled = false; w.sc.add(this.birds); this.own.push(this.birds); this.flock = [0, 1].map(i => ({ x: 0, y: 0, z: 0, r: 28 + i * 14, set: false })); this.mx = new Matrix4(); this.m2 = new Matrix4();
    // Auto: Körper aus Querschnitten entlang der Länge
    const B = '#ffffff', G = '#20282d', body = loft([[-2.08, .70, .22, .0, B], [-2.0, .80, .30, 0, B], [-1.5, .86, .36, .02, B], [-.6, .88, .36, .02, B], [.6, .88, .35, .01, B], [1.4, .86, .32, -.02, B], [1.95, .78, .25, -.05, B], [2.08, .66, .17, -.07, B]], 20, 4.5), cab = loft([[-1.72, .60, .10, .36, G], [-1.45, .68, .26, .44, G], [-.9, .70, .36, .47, G], [-.1, .70, .38, .47, G], [.45, .67, .28, .43, G], [1.02, .62, .06, .34, G]], 20, 3.6), roof = loft([[-1.35, .50, .03, .775, B], [-1.0, .545, .035, .825, B], [-.1, .545, .035, .842, B], [.22, .49, .025, .79, B]], 16, 3.6);
    const wheels = [[-.78, -1.28], [.78, -1.28], [-.78, 1.3], [.78, 1.3]].flatMap(([x, z]) => [paint(new CylinderGeometry(.32, .32, .2, 18).rotateZ(Math.PI / 2).translate(x, -.24, z), '#15181a'), paint(new CylinderGeometry(.19, .19, .212, 12).rotateZ(Math.PI / 2).translate(x, -.24, z), '#9aa3a7')]);
    this.carG = keep(join([...[body, cab, roof].map(q => this.turn(q)), ...wheels, box(0, -.1, 2.03, 1.2, .16, .1, '#1b2023'), box(0, -.08, -2.04, .5, .12, .06, '#e9e9e2')].map(flat))); this.lampF = keep(join([box(-.58, .08, 2.0, .3, .12, .12, '#ffffff'), box(.58, .08, 2.0, .3, .12, .12, '#ffffff')].map(flat))); this.lampR = keep(join([box(-.62, .14, -2.03, .24, .12, .08, '#ffffff'), box(.62, .14, -2.03, .24, .12, .08, '#ffffff')].map(flat)));
    this.white = keep(new MeshBasicMaterial({ color: w.dusk ? '#fff0cc' : '#f2f4f2' })); this.red = keep(new MeshBasicMaterial({ color: w.dusk ? '#ff3a28' : '#b3261c' })); this.blobG = keep(new PlaneGeometry(2.5, 5).rotateX(-Math.PI / 2)); this.blobM = keep(new ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, vertexShader: 'varying vec2 u;void main(){u=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 u;void main(){vec2 a=abs(u);float k=(1.-smoothstep(.62,1.,a.x))*(1.-smoothstep(.72,1.,a.y));gl_FragColor=vec4(0.,0.,0.,.5*k);}' }));
  }
  turn(g) { // Querschnitte liegen entlang y: nach vorn kippen, Versatz wird Höhe
    const p = g.attributes.position, n = g.attributes.normal; for (const a of [p, n]) for (let i = 0; i < a.count; i++) { const y = a.getY(i), z = a.getZ(i); a.setY(i, z); a.setZ(i, y); } const I = g.index; for (let i = 0; i < I.count; i += 3) { const a = I.getX(i); I.setX(i, I.getX(i + 1)); I.setX(i + 1, a); } return g;
  }
  car(color) {
    const g = new Group(), m = new MeshPhongMaterial({ vertexColors: true, color, shininess: 60, specular: '#4d565a' }), b = new Mesh(this.blobG, this.blobM); b.position.y = .05; const body = new Group(); body.position.y = .57; body.add(new Mesh(this.carG, m), new Mesh(this.lampF, this.white), new Mesh(this.lampR, this.red)); g.add(body, b); g.userData = { m, body }; this.w.sc.add(g); return g;
  }
  drop(c) { this.w.sc.remove(c.g); c.g.userData.m.dispose(); this.cars.splice(this.cars.indexOf(c), 1); }
  free(s0, s1) { // breit genug für Autos?
    const q = {}; for (let s = Math.min(s0, s1); s <= Math.max(s0, s1); s += 40) { if (s < 4 || s > this.w.len - 4) return false; this.w.at(s, q); if (!q.ok || q.un || q.w < 2.45) return false; } return true;
  }
  step(d, dt, here) {
    const w = this.w, T = w.clock.value, W = w.way(d);
    // Vögel kreisen seitlich vor dem Fahrer
    this.flock.forEach((f, i) => { if (!f.set || Math.hypot(f.x - here.x, f.z - here.z) > 420) { const a = i ? -1 : 1, e = 130 + i * 90; f.x = here.x + here.dx * e - here.dz * a * 70; f.z = here.z + here.dz * e + here.dx * a * 70; f.y = here.y + 26 + i * 16; f.set = true; } for (let k = 0; k < 8; k++) { const id = i * 8 + k, a = T * (.16 - i * .05) * (i ? -1 : 1) + k * .16 + Math.sin(T * .2 + k) * .1, R = f.r + k * 2.2 + Math.sin(k * 7) * 4; this.mx.makeRotationY(-a + (i ? Math.PI : 0)).setPosition(f.x + Math.cos(a) * R, f.y + Math.sin(T * .35 + k * 1.3) * 3 + k * .7, f.z + Math.sin(a) * R); this.m2.makeRotationZ(i ? -.3 : .3); this.birds.setMatrixAt(id, this.mx.multiply(this.m2)); } }); this.birds.instanceMatrix.needsUpdate = true; this.birds.visible = w.q < 3;
    // Autos
    if (!dt) return; this.next -= dt; if (this.next < 0 && this.cars.length < 3 && w.q < 3 && !here.turn && W.left > 700) { const over = this.rnd() < .35, s = W.s + W.dir * (over ? -90 : 620); this.next = 16 + this.rnd() * 34; if (this.free(W.s, s)) this.cars.push({ g: this.car(CARS[this.rnd() * CARS.length | 0]), s, dir: over ? W.dir : -W.dir, v: over ? 12.5 + this.rnd() * 2 : 11 + this.rnd() * 4, over, r: 0 }); else this.next = 6; }
    for (const c of [...this.cars]) {
      c.s += c.dir * c.v * dt; const q = w.at(c.s, {}), ahead = c.s + c.dir * 60; if (c.s < 3 || c.s > w.len - 3 || !q.ok || q.un || q.w < 2.2 || Math.abs(c.s - W.s) > (c.over ? 700 : 760) || (!c.over && (c.s - W.s) * W.dir < -60)) { this.drop(c); continue; }
      w.at(Math.max(0, Math.min(w.len, ahead)), this.t || (this.t = {})); if (!this.t.ok || this.t.un || this.t.w < 2.3) { c.v = Math.max(5, c.v - 3 * dt); } const k = q.w * .5 * (c.over ? -.25 : 1), hx = q.dx * c.dir, hz = q.dz * c.dir, near = c.over && Math.abs(c.s - W.s) < 45 ? 1 : 0; c.r += ((c.over ? near ? -.52 : .42 : .5) - c.r) * Math.min(1, dt * 1.3); const e = q.w * c.r;
      c.g.position.set(q.x - hz * e, q.y + .02, q.z + hx * e); c.g.rotation.set(-Math.atan(q.g * c.dir), Math.atan2(hx, hz), 0, 'YXZ');
    }
  }
}
export function cow() { // steht auf y = 0, Kopf nach +z
  const W = '#f1ede4', B = '#4a3326', g = loft([[-.95, .16, .20, .02, B], [-.85, .27, .33, .02, B], [-.5, .33, .38, 0, B], [-.15, .36, .40, -.02, W], [.2, .35, .39, -.02, W], [.45, .31, .38, .02, B], [.7, .22, .30, .06, B], [.85, .15, .2, .05, B]], 14, 2.4);
  const p = g.attributes.position, n = g.attributes.normal; for (const a of [p, n]) for (let i = 0; i < a.count; i++) { const y = a.getY(i), z = a.getZ(i); a.setY(i, z + (a === p ? 1.02 : 0)); a.setZ(i, y); } const I = g.index; for (let i = 0; i < I.count; i += 3) { const a = I.getX(i); I.setX(i, I.getX(i + 1)); I.setX(i + 1, a); }
  return join([g, ...[[-.2, -.72], [.2, -.72], [-.18, .55], [.18, .55]].flatMap(([x, z]) => [bar([x, .8, z], [x, .35, z + .02], .085, z < 0 ? B : W, .055, 7), bar([x, .38, z + .02], [x, 0, z], .05, W, .055, 6)]), bar([0, 1.12, .75], [0, .62, 1.28], .15, B, .11, 8), ball(0, .50, 1.38, .13, W, [.85, 1.5, .9], 9), ball(0, .36, 1.42, .085, '#d9a79a', [1, .8, .9], 8), bar([-.1, .62, 1.30], [-.26, .64, 1.25], .035, B, .02, 5), bar([.1, .62, 1.30], [.26, .64, 1.25], .035, B, .02, 5), bar([0, 1.25, -.95], [0, .55, -1.02], .018, B, .03, 5), ball(0, .62, -.45, .15, '#e0b3a6', [1, .7, 1], 8)].map(flat));
}
