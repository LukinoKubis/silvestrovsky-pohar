import * as THREE from './vendor/three.min.js';
const { OrbitControls } = THREE;
import { TITLE, WINNERS } from './winners.js';

const TAU = Math.PI * 2;
const REPEATS = 3;            // každý nápis je po obvode trikrát, aby bol vždy nejaký vpredu
const BAND_H = 0.46;
const BASE_H = 0.2;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const years = [...WINNERS].sort((a, b) => a.year - b.year);   // najstarší hore, ako na Stanley Cupe
const bandCount = Math.max(5, years.length);
const barrelTop = BASE_H + bandCount * BAND_H;
const bandY = i => barrelTop - (i + 0.5) * BAND_H;

// ---------- zoznam víťazov ----------
document.querySelector('h1').textContent = TITLE;
const buttons = years.map((w, i) => {
  const btn = document.createElement('button');
  btn.setAttribute('aria-pressed', 'false');
  const year = document.createElement('b');
  year.textContent = w.year;
  const names = document.createElement('div');
  for (const n of w.names) names.append(Object.assign(document.createElement('span'), { textContent: n }));
  btn.append(year, names);
  btn.onclick = () => select(selected === i ? -1 : i);
  const li = document.createElement('li');
  li.append(btn);
  document.querySelector('ol').append(li);
  return btn;
});

// ---------- scéna ----------
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true });
} catch (e) {
  document.getElementById('err').style.display = 'block';
  throw e;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
const maxAniso = renderer.capabilities.getMaxAnisotropy();

// Nočná obloha
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false,
  vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `varying vec3 d;void main(){float h=normalize(d).y;
    vec3 c=mix(vec3(.020,.036,.095),vec3(.004,.008,.028),smoothstep(0.,.35,h));
    gl_FragColor=vec4(mix(vec3(.0045,.0075,.02),c,smoothstep(-.03,.02,h)),1.);
    #include <colorspace_fragment>
  }`,
});
scene.add(new THREE.Mesh(new THREE.SphereGeometry(90, 32, 24), skyMat));

// Štúdiové svetlá, ktoré sa odrážajú v striebre
{
  const studio = new THREE.Scene();
  const panel = (color, power, w, h, angle, y, dist = 8) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }));
    m.position.set(Math.sin(angle) * dist, y, Math.cos(angle) * dist);
    m.lookAt(0, 0, 0);
    studio.add(m);
  };
  studio.add(new THREE.Mesh(new THREE.SphereGeometry(20, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'varying vec3 d;void main(){float h=normalize(d).y;gl_FragColor=vec4(mix(vec3(.05,.06,.09),vec3(.34,.38,.47),smoothstep(-.5,.7,h)),1.);}',
  })));
  panel('#ffffff', 2.2, 5, 9, -0.75, 2);
  panel('#dfe9ff', 0.75, 6, 8, 0.25, 2);
  panel('#ffffff', 5, 1, 10, 1.25, 1);
  panel('#ffc47a', 4, 1.6, 9, 2.3, 1);
  panel('#7fa6ff', 3, 2, 9, -2.2, 1);
  panel('#ffffff', 2.5, 7, 7, 0, 9, 1);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(studio, 0.015).texture;
  pmrem.dispose();
}

// ---------- rytie ----------
// draw(ctx, ink, grow) nakreslí motív; z toho vznikne farba (tmavšie ryhy) aj normálová mapa (hĺbka).
function engraved(radius, height, draw) {
  const W = 2048;             // jedna tretina obvodu, textúra sa opakuje
  const H = Math.round(W * height / (TAU * radius / REPEATS));
  const make = () => {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    return [c, c.getContext('2d', { willReadFrequently: true })];
  };
  const [color, cc] = make();
  cc.fillStyle = '#e4e8ee'; cc.fillRect(0, 0, W, H);
  draw(cc, '#3a3f4b', 0, W, H);

  const [depth, dc] = make();
  dc.fillStyle = '#fff'; dc.fillRect(0, 0, W, H);
  draw(dc, '#999', 2.5, W, H);
  draw(dc, '#000', 0, W, H);
  const src = dc.getImageData(0, 0, W, H).data;
  const out = dc.createImageData(W, H);
  const at = (x, y) => src[(Math.min(H - 1, Math.max(0, y)) * W + (x + W) % W) * 4] / 255;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const nx = (at(x - 1, y) - at(x + 1, y)) * 1.1;
    const ny = (at(x, y + 1) - at(x, y - 1)) * 1.1;
    const l = Math.hypot(nx, ny, 1), i = (y * W + x) * 4;
    out.data[i] = (nx / l * 0.5 + 0.5) * 255;
    out.data[i + 1] = (ny / l * 0.5 + 0.5) * 255;
    out.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
    out.data[i + 3] = 255;
  }
  dc.putImageData(out, 0, 0);

  const tex = (c, srgb) => {
    const t = new THREE.CanvasTexture(c);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.repeat.x = REPEATS;
    t.anisotropy = maxAniso;
    return t;
  };
  return new THREE.MeshStandardMaterial({
    metalness: 1, roughness: 0.24, map: tex(color, true), normalMap: tex(depth, false),
  });
}

