// =============================================================
// C3 BIO — Maquete 3D interativa
// Estilo "clay" arquitetônico: tudo branco, exceto as áreas verdes.
// Ao selecionar um setor ele ganha cor, textura e contorno.
//
// Seções:
//   0. Utilitários e tween
//   1. Setup (renderer, cena, câmera, luzes)
//   2. Geometrias, materiais e kit de construção
//   3. Construtores por tipo de setor
//   4. Setores (montagem, contorno, textura)
//   5. Base, vias, calçadas
//   6. Vida (caminhões, linha de fluxo)
//   7. Câmera (voos)
//   8. Interação (hover, clique, teclado)
//   9. UI (navegador, painel, cards, modal, controles)
//  10. Loop de animação e inicialização
// =============================================================

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { PROJECT, SECTORS, FLOW } from './data.js';

/* =============================================================
   0. UTILITÁRIOS E TWEEN
   ============================================================= */

const $ = (sel, root = document) => root.querySelector(sel);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeInOutCubic = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOutCubic = t => 1 - Math.pow(1 - t, 3);
const nextFrame = () => new Promise(res => requestAnimationFrame(() => res()));
const HALF_PI = Math.PI / 2;

const motionMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
const reduced = () => motionMQ.matches;
/** Duração em segundos, encurtada se o usuário prefere menos movimento. */
const dur = s => (reduced() ? s * 0.25 : s);
const isMobile = () => window.innerWidth < 820;

const fmtInt = n => n.toLocaleString('pt-BR');
const fmtPct = n => n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 2 });

/** PRNG determinístico (mulberry32) — árvores e carros sempre nos mesmos lugares. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Mini biblioteca de tween (sem dependências). Atualizada a cada frame com dt em segundos. */
const Tweens = {
  list: [],
  add({ duration = 1, delay = 0, ease = easeInOutCubic, update, done, key = null }) {
    if (key) this.cancel(key);
    const tw = { t: -delay, duration: Math.max(1e-3, duration), ease, update, done, key, dead: false };
    this.list.push(tw);
    return tw;
  },
  cancel(key) {
    for (const tw of this.list) if (tw.key === key) tw.dead = true;
  },
  step(dt) {
    const snapshot = this.list.slice();
    for (const tw of snapshot) {
      if (tw.dead) continue;
      tw.t += dt;
      if (tw.t < 0) continue;
      const k = Math.min(1, tw.t / tw.duration);
      if (tw.update) tw.update(tw.ease(k), k);
      if (k >= 1) {
        tw.dead = true;
        if (tw.done) tw.done();
      }
    }
    this.list = this.list.filter(tw => !tw.dead);
  },
};

/** Anima uma propriedade numérica de um objeto (cancela a anterior da mesma propriedade). */
function tweenProp(obj, prop, to, duration, { delay = 0, ease = easeInOutCubic, onUpdate } = {}) {
  obj.__tk = obj.__tk || {};
  const key = (obj.__tk[prop] = obj.__tk[prop] || {});
  const from = obj[prop];
  return Tweens.add({
    key, delay, duration, ease,
    update: e => {
      obj[prop] = lerp(from, to, e);
      if (onUpdate) onUpdate(obj[prop]);
    },
  });
}

/* =============================================================
   1. SETUP
   ============================================================= */

const SITE = { w: PROJECT.site.w, d: PROJECT.site.d };
const OFF = { x: SITE.w / 2, z: SITE.d / 2 };        // dados (NW) -> mundo (centro)
const PLINTH_MARGIN = 6;
const PAD_H = 0.3;
const WALK_H = 0.15;
const Y0 = PAD_H;                                    // base dos adereços sobre o pad
const DEFAULT_ACCENT = '#8a93a6';
const FLOW_COLOR = 0x2f80ff;

let renderer, scene, camera, controls, sun;
const canvas = $('#scene');

function setupRenderer() {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  scene = new THREE.Scene();

  camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 4, 3000);
  camera.position.set(260, 200, 280);

  // Ambiente suave (reflexos discretos)
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.3;
  pmrem.dispose();

  // Luzes: hemisférica + direcional com sombra larga e suave + ambiente sutil
  scene.add(new THREE.HemisphereLight(0xffffff, 0xdfe3ea, 1.15));
  scene.add(new THREE.AmbientLight(0xffffff, 0.12));

  sun = new THREE.DirectionalLight(0xffffff, 2.0);
  sun.position.set(-85, 150, 75);
  sun.castShadow = true;
  const size = isMobile() ? 2048 : 4096;
  sun.shadow.mapSize.set(size, size);
  const sc = sun.shadow.camera;
  sc.left = -150; sc.right = 150; sc.top = 120; sc.bottom = -120;
  sc.near = 20; sc.far = 420;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.06;
  sun.shadow.radius = 4;
  scene.add(sun);
  scene.add(sun.target);

  controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.minDistance = 22;
  controls.maxDistance = 1500;
  controls.minPolarAngle = 0.18;
  controls.maxPolarAngle = 1.42;               // nunca vai para baixo do chão
  controls.screenSpacePanning = false;
  controls.rotateSpeed = 0.7;
  controls.zoomSpeed = 0.8;
  controls.panSpeed = 0.7;
  controls.autoRotate = false;
  controls.autoRotateSpeed = (0.06 * 60) / (2 * Math.PI);   // ≈ 0,06 rad/s
}

/* =============================================================
   2. GEOMETRIAS, MATERIAIS E KIT DE CONSTRUÇÃO
   ============================================================= */

const _geo = new Map();
const cached = (key, make) => {
  let g = _geo.get(key);
  if (!g) { g = make(); _geo.set(key, g); }
  return g;
};
/** Geometrias compartilhadas (cache por parâmetros). Todas indexadas, com uv/normal -> mesclagem segura. */
const G = {
  box: (w, h, d) => cached(`b${w}|${h}|${d}`, () => new THREE.BoxGeometry(w, h, d)),
  rbox: (w, h, d, r = 0.25) => cached(`rb${w}|${h}|${d}|${r}`, () => new RoundedBoxGeometry(w, h, d, 3, r)),
  cyl: (rt, rb, h, s = 20) => cached(`c${rt}|${rb}|${h}|${s}`, () => new THREE.CylinderGeometry(rt, rb, h, s)),
  cone: (r, h, s = 10) => cached(`cn${r}|${h}|${s}`, () => new THREE.ConeGeometry(r, h, s)),
  sphere: (r, ws = 20, hs = 12, ps = 0, pl = Math.PI * 2, ts = 0, tl = Math.PI) =>
    cached(`s${r}|${ws}|${hs}|${ps}|${pl}|${ts}|${tl}`, () => new THREE.SphereGeometry(r, ws, hs, ps, pl, ts, tl)),
  capsule: (r, len, cs = 6, rs = 16) => cached(`cp${r}|${len}|${cs}|${rs}`, () => new THREE.CapsuleGeometry(r, Math.max(0.01, len), cs, rs)),
  torus: (r, tube, rs = 6, ts = 28) => cached(`t${r}|${tube}|${rs}|${ts}`, () => new THREE.TorusGeometry(r, tube, rs, ts)),
  ring: (ri, ro, s = 28) => cached(`r${ri}|${ro}|${s}`, () => new THREE.RingGeometry(ri, ro, s, 1)),
};

const _hsl = { h: 0, s: 0, l: 0 };
/** Cor-alvo de um material ao selecionar: mistura com a cor do setor, mais saturada. */
function tintTarget(base, sectorColor, k, dl = 0, sat = 1.12) {
  const c = base.clone().lerp(sectorColor, k);
  c.getHSL(_hsl, THREE.SRGBColorSpace);
  c.setHSL(_hsl.h, clamp(_hsl.s * sat, 0, 1), clamp(_hsl.l + dl, 0, 1), THREE.SRGBColorSpace);
  return c;
}

/** Cor "forte" para a UI (pontos, barras, contornos): versão mais saturada/escura da cor do setor. */
function uiAccent(hex) {
  const c = new THREE.Color(hex);
  c.getHSL(_hsl, THREE.SRGBColorSpace);
  const s = _hsl.s > 0.08 ? Math.min(1, _hsl.s * 1.12 + 0.06) : _hsl.s;
  c.setHSL(_hsl.h, s, Math.min(_hsl.l, 0.6), THREE.SRGBColorSpace);
  return '#' + c.getHexString();
}

/**
 * Kit de construção por setor: cria materiais próprios (tingíveis de forma independente)
 * e acumula geometrias transformadas por material, mesclando tudo em poucos meshes (draw calls baixos).
 */
function createKit(S) {
  const buckets = new Map();       // uuid do material -> { mat, geos }
  const cache = new Map();
  const tmpM = new THREE.Matrix4();
  const tmpQ = new THREE.Quaternion();
  const tmpE = new THREE.Euler();
  const tmpP = new THREE.Vector3();
  const tmpS = new THREE.Vector3();

  /** Material tingível: `base` em repouso, alvo = mistura `k` com a cor do setor. */
  function mat(key, baseHex, k = 0.8, o = {}) {
    if (cache.has(key)) return cache.get(key);
    const base = new THREE.Color(baseHex);
    const target = o.target ? new THREE.Color(o.target) : tintTarget(base, S.color, k, o.dl ?? 0, o.sat ?? 1.12);
    const material = new THREE.MeshStandardMaterial({ color: base.clone(), roughness: o.rough ?? 0.85, metalness: 0 });
    S.mats.push({ mat: material, base, target });
    cache.set(key, material);
    return material;
  }

  /** Adiciona uma geometria compartilhada, com posição/rotação/escala, ao balde do material. */
  function add(geo, material, x = 0, y = 0, z = 0, o = {}) {
    tmpE.set(o.rx || 0, o.ry || 0, o.rz || 0);
    tmpQ.setFromEuler(tmpE);
    tmpP.set(x, y, z);
    tmpS.set(o.sx ?? 1, o.sy ?? 1, o.sz ?? 1);
    tmpM.compose(tmpP, tmpQ, tmpS);
    const g = geo.clone();
    g.applyMatrix4(tmpM);
    let b = buckets.get(material.uuid);
    if (!b) { b = { mat: material, geos: [] }; buckets.set(material.uuid, b); }
    b.geos.push(g);
  }

  /** Mescla cada balde em um Mesh e o adiciona ao grupo do setor. */
  function finalize(group) {
    for (const b of buckets.values()) {
      const merged = mergeGeometries(b.geos, false);
      b.geos.forEach(g => g.dispose());
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, b.mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.sector = S.id;
      group.add(mesh);
      S.pick.push(mesh);
    }
    buckets.clear();
  }

  // Paleta comum (branco em repouso; cores no estado selecionado)
  const m = {
    pad: mat('pad', '#FFFFFF', 0.62, { dl: 0.03 }),
    main: mat('main', '#FFFFFF', 0.95),
    light: mat('light', '#FFFFFF', 0.5, { dl: 0.03 }),
    deep: mat('deep', '#F1F2F5', 1.0, { dl: -0.1, sat: 1.3 }),
    dark: mat('dark', '#A3A9B4', 0.22, { dl: -0.06 }),
    water: mat('water', '#DFE7EC', 0.95, { dl: 0.02, sat: 1.2 }),
  };

  return { mat, add, finalize, m };
}

/* =============================================================
   3. CONSTRUTORES POR TIPO DE SETOR
   Coordenadas locais: origem no centro do setor, y absoluto (pad em 0..0.3).
   ============================================================= */

