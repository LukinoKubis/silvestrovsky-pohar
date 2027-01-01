import * as THREE from './vendor/three.min.js?v=8';
const { OrbitControls } = THREE;
import { TITLE, WINNERS } from './winners.js?v=8';

const TAU = Math.PI * 2;
const REPEATS = 3;            // názov pohára je po obvode trikrát, aby bol vždy nejaký vpredu
const BAND_H = 0.46;
const BASE_H = 0.42;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
// mená v roku podľa abecedy (krstné meno), nevyplnené meno z bodiek ide na koniec
const blank = n => !/\p{L}/u.test(n);
const byName = (a, b) => blank(a) - blank(b) || a.localeCompare(b, 'sk');
const years = WINNERS.map(w => ({ ...w, names: [...w.names].sort(byName) })).sort((a, b) => a.year - b.year);   // najstarší hore
// Pohár má stále päť prstencov. Prvých päť rokov ide zhora nadol, ďalších päť do vedľajšieho
// stĺpca a tak dookola: 3 stĺpce = 15 rokov, potom sa stĺpce zužujú (6 stĺpcov = 30 rokov).
// Každý rok je na pohári práve raz, voľné miesta ostávajú prázdne a čakajú na ďalších víťazov.
const bandCount = 5;
const slots = Math.max(3, Math.ceil(years.length / bandCount));
const ringYears = Array.from({ length: bandCount }, (_, ring) =>
  Array.from({ length: slots }, (_, s) => ring + s * bandCount));   // poradie roka na danom mieste
const barrelTop = BASE_H + bandCount * BAND_H;
const bandR = i => 0.78 + i * 0.075;                          // každý nižší prstenec je o stupienok širší
const baseR = bandR(bandCount - 1);
const bandY = i => barrelTop - (i + 0.5) * BAND_H;

// ---------- zoznam víťazov ----------
for (const line of TITLE) {
  const row = document.createElement('span');
  // písmo nemá vyrovnanú medzeru za ľ/ť/ď, tak ju stiahneme ručne
  for (const part of line.split(/([ľťď](?=\p{L}))/u)) {
    row.append(/^[ľťď]$/.test(part) ? Object.assign(document.createElement('i'), { textContent: part }) : part);
  }
  document.querySelector('h1').append(row, ' ');
}
const buttons = [];
years.forEach((w, i) => {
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
  document.querySelector('ol').prepend(li);   // v zozname je najnovší rok hore
  buttons[i] = btn;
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
  // pás svetiel zdola, aby hral brúsený spodok čaše
  for (let i = -2; i <= 2; i++) panel(i % 2 ? '#ffd9a0' : '#dfe9ff', i % 2 ? 1.6 : 2.6, 1.1, 4, i * 0.55, -5, 6);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(studio, 0.015).texture;
  pmrem.dispose();
}

// ---------- rytie ----------
// draw(ctx, ink, grow) nakreslí motív; z toho vznikne farba (tmavšie ryhy) aj normálová mapa (hĺbka).
// repeat: koľkokrát sa kresba zopakuje po obvode, W: šírka kresby v pixeloch
function engraved(radius, height, draw, metal = '#e4e8ee', ink = '#3a3f4b', repeat = REPEATS, width = 2048) {
  const W = Math.min(width, renderer.capabilities.maxTextureSize);
  const H = Math.round(W * height / (TAU * radius / repeat));
  const make = () => {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    return [c, c.getContext('2d', { willReadFrequently: true })];
  };
  const [color, cc] = make();
  cc.fillStyle = metal; cc.fillRect(0, 0, W, H);
  draw(cc, ink, 0, W, H);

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
    t.repeat.x = repeat;
    t.anisotropy = maxAniso;
    return t;
  };
  return new THREE.MeshStandardMaterial({
    metalness: 1, roughness: 0.24, map: tex(color, true), normalMap: tex(depth, false),
  });
}

