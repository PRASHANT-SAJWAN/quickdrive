/* Gapline · js/world.js
   The three.js view: sky, road, rails, scenery, instanced traffic, your cockpit and the other players' ghost cars.
   It draws whatever race state it is given and owns no game rules. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { VEHICLES, PALETTE, SHOULDER, STEP, S_MIN, LANE_W } from './track.js';
import { mulberry32, hashStr } from './rng.js';
import { Cockpit } from './cockpit.js';

export const THEMES = {
  sunset: { skyTop: 0x2d1b5e, skyBot: 0xff9966, fog: 0xf0a07c, fogNear: 140, fogFar: 950, ground: 0xc8774f, verge: 0xd99560,
    road: '#3b3545', shoulder: '#463f50', line: '#f6efe2', center: '#ffcf5a', rail: 0xc9c3cf, sun: 0xffe2a8, sunI: 2.2,
    hemiSky: 0xffd3b5, hemiGnd: 0x6e3a4c, hemiI: 1.4, sunDisc: 0xfff0b8, sunSize: 140, scenery: 'palms', night: false, lamps: 0xffd08a },
  neon: { skyTop: 0x04020c, skyBot: 0x2b0f50, fog: 0x1c0c36, fogNear: 90, fogFar: 750, ground: 0x0b0718, verge: 0x150d2b,
    road: '#191528', shoulder: '#1f1a33', line: '#8ff7ff', center: '#ff4fd8', rail: 0x53e0ff, sun: 0x9a8cff, sunI: 0.7,
    hemiSky: 0x7a6cff, hemiGnd: 0x160627, hemiI: 1.1, sunDisc: 0xff4fd8, sunSize: 90, scenery: 'city', night: true, lamps: 0x8ff7ff },
  canyon: { skyTop: 0x3c95dc, skyBot: 0xd3ebf4, fog: 0xdbe5e6, fogNear: 160, fogFar: 1100, ground: 0xc4693a, verge: 0xb85d30,
    road: '#45454d', shoulder: '#55524f', line: '#ffffff', center: '#ffcc33', rail: 0xbfbfbf, sun: 0xfff3df, sunI: 2.6,
    hemiSky: 0xc4e6ff, hemiGnd: 0x8a4a2a, hemiI: 1.2, sunDisc: 0xfffbe8, sunSize: 60, scenery: 'rocks', night: false, lamps: 0 },
  underpass: { skyTop: 0x5b6f8a, skyBot: 0xc9d3dc, fog: 0xb9c3cc, fogNear: 120, fogFar: 800, ground: 0x6c7078, verge: 0x7d8189,
    road: '#3e4047', shoulder: '#4a4c53', line: '#ffffff', center: '#ffd23f', rail: 0x9da3ad, sun: 0xfff6e8, sunI: 1.6,
    hemiSky: 0xd5e2f0, hemiGnd: 0x5a5e66, hemiI: 1.4, sunDisc: 0xfffbe8, sunSize: 50, scenery: 'concrete', night: false, lamps: 0xfff0c8 },
  alpine: { skyTop: 0x6fa9de, skyBot: 0xedf5fa, fog: 0xe6eef3, fogNear: 110, fogFar: 800, ground: 0xf3f7fa, verge: 0xe3ebf0,
    road: '#4e5159', shoulder: '#626670', line: '#ffffff', center: '#ffd23f', rail: 0xa8adb5, sun: 0xffffff, sunI: 2.0,
    hemiSky: 0xdfefff, hemiGnd: 0x9aa7b5, hemiI: 1.5, sunDisc: 0xffffff, sunSize: 50, scenery: 'pines', night: false, lamps: 0 },
};

/* ---------- small geometry helpers ---------- */
function paint(g, hex) {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
function box(w, h, d, x, y, z, color) {
  const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z);
  return color === undefined ? g : paint(g, color);
}
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* Vehicle model parts (front faces -z): body (tinted per car), dark (glass, wheels, shadow), lights (glowing). */
function vehicleParts(type) {
  const { len: L, wid: W } = VEHICLES[type];
  const body = [], dark = [], lights = [];
  const wheel = (x, z, r = 0.31) => dark.push(box(0.3, r * 2, r * 2, x, r, z));
  dark.push(box(W * 1.08, 0.02, L * 1.04, 0, 0.03, 0));            // contact shadow
  const head = (y, z) => [-1, 1].forEach(sx => lights.push(box(0.36, 0.14, 0.06, sx * W * 0.32, y, z, 0xfff3c8)));
  const tail = (y, z) => [-1, 1].forEach(sx => lights.push(box(0.4, 0.15, 0.06, sx * W * 0.33, y, z, 0xff2438)));
  if (type === 0) {
    body.push(box(W, 0.6, L, 0, 0.6, 0));
    body.push(box(W * 0.8, 0.07, L * 0.38, 0, 1.44, 0.25));
    dark.push(box(W * 0.84, 0.52, L * 0.46, 0, 1.15, 0.22));
    for (const sx of [-1, 1]) { wheel(sx * W * 0.44, -L * 0.32); wheel(sx * W * 0.44, L * 0.32); }
    head(0.72, -L / 2 - 0.02); tail(0.76, L / 2 + 0.02);
  } else if (type === 1) {
    body.push(box(W, 1.8, L, 0, 1.15, 0.05));
    dark.push(box(W * 0.92, 0.6, 0.08, 0, 1.6, -L / 2 + 0.01));
    dark.push(box(W + 0.02, 0.45, L * 0.28, 0, 1.65, -L * 0.28));
    for (const sx of [-1, 1]) { wheel(sx * W * 0.44, -L * 0.33, 0.35); wheel(sx * W * 0.44, L * 0.33, 0.35); }
    head(0.7, -L / 2 - 0.02); tail(0.8, L / 2 + 0.03);
  } else {
    body.push(box(2.4, 2.6, 2.4, 0, 1.75, -L / 2 + 1.2));
    body.push(box(W, 3.0, L - 3.0, 0, 2.2, 1.5));
    dark.push(box(2.2, 0.9, 0.08, 0, 2.4, -L / 2 - 0.01));
    dark.push(box(1.4, 0.5, 0.6, 0, 0.75, -L / 2 + 2.9));
    for (const sx of [-1, 1]) for (const z of [-L / 2 + 1.3, L / 2 - 3.4, L / 2 - 2.2, L / 2 - 1.0]) wheel(sx * W * 0.42, z, 0.5);
    head(0.9, -L / 2 - 0.02); tail(0.9, L / 2 + 0.02);
  }
  return { body: mergeGeometries(body), dark: mergeGeometries(dark), lights: mergeGeometries(lights) };
}