function addPad(kit, r, mat, h = PAD_H) {
  kit.add(G.box(r.w, h, r.d), mat, r.cx, h / 2, r.cz);
}
function pipeX(kit, mat, x0, x1, y, z, r = 0.2) {
  kit.add(G.cyl(r, r, Math.abs(x1 - x0), 8), mat, (x0 + x1) / 2, y, z, { rz: HALF_PI });
}
function pipeZ(kit, mat, z0, z1, y, x, r = 0.2) {
  kit.add(G.cyl(r, r, Math.abs(z1 - z0), 8), mat, x, y, (z0 + z1) / 2, { rx: HALF_PI });
}
function pipeY(kit, mat, y0, y1, x, z, r = 0.2) {
  kit.add(G.cyl(r, r, y1 - y0, 8), mat, x, (y0 + y1) / 2, z);
}
/** Vaso vertical com tampas abauladas (cápsula) e saia. */
function vesselV(kit, x, z, r, h, y0 = Y0) {
  const { add, m } = kit;
  add(G.capsule(r, h - 2 * r, 6, 18), m.main, x, y0 + 0.5 + h / 2, z);
  add(G.cyl(r * 0.92, r * 0.96, 1.0, 18), m.light, x, y0 + 0.5, z);
}
/** Vaso horizontal (cápsula deitada) sobre selas. axis = 'x' | 'z'. */
function vesselH(kit, x, z, r, L, axis = 'x', saddleH = 1.0) {
  const { add, m } = kit;
  const y = Y0 + saddleH + r * 0.9;
  const o = axis === 'x' ? { rz: HALF_PI } : { rx: HALF_PI };
  add(G.capsule(r, L - 2 * r, 6, 18), m.main, x, y, z, o);
  for (const s of [-0.28, 0.28]) {
    const dx = axis === 'x' ? s * L : 0, dz = axis === 'z' ? s * L : 0;
    const sz = axis === 'x' ? [1.0, saddleH, r * 2 * 0.9] : [r * 2 * 0.9, saddleH, 1.0];
    add(G.box(sz[0], sz[1], sz[2]), m.light, x + dx, Y0 + saddleH / 2, z + dz);
  }
  return y;
}
/** Cerca simples (postes + 2 travessas) ao redor de um retângulo. */
function fence(kit, cx, cz, w, d, h = 1.8, step = 2) {
  const { add, m } = kit;
  const post = G.box(0.12, h, 0.12);
  for (let x = -w / 2; x <= w / 2 + 0.01; x += step) {
    add(post, m.light, cx + x, Y0 + h / 2, cz - d / 2);
    add(post, m.light, cx + x, Y0 + h / 2, cz + d / 2);
  }
  for (let z = -d / 2 + step; z < d / 2 - 0.01; z += step) {
    add(post, m.light, cx - w / 2, Y0 + h / 2, cz + z);
    add(post, m.light, cx + w / 2, Y0 + h / 2, cz + z);
  }
  for (const f of [0.95, 0.5]) {
    add(G.box(w, 0.06, 0.06), m.light, cx, Y0 + h * f, cz - d / 2);
    add(G.box(w, 0.06, 0.06), m.light, cx, Y0 + h * f, cz + d / 2);
    add(G.box(0.06, 0.06, d), m.light, cx - w / 2, Y0 + h * f, cz);
    add(G.box(0.06, 0.06, d), m.light, cx + w / 2, Y0 + h * f, cz);
  }
}
/** Rack de tubulação ao longo de X. */
function rackX(kit, x0, x1, z, h) {
  const { add, m } = kit;
  const n = Math.max(1, Math.round((x1 - x0) / 6));
  for (let i = 0; i <= n; i++) {
    const x = x0 + (i * (x1 - x0)) / n;
    add(G.box(0.4, h, 0.4), m.light, x, Y0 + h / 2, z - 1.1);
    add(G.box(0.4, h, 0.4), m.light, x, Y0 + h / 2, z + 1.1);
    add(G.box(0.3, 0.3, 2.6), m.light, x, Y0 + h, z);
  }
  add(G.box(x1 - x0 + 0.4, 0.3, 0.3), m.light, (x0 + x1) / 2, Y0 + h, z - 1.1);
  add(G.box(x1 - x0 + 0.4, 0.3, 0.3), m.light, (x0 + x1) / 2, Y0 + h, z + 1.1);
  [-0.75, 0, 0.75].forEach((dz, i) => pipeX(kit, i === 1 ? m.deep : m.main, x0, x1, Y0 + h + 0.4, z + dz, 0.25));
}
/** Rack de tubulação ao longo de Z. */
function rackZ(kit, x, z0, z1, h) {
  const { add, m } = kit;
  const n = Math.max(1, Math.round((z1 - z0) / 6));
  for (let i = 0; i <= n; i++) {
    const z = z0 + (i * (z1 - z0)) / n;
    add(G.box(0.4, h, 0.4), m.light, x - 1.1, Y0 + h / 2, z);
    add(G.box(0.4, h, 0.4), m.light, x + 1.1, Y0 + h / 2, z);
    add(G.box(2.6, 0.3, 0.3), m.light, x, Y0 + h, z);
  }
  add(G.box(0.3, 0.3, z1 - z0 + 0.4), m.light, x - 1.1, Y0 + h, (z0 + z1) / 2);
  add(G.box(0.3, 0.3, z1 - z0 + 0.4), m.light, x + 1.1, Y0 + h, (z0 + z1) / 2);
  [-0.75, 0, 0.75].forEach((dx, i) => pipeZ(kit, i === 1 ? m.deep : m.main, z0, z1, Y0 + h + 0.4, x + dx, 0.25));
}
/** Torre de destilação: cápsula alta, saia, plataformas em anel e escada. */
function column(kit, x, z, r, h) {
  const { add, m } = kit;
  add(G.capsule(r, h - 2 * r, 8, 20), m.main, x, Y0 + h / 2 + 0.6, z);
  add(G.cyl(r * 1.08, r * 1.14, 1.2, 20), m.light, x, Y0 + 0.6, z);
  for (const f of [0.3, 0.5, 0.7, 0.88]) {
    const y = Y0 + h * f;
    add(G.ring(r + 0.02, r + 0.95, 28), m.deep, x, y, z, { rx: -HALF_PI });
    add(G.torus(r + 0.95, 0.05, 5, 28), m.deep, x, y + 0.9, z, { rx: HALF_PI });
  }
  add(G.box(0.14, h * 0.9, 0.5), m.deep, x + r + 0.12, Y0 + h * 0.46, z);
  add(G.cyl(0.35, 0.35, 1.4, 10), m.light, x, Y0 + h + 0.6 + r * 0.2 + 0.6, z);
}
/** Trocador de calor: cilindro horizontal com flanges. */
function exchanger(kit, x, z, L = 5.5, r = 0.75) {
  const { add, m } = kit;
  const y = Y0 + 1.3;
  add(G.capsule(r, L - 2 * r, 5, 14), m.main, x, y, z, { rz: HALF_PI });
  for (const s of [-0.3, 0.3]) {
    add(G.cyl(r + 0.08, r + 0.08, 0.22, 14), m.deep, x + s * L, y, z, { rz: HALF_PI });
    add(G.box(0.8, 1.1, 1.2), m.light, x + s * L * 1.1, Y0 + 0.55, z);
  }
  add(G.cyl(0.25, 0.25, 0.9, 8), m.light, x, y + r + 0.35, z);
}
/** Peças de um caminhão (frente em +z). Usado nos caminhões estáticos e nos que circulam. */
function truckParts(tanker = false) {
  const parts = [
    { g: G.box(2.3, 0.35, 9.6), m: 'dark', p: [0, 0.85, 0.4] },
    { g: G.box(2.4, 2.5, 2.5), m: 'cab', p: [0, 0.85 + 0.175 + 1.25, 4.35] },
    { g: G.box(2.0, 0.9, 0.12), m: 'dark', p: [0, 0.85 + 0.175 + 1.7, 5.63] },
  ];
  if (tanker) parts.push({ g: G.capsule(1.3, 5.2, 6, 16), m: 'trailer', p: [0, 0.85 + 0.175 + 1.5, -1.5], o: { rx: HALF_PI } });
  else parts.push({ g: G.box(2.5, 2.8, 7.6), m: 'trailer', p: [0, 0.85 + 0.175 + 1.4, -1.4] });
  for (const x of [-1.2, 1.2]) for (const z of [-3.8, -2.4, 4.3]) {
    parts.push({ g: G.cyl(0.55, 0.55, 0.35, 12), m: 'dark', p: [x, 0.55, z], o: { rz: HALF_PI } });
  }
  return parts;
}
/** Caminhão estático dentro de um kit (rotacionado em torno de Y). */
function addTruckStatic(kit, mats, x, y, z, ry = 0, tanker = false) {
  const c = Math.cos(ry), s = Math.sin(ry);
  for (const part of truckParts(tanker)) {
    const [lx, ly, lz] = part.p;
    const o = Object.assign({}, part.o, { ry });
    kit.add(part.g, mats[part.m], x + lx * c + lz * s, y + ly, z - lx * s + lz * c, o);
  }
}

/* ---------- 3.1 Prédio (administração e laboratórios) ---------- */
function buildBuilding(kit, S) {
  const { add, m } = kit;
  const R = S.local[0];
  addPad(kit, R, m.pad);

  const A = { x: -4.5, z: -1.5, w: 13, d: 7.5, h: 5 };
  const B = { x: 6, z: 1.2, w: 8, d: 6, h: 3.2 };
  for (const v of [A, B]) {
    add(G.box(v.w, v.h, v.d), m.main, v.x, Y0 + v.h / 2, v.z);
    add(G.box(v.w + 0.4, 0.22, v.d + 0.4), m.light, v.x, Y0 + v.h + 0.11, v.z);
  }
  // Faixas de janela (caixas finas escuras)
  for (const y of [1.5, 3.5]) {
    add(G.box(A.w - 1.6, 0.9, 0.08), m.dark, A.x, Y0 + y, A.z + A.d / 2 + 0.02);
    add(G.box(A.w - 1.6, 0.9, 0.08), m.dark, A.x, Y0 + y, A.z - A.d / 2 - 0.02);
    add(G.box(0.08, 0.9, A.d - 1.6), m.dark, A.x - A.w / 2 - 0.02, Y0 + y, A.z);
  }
  add(G.box(B.w - 1.4, 0.9, 0.08), m.dark, B.x, Y0 + 1.5, B.z + B.d / 2 + 0.02);
  add(G.box(0.08, 0.9, B.d - 1.4), m.dark, B.x + B.w / 2 + 0.02, Y0 + 1.5, B.z);
  // Entrada + marquise
  add(G.box(1.6, 2.2, 0.1), m.dark, B.x - 1.5, Y0 + 1.1, B.z + B.d / 2 + 0.03);
  add(G.box(4, 0.16, 1.8), m.deep, B.x - 1.5, Y0 + 2.6, B.z + B.d / 2 + 0.9);
  add(G.cyl(0.07, 0.07, 2.6, 6), m.light, B.x - 3.3, Y0 + 1.3, B.z + B.d / 2 + 1.7);
  add(G.cyl(0.07, 0.07, 2.6, 6), m.light, B.x + 0.3, Y0 + 1.3, B.z + B.d / 2 + 1.7);
  // Unidades de cobertura
  add(G.box(1.9, 0.9, 1.4), m.light, A.x - 2.5, Y0 + A.h + 0.22 + 0.45, A.z + 0.5);
  add(G.box(1.9, 0.9, 1.4), m.light, A.x + 2, Y0 + A.h + 0.22 + 0.45, A.z - 0.8);
  add(G.cyl(0.45, 0.45, 0.8, 12), m.deep, A.x + 4, Y0 + A.h + 0.22 + 0.4, A.z + 1);
  add(G.box(1.5, 0.7, 1.2), m.light, B.x + 1, Y0 + B.h + 0.22 + 0.35, B.z - 0.5);
  // Calçada de acesso
  add(G.box(1.8, 0.04, 3.6), m.light, B.x - 1.5, Y0 + 0.02, B.z + B.d / 2 + 2.4);
  // Floreiras arredondadas
  for (const x of [-9, -7.4, -5.8]) add(G.rbox(1.2, 0.7, 1.2, 0.3), m.light, x, Y0 + 0.35, A.z + A.d / 2 + 1.4);
}

