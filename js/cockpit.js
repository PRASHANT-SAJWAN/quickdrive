/* Gapline · js/cockpit.js
   The car from the inside:
   - textured dashboard, instrument cluster with live gauges, an infotainment screen, centre console and shifter, vents, doors
   - steering wheel with gloved hands, windscreen glass and frame, wipers
   - rear-view mirror and side mirrors rendered live from a camera facing backwards
   - cracks in the glass as the car takes damage, and washer-fluid smear that the wipers clear
   - the passenger's arm out of the window with a washer bottle, and wind streaks at speed.
   Interior meshes live on layer 1, so the mirror camera (layer 0 only) never sees the inside of the car. */
import * as THREE from 'three';

const GLASS_TILT = 0.571;                 // windscreen leans back toward the driver (radians from vertical)
const GLASS_W = 1.74, GLASS_H = 1.08;
const INSIDE = 1;                         // layer for interior meshes

function canvas(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return { c, ctx: c.getContext('2d'), tex, w, h };
}
function noiseTex(base, spread, repeat) {
  const t = canvas(128, 128), x = t.ctx;
  x.fillStyle = base; x.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 1400; i++) { const v = Math.random() * spread; x.fillStyle = `rgba(255,255,255,${v})`; x.fillRect(Math.random() * 128, Math.random() * 128, 1.5, 1.5); }
  for (let i = 0; i < 700; i++) { x.fillStyle = `rgba(0,0,0,${Math.random() * spread})`; x.fillRect(Math.random() * 128, Math.random() * 128, 1.5, 1.5); }
  t.tex.wrapS = t.tex.wrapT = THREE.RepeatWrapping; t.tex.repeat.set(repeat[0], repeat[1]);
  return t.tex;
}