function text(ctx, str, x, y, size, maxW, ink, grow, spacing = 0.04, font = '600 {}px Barlow') {
  ctx.font = font.replace('{}', size);
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${size * spacing}px`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  ctx.fillStyle = ctx.strokeStyle = ink;
  const cx = x + size * spacing / 2;
  if (grow) { ctx.lineWidth = grow * 2; ctx.strokeText(str, cx, y, maxW); }
  ctx.fillText(str, cx, y, maxW);
}

// Tri disciplíny Aktivít: 0 kreslenie (ceruzka), 1 pantomíma (maska), 2 rozprávanie (bublina)
function icon(ctx, kind, x, y, r, ink, grow = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  if (kind === 0) {
    ctx.rotate(Math.PI / 4);
    const w = r * 0.3;
    ctx.rect(-w, -r * 1.1, w * 2, r * 0.3);
    ctx.rect(-w, -r * 0.68, w * 2, r * 1.05);
    ctx.moveTo(-w, r * 0.48); ctx.lineTo(w, r * 0.48); ctx.lineTo(0, r * 1.15); ctx.closePath();
  } else if (kind === 1) {
    ctx.moveTo(-r * 0.85, -r * 0.8);
    ctx.quadraticCurveTo(0, -r * 0.5, r * 0.85, -r * 0.8);
    ctx.bezierCurveTo(r * 0.95, r * 0.3, r * 0.55, r * 0.85, 0, r);
    ctx.bezierCurveTo(-r * 0.55, r * 0.85, -r * 0.95, r * 0.3, -r * 0.85, -r * 0.8);
    ctx.closePath();
    for (const q of [-1, 1]) { ctx.moveTo(q * r * 0.4 + r * 0.2, -r * 0.18); ctx.ellipse(q * r * 0.4, -r * 0.18, r * 0.2, r * 0.12, 0, 0, TAU); }
    ctx.moveTo(-r * 0.45, r * 0.22);
    ctx.quadraticCurveTo(0, r * 0.45, r * 0.45, r * 0.22);
    ctx.quadraticCurveTo(0, r * 0.95, -r * 0.45, r * 0.22);
  } else {
    ctx.roundRect(-r, -r * 0.8, r * 2, r * 1.3, r * 0.35);
    ctx.moveTo(-r * 0.5, r * 0.5); ctx.lineTo(r * 0.05, r * 0.5); ctx.lineTo(-r * 0.6, r * 1.05); ctx.closePath();
    for (const q of [-1, 0, 1]) { ctx.moveTo(q * r * 0.5 + r * 0.14, -r * 0.15); ctx.arc(q * r * 0.5, -r * 0.15, r * 0.14, 0, TAU); }
  }
  ctx.fillStyle = ctx.strokeStyle = ink;
  if (grow) { ctx.lineWidth = grow * 2; ctx.stroke(); }
  ctx.fill('evenodd');
  ctx.restore();
}

const drawYear = (w, x, cell, H, ctx, ink, grow) => {
  const line = H * 0.58 / w.names.length, size = Math.min(H * 0.29, line * 0.93);
  text(ctx, String(w.year), x, H * 0.28, H * 0.23, cell * 0.78, ink, grow, 0.12);
  // v úzkych stĺpcoch sa celé meno zmenší, písmená sa nedeformujú
  ctx.font = `600 ${size}px Barlow`;
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${size * 0.04}px`;
  const names = w.names.map(n => n.toLocaleUpperCase('sk'));
  const fit = Math.min(1, cell * 0.78 / Math.max(...names.map(n => ctx.measureText(n).width)));
  names.forEach((n, i) => text(ctx, n, x, H * 0.3 + line * (i + 0.9) - size * (1 - fit) * 0.35, size * fit, cell * 0.8, ink, grow));
};
function ringMaterial(k) {
  const draw = (ctx, ink, grow, W, H) => {
    const cell = W / slots;
    ringYears[k].forEach((i, s) => { if (years[i]) drawYear(years[i], (s + 0.5) * cell, cell, H, ctx, ink, grow); });
    for (let s = 0; s <= slots; s++) icon(ctx, k % 3, s * cell, H / 2, Math.min(H * 0.17, cell * 0.07), ink, grow);
  };
  return engraved(bandR(k), BAND_H, draw, undefined, undefined, 1, slots > 3 ? 6144 : 4096);
}

// Názov pohára: malý prvý riadok, pod ním veľké meno, každé slovo na vlastnom riadku
const DECO = '{}px Limelight';
const drawTitle = (ctx, ink, grow, W, H) => {
  const up = t => t.toLocaleUpperCase('sk'), words = TITLE[1].split(' ');
  text(ctx, up(TITLE[0]), W / 2, H * 0.215, H * 0.125, W * 0.8, ink, grow, 0.08, DECO);
  words.forEach((t, i) => text(ctx, up(t), W / 2, H * (0.3 + 0.62 * (i + 1) / words.length - 0.03), H * 0.61 / words.length, W * 0.8, ink, grow, 0.03, DECO));
  ctx.fillStyle = ink;
  for (const x of [0, W]) for (let i = 0; i < 3; i++) icon(ctx, i, x, H * (0.2 + i * 0.3), H * 0.1, ink, grow);
};