/* ---------- 3.2 Processos ---------- */
function buildProcess(kit, S) {
  const { add, m } = kit;
  const R = S.local[0];
  addPad(kit, R, m.pad);

  // Racks de tubulação
  rackX(kit, -21, 21, 2, 4.6);
  rackZ(kit, -11, 3.6, 16, 4.6);

  // Reator horizontal R-201 sobre selas
  vesselH(kit, -17, -12, 1.6, 9, 'x', 1.2);
  for (const dx of [-2.4, 0, 2.4]) add(G.cyl(1.68, 1.68, 0.25, 20), m.deep, -17 + dx, Y0 + 1.2 + 1.44, -12, { rz: HALF_PI });
  add(G.cyl(0.4, 0.4, 1.0, 10), m.light, -17, Y0 + 1.2 + 1.44 + 1.6 + 0.4, -12);

  // Colunas de destilação T-201 (22 m) e T-202 (18 m)
  column(kit, 2, -12, 1.5, 22);
  column(kit, 9, -12, 1.3, 18);
  pipeX(kit, m.deep, 2.9, 8.2, Y0 + 17.2, -12, 0.2);

  // Vasos verticais
  vesselV(kit, 16, -13, 1.2, 5.5);
  vesselV(kit, 20.5, -13, 1.1, 5);
  vesselV(kit, 18.2, -7, 1.0, 4);
  // Risers de tubulação ligando rack, reator e colunas
  pipeZ(kit, m.main, -10.5, 1.1, Y0 + 5.0, 2, 0.18);
  pipeZ(kit, m.main, -10.5, 1.1, Y0 + 5.0, 9, 0.18);
  pipeZ(kit, m.main, -10.4, 1.1, Y0 + 5.0, -17, 0.18);
  pipeZ(kit, m.main, -11, 1.1, Y0 + 5.0, 16, 0.18);

  // Trocadores de calor
  [[-17, 8], [-17, 11.5], [-17, 15], [-6, 9], [-6, 13]].forEach(([x, z]) => exchanger(kit, x, z, x < -10 ? 6 : 5, 0.75));

  // Compressor C-201 (skid)
  add(G.box(4.2, 0.4, 2.4), m.light, 8, Y0 + 0.2, 11);
  add(G.cyl(0.65, 0.65, 1.9, 14), m.deep, 6.8, Y0 + 1.15, 11, { rz: HALF_PI });
  add(G.box(1.9, 1.5, 1.7), m.main, 9.3, Y0 + 1.15, 11);
  // Bombas
  for (const x of [-2, 0.5, 3]) {
    add(G.box(1.4, 0.7, 0.9), m.main, x, Y0 + 0.5, 6);
    add(G.cyl(0.35, 0.35, 0.9, 12), m.deep, x + 0.2, Y0 + 1.0, 6);
  }
  // Sala de controle
  add(G.box(7, 3.5, 5), m.main, 18, Y0 + 1.75, 13);
  add(G.box(7.5, 0.25, 5.5), m.light, 18, Y0 + 3.5 + 0.12, 13);
  add(G.box(5.8, 0.9, 0.08), m.dark, 18, Y0 + 2.0, 13 + 2.52);
  add(G.box(0.08, 0.9, 3.8), m.dark, 18 - 3.52, Y0 + 2.0, 13);
  add(G.box(1.6, 0.8, 1.2), m.light, 19.5, Y0 + 3.5 + 0.25 + 0.4, 12.5);
}

/* ---------- 3.3 Armazenamento de gás (H₂) ---------- */
function buildGas(kit, S) {
  const { add, m } = kit;
  const R = S.local[0];
  addPad(kit, R, m.pad);

  // 5 vasos horizontais (cápsulas) em selas
  const zs = [-10, -5, 0, 5, 10];
  for (const z of zs) {
    const y = vesselH(kit, -5, z, 1.5, 14, 'x', 1.1);
    for (const dx of [-3, 3]) add(G.cyl(1.58, 1.58, 0.2, 18), m.deep, -5 + dx, y, z, { rz: HALF_PI });
    add(G.cyl(0.28, 0.28, 0.9, 8), m.light, -5, y + 1.5 + 0.35, z);
    // ramal do coletor
    pipeX(kit, m.main, -14, -12, Y0 + 1.0, z, 0.18);
    // ramal para o skid
    pipeX(kit, m.main, 2.1, 8.5, Y0 + 2.9, z, 0.14);
  }
  // Coletor (header)
  pipeZ(kit, m.deep, -10, 10, Y0 + 1.0, -14, 0.3);
  pipeZ(kit, m.deep, -10, 10, Y0 + 2.9, 8.5, 0.28);

  // EMRP (skid de regulagem) e estação de regulagem
  add(G.box(5, 2.4, 3), m.main, 12, Y0 + 1.2, -6);
  add(G.box(5.4, 0.2, 3.4), m.light, 12, Y0 + 2.5, -6);
  add(G.box(4, 2.0, 2.6), m.main, 12, Y0 + 1.0, 4);
  add(G.box(4.4, 0.2, 3), m.light, 12, Y0 + 2.1, 4);
  for (const [x, z] of [[10.8, -6], [13.2, -6], [12, 4]]) add(G.cyl(0.35, 0.35, 1.2, 10), m.deep, x, Y0 + 3.1, z);

  // Bollards perimetrais
  const bol = G.cyl(0.15, 0.15, 0.9, 8);
  const ix = R.w / 2 - 1.3, iz = R.d / 2 - 1.3;
  for (let x = -ix; x <= ix + 0.01; x += 3) {
    add(bol, m.light, x, Y0 + 0.45, -iz);
    add(bol, m.light, x, Y0 + 0.45, iz);
  }
  for (let z = -iz + 3; z < iz - 0.01; z += 3) {
    add(bol, m.light, -ix, Y0 + 0.45, z);
    add(bol, m.light, ix, Y0 + 0.45, z);
  }
}

/* ---------- 3.4 Tanques (glicerol / PG) ---------- */
function buildTanks(kit, S) {
  const { add, m } = kit;
  const R = S.local[0];
  const n = S.data.tanks;
  addPad(kit, R, m.pad);

  const cols = n > 3 ? 2 : n;
  const rows = Math.ceil(n / cols);
  const cellW = Math.min(14, (R.w * (n > 3 ? 0.55 : 0.62)) / cols);
  const cellD = Math.min(14, (R.d - (n > 3 ? 5 : 6)) / rows);
  const r = Math.min(cellW, cellD) / 2 - 1.0;
  const h = 7 + r * 0.35;
  const bundW = cols * cellW, bundD = rows * cellD;
  const x0 = R.cx - R.w / 2 + 2.5;
  const zc = R.cz;

  // Bacia de contenção (bund)
  add(G.box(bundW, 0.08, bundD), m.light, x0 + bundW / 2, Y0 + 0.04, zc);
  const t = 0.45, wh = 1.0;
  add(G.box(bundW, wh, t), m.main, x0 + bundW / 2, Y0 + wh / 2, zc - bundD / 2 + t / 2);
  add(G.box(bundW, wh, t), m.main, x0 + bundW / 2, Y0 + wh / 2, zc + bundD / 2 - t / 2);
  add(G.box(t, wh, bundD), m.main, x0 + t / 2, Y0 + wh / 2, zc);
  add(G.box(t, wh, bundD), m.main, x0 + bundW - t / 2, Y0 + wh / 2, zc);

  // Tanques verticais com teto abaulado
  for (let i = 0; i < n; i++) {
    const c = i % cols, rw = Math.floor(i / cols);
    const cx = x0 + (c + 0.5) * cellW;
    const cz = zc - bundD / 2 + (rw + 0.5) * cellD;
    const yb = Y0 + 0.08;
    add(G.cyl(r + 0.35, r + 0.35, 0.3, 32), m.light, cx, yb + 0.15, cz);
    add(G.cyl(r, r, h, 32), m.main, cx, yb + h / 2, cz);
    add(G.sphere(r, 32, 8, 0, Math.PI * 2, 0, HALF_PI), m.main, cx, yb + h, cz, { sy: 0.16 });
    add(G.torus(r, 0.12, 6, 32), m.light, cx, yb + h, cz, { rx: HALF_PI });
    for (const f of [0.33, 0.66]) add(G.cyl(r + 0.08, r + 0.08, 0.2, 32), m.light, cx, yb + h * f, cz);
    add(G.cyl(0.9, 0.9, 0.4, 16), m.deep, cx, yb + h + r * 0.16 + 0.15, cz);
    const a = 0.9;
    add(G.cyl(0.08, 0.08, h, 6), m.deep, cx + (r + 0.12) * Math.cos(a), yb + h / 2, cz + (r + 0.12) * Math.sin(a));
    add(G.cyl(0.3, 0.3, 1.6, 10), m.deep, cx - r - 0.7, yb + 0.9, cz, { rz: HALF_PI });
  }

  // Skid de bombas fora da bacia
  const px = x0 + bundW + 1.6;
  add(G.box(2.6, 0.5, 4.5), m.light, px, Y0 + 0.25, zc);
  for (const dz of [-1.3, 0, 1.3]) {
    add(G.box(1.1, 0.7, 0.8), m.main, px, Y0 + 0.85, zc + dz);
    add(G.cyl(0.3, 0.3, 0.8, 10), m.deep, px, Y0 + 1.4, zc + dz);
  }
  pipeX(kit, m.deep, x0 + bundW - 1, px, Y0 + 0.9, zc, 0.15);

  // Baia de carregamento coberta
  const bayRight = R.w / 2 - 1.5;
  const bayLeft = px + 2.6;
  const bayW = Math.min(9, bayRight - bayLeft);
  const bx = (bayLeft + bayRight) / 2;
  const bd = Math.min(14, R.d - 4);
  const roofY = Y0 + 5.2;
  add(G.box(bayW, 0.03, bd), m.light, bx, Y0 + 0.02, zc);
  for (const sx of [-1, 1]) add(G.box(0.12, 0.03, bd - 1), m.dark, bx + sx * (bayW / 2 - 1.6), Y0 + 0.04, zc);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    add(G.box(0.35, 5.2, 0.35), m.light, bx + sx * (bayW / 2 - 0.3), Y0 + 2.6, zc + sz * (bd / 2 - 0.4));
  }
  add(G.box(bayW + 0.6, 0.3, bd + 0.6), m.main, bx, roofY + 0.15, zc);
  add(G.box(bayW + 0.6, 0.14, 0.18), m.deep, bx, roofY + 0.37, zc - bd / 2 - 0.3);
  // Braço de carregamento
  add(G.cyl(0.14, 0.14, 3.8, 8), m.deep, bx + bayW / 2 - 1.1, Y0 + 1.9, zc - 1.5);
  add(G.cyl(0.14, 0.14, 2.0, 8), m.deep, bx + bayW / 2 - 2.0, Y0 + 3.8, zc - 1.5, { rz: HALF_PI });

  // Caminhão estacionado na baia
  const mats = { cab: m.light, trailer: m.main, dark: m.dark };
  addTruckStatic(kit, mats, bx - 0.4, Y0, zc - 0.3, Math.PI, true);
}

