/* Feinheiten der 3D-Landschaft: Fassaden, Dächer, Straßenbelag und Baumformen. Alles wird beim Start selbst gezeichnet, es gibt keine Bilddateien. */
import {
  BufferAttribute, BufferGeometry, CanvasTexture, Color, ConeGeometry, CylinderGeometry, DataArrayTexture, DoubleSide, IcosahedronGeometry, LinearFilter,
  LinearMipmapLinearFilter, Matrix4, MeshLambertMaterial, RepeatWrapping, SRGBColorSpace, Vector3
} from 'three';

/* ---------- Fassaden: ein Stapel gleich großer Bilder, jedes 4 Fensterachsen (12,8 m) breit und 2 Stockwerke hoch ---------- */
export const F = { land: 0, landB: 1, landE: 2, stadt: 3, stadtE: 4, neu: 5, neuE: 6, halle: 7, tor: 8, holz: 9, ziegel: 10, flach: 11, giebel: 12, stein: 13, putz: 14 };
const W = 512, H = 256, LAYERS = 15;
export function facades(rng) {
  const all = new Uint8Array(W * H * 4 * LAYERS), mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c.getContext('2d', { willReadFrequently: true }); }, a = mk(), b = mk(), r = rng(11);
  // Kennung in der zweiten Fläche: 255 = nimmt die Hausfarbe an, 128 = eigene Farbe, 0 = leuchtet abends
  const box = (c, x, y, w, h, k = 128) => { a.fillStyle = c; a.fillRect(x, y, w, h); b.fillStyle = `rgb(${k},${k},${k})`; b.fillRect(x, y, w, h); };
  const plaster = (v = 6) => { box('#fff', 0, 0, W, H, 255); for (let i = 0; i < 2600; i++) { const q = 255 - r() * v * 3 | 0; box(`rgb(${q},${q},${q})`, r() * W, r() * H, 1 + r() * 3, 1 + r() * 2, 255); } for (let i = 0; i < 14; i++) box('rgb(120 110 90/.05)', r() * W, 0, 6 + r() * 30, H, 255); };
  const glass = (x, y, w, h, o = {}) => { // Scheibe mit Himmelsspiegelung, Vorhang oder Rollladen
    const lit = r() < .34, g = a.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, lit ? '#4c5a62' : '#6f8b9c'); g.addColorStop(.55, '#38474f'); g.addColorStop(1, '#2a363c'); box(g, x, y, w, h, lit ? 0 : 128);
    if (!o.bare) { const t = r(); if (t < .4) { box('rgb(236 232 220/.75)', x, y, w * .2, h, lit ? 0 : 128); box('rgb(236 232 220/.75)', x + w * .8, y, w * .2, h, lit ? 0 : 128); } else if (t < .62) { const d = h * (.2 + r() * .45); box('#cfccc2', x, y, w, d); for (let i = 3; i < d; i += 4) box('#b3b0a6', x, y + i, w, 1); } }
    a.fillStyle = 'rgb(255 255 255/.13)'; a.beginPath(); a.moveTo(x + w * .15, y + h); a.lineTo(x + w * .55, y); a.lineTo(x + w * .8, y); a.lineTo(x + w * .4, y + h); a.fill(); box('rgb(0 0 0/.35)', x, y, w, 3);
  };
  const win = (x, y, w, h, o = {}) => { const f = o.f || 5; if (o.sur) box(o.sur, x - 7, y - 8, w + 14, h + 14); box(o.frame || '#f6f5f0', x - 1, y - 1, w + 2, h + 2); glass(x + f, y + f, w - 2 * f, h - 2 * f, o); if (o.cross !== 0) box(o.frame || '#f6f5f0', x + w / 2 - 1.5, y, 3, h); if (o.bar) box(o.frame || '#f6f5f0', x, y + h * .36, w, 2.5); box(o.sill || '#d6d2c6', x - 5, y + h, w + 10, 5); box('rgb(0 0 0/.22)', x - 4, y + h + 5, w + 8, 3); };
  const shut = (x, y, w, h, c) => { box(c, x, y, w, h); for (let i = 5; i < h - 4; i += 5) box('rgb(0 0 0/.2)', x + 3, y + i, w - 6, 2); box('rgb(0 0 0/.25)', x + w, y + 3, 2, h); };
  const flowers = (x, y, w) => { box('#6b4a32', x, y, w, 7); for (let i = 0; i < w * .9; i++) box(['#c8353d', '#e06a78', '#4d7a3a', '#5e8e44', '#f0c6cf'][r() * 5 | 0], x + r() * (w - 4), y - 7 + r() * 9, 4, 4); };
  const door = (x, y, w, h, c, k) => { box('#d9d4c8', x - 6, y - 6, w + 12, h + 6); box(c, x, y, w, h); if (k) glass(x + w * .22, y + 8, w * .56, h * .42, { bare: 1 }); else for (const q of [.12, .56]) { box('rgb(0 0 0/.18)', x + w * .16, y + h * q, w * .68, h * .32); } box('#c9b26a', x + w - 8, y + h * .52, 4, 5); box('#a8a49a', x - 9, y + h, w + 18, 5); };
  const paint = {
    [F.land]: () => { plaster(); for (const y of [0, 128]) for (let i = 0; i < 4; i++) { const x = i * 128 + 40; win(x, y + 30, 48, 66, { bar: 1 }); shut(x - 24, y + 28, 21, 70, '#4b6b55'); shut(x + 51, y + 28, 21, 70, '#4b6b55'); if (r() < .4) flowers(x - 2, y + 92, 52); } },
    [F.landB]: () => { plaster(); for (const y of [0, 128]) for (let i = 0; i < 4; i++) { const x = i * 128 + 36; win(x, y + 32, 56, 62, { frame: i % 2 ? '#7a5a40' : '#f6f5f0' }); if (r() < .3) flowers(x, y + 90, 56); } },
    [F.landE]: () => { plaster(); for (const y of [0, 128]) { for (let i = 0; i < 4; i++) { const x = i * 128 + 36; if (i === 1) door(x + 4, y + 26, 48, 80, '#6b4630', 1); else win(x, y + 24, 56, 60, { bar: i === 2 }); } box('rgb(110 104 92/.75)', 0, y + 106, 36 + 128 - 6, 22); box('rgb(110 104 92/.75)', 226, y + 106, W - 226, 22); box('rgb(0 0 0/.15)', 0, y + 105, W, 2); } },
    [F.stadt]: () => { plaster(4); for (const y of [0, 128]) { for (let i = 0; i < 4; i++) { const x = i * 128 + 38; win(x, y + 24, 52, 80, { bar: 1, sur: '#e4ddcd' }); box('#d2cab8', x - 11, y + 10, 74, 7); if (i === 2) { box('rgb(40 44 46/.85)', x - 14, y + 74, 80, 3); for (let k = 0; k < 80; k += 6) box('rgb(40 44 46/.8)', x - 14 + k, y + 76, 1.6, 30); box('#bdb8ab', x - 16, y + 106, 84, 6); } } box('#d9d2c2', 0, y + 119, W, 6); box('rgb(0 0 0/.18)', 0, y + 125, W, 3); } },
    [F.stadtE]: () => { plaster(4); for (const y of [0, 128]) { for (let i = 0; i < 12; i++) box('rgb(0 0 0/.09)', 0, y + 14 + i * 10, W, 1.5, 255); for (let i = 0; i < 4; i++) { const x = i * 128 + 16; if (i === 2) { door(x + 22, y + 22, 52, 92, '#3f5148', 1); } else { box('#33393b', x - 4, y + 22, 104, 92); glass(x, y + 38, 96, 72, { bare: 1 }); box(['#7b3f36', '#2f5a52', '#fff', '#8a6a35'][i], x - 6, y + 20, 108, 15); box('rgb(0 0 0/.25)', x - 4, y + 35, 104, 5); box('#33393b', x + 47, y + 38, 3, 72); } } box('#8f8b80', 0, y + 114, W, 14); box('#d9d2c2', 0, y, W, 7); } },
    [F.neu]: () => { plaster(3); for (const y of [0, 128]) { for (let i = 0; i < 4; i++) { const x = i * 128; if (i % 2) { box('#c9ccca', x + 6, y + 14, 116, 106); glass(x + 14, y + 20, 48, 92); glass(x + 66, y + 20, 48, 92); box('rgb(0 0 0/.3)', x + 6, y + 14, 116, 10); box('rgb(198 212 216/.82)', x + 2, y + 70, 124, 46); box('#8d9598', x + 2, y + 67, 124, 4); for (let k = 2; k < 124; k += 30) box('#8d9598', x + k, y + 68, 2.5, 50); box('#d8d9d5', x, y + 116, 128, 8); } else { win(x + 28, y + 30, 72, 60, { frame: '#5a6266', f: 4 }); } } box('rgb(0 0 0/.07)', 0, y + 125, W, 3, 255); } },
    [F.neuE]: () => { plaster(3); for (const y of [0, 128]) { for (let i = 0; i < 4; i++) { const x = i * 128; if (i === 0) { box('#53595c', x + 20, y + 16, 88, 98); glass(x + 26, y + 22, 36, 90, { bare: 1 }); glass(x + 66, y + 22, 36, 90, { bare: 1 }); box('#e3e4e0', x + 8, y + 10, 112, 7); } else if (i === 2) { box('#b8bcbb', x + 10, y + 26, 108, 88); for (let k = 0; k < 88; k += 11) box('rgb(0 0 0/.14)', x + 10, y + 26 + k, 108, 2); } else win(x + 28, y + 30, 72, 56, { frame: '#5a6266', f: 4 }); } box('rgb(90 92 90/.7)', 0, y + 114, W, 14); } },
    [F.halle]: () => { box('#fff', 0, 0, W, H, 255); for (let x = 0; x < W; x += 8) { box('rgb(0 0 0/.12)', x, 0, 2, H, 255); box('rgb(255 255 255/.5)', x + 4, 0, 2, H, 255); } for (const y of [0, 128]) for (let i = 0; i < 4; i++) { glass(i * 128 + 4, y + 26, 58, 30, { bare: 1 }); glass(i * 128 + 66, y + 26, 58, 30, { bare: 1 }); box('#dfe3e3', i * 128 + 62, y + 24, 4, 34); } },
    [F.tor]: () => { paint[F.halle](); for (const y of [0, 128]) { box('#fff', 0, y + 20, W, 42, 255); for (let x = 0; x < W; x += 8) box('rgb(0 0 0/.12)', x, y + 20, 2, 42, 255); for (const i of [0, 2]) { const x = i * 128 + 12; box('#4c5559', x - 5, y + 18, 114, 110); box('#cdd2d2', x, y + 23, 104, 105); for (let k = 0; k < 105; k += 13) box('rgb(0 0 0/.16)', x, y + 23 + k, 104, 2); } door(3 * 128 + 40, y + 48, 40, 76, '#5d6b70'); } },
    [F.holz]: () => { box('#8a6a49', 0, 0, W, H, 255); for (let x = 0; x < W; x += 11) { const q = 190 + r() * 60 | 0; box(`rgb(${q},${q * .8 | 0},${q * .62 | 0})`, x, 0, 10, H, 255); box('rgb(40 25 12/.6)', x + 10, 0, 1.4, H, 255); for (let k = 0; k < 5; k++) box('rgb(60 38 20/.18)', x + r() * 9, r() * H, 1.3, 20 + r() * 60, 255); } },
    [F.ziegel]: () => { box('#fff', 0, 0, W, H, 255); for (let j = 0; j < 8; j++) for (let i = 0; i < 20; i++) { const x = i * W / 20, y = j * 32, q = 205 + r() * 50 | 0, w = W / 20; const g = a.createLinearGradient(x, 0, x + w, 0); g.addColorStop(0, `rgb(${q * .62 | 0},${q * .62 | 0},${q * .62 | 0})`); g.addColorStop(.35, `rgb(${q},${q},${q})`); g.addColorStop(1, `rgb(${q * .72 | 0},${q * .72 | 0},${q * .72 | 0})`); box(g, x, y, w, 32, 255); box('rgb(0 0 0/.42)', x, y + 28, w, 4, 255); box('rgb(255 255 255/.14)', x, y, w, 2, 255); if (r() < .05) box('rgb(70 90 40/.3)', x, y + 12, w, 16, 255); } },
    [F.flach]: () => { box('#fff', 0, 0, W, H, 255); for (let i = 0; i < 5200; i++) { const q = 170 + r() * 85 | 0; box(`rgb(${q},${q},${q})`, r() * W, r() * H, 2, 2, 255); } for (let i = 0; i < 8; i++) box('rgb(60 60 50/.1)', r() * W, r() * H, 40 + r() * 80, 20 + r() * 50, 255); },
    [F.giebel]: () => { plaster(); win(38, 150, 52, 62, { bar: 1 }); shut(16, 148, 19, 66, '#4b6b55'); shut(93, 148, 19, 66, '#4b6b55'); },
    [F.stein]: () => { box('#cfc6bb', 0, 0, W, H, 255); for (let j = 0; j < 16; j++) for (let i = -1; i < 16; i++) { const q = 200 + r() * 55 | 0; box(`rgb(${q},${q * .93 | 0},${q * .88 | 0})`, i * 32 + (j % 2) * 16 + 1, j * 16 + 1, 30, 14, 255); } },
    [F.putz]: () => plaster()
  };
  for (let l = 0; l < LAYERS; l++) { a.clearRect(0, 0, W, H); paint[l](); const c = a.getImageData(0, 0, W, H).data, m = b.getImageData(0, 0, W, H).data; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const s = (y * W + x) * 4, d = (l * H + (H - 1 - y)) * W * 4 + x * 4; all[d] = c[s]; all[d + 1] = c[s + 1]; all[d + 2] = c[s + 2]; all[d + 3] = m[s]; } }
  const t = new DataArrayTexture(all, W, H, LAYERS); t.colorSpace = SRGBColorSpace; t.wrapS = t.wrapT = RepeatWrapping; t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}