function text(ctx, str, x, y, size, maxW, ink, grow, spacing = 0.04) {
  ctx.font = `600 ${size}px Barlow`;
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${size * spacing}px`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  ctx.fillStyle = ctx.strokeStyle = ink;
  const cx = x + size * spacing / 2;
  if (grow) { ctx.lineWidth = grow * 2; ctx.strokeText(str, cx, y, maxW); }
  ctx.fillText(str, cx, y, maxW);
}

function star(ctx, x, y, r, ink, grow) {
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * TAU, q = i % 2 ? r * 0.28 : i % 4 ? r * 0.6 : r;
    ctx.lineTo(x + Math.sin(a) * q, y - Math.cos(a) * q);
  }
  ctx.closePath();
  ctx.fillStyle = ctx.strokeStyle = ink;
  if (grow) { ctx.lineWidth = grow * 2; ctx.stroke(); }
  ctx.fill();
}

const drawYear = w => (ctx, ink, grow, W, H) => {
  const line = H * 0.58 / w.names.length, size = Math.min(H * 0.29, line * 0.93);
  text(ctx, String(w.year), W / 2, H * 0.28, H * 0.23, W * 0.8, ink, grow, 0.12);
  w.names.forEach((name, i) => text(ctx, name.toLocaleUpperCase('sk'), W / 2, H * 0.3 + line * (i + 0.9), size, W * 0.8, ink, grow));
  for (const x of [0, W]) star(ctx, x, H / 2, H * 0.13, ink, grow);
};

const drawTitle = (ctx, ink, grow, W, H) => {
  text(ctx, TITLE.toLocaleUpperCase('sk'), W / 2, H * 0.66, H * 0.44, W * 0.8, ink, grow, 0.06);
  for (const x of [0, W]) star(ctx, x, H / 2, H * 0.2, ink, grow);
};

// ---------- tvar pohára ----------
const silver = new THREE.MeshStandardMaterial({ color: '#e4e8ee', metalness: 1, roughness: 0.17, side: THREE.DoubleSide });
const cup = new THREE.Group();

function lathe(points, flute) {
  const g = new THREE.LatheGeometry(points.map(p => new THREE.Vector2(p[0], p[1])), 192);
  if (flute) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const k = 1 + flute(p.getY(i)) * Math.abs(Math.cos(Math.atan2(p.getX(i), p.getZ(i)) * 12));
      p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k);
    }
    g.computeVertexNormals();
    // zahladiť šev tam, kde sa obvod uzatvára
    const n = g.attributes.normal, row = points.length, last = 192 * row;
    for (let j = 0; j < row; j++) {
      const v = new THREE.Vector3(n.getX(j) + n.getX(last + j), n.getY(j) + n.getY(last + j), n.getZ(j) + n.getZ(last + j)).normalize();
      n.setXYZ(j, v.x, v.y, v.z); n.setXYZ(last + j, v.x, v.y, v.z);
    }
  }
  cup.add(new THREE.Mesh(g, silver));
}
function ring(r, y, t = 0.022) {
  const m = new THREE.Mesh(new THREE.TorusGeometry(r, t, 14, 160), silver);
  m.rotation.x = Math.PI / 2; m.position.y = y;
  cup.add(m);
}
function band(r, y, h, material) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 160, 1, true, -TAU / REPEATS / 2), material);
  m.position.y = y;
  cup.add(m);
}
const curve = (pts, n = 40) => new THREE.SplineCurve(pts.map(p => new THREE.Vector2(...p))).getPoints(n).map(v => [v.x, v.y]);

let cupHeight = 0;
function buildCup() {
  // podstavec
  lathe([[0, 0], [1.09, 0], [1.1, 0.02], [1.1, 0.09], [1.085, 0.11]]);
  lathe(curve([[1.085, 0.11], [1.05, 0.13], [1.02, 0.165], [1.0, BASE_H]], 16));
  // prstence s rokmi
  for (let i = 0; i < bandCount; i++) {
    band(1, bandY(i), BAND_H, years[i] ? engraved(1, BAND_H, drawYear(years[i])) : silver);
    ring(1, bandY(i) - BAND_H / 2);
  }
  ring(1, barrelTop, 0.03);
  // rameno
  let y = barrelTop;
  lathe(curve([[1, y], [0.965, y + 0.07], [0.85, y + 0.135], [0.74, y + 0.17], [0.69, y + 0.2]], 32));
  y += 0.2;
  // goliere
  ring(0.69, y, 0.028);
  band(0.68, y + 0.15, 0.3, engraved(0.68, 0.3, drawTitle));
  y += 0.3;
  for (const [r, h] of [[0.6, 0.19], [0.52, 0.17]]) {
    lathe(curve([[r + 0.08, y], [r + 0.06, y + 0.025], [r + 0.01, y + 0.045]], 10));
    ring(r + 0.08, y, 0.024);
    lathe([[r + 0.01, y + 0.045], [r, y + h]]);
    y += h;
  }
  ring(0.52, y, 0.024);
  // krk
  lathe(curve([[0.52, y], [0.44, y + 0.05], [0.34, y + 0.13], [0.3, y + 0.22], [0.32, y + 0.28]], 32));
  ring(0.31, y + 0.27, 0.03);
  y += 0.28;
  // misa: zvonku ryhovaná, hore ohrnutý okraj, vnútro duté
  const b = y;
  const outer = curve([[0.3, b], [0.47, b + 0.06], [0.6, b + 0.2], [0.655, b + 0.4], [0.665, b + 0.62], [0.7, b + 0.76], [0.76, b + 0.82]], 90);
  lathe(outer, v => 0.045 * THREE.MathUtils.smoothstep(v, b, b + 0.08) * (1 - THREE.MathUtils.smoothstep(v, b + 0.24, b + 0.34)));
  ring(0.657, b + 0.43, 0.014);
  ring(0.76, b + 0.82, 0.018);
  lathe(curve([[0.755, b + 0.825], [0.68, b + 0.75], [0.64, b + 0.6], [0.63, b + 0.4], [0.56, b + 0.2], [0.35, b + 0.08], [0, b + 0.05]], 50));
  cupHeight = b + 0.84;

  scene.add(cup);
  // zrkadlový obraz pod leštenou podlahou
  mirror = cup.clone();
  mirror.scale.y = -1;
  scene.add(mirror);
}
let mirror;

const floor = new THREE.Mesh(new THREE.CircleGeometry(89, 64),
  new THREE.MeshBasicMaterial({ color: new THREE.Color(0.0045, 0.0075, 0.02), transparent: true, opacity: 0.8, toneMapped: false }));
floor.rotation.x = -Math.PI / 2;
floor.position.y = -0.002;
scene.add(floor);

// ---------- ohňostroj ----------
const SPARKS = 190, TRAIL = 7;   // každá iskra ťahá krátky chvost
const palette = ['#ffcf70', '#ff6f61', '#7fd1ff', '#c79bff', '#8dffb0', '#fff1d0'];
const flash = new THREE.PointLight('#fff', 0, 0, 0);
scene.add(flash);
const dot = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const x = c.getContext('2d'), g = x.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, '#fff'); g.addColorStop(0.35, '#ffffffb0'); g.addColorStop(1, '#fff0');
  x.fillStyle = g; x.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
})();
const trailShade = new Float32Array(SPARKS * TRAIL * 3).map((_, i) => Math.pow(1 - Math.floor(i / 3) % TRAIL / TRAIL, 1.6));
const bursts = calm ? [] : Array.from({ length: 4 }, (_, i) => {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * TRAIL * 3), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(trailShade, 3));
  const mat = new THREE.PointsMaterial({ size: 0.17, map: dot, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false; pts.visible = false;
  scene.add(pts);
  return { pts, mat, vel: new Float32Array(SPARKS * 3), age: -1 - i * 1.1, life: 2.4 };
});
function launch(b) {
  // vždy niekde na oblohe, kam sa práve pozeráš
  const p = new THREE.Vector3((Math.random() * 2 - 1) * 0.95, 0.15 + Math.random() * 0.75, 0.5).unproject(camera).sub(camera.position).normalize();
  b.pts.position.copy(camera.position).addScaledVector(p, 26);
  b.pts.position.y = Math.max(b.pts.position.y, 2.5);
  b.pts.visible = true;
  b.mat.color.set(palette[Math.random() * palette.length | 0]);
  const speed = 2.2 + Math.random() * 1.6;
  for (let i = 0; i < SPARKS; i++) {
    const v = new THREE.Vector3().randomDirection().multiplyScalar(speed * (0.8 + Math.random() * 0.2));
    v.toArray(b.vel, i * 3);
  }
  flash.position.copy(b.pts.position); flash.color.copy(b.mat.color);
  b.age = 0;
}
function updateBursts(dt) {
  flash.intensity *= Math.exp(-dt * 3);
  for (const b of bursts) {
    const before = b.age;
    b.age += dt;
    if (before < 0) { if (b.age >= 0) { launch(b); flash.intensity = 2.5; } continue; }
    const t = b.age, a = b.pts.geometry.attributes.position;
    for (let j = 0; j < TRAIL; j++) {
      const q = Math.max(0, t - j * 0.035), k = (1 - Math.exp(-1.7 * q)) * 0.9, drop = 0.35 * q * q;
      for (let i = 0; i < SPARKS; i++) a.setXYZ(i * TRAIL + j, b.vel[i * 3] * k, b.vel[i * 3 + 1] * k - drop, b.vel[i * 3 + 2] * k);
    }
    a.needsUpdate = true;
    b.mat.opacity = Math.pow(Math.max(0, 1 - t / b.life), 1.4);
    if (t > b.life) { b.pts.visible = false; b.age = -0.6 - Math.random() * 3; }
  }
}

// ---------- kamera a ovládanie ----------
const controls = new OrbitControls(camera, renderer.domElement);
controls.enablePan = false;
controls.enableDamping = true;
controls.minPolarAngle = 0.5;
controls.maxPolarAngle = Math.PI / 2 - 0.03;

let selected = -1, goal = null, spin = 0;
const sph = new THREE.Spherical(), off = new THREE.Vector3();
const narrow = () => innerWidth <= 760 || innerWidth <= innerHeight;

function view(i) {
  const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  // časť obrazovky, ktorú pohár reálne má (zvyšok je zoznam)
  const usableH = narrow() ? 0.66 : 0.9, usableW = narrow() ? 1 : 0.62;
  if (i < 0) return { y: cupHeight / 2, polar: 1.44, dist: 1 + Math.max(cupHeight / 2 / (tan * usableH), 1.25 / (tan * camera.aspect * usableW)) };
  return { y: bandY(i), polar: 1.42, dist: 1 + Math.max(0.62 / (tan * usableH), 0.98 / (tan * camera.aspect * usableW)) };
}
function select(i) {
  selected = i;
  buttons.forEach((b, j) => b.setAttribute('aria-pressed', j === i));
  document.body.classList.toggle('close', i >= 0);
  goal = view(i);
  if (i >= 0) {
    // natočiť najbližší nápis ku kamere
    const step = TAU / REPEATS, az = controls.getAzimuthalAngle();
    goal.rot = az + Math.round((cup.rotation.y - az) / step) * step;
  }
}
controls.addEventListener('start', () => { goal = null; });

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  if (narrow()) camera.setViewOffset(w, h, 0, h * 0.06, w, h);
  else camera.setViewOffset(w, h, -w * 0.13, 0, w, h);
  camera.updateProjectionMatrix();
  controls.minDistance = 2.2;
  controls.maxDistance = Math.max(22, view(-1).dist * 1.4);
  const v = view(selected);
  controls.target.set(0, v.y, 0);
  camera.position.setFromSphericalCoords(v.dist, v.polar, sph.theta).add(controls.target);
  controls.update();
  if (goal) goal = { ...v, rot: goal.rot };
}

let last = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const k = calm ? 1 : 1 - Math.exp(-dt * 4);
  if (goal) {
    controls.target.y += (goal.y - controls.target.y) * k;
    sph.setFromVector3(off.subVectors(camera.position, controls.target));
    sph.radius += (goal.dist - sph.radius) * k;
    sph.phi += (goal.polar - sph.phi) * k;
    camera.position.setFromSpherical(sph).add(controls.target);
    if (goal.rot !== undefined) cup.rotation.y += (goal.rot - cup.rotation.y) * k;
  }
  controls.update();
  sph.theta = controls.getAzimuthalAngle();
  spin += ((selected < 0 && !calm ? 0.22 : 0) - spin) * Math.min(1, dt * 3);
  cup.rotation.y += spin * dt;
  mirror.rotation.y = cup.rotation.y;
  scene.environmentRotation.y = sph.theta;   // štúdio sa otáča s kamerou, nápis je vždy nasvietený
  updateBursts(dt);
  renderer.render(scene, camera);
}

await Promise.all(['A', 'Š'].map(s => document.fonts.load('600 80px Barlow', s)));
buildCup();
resize();
addEventListener('resize', resize);
renderer.setAnimationLoop(frame);