/* ---------- 3.5 Utilidades ---------- */
function buildUtilities(kit, S) {
  const { add, m } = kit;
  const R = S.local[0];
  addPad(kit, R, m.pad);

  // Torres de resfriamento: 3 células sobre bacia comum
  const cw = 8.5, ch = 6, cz = -7;
  add(G.box(26.4, 0.5, 9.2), m.light, -10.9, Y0 + 0.25, cz);
  for (let i = 0; i < 3; i++) {
    const cx = -19.4 + i * 8.7;
    add(G.box(cw - 0.3, ch, 8), m.main, cx, Y0 + 0.5 + ch / 2, cz);
    // Venezianas escuras
    add(G.box(6.4, 3.6, 0.08), m.dark, cx, Y0 + 3.0, cz + 4.02);
    add(G.box(6.4, 3.6, 0.08), m.dark, cx, Y0 + 3.0, cz - 4.02);
    // Chaminé do ventilador
    add(G.cyl(2.9, 3.0, 1.3, 24), m.light, cx, Y0 + 0.5 + ch + 0.65, cz);
    add(G.cyl(2.4, 2.4, 0.1, 24), m.dark, cx, Y0 + 0.5 + ch + 1.32, cz);
    add(G.box(4.6, 0.08, 0.55), m.deep, cx, Y0 + 0.5 + ch + 1.4, cz, { ry: 0.5 });
    add(G.box(4.6, 0.08, 0.55), m.deep, cx, Y0 + 0.5 + ch + 1.4, cz, { ry: 0.5 + 2.1 });
    add(G.cyl(0.35, 0.35, 0.3, 12), m.deep, cx, Y0 + 0.5 + ch + 1.5, cz);
  }
  // Casa de bombas
  add(G.box(8, 3.2, 4), m.main, -14, Y0 + 1.6, 1);
  add(G.box(8.4, 0.2, 4.4), m.light, -14, Y0 + 3.3, 1);
  add(G.box(6, 0.8, 0.08), m.dark, -14, Y0 + 1.9, 3.03);
  pipeZ(kit, m.deep, -3, -1, Y0 + 0.9, -14, 0.25);

  // Caldeira e chaminé
  add(G.box(12, 6.2, 9), m.main, 13, Y0 + 3.1, -6.5);
  add(G.box(12.4, 0.25, 9.4), m.light, 13, Y0 + 6.2 + 0.12, -6.5);
  add(G.box(8.6, 1.0, 0.08), m.dark, 13, Y0 + 3.6, -6.5 + 4.52);
  add(G.box(8.6, 1.0, 0.08), m.dark, 13, Y0 + 1.8, -6.5 + 4.52);
  add(G.cyl(0.7, 1.0, 17, 20), m.main, 21.6, Y0 + 8.5, -8);
  for (const f of [0.35, 0.65, 0.92]) add(G.cyl(0.78, 0.78, 0.4, 20), m.deep, 21.6, Y0 + 17 * f, -8);
  add(G.box(3, 2, 2.2), m.light, 19.8, Y0 + 1, -8);
  // Desaerador e vasos de tratamento de água
  add(G.capsule(1.2, 4, 5, 14), m.main, 12, Y0 + 2.0, 2.6, { rz: HALF_PI });
  for (const dx of [-2.2, 2.2]) add(G.box(0.8, 1.1, 2.0), m.light, 12 + dx, Y0 + 0.55, 2.6);
  vesselV(kit, -2, 8, 1.7, 4.6);
  vesselV(kit, 3, 8, 1.7, 4.6);
  add(G.box(5, 2.4, 3), m.main, 9, Y0 + 1.2, 8.5);
  pipeX(kit, m.deep, -2, 3, Y0 + 1.2, 8, 0.15);

  // Subestação cercada com transformadores
  add(G.box(9, 0.08, 7), m.light, -18, Y0 + 0.04, 7.5);
  fence(kit, -18, 7.5, 9, 7, 1.8, 1.5);
  for (const x of [-20.2, -15.8]) {
    add(G.box(3, 2.4, 2.2), m.main, x, Y0 + 1.4, 7.5);
    add(G.box(0.5, 1.8, 1.9), m.light, x + 1.8, Y0 + 1.4, 7.5);
    add(G.box(0.5, 1.8, 1.9), m.light, x - 1.8, Y0 + 1.4, 7.5);
    for (const dx of [-0.8, 0, 0.8]) add(G.cyl(0.14, 0.14, 0.8, 8), m.deep, x + dx, Y0 + 2.6 + 0.4, 7.5);
  }
}

/* ---------- 3.6 ETE ---------- */
function buildETE(kit, S) {
  const { add, m } = kit;
  const R = S.local[0];
  addPad(kit, R, m.pad);

  /** Tanque retangular rebaixado: paredes + superfície d'água abaixo da borda. */
  const basin = (cx, cz, w, d, hgt = 1.4) => {
    const t = 0.45;
    add(G.box(w, hgt, t), m.main, cx, Y0 + hgt / 2, cz - d / 2 + t / 2);
    add(G.box(w, hgt, t), m.main, cx, Y0 + hgt / 2, cz + d / 2 - t / 2);
    add(G.box(t, hgt, d - 2 * t), m.main, cx - w / 2 + t / 2, Y0 + hgt / 2, cz);
    add(G.box(t, hgt, d - 2 * t), m.main, cx + w / 2 - t / 2, Y0 + hgt / 2, cz);
    add(G.box(w - 2 * t, hgt - 0.3, d - 2 * t), m.water, cx, Y0 + (hgt - 0.3) / 2, cz);
  };
  const zb = -3;
  basin(-19.5, zb, 7, 8);        // equalização
  basin(-12.7, zb, 6.4, 8);      // neutralização
  basin(-2.8, zb, 13, 8);        // reator biológico (aeróbio)
  // Aeradores superficiais
  for (const dx of [-4, -1.3, 1.4, 4]) {
    add(G.cyl(0.55, 0.55, 0.22, 14), m.deep, -2.8 + dx, Y0 + 1.15, zb - 1.6);
    add(G.cyl(0.55, 0.55, 0.22, 14), m.deep, -2.8 + dx, Y0 + 1.15, zb + 1.6);
  }

  // Decantador circular (clarificador)
  const ccx = 9.6, ccz = zb;
  add(G.cyl(4.8, 4.8, 1.0, 36), m.main, ccx, Y0 + 0.5, ccz);
  add(G.cyl(4.35, 4.35, 1.05, 36), m.water, ccx, Y0 + 0.525, ccz);
  add(G.torus(4.55, 0.24, 8, 40), m.main, ccx, Y0 + 1.02, ccz, { rx: HALF_PI });
  add(G.box(9.4, 0.18, 0.55), m.light, ccx, Y0 + 1.5, ccz);
  add(G.cyl(0.5, 0.5, 1.6, 14), m.deep, ccx, Y0 + 0.8, ccz);

  // Tanque final
  basin(20, zb, 5.6, 6.6, 1.3);

  // Casa do filtro-prensa (telhado inclinado)
  add(G.box(9, 3.6, 4.6), m.main, -17, Y0 + 1.8, 6.4);
  add(G.box(9.6, 0.25, 5.2), m.light, -17, Y0 + 3.6 + 0.3, 6.4, { rz: 0.07 });
  add(G.box(3, 2.4, 0.08), m.dark, -17, Y0 + 1.3, 6.4 + 2.32);
  add(G.box(3, 1.2, 1.6), m.deep, -10.2, Y0 + 0.6, 6.8);   // caçamba de lodo
  // Casa de sopradores
  add(G.box(5, 3, 3.4), m.main, 4, Y0 + 1.5, 7);
  add(G.box(5.4, 0.2, 3.8), m.light, 4, Y0 + 3.1, 7);
  add(G.box(3.4, 0.8, 0.08), m.dark, 4, Y0 + 1.7, 7 + 1.72);
  // Tubulações de interligação
  pipeX(kit, m.deep, -21, 15, Y0 + 0.5, 2.2, 0.2);
  pipeX(kit, m.main, -23.4, -22.9, Y0 + 0.9, zb, 0.25);
  pipeX(kit, m.main, 22.8, 24.2, Y0 + 0.9, zb, 0.25);
  for (const x of [-19.5, -12.7, -2.8, 9.6]) pipeZ(kit, m.main, -0.5, 2.2, Y0 + 0.5, x, 0.14);
}

/* ---------- 3.7 Áreas verdes ---------- */
function buildGreen(kit, S) {
  const { add, mat } = kit;
  const ground = mat('ground', '#A6D97A', 0, { target: '#8CCB5C' });
  const greens = [
    mat('g1', '#82C45E', 0, { target: '#69B83C' }),
    mat('g2', '#92D069', 0, { target: '#7BC650' }),
    mat('g3', '#70B352', 0, { target: '#5DA83A' }),
  ];
  const trunk = mat('trunk', '#E8E3DA', 0, { target: '#C7B49A' });
  const rand = mulberry32(20261207);
  const GH = 0.4;

  const totalArea = S.local.reduce((a, r) => a + r.w * r.d, 0);
  const placed = [];
  S.local.forEach(r => {
    add(G.box(r.w, GH, r.d), ground, r.cx, GH / 2, r.cz);
    const n = Math.round((40 * r.w * r.d) / totalArea);
    let tries = 0;
    while (placed.filter(p => p.rect === r).length < n && tries++ < 400) {
      const x = r.cx + (rand() - 0.5) * (r.w - 4);
      const z = r.cz + (rand() - 0.5) * (r.d - 4);
      if (placed.some(p => (p.x - x) ** 2 + (p.z - z) ** 2 < 3.6 * 3.6)) continue;
      placed.push({ x, z, rect: r });
      const s = 0.8 + rand() * 0.5;
      const type = Math.floor(rand() * 3);
      const fol = greens[Math.floor(rand() * greens.length)];
      const o = { sx: s, sy: s, sz: s };
      if (type === 0) {            // pinheiro estilizado: dois cones empilhados
        add(G.cyl(0.14, 0.2, 1.0, 6), trunk, x, GH + 0.5 * s, z, o);
        add(G.cone(1.7, 3.2, 10), fol, x, GH + (1.0 + 1.5) * s, z, o);
        add(G.cone(1.25, 2.6, 10), fol, x, GH + (1.0 + 3.0) * s, z, o);
      } else if (type === 1) {     // cápsula alta
        add(G.cyl(0.14, 0.2, 1.2, 6), trunk, x, GH + 0.6 * s, z, o);
        add(G.capsule(1.15, 2.2, 5, 12), fol, x, GH + (1.2 + 1.1 + 1.15) * s, z, o);
      } else {                     // copa arredondada
        add(G.cyl(0.15, 0.22, 1.2, 6), trunk, x, GH + 0.6 * s, z, o);
        add(G.sphere(1.5, 14, 10), fol, x, GH + (1.2 + 1.3) * s, z, Object.assign({}, o, { sy: s * 0.9 }));
      }
    }
    // Arbustos baixos
    const nb = Math.round(n * 0.5);
    for (let i = 0; i < nb; i++) {
      const x = r.cx + (rand() - 0.5) * (r.w - 2);
      const z = r.cz + (rand() - 0.5) * (r.d - 2);
      if (placed.some(p => (p.x - x) ** 2 + (p.z - z) ** 2 < 2.2 * 2.2)) continue;
      const s = 0.6 + rand() * 0.5;
      add(G.sphere(1, 10, 8), greens[1 + (i % 2)], x, GH + 0.35 * s, z, { sx: s, sy: s * 0.7, sz: s });
    }
  });
}

/* ---------- 3.8 Estacionamento e acesso ---------- */
function buildParking(kit, S) {
  const { add, mat, m } = kit;
  const R = S.local[0];
  addPad(kit, R, m.pad);

  const line = mat('line', '#C9CDD4', 0.55, { dl: -0.1 });
  const carA = mat('carA', '#FFFFFF', 0.9);
  const carB = mat('carB', '#F4F5F7', 0.65, { dl: -0.04 });
  const stall = 2.6;
  const zStart = -26;
  const nStalls = 20;

  // Linhas das vagas: coluna A (oeste) e colunas B/C (costas com costas)
  for (let i = 0; i <= nStalls; i++) {
    const z = zStart + i * stall;
    add(G.box(5, 0.03, 0.12), line, -11.5, Y0 + 0.02, z);
    add(G.box(10, 0.03, 0.12), line, 2, Y0 + 0.02, z);
  }
  add(G.box(0.12, 0.03, nStalls * stall), line, -14, Y0 + 0.02, 0);
  add(G.box(0.12, 0.03, nStalls * stall), line, 2, Y0 + 0.02, 0);
  add(G.box(0.12, 0.03, nStalls * stall), line, 7, Y0 + 0.02, 0);
  // Faixas de pedestre
  for (let k = 0; k < 6; k++) add(G.box(0.5, 0.03, 4), line, -8.2 + k * 1.0, Y0 + 0.02, 14);

  // Carros: blocos arredondados em vagas sorteadas (sementes fixas)
  const slots = [];
  for (let i = 0; i < nStalls; i++) {
    const z = zStart + (i + 0.5) * stall;
    slots.push([-11.5, z], [-0.5, z], [4.5, z]);
  }
  const rand = mulberry32(777);
  for (let i = slots.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [slots[i], slots[j]] = [slots[j], slots[i]];
  }
  slots.slice(0, 11).forEach(([x, z], i) => {
    const body = i % 2 ? carA : carB;
    const off = (rand() - 0.5) * 0.5;
    add(G.rbox(4.1, 0.75, 1.8, 0.3), body, x + off, Y0 + 0.55, z);
    add(G.rbox(2.1, 0.6, 1.55, 0.25), m.dark, x + off - 0.2, Y0 + 1.15, z);
  });

  // Guarita com cancela
  add(G.box(2.6, 2.8, 2.6), m.main, 11, Y0 + 1.4, -23);
  add(G.box(3.1, 0.18, 3.1), m.light, 11, Y0 + 2.9, -23);
  add(G.box(2.0, 0.8, 0.08), m.dark, 11, Y0 + 1.8, -23 + 1.32);
  add(G.box(0.3, 1.0, 0.3), m.deep, 8.4, Y0 + 0.5, -20.8);
  add(G.box(4.4, 0.14, 0.14), m.deep, 10.6, Y0 + 0.95, -20.8);
  // Postes de iluminação
  for (const [x, z] of [[-9, -20], [-9, 0], [-9, 20], [11, 0], [11, 20]]) {
    add(G.cyl(0.1, 0.14, 7, 8), m.light, x, Y0 + 3.5, z);
    add(G.box(1.4, 0.12, 0.35), m.deep, x + 0.5, Y0 + 7.0, z);
  }
}