export function houseMat(tex, dusk) {
  const m = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
  m.onBeforeCompile = S => {
    S.uniforms.fac = { value: tex }; S.uniforms.glow = { value: dusk ? .95 : 0 };
    S.vertexShader = S.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 fuv;varying vec3 vF;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvF=fuv;');
    S.fragmentShader = S.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vF;uniform highp sampler2DArray fac;uniform float glow;')
      .replace('#include <map_fragment>', 'vec4 fx=texture(fac,vec3(vF.xy,floor(vF.z+.5)));diffuseColor.rgb*=fx.rgb;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb*=mix(vec3(1.),vColor.rgb,clamp(fx.a*2.-1.,0.,1.));')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=vec3(1.,.72,.36)*glow*clamp(1.-fx.a*2.,0.,1.);');
  }; return m;
}

/* ---------- Rauschen, gemeinsam für Boden und Straße ---------- */
export const NOISE = `float hh(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x*37.);}
  float nn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hh(i),hh(i+vec2(1,0)),f.x),mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x),f.y);}`;

/* ---------- Straße. Je Ecke: rd = (Abstand zur Mitte, halbe Breite, Art, Zusatz), sm = Meter entlang der Straße ----------
   Art 0 Asphalt (Zusatz 0 Mittel- und Randstreifen, 1 nur Mittelstreifen, 2 ohne), 1 Bankett (Zusatz = Abstand zum Rand), 2 Gehweg, 3 Bordstein, 4 Fußweg, 5 unbefestigt */