// ---------- tvar pohára ----------
const silver = new THREE.MeshStandardMaterial({ color: '#e4e8ee', metalness: 1, roughness: 0.17, side: THREE.DoubleSide });
const gold = new THREE.MeshStandardMaterial({ color: '#ffc658', metalness: 1, roughness: 0.2, side: THREE.DoubleSide });
const cup = new THREE.Group();

function lathe(points, flute, material = silver) {
  const g = new THREE.LatheGeometry(points.map(p => new THREE.Vector2(p[0], p[1])), 192);
  if (flute) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const k = flute(p.getY(i), Math.atan2(p.getX(i), p.getZ(i)) + Math.PI);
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
  cup.add(new THREE.Mesh(g, material));
}
function ring(r, y, t = 0.022, material = gold) {
  const m = new THREE.Mesh(new THREE.TorusGeometry(r, t, 14, 160), material);
  m.rotation.x = Math.PI / 2; m.position.y = y;
  cup.add(m);
}
function band(r, y, h, material, cells = REPEATS) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 160, 1, true, -TAU / cells / 2), material);
  m.position.y = y;
  cup.add(m);
}
const curve = (pts, n = 40) => new THREE.SplineCurve(pts.map(p => new THREE.Vector2(...p))).getPoints(n).map(v => [v.x, v.y]);

// ---------- herný plán a figúrky ----------
const TILES = 12, PAWNS = ['#e5383b', '#2f7bff', '#2fb35a', '#ffc21a'];
const pawnGeometry = new THREE.LatheGeometry([
  [0, 0], [0.085, 0], [0.09, 0.015], [0.085, 0.035], [0.05, 0.07], [0.032, 0.14], [0.028, 0.165], [0.045, 0.175],
  ...Array.from({ length: 11 }, (_, i) => [Math.sin(2.55 - i * 0.255) * 0.062, 0.222 - Math.cos(i * 0.255 + 0.59) * 0.062]),
].map(p => new THREE.Vector2(Math.max(0, p[0]), p[1])), 32);