const BUILDERS = {
  building: buildBuilding,
  process: buildProcess,
  gas: buildGas,
  tanks: buildTanks,
  utilities: buildUtilities,
  ete: buildETE,
  green: buildGreen,
  parking: buildParking,
};
/** Altura visual aproximada por tipo (para enquadramento de câmera). */
const FRAME_H = { building: 6, process: 22, gas: 5, tanks: 9, utilities: 17, ete: 3, green: 5, parking: 3 };

/* =============================================================
   4. SETORES
   ============================================================= */

const sectors = [];
const byId = new Map();

/** Textura procedural fina (grade + ruído) que surge sobre o piso do setor selecionado. */
let _gridCanvas = null;
function makeGridTexture() {
  if (!_gridCanvas) {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    const rnd = mulberry32(42);
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = `rgba(255,255,255,${0.04 + rnd() * 0.1})`;
      g.fillRect(rnd() * 256, rnd() * 256, 1 + rnd() * 1.5, 1 + rnd() * 1.5);
    }
    g.strokeStyle = 'rgba(255,255,255,0.22)';
    g.lineWidth = 1;
    for (let i = 0; i <= 8; i++) {
      const p = i * 32 + 0.5;
      g.beginPath(); g.moveTo(p, 0); g.lineTo(p, 256); g.stroke();
      g.beginPath(); g.moveTo(0, p); g.lineTo(256, p); g.stroke();
    }
    g.strokeStyle = 'rgba(255,255,255,0.42)';
    g.lineWidth = 2;
    for (let i = 0; i <= 2; i++) {
      const p = i * 128 + 1;
      g.beginPath(); g.moveTo(p, 0); g.lineTo(p, 256); g.stroke();
      g.beginPath(); g.moveTo(0, p); g.lineTo(256, p); g.stroke();
    }
    _gridCanvas = c;
  }
  const tex = new THREE.CanvasTexture(_gridCanvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

/** Moldura retangular (com furo) no plano XZ — usada para o brilho no chão. */
function frameGeometry(w, d, inner, outer) {
  const ow = w / 2 + outer, od = d / 2 + outer;
  const iw = w / 2 + inner, id = d / 2 + inner;
  const shape = new THREE.Shape();
  shape.moveTo(-ow, -od); shape.lineTo(ow, -od); shape.lineTo(ow, od); shape.lineTo(-ow, od); shape.closePath();
  const hole = new THREE.Path();
  hole.moveTo(-iw, -id); hole.lineTo(-iw, id); hole.lineTo(iw, id); hole.lineTo(iw, -id); hole.closePath();
  shape.holes.push(hole);
  return new THREE.ShapeGeometry(shape);
}

/** Contorno luminoso no chão + linha nítida, visível apenas no setor selecionado/hover. */
function buildOutline(S) {
  const group = new THREE.Group();
  S.outlineMats = [];
  const color = new THREE.Color(S.ui);
  S.local.forEach(r => {
    const g = new THREE.Group();
    g.position.set(r.cx, 0, r.cz);
    const layers = [[1.0, 1.35, 0.85], [1.35, 3.2, 0.10]];
    for (const [i, o, op] of layers) {
      const mt = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
      const mesh = new THREE.Mesh(frameGeometry(r.w, r.d, i, o), mt);
      mesh.rotation.x = -HALF_PI;
      mesh.position.y = 0.122;
      mesh.renderOrder = 2;
      g.add(mesh);
      S.outlineMats.push({ mat: mt, max: op });
    }
    const lm = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0, toneMapped: false });
    const line = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(r.w + 2.4, 0.3, r.d + 2.4)), lm);
    line.position.y = 0.16;
    g.add(line);
    S.outlineMats.push({ mat: lm, max: 1 });
    group.add(g);
  });
  return group;
}

/** Plano com textura fina sobre cada pad; opacidade animada com a seleção. */
function buildOverlay(S) {
  const group = new THREE.Group();
  const col = new THREE.Color(S.color);
  col.getHSL(_hsl, THREE.SRGBColorSpace);
  col.setHSL(_hsl.h, clamp(_hsl.s * 1.1, 0, 1), clamp(_hsl.l * 0.72, 0, 1), THREE.SRGBColorSpace);
  S.overlayMat = new THREE.MeshBasicMaterial({
    color: col, transparent: true, opacity: 0, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  S.local.forEach(r => {
    const tex = makeGridTexture();
    tex.repeat.set(r.w / 16, r.d / 16);
    const mt = S.overlayMat.clone();
    mt.map = tex;
    const top = S.data.kind === 'green' ? 0.4 : PAD_H;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(r.w, r.d), mt);
    mesh.rotation.x = -HALF_PI;
    mesh.position.set(r.cx, top + 0.012, r.cz);
    mesh.renderOrder = 1;
    mesh.visible = false;
    group.add(mesh);
    (S.overlays = S.overlays || []).push(mesh);
  });
  return group;
}

/** Constrói um setor (grupo, geometrias mescladas, contorno e textura). */
function buildSector(d) {
  {
    const rectsData = d.rects || [d.rect];
    const rectsWorld = rectsData.map(r => ({ x: r.x - OFF.x, z: r.z - OFF.z, w: r.w, d: r.d }));
    const minX = Math.min(...rectsWorld.map(r => r.x));
    const maxX = Math.max(...rectsWorld.map(r => r.x + r.w));
    const minZ = Math.min(...rectsWorld.map(r => r.z));
    const maxZ = Math.max(...rectsWorld.map(r => r.z + r.d));
    const center = new THREE.Vector3((minX + maxX) / 2, 0, (minZ + maxZ) / 2);

    const S = {
      id: d.id,
      data: d,
      color: new THREE.Color(d.color),
      ui: uiAccent(d.color),
      rectsWorld,
      center,
      bbox: { w: maxX - minX, d: maxZ - minZ },
      R: Math.min(55, 0.5 * Math.hypot(maxX - minX, maxZ - minZ)),
      frameH: FRAME_H[d.kind] || 4,
      local: rectsWorld.map(r => ({ cx: r.x + r.w / 2 - center.x, cz: r.z + r.d / 2 - center.z, w: r.w, d: r.d })),
      mats: [],
      pick: [],
      // Estados animados (0..1)
      colorT: 0, ghostT: 0, outlineT: 0, hoverT: 0,
      dirty: true,
    };

    S.group = new THREE.Group();
    S.group.position.copy(center);
    S.group.name = `setor-${d.id}`;

    const kit = createKit(S);
    BUILDERS[d.kind](kit, S);
    kit.finalize(S.group);

    S.outline = buildOutline(S);
    S.group.add(S.outline);
    S.group.add(buildOverlay(S));

    scene.add(S.group);
    sectors.push(S);
    byId.set(S.id, S);
  }
}

const GHOST_COLOR = new THREE.Color('#d3d8e0');
const GHOST_MIX = 0.55;
const _c = new THREE.Color();

/** Aplica cor (repouso -> selecionado), "ghost" e textura de um setor. */
function applySector(S) {
  for (const { mat, base, target } of S.mats) {
    _c.copy(base).lerp(target, S.colorT);
    if (S.ghostT > 0.001) _c.lerp(GHOST_COLOR, GHOST_MIX * S.ghostT);
    mat.color.copy(_c);
  }
  const op = clamp(S.colorT, 0, 1) * 0.9;
  for (const mesh of S.overlays) {
    mesh.material.opacity = op;
    mesh.visible = op > 0.01;
  }
  S.dirty = false;
}

/** Define os alvos visuais (cor/ghost/contorno) de cada setor conforme seleção e modo Fluxo. */
function updateVisualTargets() {
  const sel = state.selected;
  for (const S of sectors) {
    const inFlow = FLOW.includes(S.id);
    let color = 0, ghost = 0, outline = 0;
    if (sel && sel === S) { color = 1; outline = 1; }
    else if (sel) { if (state.fluxo && inFlow) color = 0.5; else ghost = 1; }
    else if (state.fluxo) { if (inFlow) color = 0.5; else ghost = 0.7; }
    const mark = () => { S.dirty = true; };
    tweenProp(S, 'colorT', color, dur(0.8), { onUpdate: mark });
    tweenProp(S, 'ghostT', ghost, dur(0.8), { onUpdate: mark });
    tweenProp(S, 'outlineT', outline, dur(0.8));
  }
}

/* =============================================================
   5. BASE, VIAS E CALÇADAS
   ============================================================= */

const baseMats = {};
let roadLoopCurve = null;
const roadsData = [
  // Acesso principal pelo oeste (z ≈ 58 -> mundo z ≈ -2)
  { a: [-3.7, 59.8], b: [43, 59.8], w: 4.6 },
  // Anel de vias internas
  { a: [43, 36], b: [43, 85], w: 6 },
  { a: [43, 52], b: [102.5, 52], w: 6 },
  { a: [102.5, 3], b: [102.5, 85], w: 6 },
  { a: [30, 85], b: [165, 85], w: 6 },
  // Ramal leste (entre utilidades e glicerol)
  { a: [102.5, 39.5], b: [165, 39.5], w: 5 },
];

function buildBase() {
  baseMats.plinth = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 });
  baseMats.asphalt = new THREE.MeshStandardMaterial({ color: 0xe3e5e9, roughness: 0.95, metalness: 0 });
  baseMats.road = new THREE.MeshStandardMaterial({ color: 0xd3d6dc, roughness: 0.95, metalness: 0 });
  baseMats.dash = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0 });
  baseMats.walk = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 });

  const base = new THREE.Group();
  base.name = 'base';

  // Plinto (maquete física): placa inferior + topo ligeiramente menor
  const pw = SITE.w + PLINTH_MARGIN * 2, pd = SITE.d + PLINTH_MARGIN * 2;
  const lower = new THREE.Mesh(new THREE.BoxGeometry(pw, 1.0, pd), baseMats.plinth);
  lower.position.y = -1.0;
  const upper = new THREE.Mesh(new THREE.BoxGeometry(pw - 1.0, 0.5, pd - 1.0), baseMats.plinth);
  upper.position.y = -0.25;
  [lower, upper].forEach(m => { m.castShadow = true; m.receiveShadow = true; base.add(m); });

  // Asfalto do terreno
  const asphalt = new THREE.Mesh(new THREE.BoxGeometry(SITE.w, 0.06, SITE.d), baseMats.asphalt);
  asphalt.position.y = 0.03;
  asphalt.receiveShadow = true;
  base.add(asphalt);

  // Vias (mescladas em um único mesh) + faixas tracejadas (instanciadas)
  const roadGeos = [];
  const m4 = new THREE.Matrix4();
  const world = ([x, z]) => [x - OFF.x, z - OFF.z];
  const sidewalkRects = sectors.flatMap(S => S.rectsWorld.map(r => ({ x0: r.x - 1.5, x1: r.x + r.w + 1.5, z0: r.z - 1.5, z1: r.z + r.d + 1.5 })));
  const dashes = [];
  roadsData.forEach((rd, idx) => {
    const [ax, az] = world(rd.a), [bx, bz] = world(rd.b);
    const horizontal = Math.abs(bx - ax) >= Math.abs(bz - az);
    const len = (horizontal ? Math.abs(bx - ax) : Math.abs(bz - az)) + rd.w;
    const g = new THREE.BoxGeometry(horizontal ? len : rd.w, 0.05, horizontal ? rd.w : len);
    g.translate((ax + bx) / 2, 0.085 + idx * 0.0003, (az + bz) / 2);
    roadGeos.push(g);

    // Faixa central tracejada, evitando setores e cruzamentos
    const total = (horizontal ? Math.abs(bx - ax) : Math.abs(bz - az));
    for (let t = 1.5; t < total - 1.5; t += 4.4) {
      const px = horizontal ? Math.min(ax, bx) + t + 1.1 : ax;
      const pz = horizontal ? az : Math.min(az, bz) + t + 1.1;
      if (sidewalkRects.some(r => px > r.x0 && px < r.x1 && pz > r.z0 && pz < r.z1)) continue;
      let crossing = false;
      roadsData.forEach((o, j) => {
        if (j === idx) return;
        const [oax, oaz] = world(o.a), [obx, obz] = world(o.b);
        const oh = Math.abs(obx - oax) >= Math.abs(obz - oaz);
        const hw = o.w / 2 + 1.8;
        if (oh) { if (Math.abs(pz - oaz) < hw && px > Math.min(oax, obx) - o.w / 2 && px < Math.max(oax, obx) + o.w / 2) crossing = true; }
        else if (Math.abs(px - oax) < hw && pz > Math.min(oaz, obz) - o.w / 2 && pz < Math.max(oaz, obz) + o.w / 2) crossing = true;
      });
      if (crossing) continue;
      dashes.push({ x: px, z: pz, rot: horizontal ? 0 : HALF_PI });
    }
  });
  const roads = new THREE.Mesh(mergeGeometries(roadGeos), baseMats.road);
  roads.receiveShadow = true;
  base.add(roads);

  const dashMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(2.2, 0.02, 0.17), baseMats.dash, dashes.length);
  dashes.forEach((d, i) => {
    m4.makeRotationY(d.rot).setPosition(d.x, 0.118, d.z);
    dashMesh.setMatrixAt(i, m4);
  });
  dashMesh.receiveShadow = true;
  base.add(dashMesh);

  // Seta de acesso principal (entrando pelo oeste)
  const sh = new THREE.Shape();
  sh.moveTo(0, -0.4); sh.lineTo(6.5, -0.4); sh.lineTo(6.5, -1.3); sh.lineTo(10, 0); sh.lineTo(6.5, 1.3); sh.lineTo(6.5, 0.4); sh.lineTo(0, 0.4); sh.closePath();
  const arrow = new THREE.Mesh(new THREE.ShapeGeometry(sh), baseMats.dash);
  arrow.rotation.x = -HALF_PI;
  const [axw, azw] = world([4.5, 59.8]);
  arrow.position.set(axw, 0.119, azw);
  arrow.receiveShadow = true;
  base.add(arrow);

  // Calçadas brancas elevadas ao redor de cada pad
  const walkGeos = [];
  sectors.forEach(S => S.rectsWorld.forEach(r => {
    const g = new THREE.BoxGeometry(r.w + 2.4, WALK_H, r.d + 2.4);
    g.translate(r.x + r.w / 2, WALK_H / 2, r.z + r.d / 2);
    walkGeos.push(g);
  }));
  const walks = new THREE.Mesh(mergeGeometries(walkGeos), baseMats.walk);
  walks.receiveShadow = true;
  base.add(walks);

  // Sombra de contato suave sob o plinto + captador de sombras
  const blobC = document.createElement('canvas');
  blobC.width = 512; blobC.height = 384;
  const bg = blobC.getContext('2d');
  // Sombra desfocada via shadowBlur (compatível com Safari): o retângulo é desenhado fora da tela
  bg.shadowColor = 'rgba(30,40,60,0.38)';
  bg.shadowBlur = 36;
  bg.shadowOffsetX = 2000;
  bg.fillStyle = '#000';
  bg.fillRect(51 - 2000, 45, 409, 295);
  const blobTex = new THREE.CanvasTexture(blobC);
  blobTex.colorSpace = THREE.SRGBColorSpace;
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(pw + 46, pd + 40),
    new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, toneMapped: false })
  );
  blob.rotation.x = -HALF_PI;
  blob.position.set(6, -1.54, -4);
  base.add(blob);

  const catcher = new THREE.Mesh(new THREE.PlaneGeometry(700, 700), new THREE.ShadowMaterial({ opacity: 0.1 }));
  catcher.rotation.x = -HALF_PI;
  catcher.position.y = -1.5;
  catcher.receiveShadow = true;
  base.add(catcher);

  scene.add(base);
}