export function roadMat() {
  const m = new MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  m.onBeforeCompile = S => {
    S.vertexShader = S.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 rd;attribute float sm;varying vec4 vR;varying float vS;varying vec3 wP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvR=rd;vS=sm;wP=(modelMatrix*vec4(position,1.)).xyz;');
    S.fragmentShader = S.fragmentShader.replace('#include <common>', `#include <common>
      varying vec4 vR;varying float vS;varying vec3 wP;${NOISE}
      float ln(float d,float h){float f=fwidth(d);return(1.-smoothstep(h,h+f,abs(d)))*min(1.,h*2./max(f,1e-4)+.25);}
      vec3 grass(vec2 q,float D){float k=nn(q*.33)*.5+nn(q*1.7)*.3+nn(q*7.)*.35*(1.-smoothstep(12.,50.,D))+.175*smoothstep(12.,50.,D);return vec3(.212,.323,.072)*(1.+(k-.575)*.8);}`)
      .replace('#include <map_fragment>', `
      {float D=distance(wP,cameraPosition),e=vR.x,w=vR.y,ae=abs(e),near=1.-smoothstep(10.,38.,D),mid=1.-smoothstep(40.,130.,D);int art=int(vR.z+.5);vec2 q=mod(wP.xz,512.);vec3 c;
       float big=nn(q*.21),grit=(nn(q*23.)-.5)*near,med=(nn(q*3.1)-.5)*mid;
       if(art==0){
         c=vec3(.158,.166,.172)*(.86+.28*big)*(1.+grit*.55+med*.14);
         float lane=(abs(ae-w*.5)-.72)/.3;c*=1.-.13*exp(-lane*lane)*step(2.2,w);
         float cr=abs(nn(q*.42+7.)-.5)+abs(nn(q*2.6)-.5)*.05;c*=1.-.5*mid*(1.-smoothstep(.004,.013,cr))*smoothstep(.5,.62,nn(q*.06+3.));
         float z=floor(vS/23.),r1=hh(vec2(z,3.)),r2=hh(vec2(z,9.));if(r1>.72&&w>2.){vec2 b=vec2(e-(r2-.5)*w*1.1,mod(vS,23.)-6.-r2*8.),a=abs(b)-vec2(.55+r2*.6,1.2+r1*2.);float o=max(a.x,a.y);c=mix(c,c*.82,1.-smoothstep(0.,.02+fwidth(o),o));c*=1.-.22*near*ln(o,.025);}
         c=mix(c,vec3(.19,.17,.12),smoothstep(w-.55,w,ae+nn(q*1.9)*.25)*(vR.w<.5?.45:.12));
         float wear=.62+.38*smoothstep(.25,.6,nn(q*2.3)*.6+nn(q*11.)*.4),l=0.;
         if(vR.w<1.5&&w>=2.7)l=ln(e,.06)*step(mod(vS,10.),4.);if(vR.w<.5&&w>=3.2)l=max(l,ln(ae-w+.24,.06));c=mix(c,vec3(.78,.79,.76),l*wear);
       }else if(art==1){
         float t=vR.w,g=smoothstep(.12,.5,t+(nn(q*3.7)-.5)*.5);if(t>1.3&&nn(q*2.7)*.75+nn(q*9.)*.25<(t-1.3)/1.1)discard;
         c=mix(vec3(.27,.25,.2)*(1.+grit*1.1+med*.3),grass(q,D),g);
       }else if(art==2){
         vec2 b=vec2(ae-w,vS)*2.,i=floor(b),f=abs(fract(b)-.5);float v=hh(i);c=vec3(.4,.39,.37)*(.86+.2*v+.12*(big-.5))*(1.+grit*.2);float j=max(f.x,f.y);c*=1.-.42*mid*smoothstep(.47-fwidth(b.y),.49,j);
       }else if(art==3){float f=abs(fract(vS)-.5);c=vec3(.5,.49,.46)*(.9+.2*hh(vec2(floor(vS),1.)));c*=1.-.4*mid*smoothstep(.47,.49,f);}
       else if(art==4){if(ae>w-.3&&nn(q*3.3)<(ae-w+.3)/.3)discard;c=vec3(.36,.33,.27)*(.85+.3*big)*(1.+grit*.6+med*.25);}
       else{if(ae>w-.35&&nn(q*3.3)<(ae-w+.35)/.35)discard;
         c=vec3(.4,.31,.18)*(.8+.35*big)*(1.+grit*.9+med*.4);float rut=(abs(ae-.72))/.26;c*=1.-.16*exp(-rut*rut);c=mix(c,grass(q,D),(1.-smoothstep(.12,.42,ae+(nn(q*2.9)-.5)*.35))*.85);}
       diffuseColor.rgb*=c;}`);
  }; return m;
}