function boardMaterial(inner, outer) {
  const S = 2048, c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d'), half = S / 2, k = half / outer;
  x.fillStyle = '#ffc658'; x.fillRect(0, 0, S, S);
  const colors = ['#c62839', '#1d4fb8', '#1f8a4c'];
  for (let i = 0; i < TILES; i++) {
    const a = i * TAU / TILES, w = TAU / TILES / 2 - 0.012, mid = (inner + outer) / 2 * k;
    x.save();
    x.translate(half, half);
    x.rotate(-a);                       // spodok políčka smeruje von, k divákovi
    x.beginPath();
    x.arc(0, 0, (outer - 0.02) * k, Math.PI / 2 - w, Math.PI / 2 + w);
    x.arc(0, 0, (inner + 0.02) * k, Math.PI / 2 + w, Math.PI / 2 - w, true);
    x.closePath();
    x.fillStyle = i ? colors[i % 3] : '#0c1430';
    x.fill();
    if (i) icon(x, i % 3, 0, mid + 40, 92, '#fff');
    else text(x, '12', 0, mid + 105, 190, 300, '#ffc658', 0, 0, DECO);   // polnoc
    x.restore();
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAniso;
  return new THREE.MeshStandardMaterial({ map, roughness: 0.3, metalness: 0.15 });
}

// Figúrky skáču po jednej dookola v smere hodinových ručičiek, takže sa nikdy nestretnú na políčku
const pawnState = PAWNS.map((_, i) => ({ tile: -(i * 3 + 1), hop: 1 }));
let pawns = [], pawnFloor = 0, nextHop = 1.5, turn = 0;
function updatePawns(dt) {
  if (!calm && (nextHop -= dt) < 0) {
    nextHop = 1.1;
    const p = pawnState[turn++ % PAWNS.length];
    p.tile--; p.hop = 0;
  }
  for (const p of pawnState) p.hop = Math.min(1, p.hop + dt / 0.55);
  for (const m of pawns) {
    const i = m.userData.i, p = pawnState[i], e = p.hop * p.hop * (3 - 2 * p.hop);
    const a = (p.tile + 1 - e) * TAU / TILES, rad = 0.74;
    m.position.set(Math.sin(a) * rad, pawnFloor + Math.sin(p.hop * Math.PI) * 0.16, Math.cos(a) * rad);
  }
}

let cupHeight = 0;
function buildCup() {
  // podstavec: dva stupne lešteného dreva so zlatými hranami a strieborná pätka
  const R = baseR, P = R + 0.36;
  const wood = new THREE.MeshStandardMaterial({ color: '#5a2a14', roughness: 0.24, metalness: 0.08, side: THREE.DoubleSide });
  lathe([[0, 0], [P - 0.02, 0], [P, 0.02], [P, 0.15], [P - 0.02, 0.17], [R + 0.19, 0.17]], null, wood);
  ring(P - 0.015, 0.165, 0.02);
  lathe([[R + 0.19, 0.17], [R + 0.19, 0.27], [R + 0.17, 0.29], [R, 0.29]], null, wood);
  ring(R + 0.175, 0.285, 0.018);
  lathe(curve([[R + 0.14, 0.29], [R + 0.09, 0.31], [R + 0.02, 0.35], [R, BASE_H]], 20));
  ring(R, BASE_H, 0.02);
  // stupňovitá veža: päť prstencov s víťazmi
  for (let i = 0; i < bandCount; i++) {
    const r = bandR(i), top = bandY(i) + BAND_H / 2;
    band(r, bandY(i), BAND_H, ringMaterial(i), slots);
    lathe([[i ? bandR(i - 1) : 0.66, top], [r, top]]);
    ring(r, top, 0.02);
  }
  // zlatý bubon s názvom pohára, širší než prstenec pod ním
  const D = 0.86, DH = 0.72;
  let y = barrelTop;
  lathe(curve([[0.74, y], [0.69, y + 0.05], [0.74, y + 0.1], [D, y + 0.13]], 24));
  y += 0.13;
  band(D, y + DH / 2, DH, engraved(D, DH, drawTitle, '#ffc658', '#2a1705'));
  ring(D, y, 0.034, silver);
  y += DH;
  // ochodza okolo presýpacích hodín: herný plán s dvanástimi políčkami ako ciferník
  const B = 0.99;
  lathe(curve([[D, y], [D + 0.02, y + 0.03], [B - 0.02, y + 0.075], [B, y + 0.1]], 20));
  lathe([[B, y + 0.1], [B, y + 0.13], [0, y + 0.13]]);
  y += 0.13;
  ring(B - 0.005, y, 0.024);
  const board = new THREE.Mesh(new THREE.RingGeometry(0.36, B - 0.02, 144, 1), boardMaterial(0.36, B - 0.02));
  board.rotation.x = -Math.PI / 2; board.position.y = y + 0.003;
  cup.add(board);
  pawnFloor = y + 0.004;
  PAWNS.forEach((color, i) => {
    const pawn = new THREE.Mesh(pawnGeometry, new THREE.MeshStandardMaterial({ color, roughness: 0.22, metalness: 0.1 }));
    pawn.name = 'pawn';
    pawn.userData.i = i;
    cup.add(pawn);
  });
  // presýpacie hodiny
  const plate = [[0, 0], [0.33, 0], [0.345, 0.02], [0.33, 0.045], [0, 0.045]];
  lathe(plate.map(([r, h]) => [r, y + h]), null, gold);
  const g = y + 0.045, GH = 0.62;
  const sand = new THREE.MeshStandardMaterial({ color: '#ffb52e', roughness: 0.6, emissive: '#7a4300', emissiveIntensity: 0.35, side: THREE.DoubleSide });
  lathe([[0, g + 0.2], [0.06, g + 0.165], [0.2, g + 0.08], [0.205, g]], null, sand);
  lathe([[0.012, g + GH / 2], [0.085, g + 0.42], [0.155, g + 0.47], [0, g + 0.455]], null, sand);
  lathe([[0.007, g + 0.18], [0.007, g + GH / 2]], null, sand);
  const glass = new THREE.MeshStandardMaterial({ color: '#dcebff', roughness: 0.04, metalness: 0.55, transparent: true, opacity: 0.24, depthWrite: false });
  lathe(curve([[0.215, g], [0.22, g + 0.1], [0.14, g + 0.21], [0.025, g + GH / 2], [0.14, g + 0.41], [0.22, g + 0.52], [0.215, g + GH]], 60), null, glass);
  for (let i = 0; i < 4; i++) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, GH, 12), gold);
    post.position.set(Math.sin(i * TAU / 4) * 0.285, g + GH / 2, Math.cos(i * TAU / 4) * 0.285);
    cup.add(post);
  }
  y = g + GH;
  lathe(plate.map(([r, h]) => [r, y + h]), null, gold);
  // čaša na šampanské, zdola brúsená do 12 plôšok
  const b = y + 0.04;
  const facet = a => { const w = TAU / 12; return Math.cos(w / 2) / Math.cos((a % w) - w / 2); };
  lathe(curve([[0.1, b], [0.14, b + 0.08], [0.38, b + 0.18], [0.66, b + 0.33], [0.82, b + 0.53], [0.87, b + 0.72], [0.89, b + 0.8]], 90),
    (v, a) => THREE.MathUtils.lerp(facet(a), 1, THREE.MathUtils.smoothstep(v, b + 0.5, b + 0.56)));
  ring(0.835, b + 0.56, 0.014);
  ring(0.885, b + 0.8, 0.02);
  lathe(curve([[0.88, b + 0.8], [0.85, b + 0.7], [0.8, b + 0.54], [0.64, b + 0.36], [0.36, b + 0.22], [0, b + 0.18]], 50));
  // šampanské
  const drink = new THREE.Mesh(new THREE.CircleGeometry(0.85, 96), new THREE.MeshStandardMaterial({ color: '#e8a02c', roughness: 0.08, metalness: 0.35 }));
  drink.rotation.x = -Math.PI / 2; drink.position.y = b + 0.69;
  cup.add(drink);
  // zlatý ohňostroj, ktorý z čaše vystreľuje
  const RAYS = 84, origin = new THREE.Vector3(0, b + 0.68, 0);
  const rods = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0095, 0.005, 1, 8), gold, RAYS);
  const beads = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 16, 12), gold, RAYS);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < RAYS; i++) {
    const h = 1 - (i + 0.5) / RAYS * 0.78, a = i * 2.399963, s = Math.sqrt(1 - h * h);
    const dir = new THREE.Vector3(Math.sin(a) * s, h, Math.cos(a) * s), len = [0.92, 0.64, 0.78][i % 3];
    q.setFromUnitVectors(up, dir);
    rods.setMatrixAt(i, m.compose(origin.clone().addScaledVector(dir, len / 2), q, new THREE.Vector3(1, len, 1)));
    beads.setMatrixAt(i, m.compose(origin.clone().addScaledVector(dir, len), q, new THREE.Vector3().setScalar([0.034, 0.02, 0.026][i % 3])));
  }
  cup.add(rods, beads);
  cupHeight = b + 0.68 + 0.95;

  scene.add(cup);
  // zrkadlový obraz pod leštenou podlahou
  mirror = cup.clone();
  mirror.scale.y = -1;
  scene.add(mirror);
  pawns = [cup, mirror].flatMap(g => g.getObjectsByProperty('name', 'pawn'));
}
let mirror;