export class Cockpit {
  constructor(renderer, camera) {
    this.renderer = renderer; this.camera = camera;
    this.frame = 0; this.cracks = []; this.smear = 0; this.smearBlobs = []; this.splats = []; this.glassDirty = true;
    camera.layers.enable(INSIDE);
    const car = this.group = new THREE.Group();
    const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = car) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); parent.add(m); return m;
    };
    const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
    const cyl = (r1, r2, h, seg = 16) => new THREE.CylinderGeometry(r1, r2, h, seg);

    /* ---------- materials ---------- */
    this.paint = new THREE.MeshPhongMaterial({ color: 0xff3355, shininess: 90, specular: 0x777777 });
    const soft = new THREE.MeshLambertMaterial({ map: noiseTex('#2b2c33', 0.08, [5, 2]) });       // soft-touch dash
    const grain = new THREE.MeshLambertMaterial({ map: noiseTex('#1f2026', 0.06, [3, 3]) });      // door cards, console
    const leather = new THREE.MeshLambertMaterial({ map: noiseTex('#18171b', 0.1, [8, 1]) });
    const trim = new THREE.MeshLambertMaterial({ color: 0x121317 });
    const roofMat = new THREE.MeshLambertMaterial({ color: 0x34353c });
    const chrome = new THREE.MeshPhongMaterial({ color: 0xc4c8d2, shininess: 140, specular: 0xffffff });
    const glove = new THREE.MeshLambertMaterial({ color: 0x232327 });
    const sleeve = new THREE.MeshLambertMaterial({ color: 0x24324a });
    this.accent = new THREE.MeshBasicMaterial({ color: 0xff3355 });

    /* ---------- bonnet ---------- */
    add(box(1.76, 0.08, 1.8), this.paint, 0, 0.7, -2.02, 0.09);
    add(box(0.72, 0.05, 1.62), this.paint, 0, 0.745, -2.0, 0.09);                 // power bulge
    for (const sx of [-1, 1]) add(box(0.2, 0.07, 1.72), this.paint, sx * 0.8, 0.735, -2.02, 0.09);   // wing crowns
    add(box(1.9, 0.05, 0.2), trim, 0, 0.765, -1.12);                              // scuttle panel below the glass

    /* ---------- windscreen frame, glass, wipers (all in the glass's tilted frame) ---------- */
    const pane = new THREE.Group();
    pane.position.set(0, 0.78, -1.12); pane.rotation.x = GLASS_TILT;
    car.add(pane);
    this.glass = canvas(512, 256);
    const glassMat = new THREE.MeshBasicMaterial({ map: this.glass.tex, transparent: true, depthWrite: false });
    const glassMesh = add(new THREE.PlaneGeometry(GLASS_W, GLASS_H), glassMat, 0, GLASS_H / 2, 0, 0, 0, 0, pane);
    glassMesh.renderOrder = 10;
    for (const sx of [-1, 1]) add(box(0.09, GLASS_H + 0.08, 0.1), roofMat, sx * (GLASS_W / 2 + 0.04), GLASS_H / 2, 0.02, 0, 0, 0, pane);   // A-pillars
    add(box(GLASS_W + 0.2, 0.05, 0.1), roofMat, 0, GLASS_H + 0.02, 0.03, 0, 0, 0, pane);   // header rail
    this.wipers = [-0.66, 0.1].map(px => {
      const arm = new THREE.Group(); arm.position.set(px, 0.03, -0.03);
      add(box(0.74, 0.014, 0.014), trim, 0.37, 0, 0, 0, 0, 0, arm);
      add(box(0.66, 0.035, 0.012), trim, 0.38, 0.018, -0.006, 0, 0, 0, arm);
      add(cyl(0.02, 0.02, 0.03, 10), trim, 0, 0, 0, Math.PI / 2, 0, 0, arm);
      pane.add(arm);
      return arm;
    });
    this.drawGlass();

    /* ---------- roof, visors, mirrors ---------- */
    add(box(1.9, 0.03, 1.3), roofMat, 0, 1.76, 0.25);
    for (const sx of [-1, 1]) add(box(0.5, 0.025, 0.22), grain, sx * 0.43, 1.73, -0.36, 0.05);
    this.mirrorRT = new THREE.WebGLRenderTarget(512, 128);
    this.mirrorRT.texture.wrapS = THREE.RepeatWrapping; this.mirrorRT.texture.repeat.x = -1; this.mirrorRT.texture.offset.x = 1;
    const mirrorMat = new THREE.MeshBasicMaterial({ map: this.mirrorRT.texture });
    add(box(0.022, 0.1, 0.022), trim, 0, 1.64, -0.6);
    add(box(0.3, 0.085, 0.045), trim, 0, 1.55, -0.58);
    add(new THREE.PlaneGeometry(0.28, 0.068), mirrorMat, 0, 1.55, -0.556);
    this.glare = add(new THREE.PlaneGeometry(0.28, 0.068), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }), 0, 1.55, -0.554);
    for (const sx of [-1, 1]) {
      const housing = new THREE.Group(); housing.position.set(sx * 1.06, 0.99, -0.86); housing.rotation.y = -sx * 0.3; car.add(housing);
      add(box(0.24, 0.14, 0.08), this.paint, 0, 0, -0.03, 0, 0, 0, housing);
      add(box(0.215, 0.115, 0.01), trim, 0, 0, 0.012, 0, 0, 0, housing);
      add(new THREE.PlaneGeometry(0.2, 0.1), mirrorMat, 0, 0, 0.019, 0, 0, 0, housing);
      add(box(0.12, 0.04, 0.04), trim, -sx * 0.13, -0.04, -0.03, 0, 0, 0, housing);
    }
    this.mirrorCam = new THREE.PerspectiveCamera(36, 4, 0.5, 700);
    this.mirrorCam.position.set(0, 1.35, 0.6); this.mirrorCam.rotation.y = Math.PI;
    car.add(this.mirrorCam);

    /* ---------- dashboard ---------- */
    add(box(1.92, 0.2, 0.55), soft, 0, 0.66, -0.96);
    add(box(1.92, 0.06, 0.32), soft, 0, 0.765, -1.03);                       // top shelf meeting the glass
    add(box(1.92, 0.04, 0.05), trim, 0, 0.56, -0.69);                         // lower lip
    add(box(1.6, 0.012, 0.012), chrome, 0.15, 0.66, -0.684);                  // trim strip across the dash
    // instrument binnacle and cluster
    add(box(0.56, 0.04, 0.26), soft, -0.36, 0.905, -0.82, -0.12);
    for (const sx of [-1, 1]) add(box(0.03, 0.16, 0.24), soft, -0.36 + sx * 0.27, 0.83, -0.82);
    this.cluster = canvas(512, 192);
    add(new THREE.PlaneGeometry(0.5, 0.17), new THREE.MeshBasicMaterial({ map: this.cluster.tex }), -0.36, 0.81, -0.86, -0.28);
    // vents
    const vent = (x, y, z) => {
      add(box(0.15, 0.06, 0.02), trim, x, y, z);
      for (let i = 0; i < 3; i++) add(box(0.13, 0.006, 0.02), chrome, x, y - 0.018 + i * 0.018, z + 0.006);
    };
    vent(-0.78, 0.7, -0.685); vent(0.78, 0.7, -0.685); vent(-0.08, 0.7, -0.685); vent(0.12, 0.7, -0.685);
    // infotainment screen
    this.screen = canvas(256, 160);
    add(box(0.27, 0.17, 0.02), trim, 0.02, 0.8, -0.79, -0.3);
    add(new THREE.PlaneGeometry(0.25, 0.155), new THREE.MeshBasicMaterial({ map: this.screen.tex }), 0.02, 0.8, -0.778, -0.3);
    // centre console, shifter, start button
    add(box(0.32, 0.36, 0.7), grain, 0.02, 0.4, -0.5);
    add(box(0.2, 0.012, 0.12), chrome, 0.02, 0.585, -0.42);
    add(cyl(0.012, 0.016, 0.14, 10), trim, 0.02, 0.65, -0.42, 0.25);
    add(new THREE.SphereGeometry(0.035, 16, 12), chrome, 0.02, 0.72, -0.4);
    add(cyl(0.018, 0.018, 0.01, 16), this.accent, 0.13, 0.62, -0.64, Math.PI / 2);

    /* ---------- doors ---------- */
    for (const sx of [-1, 1]) {
      add(box(0.06, 0.55, 1.5), grain, sx * 1.0, 0.62, -0.2);
      add(box(0.12, 0.05, 1.5), soft, sx * 0.96, 0.92, -0.2);                 // window sill
      add(box(0.09, 0.05, 0.4), leather, sx * 0.93, 0.74, -0.1);              // armrest
      add(box(0.02, 0.05, 0.12), chrome, sx * 0.965, 0.82, -0.5);             // handle
      add(box(0.05, 0.75, 0.06), roofMat, sx * 0.98, 1.27, 0.55);             // B-pillar
    }

    /* ---------- steering wheel and hands ---------- */
    add(cyl(0.035, 0.045, 0.32, 12), trim, -0.36, 0.72, -0.72, Math.PI / 2 - 0.5);   // column
    const wheel = this.wheel = new THREE.Group();
    wheel.position.set(-0.36, 0.78, -0.55); wheel.rotation.x = -0.5;
    car.add(wheel);
    add(new THREE.TorusGeometry(0.175, 0.026, 12, 48), leather, 0, 0, 0, 0, 0, 0, wheel);
    for (const sx of [-1, 1]) add(box(0.13, 0.04, 0.02), trim, sx * 0.1, -0.01, -0.005, 0, 0, 0, wheel);
    add(box(0.04, 0.12, 0.02), trim, 0, -0.1, -0.005, 0, 0, 0, wheel);
    add(cyl(0.055, 0.06, 0.04, 20), trim, 0, -0.01, 0, Math.PI / 2, 0, 0, wheel);
    add(cyl(0.022, 0.022, 0.01, 16), chrome, 0, -0.01, 0.022, Math.PI / 2, 0, 0, wheel);
    add(box(0.03, 0.035, 0.03), this.accent, 0, 0.176, 0.005, 0, 0, 0, wheel);    // top-centre stripe
    for (const sx of [-1, 1]) add(box(0.05, 0.09, 0.01), chrome, sx * 0.13, 0.02, -0.035, 0, 0, 0, wheel);   // paddles
    for (const sx of [-1, 1]) {
      const hand = new THREE.Group(); hand.position.set(sx * 0.172, 0.02, 0.01); hand.rotation.z = sx * 0.2;
      add(box(0.065, 0.1, 0.05), glove, 0, 0, 0.012, 0, 0, 0, hand);
      add(box(0.025, 0.05, 0.03), glove, -sx * 0.035, 0.02, 0.03, 0, 0, sx * 0.5, hand);   // thumb
      add(cyl(0.026, 0.032, 0.24, 10), sleeve, sx * 0.02, -0.07, 0.12, 1.25, 0, -sx * 0.15, hand);   // wrist and forearm toward the seat
      wheel.add(hand);
    }

    /* ---------- passenger's arm out of the window, with a washer bottle ---------- */
    const arm = this.arm = new THREE.Group();
    arm.position.set(0.6, 1.0, -0.62);
    add(cyl(0.04, 0.045, 0.5, 10), sleeve, 0.25, 0, 0, 0, 0, Math.PI / 2, arm);
    add(box(0.07, 0.06, 0.09), glove, 0.52, 0, 0, 0, 0, 0, arm);
    add(cyl(0.035, 0.035, 0.14, 12), new THREE.MeshLambertMaterial({ color: 0x4fb7ff, transparent: true, opacity: 0.8 }), 0.55, 0.06, 0, 0, 0, 0, arm);
    add(box(0.02, 0.03, 0.05), trim, 0.55, 0.14, 0.02, 0, 0, 0, arm);
    arm.visible = false;
    car.add(arm);
    // spray droplets, in the car's frame
    const N = 60;
    this.spray = { pos: new Float32Array(N * 3), vel: new Float32Array(N * 3), life: new Float32Array(N), i: 0 };
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(this.spray.pos, 3));
    this.sprayPts = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0x9fdcff, size: 0.05, transparent: true, opacity: 0.85, depthWrite: false }));
    this.sprayPts.frustumCulled = false;
    car.add(this.sprayPts);

    /* ---------- headlights (night, and flashing) ---------- */
    this.headlight = new THREE.SpotLight(0xfff1d0, 0, 160, 0.45, 0.5, 0);
    this.headlight.position.set(0, 0.8, -2.4); this.headlight.target.position.set(0, 0, -40);
    car.add(this.headlight, this.headlight.target);
    this.baseLight = 0;

    /* ---------- wind streaks: thin quads in camera space rushing past ---------- */
    const S = 120;
    this.streaks = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.018, 1).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide }), S);
    this.streaks.frustumCulled = false;
    this.streakData = Array.from({ length: S }, () => this.newStreak(true));
    camera.add(this.streaks);

    car.traverse(o => { if (o.isMesh || o.isPoints) o.layers.set(INSIDE); });
    this.streaks.layers.set(INSIDE);
    car.add(camera);
  }

  newStreak(anywhere) {
    const a = Math.random() * Math.PI * 2;
    return { a, r: 2.4 + Math.random() * 5, z: anywhere ? -Math.random() * 70 : -45 - Math.random() * 30, len: 0.6 + Math.random() * 1.6 };
  }

  /* ---------- glass: tint, cracks, washer smear ---------- */
  addCrack(severity) {
    this.cracks.push({ x: 0.15 + Math.random() * 0.7, y: 0.2 + Math.random() * 0.55, size: 30 + severity * 90, seed: Math.random() * 1e9 });
    if (this.cracks.length > 14) this.cracks.shift();
    this.glassDirty = true;
  }
  clearGlass() { this.cracks = []; this.smear = 0; this.splats = []; this.glassDirty = true; }
  /* A bird dropping: a small splat somewhere on the glass, with a few specks and a drip or two. */
  addSplat() {
    const seed = Math.floor(Math.random() * 1e9);
    this.splats.push({ x: 0.08 + Math.random() * 0.84, y: 0.15 + Math.random() * 0.65, r: 11 + Math.random() * 14, seed, wiped: 0 });
    if (this.splats.length > 6) this.splats.shift();
    this.glassDirty = true;
  }
  /* One wiper sweep over the splats: they smear into streaks, then go after a few sweeps. */
  wipeSplats() {
    if (!this.splats.length) return;
    for (const sp of this.splats) sp.wiped++;
    this.splats = this.splats.filter(sp => sp.wiped < 4);
    this.glassDirty = true;
  }
  setSmear(level) {
    if (level > this.smear + 0.05) {
      this.smearBlobs = Array.from({ length: 70 }, () => ({ x: Math.random(), y: 0.1 + Math.random() * 0.85, r: 12 + Math.random() * 46, a: 0.35 + Math.random() * 0.5 }));
    }
    if (Math.abs(level - this.smear) > 0.01) { this.smear = level; this.glassDirty = true; }
  }
  drawGlass() {
    const { ctx: x, w, h } = this.glass;
    x.clearRect(0, 0, w, h);
    const g = x.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(40,70,110,0.32)'); g.addColorStop(0.13, 'rgba(60,90,130,0.06)'); g.addColorStop(1, 'rgba(120,140,170,0.03)');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.fillStyle = 'rgba(0,0,0,0.5)'; x.fillRect(0, h - 6, w, 6);                    // black frit at the bottom edge
    for (const c of this.cracks) {
      let seed = c.seed;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const cx = c.x * w, cy = c.y * h;
      x.strokeStyle = 'rgba(235,245,255,0.75)'; x.lineWidth = 1.2;
      const arms = 7 + Math.floor(rnd() * 6);
      for (let i = 0; i < arms; i++) {
        let ang = (i / arms) * Math.PI * 2 + rnd() * 0.5, px = cx, py = cy;
        x.beginPath(); x.moveTo(px, py);
        const len = c.size * (0.5 + rnd());
        for (let s = 0; s < 5; s++) { ang += (rnd() - 0.5) * 0.6; px += Math.cos(ang) * len / 5; py += Math.sin(ang) * len / 5 * 0.6; x.lineTo(px, py); }
        x.stroke();
      }
      x.strokeStyle = 'rgba(235,245,255,0.35)';
      for (let ring = 1; ring <= 2; ring++) { x.beginPath(); x.ellipse(cx, cy, c.size * 0.25 * ring, c.size * 0.15 * ring, 0, 0, Math.PI * 2); x.stroke(); }
      x.fillStyle = 'rgba(255,255,255,0.6)'; x.beginPath(); x.arc(cx, cy, 3, 0, Math.PI * 2); x.fill();
    }
    for (const sp of this.splats) {
      let seed = sp.seed;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const cx = sp.x * w, cy = sp.y * h, r = sp.r;
      if (sp.wiped) {
        // Smeared by the wipers: a faint arc-shaped streak that fades with each sweep.
        const a = 0.5 / sp.wiped;
        x.save(); x.translate(cx, cy); x.rotate(-0.25 + rnd() * 0.5);
        const g2 = x.createLinearGradient(-r * 3, 0, r * 3, 0);
        g2.addColorStop(0, 'rgba(235,232,215,0)'); g2.addColorStop(0.5, `rgba(235,232,215,${a})`); g2.addColorStop(1, 'rgba(235,232,215,0)');
        x.fillStyle = g2; x.beginPath(); x.ellipse(0, 0, r * 3.2, r * 0.55, 0, 0, Math.PI * 2); x.fill(); x.restore();
        continue;
      }
      // Main blob: an irregular round shape.
      x.fillStyle = 'rgba(244,242,230,0.95)'; x.beginPath();
      for (let i = 0; i <= 14; i++) { const ang = (i / 14) * Math.PI * 2, rr = r * (0.7 + rnd() * 0.45); x.lineTo(cx + Math.cos(ang) * rr, cy + Math.sin(ang) * rr * 0.8); }
      x.fill();
      // Darker middle and specks.
      x.fillStyle = 'rgba(95,100,80,0.75)'; x.beginPath(); x.ellipse(cx + (rnd() - 0.5) * r * 0.4, cy + (rnd() - 0.5) * r * 0.3, r * 0.32, r * 0.24, rnd(), 0, Math.PI * 2); x.fill();
      x.fillStyle = 'rgba(244,242,230,0.9)';
      for (let i = 0; i < 7; i++) { const ang = rnd() * Math.PI * 2, d = r * (1.1 + rnd() * 0.9); x.beginPath(); x.arc(cx + Math.cos(ang) * d, cy + Math.sin(ang) * d * 0.8, 1 + rnd() * 3, 0, Math.PI * 2); x.fill(); }
      // Drips running down the glass.
      const drips = 1 + Math.floor(rnd() * 2);
      for (let i = 0; i < drips; i++) {
        const dx = cx + (rnd() - 0.5) * r, len = r * (0.8 + rnd() * 1.6), wdt = 2 + rnd() * 3;
        x.fillRect(dx - wdt / 2, cy, wdt, len); x.beginPath(); x.arc(dx, cy + len, wdt * 0.8, 0, Math.PI * 2); x.fill();
      }
    }
    if (this.smear > 0.01) {
      for (const b of this.smearBlobs) {
        const rg = x.createRadialGradient(b.x * w, b.y * h, 0, b.x * w, b.y * h, b.r);
        rg.addColorStop(0, `rgba(200,235,255,${b.a * this.smear})`); rg.addColorStop(1, 'rgba(200,235,255,0)');
        x.fillStyle = rg; x.fillRect(b.x * w - b.r, b.y * h - b.r, b.r * 2, b.r * 2);
      }
      x.fillStyle = `rgba(190,225,250,${0.35 * this.smear})`; x.fillRect(0, 0, w, h);
    }
    this.glass.tex.needsUpdate = true; this.glassDirty = false;
  }

  /* ---------- instrument cluster and screen ---------- */
  drawCluster(info) {
    const { ctx: x, w, h } = this.cluster;
    x.fillStyle = '#06070a'; x.fillRect(0, 0, w, h);
    const accent = info.accent || '#ff3355';
    const dial = (cx, cy, r, v, max, step, red, label) => {
      const a0 = Math.PI * 0.75, sweep = Math.PI * 1.5;
      x.lineWidth = 3; x.strokeStyle = '#2a2d36'; x.beginPath(); x.arc(cx, cy, r, a0, a0 + sweep); x.stroke();
      x.strokeStyle = accent; x.lineWidth = 5; x.beginPath(); x.arc(cx, cy, r, a0, a0 + sweep * Math.min(1, v / max)); x.stroke();
      if (red) { x.strokeStyle = '#ff2b3b'; x.lineWidth = 5; x.beginPath(); x.arc(cx, cy, r, a0 + sweep * red, a0 + sweep); x.stroke(); }
      x.fillStyle = '#c9ccd6'; x.font = '15px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      for (let k = 0; k <= max; k += step) {
        const a = a0 + sweep * (k / max);
        x.strokeStyle = '#8b90a0'; x.lineWidth = 2; x.beginPath(); x.moveTo(cx + Math.cos(a) * (r - 6), cy + Math.sin(a) * (r - 6)); x.lineTo(cx + Math.cos(a) * (r - 14), cy + Math.sin(a) * (r - 14)); x.stroke();
        x.fillText(String(label ? label(k) : k), cx + Math.cos(a) * (r - 28), cy + Math.sin(a) * (r - 28));
      }
      const a = a0 + sweep * Math.min(1, v / max);
      x.strokeStyle = '#ff3b30'; x.lineWidth = 4; x.beginPath(); x.moveTo(cx - Math.cos(a) * 10, cy - Math.sin(a) * 10); x.lineTo(cx + Math.cos(a) * (r - 8), cy + Math.sin(a) * (r - 8)); x.stroke();
      x.fillStyle = '#1b1d24'; x.beginPath(); x.arc(cx, cy, 9, 0, Math.PI * 2); x.fill();
    };
    dial(100, 100, 82, info.kmh, 320, 40);
    dial(412, 100, 82, info.rpm * 8, 8, 1, 0.82);
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillStyle = '#ffffff'; x.font = 'bold 58px system-ui, sans-serif'; x.fillText(String(Math.round(info.kmh)), 256, 82);
    x.fillStyle = '#8b90a0'; x.font = '16px system-ui, sans-serif'; x.fillText('km/h', 256, 120);
    x.fillStyle = accent; x.font = 'bold 22px system-ui, sans-serif'; x.fillText(info.gear, 256, 30);
    // health bar
    const hp = Math.max(0, Math.min(1, info.hp));
    x.fillStyle = '#1b1d24'; x.fillRect(196, 148, 120, 12);
    x.fillStyle = hp > 0.6 ? '#4be38a' : hp > 0.3 ? '#ffcf5a' : '#ff3b30'; x.fillRect(196, 148, 120 * hp, 12);
    x.fillStyle = '#8b90a0'; x.font = '13px system-ui, sans-serif'; x.fillText('CAR ' + Math.round(hp * 100) + '%', 256, 175);
    if (hp < 0.35 && (this.frame >> 4) % 2) { x.fillStyle = '#ff3b30'; x.font = 'bold 15px system-ui, sans-serif'; x.fillText('⚠ DAMAGE', 256, 8 + 6); }
    this.cluster.tex.needsUpdate = true;
  }
  drawScreen(info) {
    const { ctx: x, w, h } = this.screen;
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#0d1424'); g.addColorStop(1, '#141b33');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.fillStyle = '#9fb2e6'; x.font = '13px system-ui, sans-serif'; x.textAlign = 'left'; x.textBaseline = 'top';
    x.fillText(info.track || '', 12, 10);
    x.fillStyle = '#ffffff'; x.font = 'bold 30px system-ui, sans-serif'; x.fillText(info.pos || '', 12, 30);
    x.fillStyle = '#9fb2e6'; x.font = '14px system-ui, sans-serif'; x.textAlign = 'right'; x.fillText(info.time || '', w - 12, 36);
    x.fillStyle = '#26304d'; x.fillRect(12, 76, w - 24, 8);
    x.fillStyle = info.accent || '#ff3355'; x.fillRect(12, 76, (w - 24) * Math.min(1, info.progress || 0), 8);
    // music visualiser: bars that grow with the music's intensity
    const bars = 22, bw = (w - 24) / bars;
    for (let i = 0; i < bars; i++) {
      const v = (0.15 + Math.random() * 0.85) * (0.2 + (info.music || 0) * 0.8);
      x.fillStyle = `hsl(${220 + i * 5}, 80%, ${55 + v * 20}%)`;
      x.fillRect(12 + i * bw, h - 12 - v * 52, bw - 3, v * 52);
    }
    x.fillStyle = '#9fb2e6'; x.font = '11px system-ui, sans-serif'; x.textAlign = 'left'; x.fillText('♪ GAPLINE FM', 12, 92);
    this.screen.tex.needsUpdate = true;
  }

  /* cam: pose and state of the car the camera is in. info: gauge values. */
  update(cam, info, dt, night) {
    this.frame++;
    this.paint.color.set(cam.color);
    this.accent.color.set(cam.color);
    this.wheel.rotation.z = -(cam.steer || 0) * 1.6;
    // Wipers: one sweep up and back per cycle.
    const wp = cam.wipe >= 0 ? Math.sin(Math.PI * cam.wipe) : 0;
    for (const w of this.wipers) w.rotation.z = 0.04 + wp * 1.75;
    // Passenger arm and spray.
    this.arm.visible = cam.seat === 'passenger' && cam.arm > 0;
    if (this.arm.visible) { this.arm.position.x = 0.4 + 0.6 * cam.arm; this.arm.rotation.y = 0.25 * cam.arm; this.arm.rotation.z = 0.2 * cam.arm; }
    const sp = this.spray;
    if (this.arm.visible && cam.arm > 0.7) for (let k = 0; k < 3; k++) {
      const i = sp.i = (sp.i + 1) % sp.life.length;
      sp.pos[i * 3] = 1.18; sp.pos[i * 3 + 1] = 1.12; sp.pos[i * 3 + 2] = -0.62;
      sp.vel[i * 3] = 0.6 + Math.random() * 0.8; sp.vel[i * 3 + 1] = 0.8 + Math.random() * 1.2; sp.vel[i * 3 + 2] = 6 + Math.random() * 6;
      sp.life[i] = 0.6;
    }
    for (let i = 0; i < sp.life.length; i++) {
      if (sp.life[i] <= 0) { sp.pos[i * 3 + 1] = -50; continue; }
      sp.life[i] -= dt;
      sp.vel[i * 3 + 1] -= 6 * dt;
      for (let a = 0; a < 3; a++) sp.pos[i * 3 + a] += sp.vel[i * 3 + a] * dt;
    }
    this.sprayPts.geometry.attributes.position.needsUpdate = true;
    // Headlights: on at night, and bright when flashing.
    this.headlight.intensity = (night ? 7 : 0) + (cam.flash || 0) * 40;
    this.glare.material.opacity = Math.min(0.95, cam.glare || 0);

    if (this.glassDirty) this.drawGlass();
    if (this.frame % 3 === 0) this.drawCluster(info);
    if (this.frame % 8 === 0) this.drawScreen(info);

    // Wind streaks: more and faster as you approach top speed.
    const s01 = info.speed01 || 0, op = Math.max(0, Math.min(0.5, (s01 - 0.4) * 1.1));
    this.streaks.material.opacity = op;
    this.streaks.visible = op > 0.01;
    if (this.streaks.visible) {
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
      const speed = (cam.v || 0) * 1.3;
      this.streakData.forEach((st, i) => {
        st.z += speed * dt;
        if (st.z > 2) Object.assign(st, this.newStreak(false));
        e.set(0, 0, st.a + Math.PI / 2); q.setFromEuler(e);
        v.set(Math.cos(st.a) * st.r, Math.sin(st.a) * st.r * 0.75 + 0.3, st.z);
        sc.set(1, 1, st.len * (0.5 + s01 * 3));
        this.streaks.setMatrixAt(i, m.compose(v, q, sc));
      });
      this.streaks.instanceMatrix.needsUpdate = true;
    }
  }

  /* Render the view behind the car into the mirror texture. */
  renderMirror(scene) {
    if (this.frame % 2) return;
    const r = this.renderer;
    r.setRenderTarget(this.mirrorRT);
    r.render(scene, this.mirrorCam);
    r.setRenderTarget(null);
  }
}