/* ---------- Bäume ---------- */
export const col = (g, f) => { const p = g.attributes.position, c = new Float32Array(p.count * 3), k = new Color(); for (let i = 0; i < p.count; i++) { k.set(f(p.getY(i), p.getX(i), p.getZ(i))); c.set([k.r, k.g, k.b], i * 3); } g.setAttribute('color', new BufferAttribute(c, 3)); return g; };
export const join = l => {
  const names = ['position', 'normal', 'color', 'uv'], o = new BufferGeometry(); l = l.map(g => g.index ? g.toNonIndexed() : g);
  for (const n of names) { if (l.some(g => !g.attributes[n])) continue; const k = l[0].attributes[n].itemSize, a = new Float32Array(l.reduce((s, g) => s + g.attributes[n].array.length, 0)); let p = 0; for (const g of l) { a.set(g.attributes[n].array, p); p += g.attributes[n].array.length; } o.setAttribute(n, new BufferAttribute(a, k)); } return o;
};
export function leafTex(rng) { // links Blattwerk mit durchsichtigen Lücken, rechts Rinde
  const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d'), r = rng(5);
  for (let i = 0; i < 330; i++) { const a = r() * 6.283, d = Math.pow(r(), .62) * 54, x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d, v = 140 + r() * 115 | 0; g.save(); g.translate(x, y); g.rotate(r() * 6.283); g.fillStyle = `rgb(${v},${v},${v * .86 | 0})`; g.beginPath(); g.ellipse(0, 0, 6 + r() * 2.5, 3 + r() * 1.2, 0, 0, 6.283); g.fill(); g.fillStyle = 'rgb(0 0 0/.16)'; g.fillRect(-7, -.5, 14, 1); g.restore(); }
  g.fillStyle = '#e6e6e6'; g.fillRect(136, 0, 120, 128); for (let i = 0; i < 260; i++) { const v = 130 + r() * 120 | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(136 + r() * 120, r() * 128, 2 + r() * 2, 8 + r() * 26); }
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 2; return t;
}
export function leafMat(tex, clock) {
  const m = new MeshLambertMaterial({ map: tex, vertexColors: true, alphaTest: .42, side: DoubleSide });
  m.onBeforeCompile = S => { // Blätter von beiden Seiten gleich hell, leichtes Wiegen im Wind
    S.uniforms.clock = clock; S.vertexShader = S.vertexShader.replace('#include <common>', '#include <common>\nuniform float clock;').replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
      transformed.xz+=vec2(sin(clock*1.3+instanceMatrix[3].x*.2+position.y*4.),cos(clock*1.1+instanceMatrix[3].z*.2+position.x*5.))*.011*position.y;
      #endif`);
    S.fragmentShader = S.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal=normalize(vNormal);vec3 nonPerturbedNormal=normal;');
  }; return m;
}
const bark = g => { const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setX(i, .58 + (u.getX(i) % 1) * .36); return g; };
const stem = (a, b, r0, r1, c, n = 6) => { const A = new Vector3(...a), B = new Vector3(...b), l = A.distanceTo(B), g = new CylinderGeometry(r1, r0, l, n, 1, true); const d = B.clone().sub(A).normalize(), up = new Vector3(0, 1, 0), ax = up.clone().cross(d), s = ax.length(); g.translate(0, l / 2, 0); if (s > 1e-4) { ax.divideScalar(s); const ang = Math.atan2(s, up.dot(d)); g.applyMatrix4(rot(ax, ang)); } g.translate(...a); const o = col(bark(g), () => c), q = o.attributes.color.array; for (let i = 0; i < q.length; i += 3) { q[i] *= 2.1; q[i + 1] *= 1.1; q[i + 2] *= 3.4; } return o; }; // Ausgleich: die Baumfarbe ist grün und färbt sonst auch die Rinde
const rot = (ax, ang) => new Matrix4().makeRotationAxis(ax, ang);
const core = (x, y, z, r, sy, tone) => { const g = new IcosahedronGeometry(r, 1); g.scale(1, sy, 1); g.translate(x, y, z); return col(bark(g), (h) => { const t = Math.max(0, Math.min(1, (h - y + r * sy) / (2 * r * sy))), v = Math.round(255 * (Math.min(1, tone * 1.35) * (.6 + .4 * t))); return `rgb(${v},${v},${v})`; }); };
const cards = (r, blobs, n, size) => { // Blattbüschel auf der Oberfläche mehrerer Ballen
  const P = [], N = [], C = [], U = [], c0 = new Vector3(), c = new Vector3(), n0 = new Vector3(), u = new Vector3(), v = new Vector3(), y0 = Math.min(...blobs.map(b => b[1] - b[3] * b[4])), y1 = Math.max(...blobs.map(b => b[1] + b[3] * b[4])), tot = blobs.reduce((s, b) => s + b[3] ** 2, 0); c0.set(0, (y0 + y1) / 2 - .06, 0);
  for (const [bx, by, bz, br, sy] of blobs) { const m = Math.max(3, Math.round(n * br * br / tot)); for (let i = 0; i < m; i++) { const y = 1 - 2 * (i + .5) / m, a = i * 2.39996 + r() * .5, q = Math.sqrt(1 - y * y); n0.set(Math.cos(a) * q, y, Math.sin(a) * q); c.set(bx + n0.x * br * .92, by + n0.y * br * sy * .92, bz + n0.z * br * .92);
    u.set(r() - .5, r() - .5, r() - .5).cross(n0).normalize(); v.copy(n0).cross(u).normalize(); u.addScaledVector(n0, (r() - .5) * .7); const s = size * (.8 + r() * .45), nn = c.clone().sub(c0).normalize().addScaledVector(n0, .6); nn.y += .35; nn.normalize(); const t = (c.y - y0) / (y1 - y0), k = .58 + .42 * t + (r() - .5) * .12;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) { P.push(c.x + (u.x * a + v.x * b) * s / 2, c.y + (u.y * a + v.y * b) * s / 2, c.z + (u.z * a + v.z * b) * s / 2); N.push(nn.x, nn.y, nn.z); C.push(k, k, k); U.push(.25 + a * .24, .5 + b * .49); } } }
  const g = new BufferGeometry(); for (const [n, a, k] of [['position', P, 3], ['normal', N, 3], ['color', C, 3], ['uv', U, 2]]) g.setAttribute(n, new BufferAttribute(new Float32Array(a), k)); return g;
};
export function trees(rng) { // alle Bäume 1 hoch, Stamm bei y=0
  const r = rng(23), brown = '#8d7558', oakB = [[0, .7, 0, .25, .95], [.17, .55, .06, .19, .85], [-.16, .58, .08, .18, .9], [.02, .56, -.18, .19, .85], [-.02, .5, .17, .16, .8]], tallB = [[0, .78, 0, .16, 1.25], [.07, .58, .05, .17, 1.05], [-.07, .52, -.05, .18, 1], [.02, .38, .06, .14, .9]], birB = [[0, .8, 0, .12, 1.4], [.08, .62, .04, .13, 1.2], [-.08, .56, .03, .13, 1.2], [.01, .47, -.09, .12, 1.1]];
  const tier = (y, R, h, k) => { const g = new ConeGeometry(R, h, 11, 1, true), p = g.attributes.position, n = g.attributes.normal; for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) { const j = i % 12 % 11, f = j % 2 ? 1.12 : .72; p.setX(i, p.getX(i) * f); p.setZ(i, p.getZ(i) * f); p.setY(i, p.getY(i) - (j % 2 ? h * .14 : -h * .06)); } g.rotateY(k * 1.3); g.translate((r() - .5) * .012, y, (r() - .5) * .012); for (let i = 0; i < n.count; i++) n.setY(i, n.getY(i) + .35); return col(bark(g), h2 => { const t = Math.max(0, Math.min(1, (h2 - (y - h / 2)) / h)), v = Math.round(255 * (1 - .52 * t) * (.72 + .28 * y)); return `rgb(${v},${v},${v})`; }); };
  const fir = [stem([0, 0, 0], [0, .3, 0], .02, .015, '#7a6249')]; [[.22, .215, .2], [.33, .195, .2], [.44, .17, .19], [.55, .145, .18], [.66, .118, .17], [.77, .09, .16], [.88, .06, .16], [.96, .03, .1]].forEach(([y, R, h], k) => fir.push(tier(y, R, h, k)));
  return {
    fir: join(fir),
    oak: join([stem([0, 0, 0], [0, .42, 0], .032, .02, brown), stem([0, .3, 0], [.14, .52, .05], .015, .008, brown, 4), stem([0, .28, 0], [-.13, .54, .06], .014, .008, brown, 4), stem([0, .34, 0], [.02, .52, -.15], .013, .007, brown, 4), core(0, .68, 0, .2, .95, .5), core(.13, .54, .04, .14, .85, .42), core(-.13, .56, .05, .14, .85, .42), core(.01, .54, -.13, .14, .85, .42), cards(r, oakB, 88, .23)]),
    tall: join([stem([0, 0, 0], [0, .4, 0], .024, .015, brown), stem([0, .26, 0], [.06, .5, .05], .01, .006, brown, 4), core(0, .74, 0, .12, 1.35, .5), core(.02, .52, 0, .14, 1.1, .42), cards(r, tallB, 64, .19)]),
    birch: join([stem([0, 0, 0], [.01, .55, 0], .016, .009, '#f4f1ea', 5), stem([0, .3, 0], [.07, .58, .03], .007, .004, '#cfcac0', 4), stem([0, .34, 0], [-.07, .56, .02], .007, .004, '#cfcac0', 4), core(0, .68, 0, .085, 1.7, .5), cards(r, birB, 52, .15)]),
    bush: join([core(0, .38, 0, .4, .85, .45), cards(r, [[0, .42, 0, .5, .8], [.3, .3, .1, .3, .8]], 22, .5)])
  };
}
export function tuft(rng, flower) { // Grasbüschel, 1 hoch
  const r = rng(flower ? 3 : 9), P = [], C = [], N = []; for (let i = 0; i < (flower ? 3 : 7); i++) { const a = r() * 6.283, l = .55 + r() * .45, bx = Math.cos(a) * .12, bz = Math.sin(a) * .12, tx = bx + Math.cos(a) * .32 * r(), tz = bz + Math.sin(a) * .32 * r(), w = .055, px = -Math.sin(a) * w, pz = Math.cos(a) * w; P.push(bx - px, 0, bz - pz, bx + px, 0, bz + pz, tx, l, tz); flower ? C.push(.05, .12, .03, .05, .12, .03, .08, .2, .04) : C.push(.5, .55, .4, .5, .55, .4, 1, 1, .8); for (let k = 0; k < 3; k++) N.push(0, 1, 0); if (flower) { const s = .09; P.push(tx - s, l, tz, tx + s, l, tz, tx, l + s, tz + s, tx - s, l, tz, tx, l + s, tz - s, tx + s, l, tz); for (let k = 0; k < 6; k++) { C.push(1, 1, 1); N.push(0, 1, 0); } } }
  const g = new BufferGeometry(); for (const [n, a] of [['position', P], ['normal', N], ['color', C]]) g.setAttribute(n, new BufferAttribute(new Float32Array(a), 3)); return g;
}