const floor = new THREE.Mesh(new THREE.CircleGeometry(89, 64),
  new THREE.MeshBasicMaterial({ color: new THREE.Color(0.0045, 0.0075, 0.02), transparent: true, opacity: 0.8, toneMapped: false }));
floor.rotation.x = -Math.PI / 2;
floor.position.y = -0.002;
floor.renderOrder = -1;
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
  const usableH = narrow() ? 0.66 : 0.87, usableW = narrow() ? 1 : 0.62;
  if (i < 0) return { y: cupHeight / 2, polar: 1.36, dist: 1 + Math.max(cupHeight / 2 / (tan * usableH), (baseR + 0.45) / (tan * camera.aspect * usableW)) };
  const ring = i % bandCount, r = bandR(ring);
  const near = slots > 3 ? Math.sin(Math.PI / slots) * 1.25 : 1;   // užší stĺpec = bližšie
  return { y: bandY(ring), polar: 1.42, dist: r + Math.max(0.62 * Math.max(near, 0.6) / (tan * usableH), (r * near + 0.03) / (tan * camera.aspect * usableW)) };
}
function select(i) {
  selected = i;
  buttons.forEach((b, j) => b.setAttribute('aria-pressed', j === i));
  document.body.classList.toggle('close', i >= 0);
  goal = view(i);
  if (i >= 0) {
    // natočiť stĺpec s týmto rokom ku kamere kratšou stranou
    const now = cup.rotation.y, a = controls.getAzimuthalAngle() - Math.floor(i / bandCount) * TAU / slots;
    goal.rot = a + Math.round((now - a) / TAU) * TAU;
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
  controls.minDistance = 1.9;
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
  updatePawns(dt);
  renderer.render(scene, camera);
}

await Promise.all(['A', 'Š'].flatMap(s => ['600 80px Barlow', '80px Limelight'].map(f => document.fonts.load(f, s))));
buildCup();
resize();
addEventListener('resize', resize);
renderer.setAnimationLoop(frame);
