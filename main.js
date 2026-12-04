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
const FLOW_H2_COLOR = 0x35b8e6;                      // adutora de H₂ -> reator (ciano)
const FLOW_H2 = ['h2', 'processos'];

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

  /**
   * Balde de geometrias: acumula geometrias transformadas por material e mescla tudo em poucos meshes.
   * O balde padrão do kit alimenta o grupo estático do setor; `kit.bucket()` cria baldes independentes
   * (usados nas partes que se movem: cobertura, fachada e interior do prédio).
   */
  function makeBucket() {
    const buckets = new Map();       // uuid do material -> { mat, geos }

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

    /** Mescla cada balde em um Mesh e o adiciona ao grupo. Retorna os meshes criados. */
    function finalize(group, { pick = true, cast = true, receive = true } = {}) {
      const out = [];
      for (const b of buckets.values()) {
        const merged = mergeGeometries(b.geos, false);
        b.geos.forEach(g => g.dispose());
        if (!merged) continue;
        const mesh = new THREE.Mesh(merged, b.mat);
        mesh.castShadow = cast;
        mesh.receiveShadow = receive;
        mesh.userData.sector = S.id;
        group.add(mesh);
        if (pick) S.pick.push(mesh);
        out.push(mesh);
      }
      buckets.clear();
      return out;
    }
    return { add, finalize };
  }
  const main = makeBucket();
  const add = main.add;
  const finalize = main.finalize;

  // Paleta comum (branco em repouso; cores no estado selecionado)
  const m = {
    pad: mat('pad', '#FFFFFF', 0.62, { dl: 0.03 }),
    main: mat('main', '#FFFFFF', 0.95),
    light: mat('light', '#FFFFFF', 0.5, { dl: 0.03 }),
    deep: mat('deep', '#F1F2F5', 1.0, { dl: -0.1, sat: 1.3 }),
    dark: mat('dark', '#A3A9B4', 0.22, { dl: -0.06 }),
    water: mat('water', '#DFE7EC', 0.95, { dl: 0.02, sat: 1.2 }),
  };

  return { mat, add, finalize, bucket: makeBucket, m };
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

/* ---------- Logo C3 BIO (decalques) ---------- */
let LOGO = null;                                     // { tex, ar } — ar = altura / largura

function loadLogo() {
  return new Promise(resolve => {
    new THREE.TextureLoader().load('logo.png', tex => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      tex.needsUpdate = true;
      LOGO = { tex, ar: tex.image.height / tex.image.width };
      resolve(LOGO);
    }, undefined, () => resolve(null));              // sem logo.png a maquete segue sem decalques
  });
}