const CAP = 160;
const tmp = {}, dummy = new THREE.Object3D(), sigM = new THREE.Matrix4();

export class World {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(75, 1, 0.05, 2400);
    this.baseFov = 75;
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
    this.sun = new THREE.DirectionalLight(0xffffff, 2);
    this.sun.position.set(-0.5, 0.6, -1).multiplyScalar(100);
    this.scene.add(this.hemi, this.sun);

    // Sky dome with a vertical gradient; follows the camera.
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: { top: { value: new THREE.Color() }, bot: { value: new THREE.Color() }, haze: { value: new THREE.Color() } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 bot; uniform vec3 haze; varying vec3 vP; void main(){ float h = clamp(vP.y*1.6,0.0,1.0); vec3 c = mix(bot, top, pow(h,0.7)); c = mix(haze, c, smoothstep(-0.02, 0.14, vP.y)); gl_FragColor = vec4(c,1.0);\n#include <colorspace_fragment>\n}',
      side: THREE.BackSide, depthWrite: false, fog: false,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(2000, 32, 16), this.skyMat);
    this.sky.renderOrder = -1;
    this.sunDisc = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false, depthWrite: false }));
    this.sunDisc.renderOrder = -0.5;
    this.sky.add(this.sunDisc);
    this.scene.add(this.sky);

    // Traffic: one instanced mesh per vehicle type and part (9 draw calls for all traffic).
    this.traffic = VEHICLES.map((_, ti) => {
      const p = vehicleParts(ti);
      const body = new THREE.InstancedMesh(p.body, new THREE.MeshLambertMaterial({ color: 0xffffff }), CAP);
      const dark = new THREE.InstancedMesh(p.dark, new THREE.MeshLambertMaterial({ color: 0x15171c }), CAP);
      const lights = new THREE.InstancedMesh(p.lights, new THREE.MeshBasicMaterial({ vertexColors: true }), CAP);
      for (const m of [body, dark, lights]) { m.frustumCulled = false; m.count = 0; this.scene.add(m); }
      body.setColorAt(0, new THREE.Color());
      return { body, dark, lights };
    });
    // Indicators and brake lights on traffic: small glowing blocks, one instance per lit lamp.
    this.signals = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 0.2, 0.12), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }), 240);
    this.signals.frustumCulled = false; this.signals.count = 0; this.signals.setColorAt(0, new THREE.Color());
    this.scene.add(this.signals);
    this.amber = new THREE.Color(0xffa418).multiplyScalar(1.6); this.brakeRed = new THREE.Color(0xff2020).multiplyScalar(1.8);
    this.palette = PALETTE.map(h => new THREE.Color(h));
    this.carParts = vehicleParts(0);
    this.ghostGeo = mergeGeometries([this.carParts.body, this.carParts.dark]);

    this.buildCockpit();
    this.ghosts = new Map();
    this.trackGroup = null;
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  /* Your car from the inside (js/cockpit.js). The camera sits in the driver's seat, or the passenger seat when riding along. */
  buildCockpit() {
    this.rig = new Cockpit(this.renderer, this.camera);
    this.cockpit = this.rig.group;
    this.headlight = this.rig.headlight;
    this.scene.add(this.cockpit);
    // Shared soft glow for other players' headlights and washer spray.
    this.glowTex = canvasTex(64, 64, (c, w, h) => {
      const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.3, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g; c.fillRect(0, 0, w, h);
    });
  }

  dispose(obj) {
    obj.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) for (const m of [].concat(o.material)) { if (m.map) m.map.dispose(); m.dispose(); }
    });
  }

  /* Build everything that belongs to one track. */
  load(trk) {
    if (this.trackGroup) { this.scene.remove(this.trackGroup); this.dispose(this.trackGroup); }
    this.arrowBoards = [];
    this.trk = trk;
    const th = this.theme = THEMES[trk.def.theme] || THEMES.sunset;
    const g = this.trackGroup = new THREE.Group();
    this.scene.add(g);
    this.scene.fog = new THREE.Fog(th.fog, th.fogNear, th.fogFar);
    this.skyMat.uniforms.top.value.set(th.skyTop); this.skyMat.uniforms.bot.value.set(th.skyBot); this.skyMat.uniforms.haze.value.set(th.fog);
    this.sunDisc.material.color.set(th.sunDisc);
    this.sunDisc.scale.setScalar(th.sunSize);
    this.sunDisc.position.set(-0.45, 0.1, -1).normalize().multiplyScalar(1900);
    this.sunDisc.lookAt(0, 0, 0);
    this.hemi.color.set(th.hemiSky); this.hemi.groundColor.set(th.hemiGnd); this.hemi.intensity = th.hemiI;
    this.sun.color.set(th.sun); this.sun.intensity = th.sunI;
    this.night = th.night;
    this.renderer.setClearColor(th.fog);

    const n = trk.n, Wt = trk.W + 2 * SHOULDER;
    const rng = mulberry32(hashStr(trk.def.seed + ':scenery'));
    let minY = Infinity;
    for (let i = 0; i < n; i++) minY = Math.min(minY, trk.py[i]);

    /* A ribbon along the road: offsets = [[lateral, height], ...] across the road, colors per column (or null). */
    const ribbon = (offsets, vRepeat, colors) => {
      const per = typeof offsets === 'function', cols = (per ? offsets(0) : offsets).length;
      const pos = new Float32Array(n * cols * 3), uv = new Float32Array(n * cols * 2);
      const col = colors ? new Float32Array(n * cols * 3) : null, idx = [];
      for (let i = 0; i < n; i++) {
        const h = trk.hd[i], rx = Math.cos(h), rz = Math.sin(h), s = S_MIN + i * STEP, offs = per ? offsets(i) : offsets;
        for (let c = 0; c < cols; c++) {
          const [lat, dy] = offs[c], k = i * cols + c;
          pos[k * 3] = trk.px[i] + rx * lat; pos[k * 3 + 1] = trk.py[i] + dy; pos[k * 3 + 2] = trk.pz[i] + rz * lat;
          uv[k * 2] = c / (cols - 1); uv[k * 2 + 1] = vRepeat ? s / vRepeat : 0;
          if (col) { const cc = colors[c]; col[k * 3] = cc.r; col[k * 3 + 1] = cc.g; col[k * 3 + 2] = cc.b; }
        }
        if (i < n - 1) for (let c = 0; c < cols - 1; c++) {
          const a = i * cols + c, b = a + 1, d = a + cols, e = d + 1;
          idx.push(a, b, d, b, e, d);   // counter-clockwise seen from above
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      if (col) geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.setIndex(idx); geo.computeVertexNormals();
      return geo;
    };

    // Road surface with painted lines.
    const tex = canvasTex(1024, 512, (c, w, h) => {
      c.fillStyle = th.road; c.fillRect(0, 0, w, h);
      const px = m => (m + Wt / 2) / Wt * w, lw = Math.max(3, 0.14 / Wt * w);
      c.fillStyle = th.shoulder; c.fillRect(0, 0, px(-trk.W / 2), h); c.fillRect(px(trk.W / 2), 0, w - px(trk.W / 2), h);
      for (let i = 0; i < 2600; i++) { c.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`; c.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
      c.fillStyle = th.line;
      c.fillRect(px(-trk.W / 2) - lw / 2, 0, lw, h); c.fillRect(px(trk.W / 2) - lw / 2, 0, lw, h);
      for (let i = 1; i < trk.nl; i++) {
        const xm = -trk.W / 2 + i * 3.6;
        if (i === trk.def.onc) { c.fillStyle = th.center; c.fillRect(px(xm) - lw * 1.7, 0, lw, h); c.fillRect(px(xm) + lw * 0.7, 0, lw, h); c.fillStyle = th.line; }
        else c.fillRect(px(xm) - lw / 2, 0, lw, h * 0.3);
      }
    });
    tex.wrapS = THREE.ClampToEdgeWrapping; tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const roadMat = th.night ? new THREE.MeshLambertMaterial({ map: tex, emissive: 0x2a2440, emissiveIntensity: 0.6 }) : new THREE.MeshLambertMaterial({ map: tex });
    g.add(new THREE.Mesh(ribbon([[-Wt / 2, 0], [Wt / 2, 0]], 12), roadMat));

    // Verge and embankments, then a ground plane underneath everything.
    const cv = new THREE.Color(th.verge), cg = new THREE.Color(th.ground);
    // The verge stops short of the inside of tight bends and of the other legs of a switchback.
    const vergeOffsets = i => {
      const l = Math.min(170, trk.clearL[i]), r = Math.min(170, trk.clearR[i]);
      return [[-l, -Math.min(8, l * 0.06)], [-Math.min(20, l * 0.5), -0.25], [-Wt / 2 - 0.1, -0.04], [Wt / 2 + 0.1, -0.04], [Math.min(20, r * 0.5), -0.25], [r, -Math.min(8, r * 0.06)]];
    };
    g.add(new THREE.Mesh(ribbon(vergeOffsets, 0,
      [cg, cv, cv, cv, cv, cg]), new THREE.MeshLambertMaterial({ vertexColors: true })));
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.MeshLambertMaterial({ color: th.ground }));
    this.ground.rotation.x = -Math.PI / 2; this.ground.position.y = minY - 9;
    g.add(this.ground);

    // Guard rails and posts.
    const railMat = th.night ? new THREE.MeshBasicMaterial({ color: th.rail, side: THREE.DoubleSide }) : new THREE.MeshLambertMaterial({ color: th.rail, side: THREE.DoubleSide });
    for (const sx of [-1, 1]) g.add(new THREE.Mesh(ribbon([[sx * (Wt / 2 + 0.25), 0.45], [sx * (Wt / 2 + 0.25), 0.8]], 0), railMat));
    const postCount = Math.floor(n * STEP / 6) * 2;
    const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.8, 0.12).translate(0, 0.4, 0), new THREE.MeshLambertMaterial({ color: 0x777b84 }), postCount);
    let pi = 0;
    for (let s = S_MIN; pi < postCount; s += 6) for (const sx of [-1, 1]) { this.place(dummy, s, sx * (Wt / 2 + 0.35), 0); posts.setMatrixAt(pi++, dummy.matrix); }
    g.add(posts);

    // Street lamps.
    if (th.lamps) {
      const lampSpace = th.night ? 40 : 60, count = Math.floor((n * STEP) / lampSpace) * 2;
      const poleGeo = mergeGeometries([box(0.2, 9, 0.2, 0, 4.5, 0), box(2.6, 0.15, 0.15, 1.2, 8.9, 0)]);
      const headGeo = box(0.9, 0.12, 0.35, 2.3, 8.8, 0);
      const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshLambertMaterial({ color: 0x3b3d45 }), count);
      const heads = new THREE.InstancedMesh(headGeo, new THREE.MeshBasicMaterial({ color: th.lamps }), count);
      let li = 0;
      for (let s = S_MIN + 20; li < count; s += lampSpace) for (const sx of [-1, 1]) {
        this.place(dummy, s, sx * (Wt / 2 + 1.1), sx > 0 ? Math.PI : 0);
        poles.setMatrixAt(li, dummy.matrix); heads.setMatrixAt(li, dummy.matrix); li++;
      }
      g.add(poles, heads);
    }

    this.tunnel = null;
    this.buildScenery(g, th, trk, Wt, rng);
    this.buildGantries(g, trk, Wt, th);
    this.buildSigns(g, trk, Wt);
    this.buildWorks(g, trk, Wt);
    this.buildChevrons(g, trk, Wt);
    this.clearGhosts();
  }

  /* Position an object at track point (s, lat) facing along the road (yaw radians added). */
  place(obj, s, lat, yaw = 0, pitchSign = 1) {
    this.trk.world(s, lat, tmp);
    obj.position.set(tmp.x, tmp.y, tmp.z);
    obj.rotation.set(Math.atan(tmp.slope) * pitchSign, -(tmp.h + yaw), 0, 'YXZ');
    obj.scale.set(1, 1, 1);
    obj.updateMatrix();
    return obj;
  }

  buildScenery(g, th, trk, Wt, rng) {
    const len = trk.n * STEP, side = () => (rng() < 0.5 ? -1 : 1);
    const scatter = (count, near, far, fn) => {
      for (let i = 0; i < count; i++) {
        let s, lat;
        for (let tries = 0; tries < 8; tries++) {    // not on another stretch of road (switchbacks bring legs close)
          s = S_MIN + rng() * len; lat = side() * (Wt / 2 + near + rng() * (far - near));
          trk.world(s, lat, tmp);
          if (!trk.nearRoad(tmp.x, tmp.z, near - 1)) break;
        }
        fn(i, s, lat);
      }
    };
    const inst = (geo, mat, count) => { const m = new THREE.InstancedMesh(geo, mat, count); g.add(m); return m; };
    const c = new THREE.Color();
    if (th.scenery === 'palms') {
      const count = Math.floor(len / 9);
      const trunk = inst(new THREE.CylinderGeometry(0.18, 0.3, 9, 6).translate(0, 4.5, 0), new THREE.MeshLambertMaterial({ color: 0x5a3b2e }), count);
      const leaves = inst(mergeGeometries([0, 1, 2, 3, 4].map(k => new THREE.ConeGeometry(0.6, 4.2, 4).rotateZ(Math.PI / 2.3).translate(2, 9, 0).rotateY(k * 1.256))), new THREE.MeshLambertMaterial({ color: 0x2f6b4f }), count);
      scatter(count, 4, 70, (i, s, lat) => {
        this.place(dummy, s, lat, rng() * 6); dummy.rotation.z = (rng() - 0.5) * 0.25; const k = 0.7 + rng() * 0.6; dummy.scale.set(k, k, k); dummy.updateMatrix();
        trunk.setMatrixAt(i, dummy.matrix); leaves.setMatrixAt(i, dummy.matrix);
      });
    } else if (th.scenery === 'city') {
      const count = Math.floor(len / 7);
      const win = canvasTex(64, 128, (x, w, h) => {
        x.fillStyle = '#ffffff'; x.fillRect(0, 0, w, h);
        for (let yy = 4; yy < h; yy += 10) for (let xx = 4; xx < w; xx += 10) { x.fillStyle = Math.random() < 0.35 ? '#ffffff' : '#262035'; x.fillRect(xx, yy, 6, 6); }
      });
      const b = inst(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ map: win }), count);
      const hues = [0x5b2dff, 0xff3fc1, 0x2fd9ff, 0x7a4dff, 0x3348ff];
      scatter(count, 16, 140, (i, s, lat) => {
        this.place(dummy, s, lat, 0); dummy.position.y -= 1; dummy.scale.set(8 + rng() * 22, 12 + rng() * rng() * 110, 8 + rng() * 22); dummy.updateMatrix();
        b.setMatrixAt(i, dummy.matrix); c.set(hues[Math.floor(rng() * hues.length)]).multiplyScalar(0.35 + rng() * 0.4); b.setColorAt(i, c);
      });
    } else if (th.scenery === 'rocks') {
      const count = Math.floor(len / 8);
      const r = inst(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), count);
      const mesas = inst(new THREE.CylinderGeometry(1, 1.15, 1, 7).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), Math.floor(len / 60));
      scatter(count, 5, 90, (i, s, lat) => {
        this.place(dummy, s, lat, rng() * 6); const k = 1 + rng() * rng() * 9; dummy.scale.set(k * (0.8 + rng()), k * (0.5 + rng() * 0.8), k); dummy.updateMatrix();
        r.setMatrixAt(i, dummy.matrix); c.setHSL(0.04 + rng() * 0.03, 0.55, 0.36 + rng() * 0.15); r.setColorAt(i, c);
      });
      scatter(mesas.count, 120, 420, (i, s, lat) => {
        this.place(dummy, s, lat, rng() * 6); dummy.position.y -= 6; dummy.scale.set(30 + rng() * 60, 30 + rng() * 70, 30 + rng() * 60); dummy.updateMatrix();
        mesas.setMatrixAt(i, dummy.matrix); c.setHSL(0.035 + rng() * 0.02, 0.5, 0.42 + rng() * 0.1); mesas.setColorAt(i, c);
      });
    } else if (th.scenery === 'concrete') {
      // Retaining walls, overpasses every few hundred metres and a long tunnel.
      const wallMat = new THREE.MeshLambertMaterial({ color: 0x8c9098 });
      for (const sx of [-1, 1]) g.add(new THREE.Mesh(this.wallRibbon(trk, sx * (Wt / 2 + 3.5), 6.5), wallMat));
      const bridgeMat = new THREE.MeshLambertMaterial({ color: 0x9a9ea6 }), under = new THREE.MeshLambertMaterial({ color: 0x55585f });
      const tunnelFrom = trk.L * 0.45, tunnelTo = tunnelFrom + 600;
      for (let s = 250; s < trk.L + 300; s += 180 + Math.floor(rng() * 160)) {
        if (s > tunnelFrom - 40 && s < tunnelTo + 40) continue;
        const b = new THREE.Group();
        const deck = new THREE.Mesh(new THREE.BoxGeometry(Wt + 12, 1.4, 14), [bridgeMat, bridgeMat, bridgeMat, under, bridgeMat, bridgeMat]);
        deck.position.y = 7.2; b.add(deck);
        const parapet = new THREE.Mesh(new THREE.BoxGeometry(Wt + 12, 1, 0.3), bridgeMat);
        parapet.position.set(0, 8.4, 6.8); b.add(parapet, parapet.clone().translateZ(-13.6));
        for (const sx of [-1, 1]) for (const z of [-4, 4]) { const col = new THREE.Mesh(new THREE.BoxGeometry(1, 6.6, 1), bridgeMat); col.position.set(sx * (Wt / 2 + 2.2), 3.3, z); b.add(col); }
        this.place(b, s, 0, rng() * 0.3 - 0.15); b.rotation.x = 0;
        g.add(b);
      }
      // Tunnel: a lit concrete tube with lamps along the ceiling.
      const tunnelMat = new THREE.MeshLambertMaterial({ color: 0x6b6f77, side: THREE.DoubleSide });
      g.add(new THREE.Mesh(this.tunnelGeo(trk, Wt, tunnelFrom, tunnelTo), tunnelMat));
      const lampCount = Math.floor((tunnelTo - tunnelFrom) / 12) * 2;
      const tl = inst(new THREE.BoxGeometry(0.4, 0.12, 2.2), new THREE.MeshBasicMaterial({ color: 0xffe2a6 }), lampCount);
      let li = 0;
      for (let s = tunnelFrom + 6; li < lampCount; s += 12) for (const sx of [-1, 1]) { this.place(dummy, s, sx * (Wt / 2 - 1), 0); dummy.position.y += 6.6; dummy.updateMatrix(); tl.setMatrixAt(li++, dummy.matrix); }
      this.tunnel = { from: tunnelFrom, to: tunnelTo };
      const count = Math.floor(len / 30);
      const blocks = inst(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ color: 0xffffff }), count);
      scatter(count, 20, 160, (i, s, lat) => {
        this.place(dummy, s, lat, 0); dummy.position.y -= 1; dummy.scale.set(10 + rng() * 25, 10 + rng() * 60, 10 + rng() * 25); dummy.updateMatrix();
        blocks.setMatrixAt(i, dummy.matrix); c.setHSL(0.6, 0.05, 0.45 + rng() * 0.25); blocks.setColorAt(i, c);
      });
    } else {
      const count = Math.floor(len / 4);
      const tree = inst(mergeGeometries([
        paint(new THREE.CylinderGeometry(0.2, 0.25, 1.2, 5).translate(0, 0.6, 0), 0x4a3426),
        paint(new THREE.ConeGeometry(2.2, 4, 7).translate(0, 3, 0), 0x2d5a3d),
        paint(new THREE.ConeGeometry(1.6, 3.2, 7).translate(0, 5.2, 0), 0x2f6343),
        paint(new THREE.ConeGeometry(0.9, 1.6, 7).translate(0, 7.1, 0), 0xf4f8fb),
      ]), new THREE.MeshLambertMaterial({ vertexColors: true }), count);
      scatter(count, 4, 110, (i, s, lat) => {
        this.place(dummy, s, lat, rng() * 6); dummy.position.y -= Math.min(6, Math.max(0, (Math.abs(lat) - 20) / 150 * 8)); const k = 0.7 + rng() * 1.1; dummy.scale.set(k, k, k); dummy.updateMatrix();
        tree.setMatrixAt(i, dummy.matrix);
      });
    }
  }

  /* A vertical wall following the road at a lateral offset. */
  wallRibbon(trk, lat, height) {
    const n = trk.n, pos = new Float32Array(n * 6), idx = [];
    for (let i = 0; i < n; i++) {
      const h = trk.hd[i], x = trk.px[i] + Math.cos(h) * lat, z = trk.pz[i] + Math.sin(h) * lat, y = trk.py[i];
      pos.set([x, y - 1, z, x, y + height, z], i * 6);
      if (i < n - 1) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    return geo;
  }
  /* Half-tube tunnel over the road between s0 and s1. */
  tunnelGeo(trk, Wt, s0, s1) {
    const seg = 14, R = Wt / 2 + 3, pos = [], idx = [];
    const i0 = Math.floor((s0 - S_MIN) / STEP), i1 = Math.floor((s1 - S_MIN) / STEP);
    for (let i = i0; i <= i1; i++) {
      const h = trk.hd[i], rx = Math.cos(h), rz = Math.sin(h);
      for (let k = 0; k <= seg; k++) {
        const a = Math.PI * k / seg, lat = -Math.cos(a) * R, up = Math.sin(a) * 7.2;
        pos.push(trk.px[i] + rx * lat, trk.py[i] + up - 0.5, trk.pz[i] + rz * lat);
      }
      if (i < i1) for (let k = 0; k < seg; k++) { const a = (i - i0) * (seg + 1) + k, b = a + seg + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    return geo;
  }

  buildGantries(g, trk, Wt, th) {
    const checker = canvasTex(256, 64, (c, w, h) => {
      for (let y = 0; y < 4; y++) for (let x = 0; x < 16; x++) { c.fillStyle = (x + y) % 2 ? '#111' : '#fff'; c.fillRect(x * 16, y * 16, 16, 16); }
    });
    checker.wrapS = THREE.RepeatWrapping; checker.repeat.set(Math.ceil(Wt / 4), 1);
    const startTex = canvasTex(512, 64, (c, w, h) => {
      c.fillStyle = '#16131f'; c.fillRect(0, 0, w, h); c.fillStyle = th.center; c.font = 'bold 40px system-ui, sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('G A P L I N E', w / 2, h / 2 + 2);
    });
    const pillarMat = new THREE.MeshLambertMaterial({ color: 0x2b2d35 });
    for (const [s, tex, lineCol] of [[0, startTex, 0xffffff], [trk.L, checker, null]]) {
      const gantry = new THREE.Group();
      for (const sx of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.6, 7.5, 0.6), pillarMat); p.position.set(sx * (Wt / 2 + 0.8), 3.75, 0); gantry.add(p); }
      const banner = new THREE.Mesh(new THREE.BoxGeometry(Wt + 2.2, 1.4, 0.4), [pillarMat, pillarMat, pillarMat, pillarMat, new THREE.MeshBasicMaterial({ map: tex }), new THREE.MeshBasicMaterial({ map: tex })]);
      banner.position.y = 7.1; gantry.add(banner);
      // Line painted across the road.
      const line = new THREE.Mesh(new THREE.PlaneGeometry(Wt, lineCol ? 0.5 : 2.5), lineCol ? new THREE.MeshBasicMaterial({ color: lineCol }) : new THREE.MeshBasicMaterial({ map: checker }));
      line.rotation.x = -Math.PI / 2; line.position.y = 0.03; gantry.add(line);
      this.place(gantry, s, 0, 0); gantry.rotation.x = 0;
      g.add(gantry);
    }
  }

  buildSigns(g, trk, Wt) {
    for (let k = 1; k * 1000 < trk.L; k++) {
      const s = trk.L - k * 1000;
      const tex = canvasTex(256, 128, (c, w, h) => {
        c.fillStyle = '#0f6b3f'; c.fillRect(0, 0, w, h); c.strokeStyle = '#fff'; c.lineWidth = 6; c.strokeRect(6, 6, w - 12, h - 12);
        c.fillStyle = '#fff'; c.font = 'bold 54px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(`${k} KM`, w / 2, h / 2 - 8);
        c.font = '22px system-ui, sans-serif'; c.fillText('TO FINISH', w / 2, h / 2 + 34);
      });
      const sign = new THREE.Group();
      const board = new THREE.Mesh(new THREE.PlaneGeometry(4, 2), new THREE.MeshBasicMaterial({ map: tex }));
      board.position.y = 3.6;
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.15, 2.8, 0.15), new THREE.MeshLambertMaterial({ color: 0x555a63 }));
      leg.position.y = 1.4;
      sign.add(board, leg);
      this.place(sign, s, Wt / 2 + 3.2, 0.25); sign.rotation.x = 0;
      g.add(sign);
    }
  }

  /* Road works: warning signs ahead, cones along the edge (or the centre line), striped barriers and an arrow board. */
  buildWorks(g, trk, Wt) {
    if (!trk.works.length) return;
    const sign = (lines, bg, fg) => canvasTex(256, 256, (c, w, h) => {
      c.translate(w / 2, h / 2); c.rotate(Math.PI / 4); c.fillStyle = bg; c.fillRect(-84, -84, 168, 168);
      c.strokeStyle = fg; c.lineWidth = 8; c.strokeRect(-76, -76, 152, 152); c.setTransform(1, 0, 0, 1, 0, 0);
      c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = 'bold 30px system-ui, sans-serif';
      lines.forEach((l, i) => c.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * 34));
    });
    const ahead = sign(['ROAD', 'WORK', 'AHEAD'], '#ff8a00', '#111'), worker = sign(['MEN', 'AT', 'WORK'], '#ff8a00', '#111');
    const endTex = canvasTex(256, 128, (c, w, h) => { c.fillStyle = '#ff8a00'; c.fillRect(0, 0, w, h); c.strokeStyle = '#111'; c.lineWidth = 6; c.strokeRect(6, 6, w - 12, h - 12);
      c.fillStyle = '#111'; c.font = 'bold 34px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('END', w / 2, h / 2 - 20); c.fillText('ROAD WORK', w / 2, h / 2 + 22); });
    const stripe = canvasTex(128, 32, (c, w, h) => { for (let i = -2; i < 10; i++) { c.fillStyle = i % 2 ? '#ffffff' : '#ff5a00'; c.beginPath(); c.moveTo(i * 16, h); c.lineTo(i * 16 + 16, h); c.lineTo(i * 16 + 32, 0); c.lineTo(i * 16 + 16, 0); c.fill(); } });
    stripe.wrapS = THREE.RepeatWrapping;
    const legMat = new THREE.MeshLambertMaterial({ color: 0x555a63 });
    const post = (s, lat, tex, wdt, hgt, y = 2.2) => {
      const grp = new THREE.Group();
      const board = new THREE.Mesh(new THREE.PlaneGeometry(wdt, hgt), new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide }));
      board.position.y = y; grp.add(board);
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, y, 0.1), legMat); leg.position.y = y / 2; grp.add(leg);
      this.place(grp, s, lat, 0.15 * Math.sign(lat)); grp.rotation.x = 0; g.add(grp);
    };
    // Count cones and barriers first, so each kind is one instanced mesh.
    const coneSpots = [], barrierSpots = [];
    for (const w of trk.works) {
      const edge = w.where === 'centre' ? -trk.W / 2 + trk.def.onc * LANE_W : (w.where === 'left' ? -1 : 1) * (trk.W / 2 + SHOULDER * 0.5);
      for (let s = w.s0; s < w.s1; s += 7) coneSpots.push([s, edge]);
      if (w.where !== 'centre') for (let s = w.s0 + 20; s < w.s1 - 20; s += 30) barrierSpots.push([s, Math.sign(edge) * (Wt / 2 + 1.6)]);
      const signLat = w.where === 'centre' ? Wt / 2 + 2.2 : Math.sign(edge) * (Wt / 2 + 2.2);
      post(w.s0 - 300, signLat, ahead, 2.2, 2.2);
      post(w.s0 - 140, signLat, worker, 2.2, 2.2);
      post(w.s1 + 30, signLat, endTex, 2.4, 1.2);
      if (w.where === 'centre') {   // "in between" the two directions: signs on the centre line too
        post(w.s0 - 200, edge, ahead, 1.6, 1.6, 1.4);
      } else {
        // Arrow board trailer flashing at the start of the zone.
        const board = new THREE.Group();
        const panel = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.3, 0.15), new THREE.MeshLambertMaterial({ color: 0x1a1a1a }));
        panel.position.y = 2.4; board.add(panel);
        const arrow = canvasTex(256, 128, (c, w2, h2) => { c.fillStyle = '#111'; c.fillRect(0, 0, w2, h2); c.fillStyle = '#ffb000';
          const dir = -Math.sign(edge); for (let i = 0; i < 9; i++) { c.beginPath(); c.arc(w2 / 2 - dir * 90 + dir * i * 20, h2 / 2, 7, 0, 7); c.fill(); }
          for (const dy of [-1, 1]) for (let i = 1; i < 4; i++) { c.beginPath(); c.arc(w2 / 2 + dir * 90 - dir * i * 16, h2 / 2 + dy * i * 16, 7, 0, 7); c.fill(); } });
        const face = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1.2), new THREE.MeshBasicMaterial({ map: arrow, fog: false }));
        face.position.set(0, 2.4, 0.09); board.add(face);
        const base = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.6, 2.4), new THREE.MeshLambertMaterial({ color: 0xff8a00 })); base.position.y = 0.6; board.add(base);
        this.place(board, w.s0 - 15, Math.sign(edge) * (Wt / 2 + 2.4), 0); board.rotation.x = 0;
        g.add(board); (this.arrowBoards ||= []).push(face);
      }
    }
    const cone = new THREE.InstancedMesh(mergeGeometries([
      paint(new THREE.ConeGeometry(0.22, 0.75, 10).translate(0, 0.42, 0), 0xff5a00),
      paint(new THREE.CylinderGeometry(0.14, 0.17, 0.12, 10).translate(0, 0.42, 0), 0xffffff),
      paint(new THREE.BoxGeometry(0.48, 0.05, 0.48).translate(0, 0.025, 0), 0x222222),
    ]), new THREE.MeshLambertMaterial({ vertexColors: true }), Math.max(1, coneSpots.length));
    coneSpots.forEach(([s, lat], i) => { this.place(dummy, s, lat, 0); cone.setMatrixAt(i, dummy.matrix); });
    g.add(cone);
    if (barrierSpots.length) {
      const bar = new THREE.InstancedMesh(new THREE.BoxGeometry(0.25, 0.9, 2.6).translate(0, 0.85, 0), [
        new THREE.MeshLambertMaterial({ map: stripe }), new THREE.MeshLambertMaterial({ map: stripe }), new THREE.MeshLambertMaterial({ color: 0xffffff }),
        new THREE.MeshLambertMaterial({ color: 0xffffff }), new THREE.MeshLambertMaterial({ map: stripe }), new THREE.MeshLambertMaterial({ map: stripe })], barrierSpots.length);
      barrierSpots.forEach(([s, lat], i) => { this.place(dummy, s, lat, Math.PI / 2); bar.setMatrixAt(i, dummy.matrix); });
      g.add(bar);
    }
  }

  /* Chevron boards on the outside of tight bends and U-turns. */
  buildChevrons(g, trk, Wt) {
    const tex = canvasTex(128, 128, (c, w, h) => { c.fillStyle = '#111'; c.fillRect(0, 0, w, h); c.fillStyle = '#ffe000';
      c.beginPath(); c.moveTo(30, 14); c.lineTo(70, 64); c.lineTo(30, 114); c.lineTo(58, 114); c.lineTo(98, 64); c.lineTo(58, 14); c.fill(); });
    const spots = [];
    for (let s = 200; s < trk.L + 200; s += 22) {
      const k = trk.sample(s).k;
      if (Math.abs(k) > 1 / 160) spots.push([s, Math.sign(k)]);
    }
    if (!spots.length) return;
    const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
    const geo = mergeGeometries([new THREE.PlaneGeometry(0.9, 0.9).translate(0, 1.5, 0)]);
    const m = new THREE.InstancedMesh(geo, mat, spots.length);
    spots.forEach(([s, sign], i) => {
      // outside of the bend; the arrow points the way the road turns
      this.place(dummy, s, -sign * (Wt / 2 + 0.9), -sign * 0.35);
      dummy.scale.set(sign > 0 ? 1 : -1, 1, 1); dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    });
    g.add(m);
  }

  /* ---------- other players' cars ---------- */
  clearGhosts() { for (const gh of this.ghosts.values()) { this.scene.remove(gh.group); gh.mat.dispose(); gh.tag.material.map.dispose(); gh.tag.material.dispose(); } this.ghosts.clear(); }
  ghost(key, color, name) {
    let gh = this.ghosts.get(key);
    if (gh && gh.name === name && gh.color === color) return gh;
    if (gh) { this.scene.remove(gh.group); this.ghosts.delete(key); }
    const mat = new THREE.MeshLambertMaterial({ color, transparent: true, opacity: 0.5, depthWrite: false });
    const mesh = new THREE.Mesh(this.ghostGeo, mat);
    const tagTex = canvasTex(256, 64, (c, w, h) => {
      c.font = 'bold 34px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.lineWidth = 6; c.strokeStyle = 'rgba(0,0,0,0.6)'; c.strokeText(name, w / 2, h / 2); c.fillStyle = '#fff'; c.fillText(name, w / 2, h / 2);
    });
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tagTex, depthTest: false, transparent: true }));
    tag.scale.set(3.2, 0.8, 1); tag.position.y = 2.4;
    const lights = [-1, 1].map(sx => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xfff3c8, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      sp.position.set(sx * 0.6, 0.72, -2.3); sp.scale.setScalar(0.5); return sp;
    });
    const spray = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0x9fdcff, transparent: true, opacity: 0, depthWrite: false }));
    spray.position.set(1.4, 1.1, 1.2);
    // Tail lights: dim red, bright red under braking, white when reversing.
    const tails = [-1, 1].map(sx => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xff2a2a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      sp.position.set(sx * 0.62, 0.8, 2.25); sp.scale.setScalar(0.45); return sp;
    });
    const tailBlocks = [-1, 1].map(sx => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.06), new THREE.MeshBasicMaterial({ color: 0x5a0a0a }));
      m.position.set(sx * 0.62, 0.8, 2.22); return m;
    });
    const group = new THREE.Group(); group.add(mesh, tag, ...lights, spray, ...tails, ...tailBlocks);
    this.scene.add(group);
    gh = { group, mat, tag, name, color, lights, spray, tails, tailBlocks };
    this.ghosts.set(key, gh);
    return gh;
  }
  dropGhost(key) { const gh = this.ghosts.get(key); if (gh) { this.scene.remove(gh.group); gh.mat.dispose(); gh.tag.material.map.dispose(); gh.tag.material.dispose(); this.ghosts.delete(key); } }

  /* view: { t, cam: {s,x,yaw,steer,v,seat,color,crashAge}, others: [{key,s,x,yaw,color,name,crashed}], vmax } */
  render(view, dt) {
    const trk = this.trk, cam = view.cam;
    // Traffic near the camera.
    const counts = [0, 0, 0];
    const knocks = view.knocks;
    let nSig = 0;
    const blinkOn = Math.floor(view.t * 3) % 2 === 0;
    const lamp = (lx, ly, lz, color) => {
      if (nSig >= 240) return;
      sigM.makeTranslation(lx, ly, lz).premultiply(dummy.matrix);
      this.signals.setMatrixAt(nSig, sigM); this.signals.setColorAt(nSig, color); nSig++;
    };
    trk.forEachNear(view.t, cam.s - 90, cam.s + 780, (lane, idx, cs, q) => {
      const ty = lane.type[idx], c = counts[ty];
      if (c >= CAP || (knocks && knocks.has(lane.i * 100000 + idx))) return;
      this.place(dummy, cs, q.x, q.psi, lane.dir);
      const T = this.traffic[ty];
      T.body.setMatrixAt(c, dummy.matrix); T.dark.setMatrixAt(c, dummy.matrix); T.lights.setMatrixAt(c, dummy.matrix);
      T.body.setColorAt(c, this.palette[lane.col[idx]]);
      counts[ty] = c + 1;
      // Indicators (front and rear corner on that side) and brake lights, only near enough to see.
      if ((q.blink || q.brake) && cs - cam.s < 320 && cs - cam.s > -60) {
        const v = VEHICLES[ty], hx = v.wid / 2 - 0.12, hz = v.len / 2 + 0.02, y = ty === 2 ? 1.0 : 0.75;
        if (q.blink && blinkOn) { const side = q.blink * (lane.dir > 0 ? 1 : -1); lamp(side * hx, y, hz, this.amber); lamp(side * hx, y, -hz, this.amber); }
        if (q.brake) { lamp(hx - 0.1, y, hz, this.brakeRed); lamp(-hx + 0.1, y, hz, this.brakeRed); }
      }
    });
    this.signals.count = nSig; this.signals.instanceMatrix.needsUpdate = true;
    if (this.signals.instanceColor) this.signals.instanceColor.needsUpdate = true;
    // Knocked vehicles: off their lanes, sliding and spinning.
    if (knocks) knocks.forEachNear(view.t, cam.s - 90, cam.s + 780, trk, (e, q) => {
      const c = counts[e.type];
      if (c >= CAP) return;
      this.place(dummy, q.s, q.x, q.psi, Math.cos(q.psi) >= 0 ? 1 : -1);
      dummy.position.y -= q.sink * 2.5; dummy.rotation.z = Math.min(0.12, Math.abs(q.r) * 0.04) * Math.sign(q.r); dummy.updateMatrix();
      const T = this.traffic[e.type];
      T.body.setMatrixAt(c, dummy.matrix); T.dark.setMatrixAt(c, dummy.matrix); T.lights.setMatrixAt(c, dummy.matrix);
      T.body.setColorAt(c, this.palette[e.col]);
      counts[e.type] = c + 1;
    });
    this.traffic.forEach((T, ty) => {
      for (const m of [T.body, T.dark, T.lights]) { m.count = counts[ty]; m.instanceMatrix.needsUpdate = true; }
      if (T.body.instanceColor) T.body.instanceColor.needsUpdate = true;
    });

    // Ghost cars of other players.
    const live = new Set();
    for (const o of view.others) {
      live.add(o.key);
      const gh = this.ghost(o.key, o.color, o.name);
      gh.group.visible = !o.hidden;
      this.place(gh.group, o.s, o.x, o.yaw || 0);
      gh.mat.opacity = o.crashed ? 0.18 : o.ghosted ? 0.15 + 0.1 * Math.sin(performance.now() / 80) : 0.5;
      gh.tag.visible = Math.abs(o.s - cam.s) < 400;
      const f = o.flash || 0;
      for (const l of gh.lights) { l.scale.setScalar(0.5 + f * 5); l.material.opacity = (this.night ? 0.9 : 0.35) + f * 0.6; }
      const sp = o.spray || 0;
      gh.spray.material.opacity = sp * 0.7; gh.spray.scale.setScalar(0.5 + sp * 3 + Math.random() * 0.4);
      const br = o.crashed ? 0 : o.brake ? 1 : 0, rev = !o.crashed && o.reverse;
      for (const tl of gh.tails) {
        tl.material.color.set(rev ? 0xfff6e0 : 0xff2a2a);
        tl.scale.setScalar(br || rev ? 1.5 : 0.45); tl.material.opacity = br || rev ? 1 : this.night ? 0.7 : 0.35;
      }
      for (const b of gh.tailBlocks) b.material.color.set(rev ? 0xffffff : br ? 0xff3030 : 0x5a0a0a);
    }
    for (const k of [...this.ghosts.keys()]) if (!live.has(k)) this.dropGhost(k);

    for (const f of this.arrowBoards || []) f.visible = Math.floor(performance.now() / 450) % 2 === 0;

    // Cockpit and camera.
    const car = this.cockpit;
    this.place(car, cam.s, cam.x, cam.yaw || 0);
    const sp = Math.min(1, (cam.v || 0) / view.vmax);
    this.rig.update(cam, { ...view.info, speed01: sp }, dt, this.night || this.inTunnel);
    let shakeX = 0, shakeY = 0, roll = -(cam.steer || 0) * 0.025 * sp;
    if (cam.crashAge !== undefined && cam.crashAge < 1.2) {
      const a = 1 - cam.crashAge / 1.2;
      shakeX = (Math.random() - 0.5) * 0.25 * a; shakeY = (Math.random() - 0.5) * 0.2 * a; roll += Math.sin(cam.crashAge * 20) * 0.06 * a;
    }
    if (cam.hit) { shakeX += (Math.random() - 0.5) * 0.18 * cam.hit; shakeY += (Math.random() - 0.5) * 0.14 * cam.hit; roll += (Math.random() - 0.5) * 0.05 * cam.hit; }
    // Buffeting from the wind at high speed.
    const buffet = Math.max(0, sp - 0.6) * 2.5, now = performance.now() / 1000;
    shakeX += (Math.sin(now * 23.1) + Math.sin(now * 37.7)) * 0.003 * buffet; roll += Math.sin(now * 17.3) * 0.004 * buffet;
    shakeY += Math.sin(performance.now() / 60) * 0.004 * sp + (cam.scrape ? (Math.random() - 0.5) * 0.05 * cam.scrape : 0);
    car.rotation.z = roll;
    this.camera.position.set((cam.seat === 'passenger' ? 0.36 : -0.36) + shakeX, 1.18 + shakeY, 0.05);
    // In a drift the driver looks where the car is going, not where the nose points.
    this.lookYaw = (this.lookYaw || 0) + ((cam.look || 0) - (this.lookYaw || 0)) * Math.min(1, dt * 6);
    this.camera.rotation.y = -this.lookYaw;
    const fov = this.baseFov + 16 * sp * sp;
    if (Math.abs(this.camera.fov - fov) > 0.05) { this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 4); this.camera.updateProjectionMatrix(); }

    // Inside the tunnel: darker, with the headlights on.
    const inTunnel = this.tunnel && cam.s > this.tunnel.from && cam.s < this.tunnel.to;
    const dim = inTunnel ? 0.35 : 1;
    this.hemi.intensity += (this.theme.hemiI * dim - this.hemi.intensity) * Math.min(1, dt * 4);
    this.sun.intensity += (this.theme.sunI * (inTunnel ? 0.05 : 1) - this.sun.intensity) * Math.min(1, dt * 4);
    this.inTunnel = inTunnel;
    this.sky.position.copy(car.position);
    this.ground.position.x = car.position.x; this.ground.position.z = car.position.z;
    this.rig.renderMirror(this.scene);
    this.renderer.render(this.scene, this.camera);
  }
}