/* =============================================================
   6. VIDA (caminhões e linha de fluxo)
   ============================================================= */

/** Suaviza uma polilinha com cantos arredondados (Bézier quadrática). */
function roundPath(pts, radius = 5, closed = false, steps = 8) {
  const out = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p1 = pts[i];
    if (!closed && (i === 0 || i === n - 1)) { out.push(p1.clone()); continue; }
    const p0 = pts[(i - 1 + n) % n], p2 = pts[(i + 1) % n];
    const d1 = p1.clone().sub(p0), d2 = p2.clone().sub(p1);
    const rr = Math.min(radius, d1.length() / 2, d2.length() / 2);
    const a = p1.clone().addScaledVector(d1.normalize(), -rr);
    const b = p1.clone().addScaledVector(d2.normalize(), rr);
    const bez = new THREE.QuadraticBezierCurve3(a, p1.clone(), b);
    out.push(...bez.getPoints(steps));
  }
  return out;
}

const trucks = [];
function buildTrucks() {
  const mats = {
    cab: new THREE.MeshStandardMaterial({ color: 0xe9ecf0, roughness: 0.85, metalness: 0 }),
    trailer: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x9096a1, roughness: 0.9, metalness: 0 }),
  };
  // Anel de circulação (faixa da direita), em coordenadas de dados -> mundo
  const w = (x, z) => new THREE.Vector3(x - OFF.x, 0.11, z - OFF.z);
  const loop = [w(44.2, 53.2), w(101.3, 53.2), w(101.3, 83.8), w(44.2, 83.8)];
  // Quatro cantos arredondados -> curva fechada
  const smooth = roundPath(loop, 7, true, 6);
  roadLoopCurve = new THREE.CatmullRomCurve3(smooth, true, 'centripetal');

  const offsets = [0, 0.34, 0.68];
  const tankerFlags = [true, false, true];
  offsets.forEach((u, i) => {
    const g = new THREE.Group();
    for (const part of truckParts(tankerFlags[i])) {
      const mesh = new THREE.Mesh(part.g, mats[part.m]);
      mesh.position.set(...part.p);
      if (part.o) mesh.rotation.set(part.o.rx || 0, part.o.ry || 0, part.o.rz || 0);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      g.add(mesh);
    }
    scene.add(g);
    trucks.push({ group: g, u });
  });
}

const _tp = new THREE.Vector3();
const _tt = new THREE.Vector3();
function updateTrucks(dt) {
  if (!roadLoopCurve) return;
  const len = roadLoopCurve.getLength();
  const speed = reduced() ? 0 : 5.5;      // m/s
  for (const t of trucks) {
    t.u = (t.u + (speed * dt) / len) % 1;
    roadLoopCurve.getPointAt(t.u, _tp);
    roadLoopCurve.getTangentAt(t.u, _tt);
    t.group.position.copy(_tp);
    t.group.lookAt(_tp.x + _tt.x, _tp.y, _tp.z + _tt.z);
  }
}

/* ---- Linha de fluxo: glicerol -> processos -> estoque ---- */
const flow = { visible: 0, mats: [], beads: [], curve: null, group: null };

function buildFlow() {
  const c = id => byId.get(id).center;
  const [gly, proc, est] = FLOW.map(c);
  const y = 0.9;
  // Sai do glicerol, segue a via leste, entra em processos e desce pela via até o estoque
  const roadX = 102.5 - OFF.x;
  const pts = [
    new THREE.Vector3(gly.x, y, gly.z),
    new THREE.Vector3(roadX, y, gly.z),
    new THREE.Vector3(roadX, y, proc.z),
    new THREE.Vector3(proc.x, y, proc.z),
    new THREE.Vector3(proc.x, y, 52 - OFF.z),
    new THREE.Vector3(est.x, y, est.z),
  ];
  const smooth = roundPath(pts, 7, false, 8);
  flow.curve = new THREE.CatmullRomCurve3(smooth, false, 'centripetal');
  const positions = [];
  flow.curve.getSpacedPoints(220).forEach(p => positions.push(p.x, p.y, p.z));
  const geo = new LineGeometry();
  geo.setPositions(positions);

  const glow = new LineMaterial({ color: FLOW_COLOR, linewidth: 11, transparent: true, opacity: 0, depthTest: false, depthWrite: false });
  const dashed = new LineMaterial({
    color: FLOW_COLOR, linewidth: 4, transparent: true, opacity: 0, depthTest: false, depthWrite: false,
    dashed: true, dashSize: 3.2, gapSize: 2.4,
  });
  [glow, dashed].forEach(mt => mt.resolution.set(window.innerWidth, window.innerHeight));
  const lineGlow = new Line2(geo, glow);
  const lineDash = new Line2(geo, dashed);
  lineDash.computeLineDistances();
  lineGlow.computeLineDistances();
  lineGlow.renderOrder = 10;
  lineDash.renderOrder = 11;

  flow.group = new THREE.Group();
  flow.group.add(lineGlow, lineDash);
  flow.group.visible = false;
  flow.mats = [{ mat: glow, max: 0.2 }, { mat: dashed, max: 0.95 }];
  flow.dashMat = dashed;

  // Esferas luminosas que percorrem o caminho
  const beadGeo = new THREE.SphereGeometry(0.7, 14, 10);
  for (let i = 0; i < 6; i++) {
    const mt = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthTest: false, toneMapped: false });
    const mesh = new THREE.Mesh(beadGeo, mt);
    mesh.renderOrder = 12;
    flow.group.add(mesh);
    flow.beads.push({ mesh, u: i / 6 });
    flow.mats.push({ mat: mt, max: 1, bead: true });
  }
  scene.add(flow.group);
}

function updateFlow(dt) {
  if (!flow.group) return;
  const v = flow.visible;
  flow.group.visible = v > 0.002;
  if (!flow.group.visible) return;
  for (const f of flow.mats) f.mat.opacity = f.max * v;
  if (!reduced()) {
    flow.dashMat.dashOffset -= dt * 5;
    for (const b of flow.beads) b.u = (b.u + dt * 0.045) % 1;
  }
  for (const b of flow.beads) flow.curve.getPointAt(b.u, b.mesh.position);
}

/* =============================================================
   7. CÂMERA (voos)
   ============================================================= */

const state = {
  selected: null,
  fluxo: false,
  autoRotate: true,
  flying: false,
  userActive: false,
  lastInteract: -1e9,
  hoverCanvas: null,
  hoverMenu: null,
};
const view = { x: 0, y: 0 };      // deslocamento do centro de projeção (px) para compensar painéis

function applyView() {
  const w = window.innerWidth, h = window.innerHeight;
  if (Math.abs(view.x) < 0.5 && Math.abs(view.y) < 0.5) camera.clearViewOffset();
  else camera.setViewOffset(w, h, -view.x, view.y, w, h);
}