/** Material de decalque: cores reais da marca (leve emissivo), translúcido apenas no "ghost". */
function logoMaterial() {
  return new THREE.MeshStandardMaterial({
    map: LOGO.tex, transparent: true, alphaTest: 0.06, roughness: 0.9, metalness: 0,
    emissive: 0xffffff, emissiveMap: LOGO.tex, emissiveIntensity: 0.16,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
}
const logoPlane = w => cached(`lp${w}`, () => new THREE.PlaneGeometry(w, w * LOGO.ar));

/** Decalque curvo para a lateral de um tanque (eixo ao longo de Z). side = +1 (leste) | -1 (oeste). */
function tankLogoGeometry(side, W, H, R) {
  const nu = 6, nv = 14, span = H / R;
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= nv; j++) {
    const v = j / nv, psi = (v - 0.5) * span;
    for (let i = 0; i <= nu; i++) {
      const u = i / nu;
      pos.push(side * R * Math.cos(psi), R * Math.sin(psi), -side * (u - 0.5) * W);
      uv.push(u, v);
    }
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Logos nas duas laterais do semirreboque (frente do caminhão em +z).
 * Lado leste (+x): a logo lê da cabine para a traseira; lado oeste: ao contrário — nunca espelhada.
 */
function truckLogoMeshes(tanker, mat) {
  const out = [];
  if (!LOGO) return out;
  const yc = 0.85 + 0.175 + (tanker ? 1.5 : 1.4);
  const zc = tanker ? -1.5 : -1.4;
  for (const side of [1, -1]) {
    let mesh;
    if (tanker) {
      const W = 2.2;
      mesh = new THREE.Mesh(cached(`tl${side}`, () => tankLogoGeometry(side, W, W * LOGO.ar, 1.3 + 0.045)), mat);
      mesh.position.set(0, yc, zc);
    } else {
      mesh = new THREE.Mesh(logoPlane(2.4), mat);
      mesh.position.set(side * (1.25 + 0.015), yc, zc);
      mesh.rotation.y = side * HALF_PI;
    }
    mesh.renderOrder = 3;
    out.push(mesh);
  }
  return out;
}
/** Logos em um caminhão estático (grupo transformado, anexado ao grupo do setor). */
function addTruckLogos(S, x, y, z, ry, tanker) {
  if (!LOGO) return;
  const mt = logoMaterial();
  (S.logoMats = S.logoMats || []).push(mt);
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  truckLogoMeshes(tanker, mt).forEach(m => g.add(m));
  S.group.add(g);
}

/** Carro "clay": corpo arredondado + cabine. Comprimento ao longo de X local; `ry` gira em torno de Y. */
function addCar(kit, body, cabin, x, y, z, ry = 0, len = 4.1, wid = 1.8, hgt = 0.75) {
  const k = len / 4.1, lx = -0.2 * k;
  kit.add(G.rbox(len, hgt, wid, 0.3), body, x, y, z, { ry });
  kit.add(G.rbox(2.1 * k, 0.72, wid - 0.2, 0.25), cabin, x + lx * Math.cos(ry), y + hgt / 2 + 0.3, z - lx * Math.sin(ry), { ry });
}

/* ---------- 3.1 Prédio (administração e laboratórios) ---------- */
const ADM_C = { H: 4.2, ROOF_T: 0.4, LIFT: 24, CUT_H: 2.6, FLOOR: 0.1, DOOR_W: 0.9 };
/** Portas internas entre ambientes vizinhos (a entrada externa fica na recepção, fachada oeste). */
const ADM_DOORS = new Set([
  'recepcao|eng02', 'eng02|refeitorio', 'circ|eng02', 'circ|vestiario', 'ambulatorio|circ', 'amostras|circ',
  'amostras|recepcao', 'amostras|corredor', 'corredor|recepcao', 'recepcao|reunioes', 'corredor|eng01',
  'amostras|lab', 'refeitorio|vestiario',
].map(k => k.split('|').sort().join('|')));
const near = (a, b) => Math.abs(a - b) < 1e-4;

/** Subtrai intervalos [c0,c1] de [a0,a1]; devolve os trechos restantes. */
function subtractIv(a0, a1, cuts) {
  const out = [];
  let cur = a0;
  const cs = cuts.filter(c => c[1] > a0 && c[0] < a1).sort((p, q) => p[0] - q[0]);
  for (const [c0, c1] of cs) {
    if (c0 > cur + 1e-6) out.push([cur, Math.min(c0, a1)]);
    cur = Math.max(cur, c1);
  }
  if (cur < a1 - 1e-6) out.push([cur, a1]);
  return out;
}

/**
 * Paredes de um conjunto de retângulos justapostos (dados em metros).
 * shared: trechos entre dois retângulos · outer: trechos externos · touch[i] = [n,s,w,e] lados totalmente encostados.
 * ax 'h' = parede de z constante (corre em x); 'v' = x constante (corre em z). dir = normal externa (-1 | +1).
 */
function planSegments(rects) {
  const sides = rects.map(r => [
    { ax: 'h', c: r.z, a0: r.x, a1: r.x + r.w, dir: -1 },
    { ax: 'h', c: r.z + r.d, a0: r.x, a1: r.x + r.w, dir: 1 },
    { ax: 'v', c: r.x, a0: r.z, a1: r.z + r.d, dir: -1 },
    { ax: 'v', c: r.x + r.w, a0: r.z, a1: r.z + r.d, dir: 1 },
  ]);
  const cuts = sides.map(ss => ss.map(() => []));
  const shared = [];
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    sides[i].forEach((si, ki) => sides[j].forEach((sj, kj) => {
      if (si.ax !== sj.ax || si.dir === sj.dir || !near(si.c, sj.c)) return;
      const lo = Math.max(si.a0, sj.a0), hi = Math.min(si.a1, sj.a1);
      if (hi - lo < 0.05) return;
      shared.push({ ax: si.ax, c: si.c, lo, hi, a: i, b: j });
      cuts[i][ki].push([lo, hi]);
      cuts[j][kj].push([lo, hi]);
    }));
  }
  const outer = [];
  sides.forEach((ss, i) => ss.forEach((sd, k) => {
    for (const [lo, hi] of subtractIv(sd.a0, sd.a1, cuts[i][k])) outer.push({ ax: sd.ax, c: sd.c, dir: sd.dir, lo, hi, room: i });
  }));
  const touch = sides.map((ss, i) => ss.map((sd, k) => subtractIv(sd.a0, sd.a1, cuts[i][k]).length === 0));
  return { shared, outer, touch };
}
/** Une trechos externos colineares (mesma linha e mesma normal). */
function mergeSegs(segs) {
  const groups = new Map();
  for (const s of segs) {
    const k = `${s.ax}|${s.c}|${s.dir}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(s);
  }
  const out = [];
  for (const g of groups.values()) {
    g.sort((p, q) => p.lo - q.lo);
    let cur = Object.assign({}, g[0]);
    for (let i = 1; i < g.length; i++) {
      if (g[i].lo <= cur.hi + 1e-4) cur.hi = Math.max(cur.hi, g[i].hi);
      else { out.push(cur); cur = Object.assign({}, g[i]); }
    }
    out.push(cur);
  }
  return out;
}
/** Cor de acento escura (capas das paredes cortadas e guias tracejadas), derivada da cor do setor. */
function darkAccent(color, l = 0.3) {
  const c = color.clone();
  c.getHSL(_hsl, THREE.SRGBColorSpace);
  c.setHSL(_hsl.h, clamp(_hsl.s * 0.62, 0, 1), l, THREE.SRGBColorSpace);
  return '#' + c.getHexString();
}

function buildBuilding(kit, S) {
  const { add, m } = kit;
  const d = S.data;
  const R = S.local[0];
  addPad(kit, R, m.pad);

  const hx = d.rect.w / 2, hz = d.rect.d / 2;
  const ctx = {
    X: x => x - hx, Z: z => z - hz,           // dados (0..w, 0..d) -> local do setor
    fp: d.footprint, rooms: d.rooms,
    plan: planSegments(d.footprint),
    cap: darkAccent(S.color),
  };
  ctx.outline = mergeSegs(ctx.plan.outer);
  const rec = d.rooms.find(r => r.id === 'recepcao');
  ctx.door = { x: Math.min(...d.footprint.map(b => b.x)), z: rec.z + rec.d / 2, w: 1.7 };
  ctx.logoZ = ctx.door.z + 4.4;

  // Estáticos: floreiras na calçada sul e carros junto à entrada (fachada oeste)
  for (const x of [-9, -7.4, -5.8]) add(G.rbox(1.2, 0.7, 1.2, 0.3), m.light, x, WALK_H + 0.35, hz + 0.6);
  const carA = kit.mat('carA', '#FFFFFF', 0.9);
  const carB = kit.mat('carB', '#F4F5F7', 0.65, { dl: -0.04 });
  const zDoor = ctx.door.z - hz;
  addCar(kit, carA, m.dark, -hx - 4.5, 0.06 + 0.55, zDoor - 4.2, HALF_PI);
  addCar(kit, carB, m.dark, -hx - 4.5, 0.06 + 0.55, zDoor + 5.6, HALF_PI, 3.8, 1.75);

  // Partes móveis (grupos próprios, fora da geometria estática mesclada do setor)
  const shell = buildAdmShell(kit, S, ctx);
  const roof = buildAdmRoof(kit, S, ctx);
  const inter = buildAdmInterior(kit, S, ctx);
  const guides = buildAdmGuides(S, ctx);
  S.adm = {
    on: false, lift: 0, shellT: 1, labelsOn: false, labelsFading: false, dirty: true, hoverRoom: null,
    roofGroup: roof.group, roofMeshes: roof.meshes, roofCast: true,
    shellGroup: shell.group, shellMats: shell.mats, facadeLogo: shell.logoMat,
    interiorGroup: inter.group, rooms: inter.rooms, guides, labelTimer: 0,
  };
}

/** Fachada: paredes externas com faixas de janela, porta, marquise e logo (some na vista explodida). */
function buildAdmShell(kit, S, ctx) {
  const { X, Z, outline, door } = ctx;
  const bk = kit.bucket();
  const fade = (key, hex, k, o) => { const mt = kit.mat(key, hex, k, o); mt.transparent = true; return mt; };
  const wall = fade('adm:wall', '#FFFFFF', 0.95);
  const win = fade('adm:win', '#A3A9B4', 0.22, { dl: -0.06 });
  const trim = fade('adm:trim', '#FFFFFF', 0.5, { dl: 0.03 });
  const deep = fade('adm:deep', '#F1F2F5', 1.0, { dl: -0.1, sat: 1.3 });
  const T = 0.3, H = ADM_C.H;

  for (const s of outline) {
    const horiz = s.ax === 'h';
    const mid = (s.lo + s.hi) / 2, len = s.hi - s.lo;
    const cc = s.c - s.dir * T / 2;                  // face externa alinhada ao limite do pad
    if (horiz) {
      bk.add(G.box(len, H, T), wall, X(mid), H / 2, Z(cc));
      bk.add(G.box(len, 0.2, T + 0.06), trim, X(mid), 0.1, Z(cc + s.dir * 0.03));
    } else {
      bk.add(G.box(T, H, len), wall, X(cc), H / 2, Z(mid));
      bk.add(G.box(T + 0.06, 0.2, len), trim, X(cc + s.dir * 0.03), 0.1, Z(mid));
    }
    // Faixas de janela (caixas finas escuras), poupando a porta e a logo
    const skips = [];
    if (!horiz && s.dir === -1 && near(s.c, door.x)) skips.push([door.z - 1.3, door.z + 1.3], [ctx.logoZ - 1.95, ctx.logoZ + 1.95]);
    for (const [a0, a1] of subtractIv(s.lo + 0.8, s.hi - 0.8, skips)) {
      if (a1 - a0 < 1.2) continue;
      const cs = s.c + s.dir * 0.02, am = (a0 + a1) / 2;
      for (const y of [1.4, 3.0]) {
        if (horiz) bk.add(G.box(a1 - a0, 0.9, 0.08), win, X(am), y, Z(cs));
        else bk.add(G.box(0.08, 0.9, a1 - a0), win, X(cs), y, Z(am));
      }
    }
  }
  // Porta de entrada + marquise (fachada oeste, recepção)
  bk.add(G.box(0.1, 2.3, door.w), win, X(door.x) - 0.03, 1.15, Z(door.z));
  bk.add(G.box(1.8, 0.16, 3.8), deep, X(door.x) - 0.9, 2.7, Z(door.z));
  for (const dz of [-1.7, 1.7]) bk.add(G.cyl(0.07, 0.07, 2.75, 6), trim, X(door.x) - 1.7, 1.225, Z(door.z + dz));

  const group = new THREE.Group();
  group.name = 'adm-fachada';
  group.position.y = Y0;
  const meshes = bk.finalize(group);
  let logoMat = null;
  if (LOGO) {
    logoMat = logoMaterial();
    const mesh = new THREE.Mesh(logoPlane(3.5), logoMat);
    mesh.position.set(X(door.x) - 0.03, 2.35, Z(ctx.logoZ));
    mesh.rotation.y = -HALF_PI;                       // normal para oeste; lê da esquerda para a direita
    mesh.renderOrder = 3;
    group.add(mesh);
  }
  S.group.add(group);
  return { group, meshes, mats: [wall, win, trim, deep], logoMat };
}

/** Cobertura: laje de 0,4 m, platibanda, unidades de telhado e logo grande (sobe na vista explodida). */
function buildAdmRoof(kit, S, ctx) {
  const { m } = kit;
  const { X, Z, fp, plan, outline } = ctx;
  const bk = kit.bucket();
  const H = ADM_C.H, T = ADM_C.ROOF_T;
  const yTop = Y0 + H + T;
  const o = 0.12;                                     // beiral
  fp.forEach((b, i) => {
    const tc = plan.touch[i];
    const x0 = b.x - (tc[2] ? 0 : o), x1 = b.x + b.w + (tc[3] ? 0 : o);
    const z0 = b.z - (tc[0] ? 0 : o), z1 = b.z + b.d + (tc[1] ? 0 : o);
    bk.add(G.box(x1 - x0, T, z1 - z0), m.main, X((x0 + x1) / 2), Y0 + H + T / 2, Z((z0 + z1) / 2));
  });
  // Platibanda
  const P = 0.14, PH = 0.3;
  for (const s of outline) {
    const cc = s.c + s.dir * (o - P / 2), a0 = s.lo - o, a1 = s.hi + o, mid = (a0 + a1) / 2;
    if (s.ax === 'h') bk.add(G.box(a1 - a0, PH, P), m.light, X(mid), yTop + PH / 2, Z(cc));
    else bk.add(G.box(P, PH, a1 - a0), m.light, X(cc), yTop + PH / 2, Z(mid));
  }
  // Unidades de cobertura
  [[4.5, 3, 1.9, 0.9, 1.4], [9.5, 6.2, 1.6, 0.7, 1.2], [17, 7.5, 1.5, 0.7, 1.2], [22.5, 16, 1.4, 0.8, 1.6]]
    .forEach(([x, z, w, h, dd]) => bk.add(G.box(w, h, dd), m.light, X(x), yTop + h / 2, Z(z)));
  bk.add(G.cyl(0.45, 0.45, 0.8, 12), m.deep, X(14), yTop + 0.4, Z(3.5));

  const group = new THREE.Group();
  group.name = 'adm-cobertura';
  const meshes = bk.finalize(group);
  if (LOGO) {
    const mt = logoMaterial();
    (S.logoMats = S.logoMats || []).push(mt);
    const mesh = new THREE.Mesh(logoPlane(8), mt);
    mesh.rotation.x = -HALF_PI;                       // deitada; o topo da logo aponta para o norte
    mesh.position.set(X(9.5), yTop + 0.02, Z(16.2));
    mesh.renderOrder = 3;
    group.add(mesh);
  }
  S.group.add(group);
  return { group, meshes };
}

/** Linhas guia tracejadas: dos cantos da cobertura elevada até os cantos do prédio. */
function buildAdmGuides(S, ctx) {
  const { X, Z, outline } = ctx;
  const seen = new Set(), corners = [];
  const push = (x, z) => { const k = `${x.toFixed(2)}|${z.toFixed(2)}`; if (!seen.has(k)) { seen.add(k); corners.push([x, z]); } };
  for (const s of outline) {
    if (s.ax === 'h') { push(s.lo, s.c); push(s.hi, s.c); } else { push(s.c, s.lo); push(s.c, s.hi); }
  }
  const n = corners.length;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(n * 6), ld = new Float32Array(n * 2);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('lineDistance', new THREE.BufferAttribute(ld, 1));
  const mat = new THREE.LineDashedMaterial({ color: new THREE.Color(ctx.cap), dashSize: 0.5, gapSize: 0.4, transparent: true, opacity: 0, depthWrite: false });
  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false;
  lines.visible = false;
  lines.renderOrder = 4;
  S.group.add(lines);
  const bottom = Y0 + 0.02;
  return {
    lines, mat,
    update(lift) {
      const top = Y0 + ADM_C.H + lift;
      corners.forEach(([x, z], k) => {
        pos.set([X(x), bottom, Z(z), X(x), top, Z(z)], k * 6);
        ld[k * 2] = 0; ld[k * 2 + 1] = top - bottom;
      });
      geo.attributes.position.needsUpdate = true;
      geo.attributes.lineDistance.needsUpdate = true;
    },
  };
}

/** Interior: pisos, paredes de corte (capa escura), portas, mobiliário e plantas — por ambiente. */
function buildAdmInterior(kit, S, ctx) {
  const { X, Z, rooms, cap } = ctx;
  const FL = ADM_C.FLOOR, WH = ADM_C.CUT_H;
  const plan = planSegments(rooms);

  // Portas e zonas livres (dados): o mobiliário não invade a passagem
  const zones = [];
  const addZone = (ax, c, p, w) => (ax === 'h'
    ? zones.push([p - w / 2 - 0.2, c - 1.0, p + w / 2 + 0.2, c + 1.0])
    : zones.push([c - 1.0, p - w / 2 - 0.2, c + 1.0, p + w / 2 + 0.2]));
  const sharedDoor = new Map(), outerDoor = new Map();
  plan.shared.forEach((sg, i) => {
    const key = [rooms[sg.a].id, rooms[sg.b].id].sort().join('|');
    if (!ADM_DOORS.has(key) || sg.hi - sg.lo < 1.1) return;
    const p = (sg.lo + sg.hi) / 2;
    sharedDoor.set(i, { p, w: ADM_C.DOOR_W });
    addZone(sg.ax, sg.c, p, ADM_C.DOOR_W);
  });
  plan.outer.forEach((sg, i) => {
    if (sg.ax === 'v' && sg.dir === -1 && near(sg.c, ctx.door.x) && rooms[sg.room].id === 'recepcao' && ctx.door.z > sg.lo && ctx.door.z < sg.hi) {
      outerDoor.set(i, { p: ctx.door.z, w: ctx.door.w - 0.1 });
      addZone(sg.ax, sg.c, ctx.door.z, ctx.door.w);
    }
  });
  const blocked = (x0, z0, w, d) => zones.some(z => x0 < z[2] && x0 + w > z[0] && z0 < z[3] && z0 + d > z[1]);

  const FLOORS = ['#F8F8F6', '#F3F5F7', '#F7F4F0', '#F1F5F4', '#F6F3F7', '#F4F6F1', '#F7F6F2', '#F2F4F7', '#F5F5F5', '#F6F2F3', '#F2F6F6'];
  const group = new THREE.Group();
  group.name = 'adm-interior';
  group.position.y = Y0;
  group.visible = false;

  const rs = rooms.map((def, i) => {
    const mats = [];
    const mk = (name, hex, k, o) => {
      const mt = kit.mat(`adm${i}:${name}`, hex, k, o);
      mt.transparent = true; mt.opacity = 0; mt.depthWrite = false;
      mats.push(mt);
      return mt;
    };
    const R = {
      i, def, t: 0, hoverT: 0, mats, group: new THREE.Group(), bk: kit.bucket(),
      floor: mk('floor', FLOORS[i % FLOORS.length], 0.3, { dl: 0.02 }),
      wall: mk('wall', '#F4F5F7', 0.12),
      cap: mk('cap', cap, 0, { target: cap }),
      clay: mk('clay', '#FFFFFF', 0.15),
      clay2: mk('clay2', '#E3E5EA', 0.22),
      dark: mk('dark', '#6C7686', 0.1),
      plant: mk('plant', '#9ACF74', 0, { target: '#7BC650' }),
    };
    R.floor.emissive.set(S.ui);
    R.floor.emissiveIntensity = 0;
    R.cx = X(def.x + def.w / 2);
    R.cz = Z(def.z + def.d / 2);
    R.label = def.w * def.d >= 8 && !/^(circ|corredor)/.test(def.id);
    return R;
  });

  // --- pisos ---
  rs.forEach(R => {
    const r = R.def;
    R.bk.add(G.box(r.w, FL, r.d), R.floor, X(r.x + r.w / 2), FL / 2, Z(r.z + r.d / 2));
  });

  // --- paredes de corte com capa escura ---
  const piece = (R, ax, c, a0, a1, t) => {
    const len = a1 - a0, mid = (a0 + a1) / 2;
    const cx = ax === 'h' ? mid : c, cz = ax === 'h' ? c : mid;
    const w = ax === 'h' ? len : t, dd = ax === 'h' ? t : len;
    R.bk.add(G.box(w, WH, dd), R.wall, X(cx), WH / 2, Z(cz));
    R.bk.add(G.box(w + 0.03, 0.07, dd + 0.03), R.cap, X(cx), WH + 0.035, Z(cz));
  };
  const wallRun = (R, ax, c, lo, hi, t, door) => {
    if (!door) { piece(R, ax, c, lo, hi, t); return; }
    const g0 = door.p - door.w / 2, g1 = door.p + door.w / 2;
    if (g0 - lo > 0.05) piece(R, ax, c, lo, g0, t);
    if (hi - g1 > 0.05) piece(R, ax, c, g1, hi, t);
  };
  plan.shared.forEach((sg, i) => wallRun(rs[sg.a], sg.ax, sg.c, sg.lo, sg.hi, 0.15, sharedDoor.get(i)));
  plan.outer.forEach((sg, i) => wallRun(rs[sg.room], sg.ax, sg.c - sg.dir * 0.11, sg.lo, sg.hi, 0.22, outerDoor.get(i)));

  // --- mobiliário ---
  const kitF = R => {
    const r = R.def, add = R.bk.add;
    const cx = (u, w) => X(r.x + u + w / 2), cz = (v, d) => Z(r.z + v + d / 2);
    return {
      ok: (u, v, w, d) => !blocked(r.x + u, r.z + v, w, d),
      B: (u, v, w, d, h, mt, y0 = 0) => add(G.box(w, h, d), mt, cx(u, w), FL + y0 + h / 2, cz(v, d)),
      RB: (u, v, w, d, h, mt, y0 = 0, rad = 0.08) => add(G.rbox(w, h, d, rad), mt, cx(u, w), FL + y0 + h / 2, cz(v, d)),
      C: (u, v, rad, h, mt, y0 = 0) => add(G.cyl(rad, rad, h, 14), mt, cx(u, 0), FL + y0 + h / 2, cz(v, 0)),
      S: (u, v, rad, mt, y0) => add(G.sphere(rad, 12, 10), mt, cx(u, 0), FL + y0, cz(v, 0)),
    };
  };
  const plant = (R, F, u, v, s = 1) => {
    if (!F.ok(u - 0.35, v - 0.35, 0.7, 0.7)) return;
    F.C(u, v, 0.24 * s, 0.34, R.clay2);
    F.S(u, v, 0.4 * s, R.plant, 0.34 + 0.34 * s);
    F.S(u + 0.12 * s, v + 0.1 * s, 0.26 * s, R.plant, 0.34 + 0.78 * s);
  };
  const desk = (R, F, u, v) => {                      // mesa 1,4 × 0,7 com monitor e cadeira ao sul
    if (!F.ok(u, v, 1.4, 1.5)) return;
    F.B(u, v, 1.4, 0.7, 0.05, R.clay, 0.7);
    F.B(u + 0.04, v + 0.05, 0.05, 0.6, 0.7, R.clay2);
    F.B(u + 1.31, v + 0.05, 0.05, 0.6, 0.7, R.clay2);
    F.B(u + 0.45, v + 0.12, 0.5, 0.04, 0.3, R.dark, 0.88);
    F.B(u + 0.67, v + 0.14, 0.06, 0.06, 0.14, R.clay2, 0.75);
    F.C(u + 0.7, v + 1.05, 0.23, 0.06, R.clay2, 0.42);
    F.C(u + 0.7, v + 1.05, 0.03, 0.4, R.clay2, 0.02);
    F.B(u + 0.5, v + 1.27, 0.4, 0.05, 0.4, R.clay2, 0.5);
  };
  const dining = (R, F, u, v) => {                    // mesa 3,0 × 0,9 com dois bancos
    if (!F.ok(u, v, 3.0, 2.0)) return;
    F.B(u, v + 0.55, 3.0, 0.9, 0.05, R.clay, 0.72);
    F.B(u + 0.2, v + 0.65, 0.06, 0.7, 0.72, R.clay2);
    F.B(u + 2.74, v + 0.65, 0.06, 0.7, 0.72, R.clay2);
    F.B(u, v + 0.02, 3.0, 0.4, 0.45, R.clay2);
    F.B(u, v + 1.58, 3.0, 0.4, 0.45, R.clay2);
  };
  const lockers = (R, F, u, v, n) => {
    if (!F.ok(u, v, n * 0.55, 0.45)) return;
    for (let k = 0; k < n; k++) F.B(u + k * 0.55, v, 0.5, 0.45, 1.8, k % 2 ? R.clay : R.clay2);
  };
  const bench = (R, F, u, v, w, dd, eq = 0) => {      // bancada de laboratório com equipamentos
    if (!F.ok(u, v, w, dd)) return;
    F.B(u, v, w, dd, 0.82, R.clay2);
    F.B(u - 0.04, v - 0.04, w + 0.08, dd + 0.08, 0.05, R.clay, 0.82);
    for (let k = 0; k < eq; k++) F.B(u + 0.5 + k * 1.1, v + dd / 2 - 0.25, 0.6, 0.5, 0.4 + (k % 2) * 0.1, k % 2 ? R.dark : R.clay, 0.87);
  };
  const hood = (R, F, u, v) => {                      // capela de exaustão: caixa alta com frente de vidro escuro
    if (!F.ok(u, v, 0.9, 1.5)) return;
    F.B(u, v, 0.9, 1.5, 2.3, R.clay2);
    F.B(u - 0.03, v + 0.15, 0.04, 1.2, 1.1, R.dark, 0.95);
  };

  rs.forEach(R => {
    const r = R.def, F = kitF(R);
    switch (r.furniture) {
      case 'dining':
        [[1.2, 0.3], [6.2, 0.3], [0.8, 2.7], [6.4, 2.7]].forEach(([u, v]) => dining(R, F, u, v));
        plant(R, F, 0.5, 0.5);
        break;
      case 'lockers':
        lockers(R, F, 1.2, 0.05, 13);
        lockers(R, F, 2.4, 6.65, 11);
        if (F.ok(2.2, 2.0, 4.2, 0.4)) F.B(2.2, 2.0, 4.2, 0.4, 0.45, R.clay2);
        if (F.ok(2.2, 3.9, 4.2, 0.4)) F.B(2.2, 3.9, 4.2, 0.4, 0.45, R.clay2);
        break;
      case 'office':
        for (const v of [1.1, 3.0]) for (const u of [0.6, 3.1, 5.6, 8.0]) desk(R, F, u, v);
        plant(R, F, r.w - 0.5, r.d - 0.5);
        break;
      case 'clinic':
        if (F.ok(6.4, 0.8, 1.2, 2.2)) {
          F.B(6.6, 0.9, 0.9, 2.0, 0.4, R.clay2);
          F.RB(6.65, 0.95, 0.8, 1.9, 0.18, R.clay, 0.4, 0.05);
          F.RB(6.75, 1.0, 0.6, 0.35, 0.1, R.clay, 0.58, 0.05);
        }
        if (F.ok(2.0, 0.1, 2.5, 0.45)) { F.B(2.0, 0.1, 1.4, 0.45, 1.7, R.clay2); F.B(3.5, 0.1, 1.0, 0.45, 1.7, R.clay); }
        if (F.ok(2.0, 2.6, 0.9, 1.0)) { F.B(2.0, 2.6, 0.9, 0.5, 0.75, R.clay); F.C(2.45, 3.35, 0.2, 0.45, R.clay2); }
        break;
      case 'meeting':
        if (F.ok(0.3, 1.4, 2.8, 3.8)) {
          F.B(1.15, 1.6, 1.1, 3.2, 0.05, R.clay, 0.72);
          F.B(1.35, 1.8, 0.7, 2.8, 0.72, R.clay2);
          for (const v of [2.0, 3.2, 4.4]) {
            F.C(0.65, v, 0.2, 0.45, R.clay2); F.B(0.33, v - 0.2, 0.05, 0.4, 0.4, R.clay2, 0.5);
            F.C(2.75, v, 0.2, 0.45, R.clay2); F.B(2.97, v - 0.2, 0.05, 0.4, 0.4, R.clay2, 0.5);
          }
        }
        plant(R, F, 0.55, 5.8);
        break;
      case 'reception':
        if (F.ok(2.4, 1.3, 3.6, 1.1)) {
          F.RB(2.4, 1.3, 3.0, 0.6, 1.05, R.clay, 0, 0.12);
          F.RB(5.4, 1.3, 0.6, 1.1, 1.05, R.clay, 0, 0.12);
          F.B(3.4, 1.45, 0.5, 0.04, 0.3, R.dark, 1.08);
        }
        plant(R, F, 0.5, 0.38);
        plant(R, F, 7.0, 0.5, 1.1);
        if (F.ok(6.2, 2.7, 0.6, 0.6)) F.RB(6.2, 2.7, 0.6, 0.6, 0.45, R.clay2, 0, 0.15);
        break;
      case 'counter':
        if (F.ok(0.5, 0.1, 2.3, 0.6)) F.RB(0.5, 0.1, 2.3, 0.6, 1.0, R.clay, 0, 0.1);
        if (F.ok(0.4, 3.0, 2.0, 0.4)) F.B(0.4, 3.0, 2.0, 0.4, 1.8, R.clay2);
        if (F.ok(4.2, 3.0, 1.8, 0.4)) F.B(4.2, 3.0, 1.8, 0.4, 1.8, R.clay2);
        if (F.ok(1.8, 1.35, 1.8, 0.8)) { F.B(1.8, 1.35, 1.8, 0.8, 0.8, R.clay); F.B(2.3, 1.55, 0.6, 0.4, 0.3, R.dark, 0.8); }
        break;
      case 'lab':
        bench(R, F, 2.4, 3.3, 4.6, 1.0, 3);
        bench(R, F, 2.4, 6.0, 4.6, 1.0, 3);
        bench(R, F, 1.6, 0.1, 7.0, 0.6, 3);
        bench(R, F, 1.6, 9.3, 8.0, 0.6, 4);
        bench(R, F, 0.1, 3.4, 0.6, 5.0, 0);
        [0.6, 2.4, 4.2, 6.0].forEach(v => hood(R, F, 9.95, v));
        [3.3, 4.9, 6.5].forEach(u => F.C(u, 5.2, 0.2, 0.45, R.clay2));
        break;
      default:
        break;
    }
    R.bk.finalize(R.group, { pick: false });
    group.add(R.group);
  });
  S.group.add(group);
  return { group, rooms: rs };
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

  // Ponte de tubulação H₂ -> Processos: duas linhas paralelas elevadas (3,5 m) que saem do coletor,
  // cruzam a lacuna de 3,5 m entre os pads (x local 18 -> 21,5) e entram em Processos até o reator R-201.
  const yP = Y0 + 3.5, xM = 8.5, xEnd = 26.6;
  const zA = -0.45, zB = 0.45;
  pipeY(kit, m.deep, Y0 + 2.9, yP, xM, zA, 0.18);
  pipeY(kit, m.main, Y0 + 2.9, yP, xM, zB, 0.13);
  pipeX(kit, m.deep, xM, xEnd, yP, zA, 0.18);           // linha principal de H₂ (alimenta o reator)
  pipeX(kit, m.main, xM, 24.2, yP, zB, 0.13);           // linha auxiliar (purga/N₂)
  pipeZ(kit, m.deep, zA, -3.8, yP, xEnd, 0.18);         // desce para o bocal do reator (z -3,65 = parede do vaso)
  add(G.sphere(0.21, 12, 8), m.deep, xM, yP, zA);
  add(G.sphere(0.15, 12, 8), m.main, xM, yP, zB);
  add(G.sphere(0.21, 12, 8), m.deep, xEnd, yP, zA);
  add(G.cyl(0.27, 0.27, 0.12, 14), m.light, xEnd, yP, -3.55, { rx: HALF_PI });
  add(G.cyl(0.2, 0.2, 0.1, 12), m.light, 24.2, yP, zB, { rz: HALF_PI });
  // Suportes em T a cada ~4 m (coluna + travessa sob os dois tubos)
  for (const x of [11.5, 15.5, 19.7, 23.7]) {
    const base = x > 18.2 && x < 21.3 ? 0.06 : Y0;       // sobre o asfalto na lacuna entre os setores
    const top = yP - 0.18 - 0.22;
    add(G.box(0.3, top - base, 0.3), m.light, x, base + (top - base) / 2, 0);
    add(G.box(0.3, 0.22, 1.8), m.light, x, top + 0.11, 0);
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
  addTruckLogos(S, bx - 0.4, Y0, zc - 0.3, Math.PI, true);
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
/** Lagoa da Área Verde 02: contorno orgânico (raio em função do ângulo; suave e fechado), ≈ 14 × 9 m. */
const POND = { a: 7.0, b: 4.5, rim: 0.55, ph: [0.7, 2.1, 4.0], dx: 1.5, dz: -0.5, level: 0.3 };
function pondRadius(th) {
  const e = (POND.a * POND.b) / Math.hypot(POND.b * Math.cos(th), POND.a * Math.sin(th));
  return e * (1 + 0.10 * Math.sin(2 * th + POND.ph[0]) + 0.07 * Math.sin(3 * th + POND.ph[1]) + 0.04 * Math.sin(5 * th + POND.ph[2]));
}
/** Torna indexada uma geometria não indexada (permite mesclar com caixas no mesmo balde). */
function toIndexed(g) {
  if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
  return g;
}
/**
 * Caminho fechado no plano (x, -z) -> após rotateX(-90°) vira (x, z) no mundo.
 * Sentido horário no plano da forma (contorno externo); `ccw = true` inverte (para furos).
 */
function pondPath(Ctor, pc, off, ccw = false, n = 72) {
  const p = new Ctor();
  for (let k = 0; k < n; k++) {
    const i = ccw ? n - k : k;
    const th = (i / n) * Math.PI * 2, r = pondRadius(th) + off;
    const x = pc.x + r * Math.cos(th), y = -(pc.z + r * Math.sin(th));
    if (k === 0) p.moveTo(x, y); else p.lineTo(x, y);
  }
  p.closePath();
  return p;
}
/** Água: leque de anéis com cor por vértice (borda #bfe3e6 -> centro #8fcfd6). */
function pondWaterGeometry(pc, n = 64) {
  const rings = [[1.0, '#bfe3e6'], [0.74, '#b0dce1'], [0.48, '#a0d5db'], [0.22, '#8fcfd6']];
  const pos = [], col = [], uv = [], idx = [];
  const c = new THREE.Color();
  rings.forEach(([sc, hex]) => {
    c.set(hex);
    for (let i = 0; i < n; i++) {
      const th = (i / n) * Math.PI * 2, r = pondRadius(th) * sc;
      const x = pc.x + r * Math.cos(th), z = pc.z + r * Math.sin(th);
      pos.push(x, POND.level, z);
      col.push(c.r, c.g, c.b);
      uv.push(x * 0.07, z * 0.07);
    }
  });
  c.set('#8fcfd6');
  pos.push(pc.x, POND.level, pc.z); col.push(c.r, c.g, c.b); uv.push(pc.x * 0.07, pc.z * 0.07);
  const ctr = rings.length * n;
  for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < n; i++) {
    const o0 = k * n + i, o1 = k * n + ((i + 1) % n), i0 = (k + 1) * n + i, i1 = (k + 1) * n + ((i + 1) % n);
    idx.push(o0, i0, o1, i0, i1, o1);
  }
  const last = (rings.length - 1) * n;
  for (let i = 0; i < n; i++) idx.push(last + i, ctr, last + ((i + 1) % n));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
/** Textura procedural de ondulações suaves (multiplicada pela cor da água; deriva lentamente). */
function makeRippleTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 128, 128);
  const rnd = mulberry32(99);
  g.lineCap = 'round';
  for (let i = 0; i < 26; i++) {
    const x = rnd() * 128, y = rnd() * 128, r = 6 + rnd() * 14, a = rnd() * Math.PI * 2;
    g.strokeStyle = `rgba(120,175,190,${0.10 + rnd() * 0.12})`;
    g.lineWidth = 1 + rnd() * 1.4;
    for (const ox of [-128, 0, 128]) for (const oy of [-128, 0, 128]) {
      g.beginPath(); g.arc(x + ox, y + oy, r, a, a + 1.2 + rnd() * 0.6); g.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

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

  // Lagoa na Área Verde 02 (segundo retângulo)
  const pr = S.local[1] || null;
  const pc = pr ? { x: pr.cx + POND.dx, z: pr.cz + POND.dz } : null;
  const inPond = (x, z, margin) => {
    const dx = x - pc.x, dz = z - pc.z;
    return Math.hypot(dx, dz) < pondRadius(Math.atan2(dz, dx)) + POND.rim + margin;
  };

  const totalArea = S.local.reduce((a, r) => a + r.w * r.d, 0);
  const placed = [];
  S.local.forEach(r => {
    if (pc && r === pr) {
      // Terreno com furo para a lagoa (borda externa da moldura de pedra)
      const shape = new THREE.Shape();
      shape.moveTo(r.cx - r.w / 2, -(r.cz - r.d / 2));
      shape.lineTo(r.cx + r.w / 2, -(r.cz - r.d / 2));
      shape.lineTo(r.cx + r.w / 2, -(r.cz + r.d / 2));
      shape.lineTo(r.cx - r.w / 2, -(r.cz + r.d / 2));
      shape.closePath();
      shape.holes.push(pondPath(THREE.Path, pc, POND.rim, true));
      const gg = new THREE.ExtrudeGeometry(shape, { depth: GH, bevelEnabled: false });
      gg.rotateX(-HALF_PI);
      add(toIndexed(gg), ground, 0, 0, 0);
      S.pondHole = { index: S.local.indexOf(r), pts: Array.from({ length: 72 }, (_, i) => {
        const th = (i / 72) * Math.PI * 2, rr = pondRadius(th) + POND.rim;
        return [pc.x + rr * Math.cos(th), pc.z + rr * Math.sin(th)];
      }) };
    } else {
      add(G.box(r.w, GH, r.d), ground, r.cx, GH / 2, r.cz);
    }
    const n = Math.round((40 * r.w * r.d) / totalArea);
    let tries = 0;
    while (placed.filter(p => p.rect === r).length < n && tries++ < 400) {
      const x = r.cx + (rand() - 0.5) * (r.w - 4);
      const z = r.cz + (rand() - 0.5) * (r.d - 4);
      if (placed.some(p => (p.x - x) ** 2 + (p.z - z) ** 2 < 3.6 * 3.6)) continue;
      if (pc && r === pr && inPond(x, z, 2.6)) continue;           // árvores longe da lagoa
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
      if (pc && r === pr && inPond(x, z, 1.4)) continue;
      const s = 0.6 + rand() * 0.5;
      add(G.sphere(1, 10, 8), greens[1 + (i % 2)], x, GH + 0.35 * s, z, { sx: s, sy: s * 0.7, sz: s });
    }
  });

  if (!pc) return;

  // Moldura de pedra clara (anel extrudado) + pedras, vitórias-régias
  const rim = mat('rim', '#ECE8E0', 0, { target: '#DCD6C8' });
  const rock = mat('rock', '#D3CFC6', 0, { target: '#BDB8AC' });
  const lily = mat('lily', '#7DBB58', 0, { target: '#62AA3E' });
  const flower = mat('flower', '#F6DCE5', 0, { target: '#F2BDD0' });
  const ring = pondPath(THREE.Shape, pc, POND.rim);
  ring.holes.push(pondPath(THREE.Path, pc, 0, true));
  const rg = new THREE.ExtrudeGeometry(ring, { depth: 0.5, bevelEnabled: false });
  rg.rotateX(-HALF_PI);
  add(toIndexed(rg), rim, 0, 0, 0);

  const rockAt = (th, off, sx, sy, sz, ry = 0) => {
    const r0 = pondRadius(th) + POND.rim + off;
    add(G.sphere(1, 9, 7), rock, pc.x + r0 * Math.cos(th), GH + 0.05 + sy * 0.4, pc.z + r0 * Math.sin(th), { sx, sy, sz, ry });
  };
  rockAt(0.35, 0.35, 0.62, 0.42, 0.5, 0.4);
  rockAt(0.62, 0.55, 0.36, 0.26, 0.34, 1.1);
  rockAt(1.75, 0.3, 0.55, 0.38, 0.66, 0.2);
  rockAt(2.7, 0.4, 0.7, 0.45, 0.5, 2.0);
  rockAt(3.9, 0.3, 0.4, 0.3, 0.45, 0.7);
  rockAt(4.7, 0.45, 0.6, 0.4, 0.52, 1.6);
  rockAt(5.6, 0.25, 0.34, 0.24, 0.3, 0.3);
  // Duas pedras dentro d'água, junto à borda
  const inRock = (th, k, sc) => {
    const r0 = pondRadius(th) * k;
    add(G.sphere(1, 9, 7), rock, pc.x + r0 * Math.cos(th), POND.level + 0.02, pc.z + r0 * Math.sin(th), { sx: sc, sy: sc * 0.55, sz: sc * 0.8 });
  };
  inRock(2.3, 0.82, 0.42);
  inRock(5.0, 0.86, 0.34);
  // Vitórias-régias
  [[0.5, 0.35, 0.5, true], [2.0, 0.5, 0.42, false], [4.1, 0.45, 0.38, false]].forEach(([th, k, rr, fl]) => {
    const r0 = pondRadius(th) * k, x = pc.x + r0 * Math.cos(th), z = pc.z + r0 * Math.sin(th);
    add(G.cyl(rr, rr, 0.03, 16), lily, x, POND.level + 0.03, z);
    if (fl) add(G.sphere(0.13, 8, 6), flower, x + 0.1, POND.level + 0.12, z);
  });

  // Água (malha própria: cor por vértice + textura que deriva devagar)
  const tex = makeRippleTexture();
  tex.repeat.set(1, 1);
  const wmat = new THREE.MeshStandardMaterial({
    color: 0xffffff, vertexColors: true, map: tex, roughness: 0.22, metalness: 0,
    emissive: new THREE.Color('#bfe3e6'), emissiveIntensity: 0.05, side: THREE.DoubleSide,
  });
  const white = new THREE.Color(0xffffff);
  S.mats.push({ mat: wmat, base: white, target: white });
  const water = new THREE.Mesh(pondWaterGeometry(pc), wmat);
  water.receiveShadow = true;
  water.userData.sector = S.id;
  S.group.add(water);
  S.pick.push(water);
  S.pond = { tex, mat: wmat };
}

/* ---------- 3.8 Estacionamento e acesso ---------- */
function buildParking(kit, S) {
  const { add, mat, m } = kit;
  const R = S.local[0];
  addPad(kit, R, m.pad);

  const line = mat('line', '#C9CDD4', 0.55, { dl: -0.1 });
  const carA = mat('carA', '#FFFFFF', 0.9);
  const carB = mat('carB', '#F4F5F7', 0.65, { dl: -0.04 });
  const carC = mat('carC', '#E4E6EA', 0.6, { dl: -0.04 });
  const glass = mat('carGlass', '#7E8898', 0.4, { dl: -0.05 });
  // Tons suaves para dar vida (lilás, azul-claro, areia)
  const tints = [
    mat('carLilac', '#B9B0E3', 0.35, { dl: 0.02 }),
    mat('carBlue', '#A9C6E8', 0.35, { dl: 0.02 }),
    mat('carSand', '#E6D2AE', 0.35, { dl: 0.02 }),
  ];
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

  // Carros: ~70% das vagas ocupadas, sorteadas com semente fixa (mulberry32). Sempre dentro da vaga
  // (colunas A: x -14..-9, B: -3..2, C: 2..7; passo 2,6 m) e longe da via interna (x > 12).
  const slotsX = [-11.6, -0.5, 4.5];
  const slots = [];
  for (let i = 0; i < nStalls; i++) {
    const z = zStart + (i + 0.5) * stall;
    for (const x of slotsX) slots.push([x, z]);
  }
  const rand = mulberry32(777);
  for (let i = slots.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [slots[i], slots[j]] = [slots[j], slots[i]];
  }
  const nCars = Math.round(slots.length * 0.7);
  const tintAt = new Map([[3, 0], [12, 1], [21, 2], [31, 0]]);       // 4 carros coloridos
  const whites = [carA, carB, carA, carC];
  slots.slice(0, nCars).forEach(([x, z], i) => {
    const body = tintAt.has(i) ? tints[tintAt.get(i)] : whites[Math.floor(rand() * whites.length)];
    const kind = rand();                                             // hatch · sedã · SUV
    const len = kind < 0.25 ? 3.75 : kind > 0.8 ? 4.2 : 4.0;
    const hgt = kind > 0.8 ? 0.85 : 0.75;
    const wid = kind > 0.8 ? 1.85 : 1.75;
    const dx = (rand() - 0.5) * 0.24, dz = (rand() - 0.5) * 0.24;
    addCar(kit, body, glass, x + dx, Y0 + 0.55 + (hgt - 0.75) / 2, z + dz, rand() < 0.5 ? 0 : Math.PI, len, wid, hgt);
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
let admSector = null;                    // setor com a vista interior explodida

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
    let geom;
    if (S.pondHole && S.local.indexOf(r) === S.pondHole.index) {
      // Plano com furo para a lagoa (para a textura de seleção não cobrir a água)
      const sh = new THREE.Shape();
      sh.moveTo(-r.w / 2, -r.d / 2); sh.lineTo(r.w / 2, -r.d / 2); sh.lineTo(r.w / 2, r.d / 2); sh.lineTo(-r.w / 2, r.d / 2); sh.closePath();
      const hole = new THREE.Path();
      S.pondHole.pts.forEach(([x, z], i) => (i ? hole.lineTo(x - r.cx, -(z - r.cz)) : hole.moveTo(x - r.cx, -(z - r.cz))));
      hole.closePath();
      sh.holes.push(hole);
      geom = new THREE.ShapeGeometry(sh);
      const p = geom.attributes.position, uv = geom.attributes.uv;
      for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + r.w / 2) / r.w, (p.getY(i) + r.d / 2) / r.d);
    } else geom = new THREE.PlaneGeometry(r.w, r.d);
    const mesh = new THREE.Mesh(geom, mt);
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
    if (S.adm) admSector = S;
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
  // Logos mantêm as cores reais; só ficam translúcidas (~0,35) quando outro setor está selecionado
  const lo = 1 - 0.65 * clamp(S.ghostT, 0, 1);
  if (S.logoMats) for (const lm of S.logoMats) lm.opacity = lo;
  if (S.adm && S.adm.facadeLogo) S.adm.facadeLogo.opacity = lo * Math.min(1, S.adm.shellT * 1.25);
  const op = clamp(S.outlineT, 0, 1) * 0.9; // textura só no setor selecionado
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
    const inFlow = flows.some(f => f.ids.includes(S.id));
    let color = 0, ghost = 0, outline = 0;
    if (sel && sel === S) { color = 1; outline = 1; }
    else if (sel) { if (state.fluxo && inFlow) color = 0.5; else ghost = 1; }
    else if (state.fluxo) { if (inFlow) color = 1; else ghost = 0.7; }
    else color = 1; // visão geral: todos os setores coloridos
    const mark = () => { S.dirty = true; };
    tweenProp(S, 'colorT', color, dur(0.8), { onUpdate: mark });
    tweenProp(S, 'ghostT', ghost, dur(0.8), { onUpdate: mark });
    tweenProp(S, 'outlineT', outline, dur(0.8), { onUpdate: mark });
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

  const logoMat = LOGO ? logoMaterial() : null;       // logo C3 BIO nas duas laterais dos semirreboques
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
    if (logoMat) truckLogoMeshes(tankerFlags[i], logoMat).forEach(lm => g.add(lm));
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

/* ---- Linhas de fluxo: glicerol -> processos -> estoque  e  H₂ -> reator ---- */
const flows = [];

/** Linha animada (brilho + tracejado em movimento + esferas) sobre uma polilinha suavizada. */
function makeFlow(pts, color, ids, { beads = 6, speed = 0.045 } = {}) {
  const f = { visible: 0, mats: [], beads: [], curve: null, group: null, ids, speed };
  const smooth = roundPath(pts, 7, false, 8);
  f.curve = new THREE.CatmullRomCurve3(smooth, false, 'centripetal');
  const positions = [];
  f.curve.getSpacedPoints(220).forEach(p => positions.push(p.x, p.y, p.z));
  const geo = new LineGeometry();
  geo.setPositions(positions);

  const glow = new LineMaterial({ color, linewidth: 11, transparent: true, opacity: 0, depthTest: false, depthWrite: false });
  const dashed = new LineMaterial({
    color, linewidth: 4, transparent: true, opacity: 0, depthTest: false, depthWrite: false,
    dashed: true, dashSize: 3.2, gapSize: 2.4,
  });
  [glow, dashed].forEach(mt => mt.resolution.set(window.innerWidth, window.innerHeight));
  const lineGlow = new Line2(geo, glow);
  const lineDash = new Line2(geo, dashed);
  lineDash.computeLineDistances();
  lineGlow.computeLineDistances();
  lineGlow.renderOrder = 10;
  lineDash.renderOrder = 11;

  f.group = new THREE.Group();
  f.group.add(lineGlow, lineDash);
  f.group.visible = false;
  f.mats = [{ mat: glow, max: 0.2 }, { mat: dashed, max: 0.95 }];
  f.dashMat = dashed;

  // Esferas luminosas que percorrem o caminho
  const beadGeo = new THREE.SphereGeometry(0.7, 14, 10);
  for (let i = 0; i < beads; i++) {
    const mt = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthTest: false, toneMapped: false });
    const mesh = new THREE.Mesh(beadGeo, mt);
    mesh.renderOrder = 12;
    f.group.add(mesh);
    f.beads.push({ mesh, u: i / beads });
    f.mats.push({ mat: mt, max: 1, bead: true });
  }
  scene.add(f.group);
  flows.push(f);
  return f;
}

function buildFlow() {
  const c = id => byId.get(id).center;
  const y = 0.9;
  const P = (x, z) => new THREE.Vector3(x - OFF.x, y, z - OFF.z);   // coordenadas do terreno (m) -> mundo
  // Glicerol: sai dos tanques, segue a via leste, cruza a área de processos e chega à alimentação (P-101)
  const end = P(56.5, 15.2); end.y = 2.4;                         // centro do vaso de carga
  makeFlow([P(136, 55), P(103, 55), P(103, 23), P(56.5, 23), end],
    0xE0A526, ['glicerol', 'processos']);
  // Propilenoglicol: desce da destilação direto para o estoque de PG
  makeFlow([P(78, 14), P(78, 63)], FLOW_COLOR, ['processos', 'estoque'], { beads: 5 });
  // Utilidades: água de resfriamento / vapor entre as torres e processos
  makeFlow([P(83, 13.5), P(119, 13.5)], 0x8B7CF6, ['processos', 'torres'], { beads: 4, speed: 0.06 });

  // H₂: acompanha a ponte de tubulação (x local 8,5 -> 26,6 a 3,8 m) até o bocal do reator R-201
  const h2 = c('h2');
  const yP = Y0 + 3.5;
  makeFlow([
    new THREE.Vector3(h2.x - 5, yP, h2.z - 0.45),
    new THREE.Vector3(h2.x + 26.6, yP, h2.z - 0.45),
    new THREE.Vector3(h2.x + 26.6, yP, h2.z - 3.7),
  ], FLOW_H2_COLOR, FLOW_H2, { beads: 4, speed: 0.05 });
}

function updateFlow(dt) {
  for (const f of flows) {
    const v = f.visible;
    f.group.visible = v > 0.002;
    if (!f.group.visible) continue;
    for (const m of f.mats) m.mat.opacity = m.max * v;
    if (!reduced()) {
      f.dashMat.dashOffset -= dt * 5;
      for (const b of f.beads) b.u = (b.u + dt * f.speed) % 1;
    }
    for (const b of f.beads) f.curve.getPointAt(b.u, b.mesh.position);
  }
}

/* ---- Vista interior explodida do ADM ---- */
let roomLayer = null;

/** Aplica o estado animado (cobertura, fachada, interior, guias) às malhas. */
function updateADM() {
  const S = admSector;
  if (!S) return;
  const A = S.adm;
  A.dirty = false;
  // Cobertura sobe; deixa de projetar sombra quando afastada (para não escurecer a planta revelada)
  A.roofGroup.position.y = A.lift * ADM_C.LIFT;
  const cast = A.lift < 0.02;
  if (cast !== A.roofCast) { A.roofCast = cast; A.roofMeshes.forEach(m => { m.castShadow = cast; }); }
  // Fachada: encolhe em Y (afunda no piso) e esmaece
  const k = A.shellT;
  A.shellGroup.visible = k > 0.005;
  A.shellGroup.scale.y = Math.max(0.001, k);
  const op = Math.min(1, k * 1.25);
  for (const mt of A.shellMats) { mt.opacity = op; mt.depthWrite = op > 0.98; }
  // Linhas guia tracejadas acompanham a cobertura
  const g = A.guides;
  g.lines.visible = A.lift > 0.002;
  if (g.lines.visible) {
    g.update(A.lift * ADM_C.LIFT);
    g.mat.opacity = 0.6 * Math.min(1, A.lift * 3);
  }
  // Ambientes: sobem de y-1,3 m com fade (escalonados)
  let any = false;
  for (const R of A.rooms) {
    const t = R.t;
    R.group.visible = t > 0.003;
    if (R.group.visible) any = true;
    R.group.position.y = -(1 - t) * 1.3;
    for (const mt of R.mats) { mt.opacity = t; mt.depthWrite = t > 0.98; }
  }
  A.interiorGroup.visible = any;
  S.dirty = true;                                    // recalcula cores/opacidade das logos
}

/** Abre (explode) ou fecha o interior do ADM, com animações escalonadas. */
function setExplode(on) {
  const S = admSector;
  if (!S) return;
  const A = S.adm;
  if (A.on === on) { updateInteriorBtn(); return; }
  A.on = on;
  const mark = () => { A.dirty = true; };
  const n = A.rooms.length;
  clearTimeout(A.labelTimer);
  if (on) {
    tweenProp(A, 'lift', 1, dur(1.4), { ease: easeInOutCubic, onUpdate: mark });
    tweenProp(A, 'shellT', 0, dur(0.9), { delay: dur(0.2), ease: easeInOutCubic, onUpdate: mark });
    A.rooms.forEach((R, i) => tweenProp(R, 't', 1, dur(0.75), { delay: dur(0.5 + i * 0.06), ease: easeOutCubic, onUpdate: mark }));
    A.labelTimer = setTimeout(() => {
      if (!A.on) return;
      A.labelsOn = true; A.labelsFading = true;
      if (roomLayer) roomLayer.classList.add('on');
    }, dur(0.5 + n * 0.06 + 0.45) * 1000);
  } else {
    if (A.labelsOn || A.labelsFading) {
      A.labelsOn = false;
      if (roomLayer) roomLayer.classList.remove('on');
      A.labelTimer = setTimeout(() => { A.labelsFading = false; }, 700);
    }
    A.rooms.forEach((R, i) => tweenProp(R, 't', 0, dur(0.45), { delay: dur((n - 1 - i) * 0.03), ease: easeInOutCubic, onUpdate: mark }));
    tweenProp(A, 'shellT', 1, dur(0.8), { delay: dur(0.35), ease: easeInOutCubic, onUpdate: mark });
    tweenProp(A, 'lift', 0, dur(1.2), { delay: dur(0.3), ease: easeInOutCubic, onUpdate: mark });
  }
  updateInteriorBtn();
}

/** Rótulos HTML dos ambientes (pílulas de vidro), posicionados a cada quadro por projeção. */
function buildRoomLabels() {
  const S = admSector;
  if (!S) return;
  roomLayer = document.createElement('div');
  roomLayer.className = 'room-labels';
  roomLayer.setAttribute('aria-hidden', 'true');
  document.body.appendChild(roomLayer);
  let n = 0;
  S.adm.rooms.forEach(R => {
    if (!R.label) return;
    const el = document.createElement('div');
    el.className = 'room-pill';
    el.textContent = R.def.name;
    el.style.setProperty('--i', String(n++));
    const hot = v => {
      tweenProp(R, 'hoverT', v, dur(0.25), { ease: easeOutCubic, onUpdate: x => { R.floor.emissiveIntensity = 0.3 * x; } });
      el.classList.toggle('hot', v > 0);
    };
    el.addEventListener('pointerenter', () => hot(1));
    el.addEventListener('pointerleave', () => hot(0));
    roomLayer.appendChild(el);
    R.pill = el;
  });
}

const _lp = new THREE.Vector3();
const _lc = new THREE.Vector3();
function updateRoomLabels() {
  const S = admSector;
  if (!S || !roomLayer) return;
  const A = S.adm;
  if (!A.labelsOn && !A.labelsFading) return;
  camera.updateMatrixWorld();
  const w = window.innerWidth, h = window.innerHeight;
  for (const R of A.rooms) {
    const el = R.pill;
    if (!el) continue;
    _lp.set(R.cx, Y0 + ADM_C.FLOOR + 1.7, R.cz).add(S.group.position);
    _lc.copy(_lp).applyMatrix4(camera.matrixWorldInverse);
    let vis = _lc.z < -camera.near * 2;                  // atrás da câmera -> oculta
    let px = 0, py = 0;
    if (vis) {
      _lp.project(camera);
      px = (_lp.x * 0.5 + 0.5) * w;
      py = (-_lp.y * 0.5 + 0.5) * h;
      vis = Math.abs(_lp.x) < 1.04 && Math.abs(_lp.y) < 1.04;   // fora da tela -> oculta
    }
    el.style.visibility = vis ? 'visible' : 'hidden';
    if (vis) el.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -50%)`;
  }
}

/** Botão "Ver interior" / "Fechar interior" no painel de informações (apenas ADM). */
function updateInteriorBtn() {
  const btn = $('#btnInterior');
  if (!btn) return;
  const S = admSector;
  const show = !!(S && state.selected === S);
  btn.hidden = !show;
  if (!show) return;
  const on = S.adm.on;
  $('#btnInteriorLabel').textContent = on ? 'Fechar interior' : 'Ver interior';
  btn.setAttribute('aria-pressed', String(on));
}
function setupInteriorBtn() {
  const btn = $('#btnInterior');
  if (!btn) return;
  btn.addEventListener('click', () => {
    const S = admSector;
    if (!S || state.selected !== S) return;
    const next = !S.adm.on;
    S.adm.autoOpen = next;
    setExplode(next);
    flyTo(Object.assign(sectorFrame(S, next), { view: viewTarget(true), duration: 1.2 }));
  });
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
function sectorFrame(S, open = !!(S.adm && (S.adm.on || S.adm.autoOpen))) {
  if (S.adm && open) {
    // Vista explodida: mais de cima (phi ≈ 0,8) e enquadrando a cobertura elevada (+16 m)
    return {
      target: new THREE.Vector3(S.center.x, 9, S.center.z),
      radius: fitDistance(2.4 * S.R + 26, true),
      phi: 0.62,
      theta: null,
    };
  }
  const extent = 2.15 * S.R + 18;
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
  for (const h of hits) if (isShown(h.object)) return byId.get(h.object.userData.sector);
  return null;
}
/** Objeto realmente visível (ignora partes ocultas, como a fachada do ADM na vista explodida). */
function isShown(o) {
  for (; o; o = o.parent) if (!o.visible) return false;
  return true;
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
    updateInteriorBtn();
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
  updateInteriorBtn();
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
  const sel = state.selected ? state.selected.id : null;
  for (const f of flows) {
    const show = state.fluxo || (sel && f.ids.includes(sel));
    tweenProp(f, 'visible', show ? 1 : 0, dur(0.7), { ease: easeOutCubic });
  }
}

function select(id) {
  const S = id ? byId.get(id) : null;
  if (S && S === state.selected) {         // reenquadra o setor já selecionado
    const open = !!(S.adm && S.adm.autoOpen && !S.adm.on);
    flyTo(Object.assign(sectorFrame(S), {
      view: viewTarget(true),
      onDone: open ? () => { if (state.selected === S) setExplode(true); } : undefined,
    }));
    return;
  }
  state.selected = S;
  document.documentElement.style.setProperty('--accent', S ? S.ui : DEFAULT_ACCENT);

  // O interior do ADM só fica aberto enquanto o ADM está selecionado
  if (admSector) {
    admSector.adm.autoOpen = S === admSector;
    if (S !== admSector) setExplode(false);
  }

  updateVisualTargets();
  updateFlowVisibility();
  updateNavActive();
  renderInfo(S);

  if (S) {
    // No ADM, a explosão começa quando o voo de câmera termina
    const open = !!S.adm;
    flyTo(Object.assign(sectorFrame(S, open), {
      view: viewTarget(true), duration: open ? 1.4 : 1.6,
      onDone: open ? () => { if (state.selected === S) setExplode(true); } : undefined,
    }));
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
  if (admSector && admSector.adm.dirty) updateADM();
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
  updatePond(now);
  updateRoomLabels();
  positionTooltip();
  renderer.render(scene, camera);
}

/** Brilho sutil da água: textura de ondulações à deriva + leve pulso do emissivo (barato). */
function updatePond(now) {
  const S = byId.get('verde');
  if (!S || !S.pond || reduced()) return;
  const k = now * 0.001;
  S.pond.tex.offset.set(k * 0.006, k * 0.004);
  S.pond.mat.emissiveIntensity = 0.05 + 0.035 * Math.sin(k * 0.9);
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
  flows.forEach(fl => fl.mats.forEach(f => { if (f.mat.resolution) f.mat.resolution.set(w, h); }));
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
  setProgress(0.2, 'Logo C3 BIO');
  await loadLogo();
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
  buildRoomLabels();
  updateVisualTargets(); // visão geral já começa colorida
  setupInteriorBtn();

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
  // Pré-aquece os shaders das partes ocultas do ADM (interior e guias) para não travar na 1ª explosão
  if (admSector) {
    const A = admSector.adm;
    A.interiorGroup.visible = true;
    A.rooms.forEach(R => { R.group.visible = true; });
    A.guides.lines.visible = true;
  }
  try { await renderer.compileAsync(scene, camera); } catch (_) { /* ignora */ }
  renderer.render(scene, camera);
  if (admSector) updateADM();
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