/** Margens ocupadas pela UI (esquerda: navegador; direita: painel de informações). */
function insets(withInfo) {
  if (isMobile()) return { l: 0, r: 0 };
  return { l: 392, r: withInfo ? 392 : 0 };
}
function viewTarget(withInfo) {
  if (isMobile()) return { x: 0, y: withInfo ? window.innerHeight * 0.13 : 0 };
  const { l, r } = insets(withInfo);
  return { x: (0.7 * (l - r)) / 2, y: 0 };
}
/** Distância da câmera para enquadrar uma extensão em metros, considerando painéis e proporção da tela. */
function fitDistance(extent, withInfo) {
  const aspect = window.innerWidth / window.innerHeight;
  const { l, r } = insets(withInfo);
  const f = clamp(1 - (0.7 * (l + r)) / window.innerWidth, 0.4, 1);
  const t = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const k = isMobile() ? 0.62 : 0.8;
  return Math.max(extent / (t * aspect * f), (extent * k) / t * (isMobile() ? 1.25 : 1));
}

const OVERVIEW = { phi: 0.95, theta: 0.74, extent: 200, target: new THREE.Vector3(0, 0, 0) };
function overviewFrame() {
  return { target: OVERVIEW.target.clone(), radius: fitDistance(OVERVIEW.extent, false), phi: OVERVIEW.phi, theta: OVERVIEW.theta };
}
function sectorFrame(S) {
  const extent = 2.7 * S.R + 26;
  return {
    target: new THREE.Vector3(S.center.x, S.frameH * 0.3, S.center.z),
    radius: fitDistance(extent, true),
    phi: 0.95,
    theta: null,           // mantém o azimute atual
  };
}

const flyKey = {};
const _sph0 = new THREE.Spherical();
const _off = new THREE.Vector3();
/**
 * Voo suave de câmera: interpola alvo (controls.target) e posição em coordenadas esféricas
 * (evita atravessar a maquete). Ease cúbico por padrão.
 */
function flyTo({ target, radius, phi, theta = null, view: vt = { x: 0, y: 0 }, duration = 1.6, ease = easeInOutCubic, onDone }) {
  const t0 = controls.target.clone();
  _off.copy(camera.position).sub(t0);
  _sph0.setFromVector3(_off);
  const s0 = { r: _sph0.radius, phi: _sph0.phi, theta: _sph0.theta };
  let th1 = theta === null ? s0.theta : theta;
  // caminho angular mais curto
  let dth = th1 - s0.theta;
  dth = Math.atan2(Math.sin(dth), Math.cos(dth));
  const v0 = { x: view.x, y: view.y };
  const sp = new THREE.Spherical();
  const tmp = new THREE.Vector3();

  state.flying = true;
  controls.enabled = false;
  Tweens.add({
    key: flyKey, duration: dur(duration), ease,
    update: e => {
      controls.target.lerpVectors(t0, target, e);
      sp.radius = lerp(s0.r, radius, e);
      sp.phi = clamp(lerp(s0.phi, phi, e), 0.05, Math.PI - 0.05);
      sp.theta = s0.theta + dth * e;
      tmp.setFromSpherical(sp);
      camera.position.copy(controls.target).add(tmp);
      view.x = lerp(v0.x, vt.x, e);
      view.y = lerp(v0.y, vt.y, e);
      applyView();
    },
    done: () => {
      state.flying = false;
      controls.enabled = true;
      state.lastInteract = performance.now();
      if (onDone) onDone();
    },
  });
}

/* =============================================================
   8. INTERAÇÃO
   ============================================================= */

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const pointer = { x: 0, y: 0, moved: false, down: null, inside: false, touch: false };
let pickables = [];

function pickAt(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(pickables, false);
  return hits.length ? byId.get(hits[0].object.userData.sector) : null;
}

const tooltip = $('#tooltip');
function setupInteraction() {
  pickables = sectors.flatMap(S => S.pick);

  canvas.addEventListener('pointermove', e => {
    pointer.x = e.clientX; pointer.y = e.clientY;
    pointer.touch = e.pointerType === 'touch';
    pointer.inside = true;
    pointer.moved = true;
  });
  canvas.addEventListener('pointerleave', () => {
    pointer.inside = false;
    state.hoverCanvas = null;
    tooltip.classList.remove('show');
    canvas.style.cursor = '';
  });
  canvas.addEventListener('pointerdown', e => {
    pointer.down = { x: e.clientX, y: e.clientY, t: performance.now() };
  });
  canvas.addEventListener('pointerup', e => {
    const d = pointer.down;
    pointer.down = null;
    if (!d) return;
    const moved = Math.hypot(e.clientX - d.x, e.clientY - d.y);
    if (moved < 6 && performance.now() - d.t < 600) {
      const S = pickAt(e.clientX, e.clientY);
      if (S) select(S.id);
    }
  });

  controls.addEventListener('start', () => { state.userActive = true; });
  controls.addEventListener('end', () => { state.userActive = false; state.lastInteract = performance.now(); });
}

/** Raycast de hover (no máximo 1 por frame) + tooltip + cursor. */
function updateHover() {
  if (!pointer.moved) return;
  pointer.moved = false;
  if (pointer.touch || pointer.down || state.userActive || !pointer.inside) {
    if (pointer.touch) { state.hoverCanvas = null; tooltip.classList.remove('show'); }
    return;
  }
  const S = pickAt(pointer.x, pointer.y);
  state.hoverCanvas = S ? S.id : null;
  canvas.style.cursor = S ? 'pointer' : '';
  if (S) {
    tooltip.textContent = S.data.name;
    tooltip.classList.add('show');
  } else {
    tooltip.classList.remove('show');
  }
}
function positionTooltip() {
  if (!tooltip.classList.contains('show')) return;
  tooltip.style.transform = `translate(${pointer.x + 16}px, ${pointer.y + 18}px)`;
}

/* =============================================================
   9. UI
   ============================================================= */

const ui = {
  nav: $('#navList'),
  indicator: $('#navIndicator'),
  items: [],
  info: $('#info'),
  cards: $('#cards'),
  modal: $('#modal'),
};
const itemById = new Map();

function buildBrand() {
  $('#brandTitle').textContent = PROJECT.title;
}

function makeNavItem({ id, n, name, area, color, overview }) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'nav-item';
  b.dataset.id = id;
  b.style.setProperty('--c', color);
  b.title = name;
  const dot = document.createElement('span'); dot.className = 'dot';
  const num = document.createElement('span'); num.className = 'n';
  if (overview) {
    num.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/></svg>';
  } else num.textContent = n;
  const nm = document.createElement('span'); nm.className = 'name'; nm.textContent = name;
  const ar = document.createElement('span'); ar.className = 'area'; ar.textContent = area;
  b.append(dot, num, nm, ar);
  return b;
}

function buildNav() {
  const defs = [{ id: 'overview', name: 'Visão geral', area: `${fmtInt(PROJECT.site.area)} m²`, color: DEFAULT_ACCENT, overview: true }];
  [...SECTORS].sort((a, b) => a.n.localeCompare(b.n)).forEach(d => defs.push({
    id: d.id, n: d.n, name: d.name, area: `${fmtInt(d.area)} m²`, color: uiAccent(d.color),
  }));
  defs.forEach(def => {
    const b = makeNavItem(def);
    ui.nav.appendChild(b);
    ui.items.push(b);
    itemById.set(def.id, b);

    b.addEventListener('click', e => {
      if (def.overview) select(null); else select(def.id);
      if (e.detail > 0) b.blur();          // clique de mouse: não mantém foco/hover preso
    });
    b.addEventListener('pointerenter', e => { if (e.pointerType !== 'touch') setMenuHover(def.overview ? null : def.id); });
    b.addEventListener('pointerleave', () => setMenuHover(null));
    b.addEventListener('focus', () => setMenuHover(def.overview ? null : def.id));
    b.addEventListener('blur', () => setMenuHover(null));
  });
}

function setMenuHover(id) { state.hoverMenu = id; }

/** Posiciona o indicador deslizante sob o item ativo. */
function updateIndicator(animate = true) {
  const active = ui.items.find(b => b.classList.contains('active'));
  if (!active) return;
  const ind = ui.indicator;
  if (!animate) ind.classList.add('no-anim');
  ind.style.width = active.offsetWidth + 'px';
  ind.style.height = active.offsetHeight + 'px';
  ind.style.transform = `translate(${active.offsetLeft}px, ${active.offsetTop}px)`;
  if (!animate) { void ind.offsetWidth; ind.classList.remove('no-anim'); }
}

function updateNavActive() {
  const id = state.selected ? state.selected.id : 'overview';
  ui.items.forEach(b => {
    const on = b.dataset.id === id;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
  });
  updateIndicator(true);
  const active = itemById.get(id);
  if (active && typeof active.scrollIntoView === 'function') {
    active.scrollIntoView({ block: 'nearest', inline: 'center', behavior: reduced() ? 'auto' : 'smooth' });
  }
}

/* ---- Painel de informações ---- */
const infoEls = {
  label: $('#infoLabel'), title: $('#infoTitle'), summary: $('#infoSummary'),
  facts: $('#infoFacts'), occVal: $('#occVal'), occFill: $('#occFill'), occBar: $('#occBar'),
};
function renderInfo(S) {
  const panel = ui.info;
  if (!S) {
    panel.classList.remove('show');
    panel.setAttribute('aria-hidden', 'true');
    return;
  }
  // Reinicia a animação escalonada dos filhos
  panel.classList.remove('show');
  void panel.offsetWidth;

  infoEls.label.textContent = `SETOR ${S.data.n}`;
  infoEls.title.textContent = S.data.name;
  infoEls.summary.textContent = S.data.summary;
  infoEls.facts.textContent = '';
  S.data.facts.forEach(([k, v]) => {
    const wrap = document.createElement('div');
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = v;
    wrap.append(dt, dd);
    infoEls.facts.appendChild(wrap);
  });
  infoEls.occVal.textContent = `${fmtPct(S.data.pct)}%`;
  infoEls.occBar.setAttribute('aria-valuenow', String(S.data.pct));
  infoEls.occBar.setAttribute('aria-label', `Ocupação do terreno: ${fmtPct(S.data.pct)}%`);

  // Barra de ocupação preenchendo a partir de zero
  const fill = infoEls.occFill;
  fill.style.transition = 'none';
  fill.style.transform = 'scaleX(0)';
  void fill.offsetWidth;
  fill.style.transition = '';
  panel.classList.add('show');
  panel.setAttribute('aria-hidden', 'false');
  requestAnimationFrame(() => { fill.style.transform = `scaleX(${clamp(S.data.pct, 1.2, 100) / 100})`; });
}

/* ---- Cards explicativos ---- */
const CARD_CYCLE = 5000;
const cardState = { S: null, i: 0, timer: 0, swap: 0, paused: false };
const cardEls = {
  title: $('#cardTitle'), text: $('#cardText'), body: $('#cardBody'),
  pager: $('#cardPager'), prev: $('#cardPrev'), next: $('#cardNext'),
};

function setPagerActive() {
  [...cardEls.pager.children].forEach((b, i) => {
    const was = b.classList.contains('active');
    const on = i === cardState.i;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    if (on && was) { b.classList.remove('active'); void b.offsetWidth; b.classList.add('active'); }  // reinicia o preenchimento
  });
}
function applyCard() {
  const c = cardState.S.data.cards[cardState.i];
  cardEls.title.textContent = c.title;
  cardEls.text.textContent = c.text;
  setPagerActive();
}
function goCard(i, { animate = true } = {}) {
  const n = cardState.S.data.cards.length;
  cardState.i = (i + n) % n;
  clearTimeout(cardState.swap);
  if (animate) {
    cardEls.body.classList.add('swap');
    cardState.swap = setTimeout(() => { applyCard(); cardEls.body.classList.remove('swap'); }, dur(0.28) * 1000);
  } else applyCard();
  startCardCycle();
}
function startCardCycle() {
  clearTimeout(cardState.timer);
  if (cardState.paused || !cardState.S) return;
  cardState.timer = setTimeout(() => goCard(cardState.i + 1), CARD_CYCLE);
}
function showCards(S) {
  cardState.S = S;
  cardState.i = 0;
  cardEls.pager.textContent = '';
  cardEls.pager.style.setProperty('--cycle', `${CARD_CYCLE}ms`);
  S.data.cards.forEach((c, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pg';
    b.setAttribute('aria-label', `Ir para o card ${i + 1}: ${c.title}`);
    b.appendChild(document.createElement('i'));
    b.addEventListener('click', () => goCard(i));
    cardEls.pager.appendChild(b);
  });
  const multi = S.data.cards.length > 1;
  cardEls.prev.style.visibility = cardEls.next.style.visibility = multi ? 'visible' : 'hidden';
  cardEls.body.classList.remove('swap');
  applyCard();
  ui.cards.classList.add('show');
  ui.cards.setAttribute('aria-hidden', 'false');
  startCardCycle();
}
function hideCards() {
  clearTimeout(cardState.timer);
  clearTimeout(cardState.swap);
  cardState.S = null;
  ui.cards.classList.remove('show');
  ui.cards.setAttribute('aria-hidden', 'true');
}
function setupCards() {
  cardEls.prev.addEventListener('click', () => cardState.S && goCard(cardState.i - 1));
  cardEls.next.addEventListener('click', () => cardState.S && goCard(cardState.i + 1));
  const pause = on => {
    cardState.paused = on;
    cardEls.pager.classList.toggle('paused', on);
    if (on) clearTimeout(cardState.timer);
    else if (cardState.S) { setPagerActive(); startCardCycle(); }
  };
  ui.cards.addEventListener('pointerenter', e => { if (e.pointerType !== 'touch') pause(true); });
  ui.cards.addEventListener('pointerleave', () => pause(false));
}

/* ---- Controles flutuantes ---- */
function setupControls() {
  const btnHome = $('#btnHome'), btnRotate = $('#btnRotate'), btnFlow = $('#btnFlow'), btnFull = $('#btnFull');
  btnHome.addEventListener('click', () => select(null));
  btnRotate.addEventListener('click', () => {
    state.autoRotate = !state.autoRotate;
    btnRotate.setAttribute('aria-pressed', String(state.autoRotate));
  });
  btnFlow.addEventListener('click', () => {
    state.fluxo = !state.fluxo;
    btnFlow.setAttribute('aria-pressed', String(state.fluxo));
    updateVisualTargets();
    updateFlowVisibility();
  });
  if (!document.documentElement.requestFullscreen) btnFull.style.display = 'none';
  btnFull.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(() => {});
  });
}

/* ---- Modal "Sobre" ---- */
let modalReturnFocus = null;
function buildModal() {
  $('#modalTitle').textContent = PROJECT.title;
  const meta = $('#modalMeta');
  const rows = [
    ['Autores', PROJECT.authors],
    ['Orientador', [PROJECT.advisor]],
    ['Curso', [PROJECT.course]],
    ['Departamento', [PROJECT.dept]],
    ['Data', [PROJECT.date]],
  ];
  rows.forEach(([k, vals]) => {
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd');
    vals.forEach(v => { const s = document.createElement('span'); s.textContent = v; dd.appendChild(s); });
    meta.append(dt, dd);
  });
  const tbody = $('#areaTable tbody');
  [...SECTORS].sort((a, b) => a.n.localeCompare(b.n)).forEach(d => {
    const tr = document.createElement('tr');
    const td1 = document.createElement('td');
    const sw = document.createElement('span'); sw.className = 'sw'; sw.style.background = uiAccent(d.color);
    td1.append(sw, document.createTextNode(`${d.n} · ${d.name}`));
    const td2 = document.createElement('td'); td2.className = 'num'; td2.textContent = `${fmtInt(d.area)} m²`;
    const td3 = document.createElement('td'); td3.className = 'num'; td3.textContent = `${fmtPct(d.pct)}%`;
    tr.append(td1, td2, td3);
    tbody.appendChild(tr);
  });
  const tf = $('#areaTable tfoot');
  const tr = document.createElement('tr');
  const a = document.createElement('td'); a.textContent = `Terreno total · ${PROJECT.site.w} × ${PROJECT.site.d} m`;
  const b = document.createElement('td'); b.className = 'num'; b.textContent = `${fmtInt(PROJECT.site.area)} m²`;
  const c = document.createElement('td'); c.className = 'num'; c.textContent = '';
  tr.append(a, b, c);
  tf.appendChild(tr);

  $('#aboutBtn').addEventListener('click', openModal);
  $('#modalClose').addEventListener('click', closeModal);
  $('#modalBackdrop').addEventListener('click', closeModal);
}
function openModal() {
  modalReturnFocus = document.activeElement;
  ui.modal.classList.add('open');
  ui.modal.setAttribute('aria-hidden', 'false');
  $('.modal-card').focus({ preventScroll: true });
}
function closeModal() {
  ui.modal.classList.remove('open');
  ui.modal.setAttribute('aria-hidden', 'true');
  if (modalReturnFocus && modalReturnFocus.focus) modalReturnFocus.focus({ preventScroll: true });
}

/* ---- Teclado ---- */
function setupKeyboard() {
  document.addEventListener('keydown', e => {
    if (ui.modal.classList.contains('open')) {
      if (e.key === 'Escape') { e.preventDefault(); closeModal(); }
      else if (e.key === 'Tab') {                      // foco preso no modal
        const f = [...ui.modal.querySelectorAll('button, [href], [tabindex="0"]')];
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (!ui.modal.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
        else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
      return;
    }
    if (e.key === 'Escape') {
      if (state.selected) { e.preventDefault(); select(null); }
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const ae = document.activeElement;
      const inNav = ae && ui.nav.contains(ae);
      if (!(inNav || ae === document.body || ae === canvas)) return;
      e.preventDefault();
      const items = ui.items;
      let idx = items.indexOf(ae);
      if (idx < 0) idx = items.findIndex(b => b.classList.contains('active'));
      idx = clamp(idx + (e.key === 'ArrowDown' ? 1 : -1), 0, items.length - 1);
      items[idx].focus();
    }
  });
}

/* ---- Seleção (orquestra 3D + UI + câmera) ---- */
function updateFlowVisibility() {
  const show = state.fluxo || (state.selected && FLOW.includes(state.selected.id));
  tweenProp(flow, 'visible', show ? 1 : 0, dur(0.7), { ease: easeOutCubic });
}

function select(id) {
  const S = id ? byId.get(id) : null;
  if (S && S === state.selected) {         // reenquadra o setor já selecionado
    flyTo(Object.assign(sectorFrame(S), { view: viewTarget(true) }));
    return;
  }
  state.selected = S;
  document.documentElement.style.setProperty('--accent', S ? S.ui : DEFAULT_ACCENT);

  updateVisualTargets();
  updateFlowVisibility();
  updateNavActive();
  renderInfo(S);

  if (S) {
    flyTo(Object.assign(sectorFrame(S), { view: viewTarget(true), duration: 1.6 }));
    setTimeout(() => { if (state.selected === S) showCards(S); }, dur(0.7) * 1000);
    try { history.replaceState(null, '', `#${S.id}`); } catch (_) { /* ignora */ }
  } else {
    hideCards();
    flyTo(Object.assign(overviewFrame(), { view: viewTarget(false), duration: 1.6 }));
    try { history.replaceState(null, '', location.pathname + location.search); } catch (_) { /* ignora */ }
  }
}

/* =============================================================
   10. LOOP DE ANIMAÇÃO E INICIALIZAÇÃO
   ============================================================= */

const ringProg = $('#ringProg');
const loaderSub = $('#loaderSub');
function setProgress(p, text) {
  ringProg.style.strokeDashoffset = String(125.66 * (1 - clamp(p, 0, 1)));
  if (text) loaderSub.textContent = text;
}

const _pan = new THREE.Vector3();
let lastT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - lastT) / 1000 || 0.016);
  lastT = now;

  Tweens.step(dt);
  updateHover();

  // Hover (canvas ou menu): leve elevação + pré-visualização do contorno
  const hoverId = state.hoverMenu || state.hoverCanvas;
  const k = 1 - Math.exp(-dt * 12);
  for (const S of sectors) {
    const target = hoverId === S.id && state.selected !== S ? 1 : 0;
    S.hoverT += (target - S.hoverT) * k;
    S.group.position.y = S.hoverT * 0.3;
    const o = Math.max(S.outlineT, S.hoverT * 0.3);
    for (const { mat, max } of S.outlineMats) mat.opacity = o * max;
    if (S.dirty) applySector(S);
  }

  updateTrucks(dt);
  updateFlow(dt);

  // Auto-órbita lenta ao redor do setor selecionado; pausa ao arrastar e retoma após 4 s
  const idle = performance.now() - state.lastInteract > 4000;
  controls.autoRotate = !!(state.selected && state.autoRotate && !state.flying && !state.userActive && idle && !reduced());

  // Mantém o alvo da órbita dentro da maquete
  const t = controls.target;
  t.x = clamp(t.x, -110, 110); t.z = clamp(t.z, -90, 90); t.y = clamp(t.y, 0, 40);

  controls.update(dt);
  positionTooltip();
  renderer.render(scene, camera);
}

function onResize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  if (!state.flying) {
    const vt = viewTarget(!!state.selected);
    view.x = vt.x; view.y = vt.y;
  }
  applyView();
  camera.updateProjectionMatrix();
  flow.mats.forEach(f => { if (f.mat.resolution) f.mat.resolution.set(w, h); });
  updateIndicator(false);
}

async function init() {
  buildBrand();
  buildNav();
  buildModal();
  setupCards();
  setupControls();
  setupKeyboard();
  setProgress(0.08, 'Preparando renderizador');
  await nextFrame();

  setupRenderer();
  setProgress(0.25, 'Iluminação e ambiente');
  await nextFrame();

  // Setores (um por frame para o anel de progresso animar)
  for (let i = 0; i < SECTORS.length; i++) {
    buildSector(SECTORS[i]);
    setProgress(0.25 + 0.5 * ((i + 1) / SECTORS.length), `Construindo setores ${i + 1}/${SECTORS.length}`);
    await nextFrame();
  }

  setProgress(0.82, 'Vias e base');
  await nextFrame();
  buildBase();
  buildTrucks();
  buildFlow();
  setupInteraction();

  const f = overviewFrame();
  const vt = viewTarget(false);
  view.x = vt.x; view.y = vt.y;
  applyView();
  // Posição inicial da intro: mais alta e mais distante
  const startR = f.radius * 1.75;
  const sp = new THREE.Spherical(startR, 0.5, f.theta + 0.45);
  camera.position.copy(f.target).add(new THREE.Vector3().setFromSpherical(sp));
  controls.target.copy(f.target);
  controls.update();

  sectors.forEach(applySector);
  setProgress(0.95, 'Compilando sombras');
  try { await renderer.compileAsync(scene, camera); } catch (_) { /* ignora */ }
  renderer.render(scene, camera);
  setProgress(1, 'Pronto');
  await new Promise(r => setTimeout(r, 350));

  window.addEventListener('resize', onResize);

  updateNavActive();
  updateIndicator(false);
  requestAnimationFrame(frame);

  $('#loader').classList.add('done');

  // Intro cinematográfica: dolly da posição alta/distante até a visão geral
  state.flying = true;
  flyTo(Object.assign(f, { view: vt, duration: 2.6, ease: easeInOutCubic }));
  setTimeout(() => document.body.classList.add('ui-in'), dur(0.9) * 1000);
  setTimeout(() => updateIndicator(false), 120);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => updateIndicator(false));

  // Link direto: #processos etc.
  const hash = decodeURIComponent(location.hash.replace('#', ''));
  if (hash && byId.has(hash)) setTimeout(() => select(hash), dur(2.7) * 1000);
}

init().catch(err => {
  console.error(err);
  setProgress(0, '');
  loaderSub.textContent = 'Não foi possível iniciar o 3D. Verifique a conexão e o suporte a WebGL do navegador.';
  ringProg.style.stroke = '#c0392b';
});
