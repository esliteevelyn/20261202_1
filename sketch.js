// =====================================================================
// US Christmas Islands：五大美國城市聖誕小鎮
// three.js：3D 低多邊形場景、夜間模式路燈發光、旋轉金幣、聖誕裝飾
// p5.js   ：全畫面下雪特效、鍵盤與滑鼠控制、HUD 標籤與介面
// =====================================================================
import * as THREE from 'three';
import { createPurpleTree } from './scene.js';

// ---------------- 調色盤 ----------------
const C = {
  sky: 0xfce4ec,
  skyNight: 0x0f172a,
  water: 0xf7c9d8,
  waterNight: 0x16243b,
  side: 0xb9ae9d,
  dark: 0x4b4b55,
  orange: 0xe8743b,
  red: 0xd9483b,
  green: 0x5fae6e,
  yellow: 0xf2c230,
  white: 0xf7f4ee,
  trunk: 0x8b6a4e,
  leaves: [0x9cc77a, 0x86b86a, 0xb3d68f],
};
const hex = n => '#' + n.toString(16).padStart(6, '0');

// ---------------- three.js 基本設定 ----------------
const viewportSize = () => {
  const vv = window.visualViewport;
  return {
    width: Math.round(vv ? vv.width : document.documentElement.clientWidth),
    height: Math.round(vv ? vv.height : document.documentElement.clientHeight),
  };
};
const renderPixelRatio = () => Math.min(Math.max(window.devicePixelRatio || 1, 2), 3);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(renderPixelRatio());
renderer.setSize(viewportSize().width, viewportSize().height);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(C.sky);

const HOME_VIEW_WIDTH = 60, HOME_VIEW_HEIGHT = 36;
const defaultZoom = () => {
  const v = viewportSize();
  return Math.max(HOME_VIEW_HEIGHT, HOME_VIEW_WIDTH / Math.max(v.width / v.height, 0.75));
};
let viewSize = defaultZoom();
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 300);
const CAM_DIST = 52;
const YAW0 = Math.PI / 4, PITCH0 = Math.atan(1 / Math.SQRT2);
let camYaw = YAW0, camPitch = PITCH0;
let yawTarget = YAW0, pitchTarget = PITCH0;
let zoomTarget = defaultZoom();
const PITCH_MIN = 20 * Math.PI / 180, PITCH_MAX = 70 * Math.PI / 180;

function fitCamera() {
  const vps = viewportSize();
  const a = vps.width / vps.height;
  const v = viewSize;
  camera.left = -v * a / 2; camera.right = v * a / 2;
  camera.top = v / 2; camera.bottom = -v / 2;
  camera.updateProjectionMatrix();
}
fitCamera();

// ---------------- 燈光（支援夜間模式切換） ----------------
const hemiLight = new THREE.HemisphereLight(0xffffff, 0x9fbfa0, 1.5);
scene.add(hemiLight);

const sun = new THREE.DirectionalLight(0xfff2dd, 1.7);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 100 });
sun.shadow.bias = -0.0005;
scene.add(sun, sun.target);

// ---------------- 幾何小工具 ----------------
const matCache = {};
const mat = (color) => matCache[color] ??= new THREE.MeshLambertMaterial({ color, flatShading: true });

function box(w, h, d, color, x, y, z, parent = scene) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  parent.add(m);
  return m;
}
function cyl(rt, rb, h, color, x, y, z, parent = scene, seg = 8) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat(color));
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  parent.add(m);
  return m;
}
function ball(r, color, x, y, z, parent = scene, detail = 1) {
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, detail), mat(color));
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  parent.add(m);
  return m;
}
function canvasTex(draw, rx, ry) {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const context = c.getContext('2d');
  context.scale(4, 4);
  draw(context);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
  return t;
}

// ---------------- 可走範圍與障礙物 ----------------
const walkRects = [];
const blockRects = [];
const blockCircles = [];
function walkable(x, z) {
  return walkRects.some(r => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1);
}
function isFree(x, z, r = 0.35) {
  if (!walkable(x, z)) return false;
  if (blockCircles.some(o => Math.hypot(o.x - x, o.z - z) < o.r + r)) return false;
  return !blockRects.some(b => x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r);
}

// ---------------- 水面 ----------------
const water = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshLambertMaterial({ color: C.water }));
water.rotation.x = -Math.PI / 2;
water.position.y = -1.1;
water.receiveShadow = true;
scene.add(water);

const ripples = [];
for (let i = 0; i < 40; i++) {
  const r = box(1.5 + Math.random() * 2, 0.02, 0.12, 0xd8f1f5, (Math.random() - 0.5) * 90, -1.05, (Math.random() - 0.5) * 90);
  r.castShadow = false;
  r.userData.phase = Math.random() * 6;
  ripples.push(r);
}

// ---------------- 地面花紋 ----------------
const TOPS = {
  tile: (w, d) => canvasTex(g => {
    g.fillStyle = '#d9d2c5'; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = '#c4bba9'; g.lineWidth = 4;
    g.strokeRect(0, 0, 128, 128); g.strokeRect(0, 0, 64, 64); g.strokeRect(64, 64, 64, 64);
  }, w / 2, d / 2),
  grass: (w, d) => canvasTex(g => {
    g.fillStyle = '#a8d58a'; g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#97c779';
    for (let i = 0; i < 30; i++) g.fillRect(Math.random() * 128, Math.random() * 128, 4, 4);
  }, w / 3, d / 3),
  deck: (w, d) => canvasTex(g => {
    g.fillStyle = '#d1ab82'; g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#b8916a';
    for (let y = 0; y < 128; y += 32) g.fillRect(0, y, 128, 3);
  }, w / 2, d / 2),
  sand: (w, d) => canvasTex(g => {
    g.fillStyle = '#ece3cf'; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = '#ddd2b9'; g.lineWidth = 3; g.strokeRect(0, 0, 128, 128);
  }, w / 3, d / 3),
};
const stripeTex = (len) => canvasTex(g => {
  g.fillStyle = '#f2c230'; g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#2f2f36';
  for (let x = -128; x < 256; x += 64) { g.beginPath(); g.moveTo(x, 128); g.lineTo(x + 32, 128); g.lineTo(x + 96, 0); g.lineTo(x + 64, 0); g.fill(); }
}, len / 1.2, 1);

// ---------------- 五大美國城市平台 ----------------
const platforms = [
  { no: '01', name: 'New York',      x: 0,   z: 0,   w: 18, d: 16, top: 'tile' },
  { no: '02', name: 'Boston',        x: -21, z: 1,   w: 16, d: 16, top: 'grass' },
  { no: '03', name: 'Chicago',       x: 1,   z: -19, w: 18, d: 12, top: 'sand' },
  { no: '04', name: 'Seattle',       x: 20,  z: -2,  w: 14, d: 18, top: 'deck' },
  { no: '05', name: 'San Francisco', x: 0,   z: 19,  w: 16, d: 12, top: 'tile' },
];
platforms.forEach(p => {
  box(p.w, 1.2, p.d, C.side, p.x, -0.6, p.z);
  const top = new THREE.Mesh(new THREE.BoxGeometry(p.w, 0.06, p.d), new THREE.MeshLambertMaterial({ map: TOPS[p.top](p.w, p.d) }));
  top.position.set(p.x, 0.03, p.z);
  top.receiveShadow = true;
  scene.add(top);
  const s1 = new THREE.Mesh(new THREE.BoxGeometry(p.w, 0.35, 0.03), new THREE.MeshLambertMaterial({ map: stripeTex(p.w) }));
  s1.position.set(p.x, -0.3, p.z + p.d / 2 + 0.02); scene.add(s1);
  const s2 = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.35, p.d), new THREE.MeshLambertMaterial({ map: stripeTex(p.d) }));
  s2.position.set(p.x + p.w / 2 + 0.02, -0.3, p.z); scene.add(s2);
  walkRects.push({ x0: p.x - p.w / 2 + 0.4, x1: p.x + p.w / 2 - 0.4, z0: p.z - p.d / 2 + 0.4, z1: p.z + p.d / 2 - 0.4 });
});

// ---------------- 橋樑 ----------------
function bridge(cx, cz, len, alongX) {
  const g = new THREE.Group();
  g.position.set(cx, 0, cz);
  if (!alongX) g.rotation.y = Math.PI / 2;
  box(len, 0.2, 2.2, C.dark, 0, -0.02, 0, g);
  for (let i = -len / 2 + 0.25; i < len / 2; i += 0.5) box(0.08, 0.01, 2.2, 0x63636e, i, 0.085, 0, g);
  for (const s of [-1, 1]) {
    box(len, 0.1, 0.1, C.yellow, 0, 0.9, s * 1.05, g);
    for (let i = -len / 2 + 0.3; i <= len / 2 - 0.2; i += 1.1) box(0.1, 0.9, 0.1, C.yellow, i, 0.45, s * 1.05, g);
    cyl(0.15, 0.15, 1.2, C.side, 0, -0.7, s * 0.9, g);
  }
  scene.add(g);
  walkRects.push(alongX
    ? { x0: cx - len / 2, x1: cx + len / 2, z0: cz - 0.85, z1: cz + 0.85 }
    : { x0: cx - 0.85, x1: cx + 0.85, z0: cz - len / 2, z1: cz + len / 2 });
}
bridge(-11, 2, 7.2, true);   // New York ↔ Boston
bridge(2, -10.5, 8, false);  // New York ↔ Chicago
bridge(11, -1, 7.2, true);   // New York ↔ Seattle
bridge(4, 10.5, 8, false);   // New York ↔ San Francisco

// ---------------- 道具與聖誕節裝飾 ----------------
function tree(x, z, s = 1) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(s);
  cyl(0.14, 0.2, 1.2, C.trunk, 0, 0.6, 0, g, 6);
  const pick = () => C.leaves[Math.floor(Math.random() * 3)];
  ball(0.8, pick(), 0, 1.7, 0, g);
  ball(0.55, pick(), 0.45, 1.45, 0.25, g);
  ball(0.5, pick(), -0.35, 1.55, -0.3, g);
  g.rotation.y = Math.random() * 6;
  scene.add(g);
  blockCircles.push({ x, z, r: 0.35 * s });
}
function sakura(x, z, s = 1) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(s);
  cyl(0.13, 0.2, 1.3, 0x7a5646, 0, 0.65, 0, g, 6);
  const pinks = [0xf6b8cb, 0xf29bb5, 0xfad3df];
  const pick = () => pinks[Math.floor(Math.random() * 3)];
  ball(0.82, pick(), 0, 1.8, 0, g); ball(0.58, pick(), 0.5, 1.5, 0.2, g); ball(0.52, pick(), -0.4, 1.6, -0.3, g);
  g.rotation.y = Math.random() * 6; scene.add(g);
  blockCircles.push({ x, z, r: 0.35 * s });
}
function pine(x, z, s = 1) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(s);
  cyl(0.12, 0.16, 0.8, C.trunk, 0, 0.4, 0, g, 6);
  [[0.95, 1.0, 1.05], [0.75, 0.9, 1.65], [0.5, 0.8, 2.2]].forEach(([r, h, y], i) =>
    cyl(0.02, r, h, [0x5f9a5a, 0x6fae66, 0x82bf74][i], 0, y, 0, g, 7));
  scene.add(g);
  blockCircles.push({ x, z, r: 0.35 * s });
}
function festiveTree(x, z, s = 1) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(s);
  cyl(0.13, 0.18, 0.85, C.trunk, 0, 0.42, 0, g, 6);
  [[1.05, 1.3, 1.1, 0x4f8e56], [0.82, 1.2, 1.8, 0x5d9f5d], [0.58, 1.05, 2.45, 0x70ad65]].forEach(([r, h, y, c]) => {
    const layer = new THREE.Mesh(new THREE.ConeGeometry(r, h, 8), mat(c));
    layer.position.y = y; layer.castShadow = true; layer.receiveShadow = true; g.add(layer);
  });
  [[0.48, 1.15, 0.43, C.orange], [-0.48, 1.3, 0.38, C.yellow], [0.1, 1.65, 0.76, 0xf7f4ee],
    [-0.48, 1.9, 0.28, C.red], [0.48, 2.0, 0.3, C.yellow], [-0.22, 2.35, 0.53, C.orange]].forEach(([ox, y, oz, c]) =>
    ball(0.13, c, ox, y, oz, g, 0));
  ball(0.22, C.yellow, 0, 3.08, 0, g, 0);
  box(0.55, 0.38, 0.55, C.red, -0.5, 0.19, 0.25, g);
  box(0.52, 0.34, 0.52, C.yellow, 0.52, 0.17, -0.2, g);
  scene.add(g);
  blockCircles.push({ x, z, r: 0.48 * s });
}
function snowman(x, z, rotY = 0) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rotY;
  ball(0.45, C.white, 0, 0.45, 0, g, 1);
  ball(0.32, C.white, 0, 1.02, 0, g, 1);
  cyl(0.22, 0.24, 0.1, C.red, 0, 0.78, 0, g, 10); // 紅圍巾
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.24, 6), mat(C.orange));
  nose.rotation.x = Math.PI / 2; nose.position.set(0, 1.02, 0.36); g.add(nose);
  cyl(0.2, 0.2, 0.26, C.dark, 0, 1.42, 0, g, 8);   // 高禮帽
  cyl(0.32, 0.32, 0.05, C.dark, 0, 1.29, 0, g, 8);
  scene.add(g);
  blockCircles.push({ x, z, r: 0.42 });
}
function statueOfLiberty(x, z) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const stone = 0xb9ad9d, patina = 0x62a996, highlight = 0x78bba8;
  box(1.8, 0.28, 1.8, stone, 0, 0.14, 0, g);
  cyl(0.62, 0.82, 1.25, stone, 0, 0.9, 0, g, 8);
  box(1.65, 0.18, 1.65, 0x9e9589, 0, 1.62, 0, g);
  box(1.05, 0.48, 1.05, stone, 0, 1.94, 0, g);

  const robe = new THREE.Mesh(new THREE.ConeGeometry(0.48, 1.25, 8), mat(patina));
  robe.position.set(0, 2.82, 0); robe.castShadow = true; robe.receiveShadow = true; g.add(robe);
  box(0.58, 0.68, 0.42, patina, 0, 3.42, 0, g);
  ball(0.25, highlight, 0, 3.96, 0, g, 1);
  for (const eyeX of [-0.08, 0.08]) ball(0.025, 0x354c49, eyeX, 3.99, 0.22, g, 0);

  cyl(0.29, 0.29, 0.1, highlight, 0, 4.18, 0, g, 12);
  for (let i = 0; i < 7; i++) {
    const angle = i * Math.PI * 2 / 7;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.35, 5), mat(highlight));
    spike.position.set(Math.cos(angle) * 0.23, 4.38, Math.sin(angle) * 0.23);
    spike.castShadow = true; g.add(spike);
  }

  const raisedArm = cyl(0.1, 0.12, 0.72, patina, -0.42, 3.92, 0, g, 8);
  raisedArm.rotation.z = 0.28;
  const forearm = cyl(0.085, 0.1, 0.6, patina, -0.56, 4.48, 0, g, 8);
  forearm.rotation.z = 0.06;
  ball(0.12, highlight, -0.58, 4.8, 0, g, 1);
  cyl(0.07, 0.09, 0.52, 0xa78a42, -0.58, 5.05, 0, g, 8);
  cyl(0.2, 0.12, 0.12, 0xd7b957, -0.58, 5.34, 0, g, 8);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.34, 6), mat(0xffcf68));
  flame.position.set(-0.58, 5.56, 0); flame.castShadow = true; g.add(flame);

  const loweredArm = cyl(0.09, 0.11, 0.72, patina, 0.4, 3.36, 0, g, 8);
  loweredArm.rotation.z = -0.35;
  box(0.32, 0.38, 0.12, 0x4d8c7c, 0.58, 3.02, 0.12, g);
  g.scale.setScalar(1.5);
  scene.add(g);
  blockCircles.push({ x, z, r: 1.5 });
}
function wreath(x, y, z) {
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.09, 6, 20), mat(0x4f8e56));
  ring.position.set(x, y, z); ring.castShadow = true; scene.add(ring);
  for (const [bx, by] of [[-0.2, 0.2], [0.2, 0.2], [0, -0.22]]) ball(0.1, C.red, x + bx, y + by, z + 0.04);
  ball(0.12, C.yellow, x, y - 0.39, z + 0.04);
}
function bush(x, z, color) {
  ball(0.35, C.leaves[0], x, 0.25, z, scene, 0);
  ball(0.12, color, x + 0.15, 0.55, z + 0.1, scene, 0);
  ball(0.1, color, x - 0.15, 0.5, z - 0.05, scene, 0);
}
function bench(x, z, rotY = 0) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rotY;
  box(1.6, 0.1, 0.5, 0xb07d52, 0, 0.45, 0, g);
  box(1.6, 0.4, 0.08, 0xb07d52, 0, 0.75, -0.22, g);
  for (const s of [-0.65, 0.65]) box(0.08, 0.45, 0.45, C.dark, s, 0.22, 0, g);
  scene.add(g);
}

// ---------------- 路燈（夜間模式會發光） ----------------
const lampHeads = [];
const lampLights = [];
const lampHeadMat = new THREE.MeshLambertMaterial({ color: 0xfff1b8, emissive: 0x000000, emissiveIntensity: 0 });

function lamp(x, z) {
  cyl(0.06, 0.08, 2.4, C.dark, x, 1.2, z, scene, 6);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.24, 0.38), lampHeadMat);
  head.position.set(x, 2.45, z);
  head.castShadow = true;
  scene.add(head);
  lampHeads.push(head);

  const pt = new THREE.PointLight(0xffcf6e, 0, 14, 1.5);
  pt.position.set(x, 2.35, z);
  scene.add(pt);
  lampLights.push(pt);

  blockCircles.push({ x, z, r: 0.15 });
}

function cone(x, z) {
  cyl(0.02, 0.22, 0.6, C.orange, x, 0.3, z, scene, 8);
  cyl(0.13, 0.15, 0.08, C.white, x, 0.33, z, scene, 8);
}
function bike(color) {
  const g = new THREE.Group();
  for (const s of [-0.55, 0.55]) {
    const w = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.05, 6, 16), mat(C.dark));
    w.position.set(0, 0.36, s); w.rotation.y = Math.PI / 2; w.castShadow = true; g.add(w);
  }
  box(0.06, 0.06, 1.1, color, 0, 0.62, 0, g);
  box(0.06, 0.45, 0.06, color, 0, 0.6, -0.15, g);
  box(0.2, 0.06, 0.3, 0x333333, 0, 0.84, -0.15, g);
  box(0.5, 0.05, 0.05, C.dark, 0, 0.95, 0.5, g);
  box(0.05, 0.4, 0.05, color, 0, 0.75, 0.5, g);
  return g;
}
function bus(x, z) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  box(5, 1.9, 2.1, C.orange, 0, 1.25, 0, g);
  box(5.05, 0.2, 2.15, C.white, 0, 2.25, 0, g);
  for (let i = -1.8; i <= 1.8; i += 0.9) box(0.7, 0.6, 2.15, 0x9fd1e0, i, 1.55, 0, g);
  box(0.05, 0.7, 1.6, 0x9fd1e0, 2.5, 1.5, 0, g);
  for (const wx of [-1.6, 1.6]) for (const wz of [-1, 1]) {
    const w = cyl(0.42, 0.42, 0.3, C.dark, wx, 0.42, wz, g, 12); w.rotation.x = Math.PI / 2;
  }
  scene.add(g);
  blockRects.push({ x0: x - 2.5, x1: x + 2.5, z0: z - 1.05, z1: z + 1.05 });
}

// ---- 01 New York ----
bus(-2.5, -4.6);
const shelter = new THREE.Group(); shelter.position.set(-2.5, 0, -2.4);
box(3, 0.12, 1.2, C.red, 0, 2.2, 0, shelter);
for (const s of [-1.3, 1.3]) box(0.1, 2.2, 0.1, C.dark, s, 1.1, -0.4, shelter);
box(2.6, 1.2, 0.05, 0xcfe8ee, 0, 1.2, -0.45, shelter);
scene.add(shelter);
for (let i = 0; i < 6; i++) box(0.5, 0.02, 2.4, C.white, -5 + i * 0.85, 0.07, 4.2);
for (let i = 0; i < 4; i++) { const b = bike(C.orange); b.position.set(3.4 + i * 0.75, 0.05, -3.2); scene.add(b); }
box(3.4, 0.12, 0.12, C.dark, 4.5, 0.6, -4.1);
blockRects.push({ x0: 3, x1: 6.2, z0: -4.2, z1: -2.5 });
lamp(-7.2, 0.5); lamp(7.2, 0.5); lamp(-7.2, -6.4);
cone(-6, 2.6); cone(-6.6, 3.2); cone(1, 2.6);
scene.add(createPurpleTree(THREE, -6.6, 6.2));
blockCircles.push({ x: -6.6, z: 6.2, r: 0.35 });
festiveTree(7, -6.3, 1.0);
scene.add(createPurpleTree(THREE, 6.8, 6.1, 1.1));
blockCircles.push({ x: 6.8, z: 6.1, r: 0.35 * 1.1 });
snowman(-6.8, -4.2, 0.5);
bench(4.5, 3.6, Math.PI);
statueOfLiberty(-4.5, -1.5);

// ---- 02 Boston ----
const court = box(8, 0.05, 5, 0x4f7a55, -21, 0.07, 1);
court.castShadow = false;
box(8, 0.02, 0.08, C.white, -21, 0.11, -1.4); box(8, 0.02, 0.08, C.white, -21, 0.11, 3.4);
box(0.08, 0.02, 4.9, C.white, -21, 0.11, 1);
const ring = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.04, 4, 32), mat(C.white));
ring.rotation.x = Math.PI / 2; ring.position.set(-21, 0.11, 1); scene.add(ring);
for (const gx of [-25, -17]) {
  box(0.08, 1, 0.08, C.white, gx, 0.5, 0); box(0.08, 1, 0.08, C.white, gx, 0.5, 2); box(0.08, 0.08, 2, C.white, gx, 1, 1);
}
[[-26.5, -4.5], [-26.6, 6.6], [-15.6, -4.6], [-23.5, -4.9], [-18.2, 6.9], [-26.8, 1.5], [-15.5, 7]].forEach(([x, z]) => sakura(x, z, 0.85 + Math.random() * 0.4));
bench(-21, 6.4, Math.PI); bench(-21, -4.6);
[[-24.5, 6.8, 0xf28fad], [-17, -5, 0xf2c230], [-27, -1.8, 0xf28fad], [-15.4, 3.5, 0xffffff]].forEach(([x, z, c]) => bush(x, z, c));
festiveTree(-14.2, -1.2, 0.95);
snowman(-25.8, 4.5, 0.8);
lamp(-15.2, 5.2);

// ---- 03 Chicago ----
const school = new THREE.Group(); school.position.set(1, 0, -21.6);
box(9, 3.4, 3, 0xf1e6cf, 0, 1.7, 0, school);
box(9.6, 0.4, 3.6, C.red, 0, 3.6, 0, school);
for (let i = -3.5; i <= 3.5; i += 1.4) { box(0.8, 0.7, 0.05, 0x9fd1e0, i, 2.5, 1.52, school); box(0.8, 0.7, 0.05, 0x9fd1e0, i, 1.2, 1.52, school); }
box(1.4, 1.6, 0.06, 0x8b6a4e, 0, 0.8, 1.53, school);
box(3, 0.6, 0.1, C.white, 0, 3.05, 1.55, school);
scene.add(school);
blockRects.push({ x0: -3.5, x1: 5.5, z0: -23.1, z1: -20.1 });
cyl(0.05, 0.05, 4, C.white, -5, 2, -18.5, scene, 6);
blockCircles.push({ x: -5, z: -18.5, r: 0.15 });
const flag = box(1.1, 0.7, 0.03, C.red, -4.45, 3.6, -18.5);
scene.add(createPurpleTree(THREE, 7.6, -22.8));
blockCircles.push({ x: 7.6, z: -22.8, r: 0.35 });
scene.add(createPurpleTree(THREE, -5.6, -23));
blockCircles.push({ x: -5.6, z: -23, r: 0.35 });
tree(7.8, -15.5, 0.85);
for (let i = 0; i < 5; i++) box(0.12, 0.6, 0.12, C.white, -1.2 + i * 0.6, 0.3, -16);
bush(-6, -15.2, 0xf2c230); bush(8, -19, 0xf28fad);
festiveTree(8.2, -18.2, 0.95); wreath(1, 2, -20.04);
snowman(-4.2, -15.6, 0.3);
lamp(5.8, -15.2);

// ---- 04 Seattle ----
for (let z = -9.5; z <= 5.5; z += 1) box(0.1, 0.8, 0.1, C.white, 25.7, 0.4, z);
box(0.08, 0.08, 15.2, C.white, 25.7, 0.8, -2);
bench(24.4, -5, -Math.PI / 2); bench(24.4, 0, -Math.PI / 2);
lamp(24.8, -7.5); lamp(24.8, 3);
pine(15.6, -8.6, 1.1); pine(15.8, 4.8, 1.25); pine(18.5, -9, 0.85); pine(17.2, 5.4, 0.8);
festiveTree(22.5, 5.5, 0.95);
snowman(16.8, -4.8, 1.2);
const boats = [];
[[31, -4, 0], [28, 10, 1.2], [-31, -8, 2.2]].forEach(([x, z, r]) => {
  const g = new THREE.Group(); g.position.set(x, -1, z); g.rotation.y = r;
  box(3, 0.6, 1.3, C.white, 0, 0.1, 0, g);
  box(3.05, 0.15, 1.35, C.red, 0, -0.15, 0, g);
  box(1, 0.7, 0.9, 0x9fd1e0, -0.3, 0.75, 0, g);
  scene.add(g); boats.push(g);
});

// ---- 05 San Francisco ----
const awningTex = canvasTex(g => {
  for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#ffffff' : '#d9483b'; g.fillRect(i * 16, 0, 16, 128); }
}, 1, 1);
function stall(x, z, goods) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  box(1.8, 0.8, 0.9, 0xb07d52, 0, 0.4, 0, g);
  for (const sx of [-0.85, 0.85]) for (const sz of [-0.4, 0.4]) box(0.07, 2, 0.07, C.dark, sx, 1, sz, g);
  const aw = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.08, 1.3), new THREE.MeshLambertMaterial({ map: awningTex }));
  aw.position.set(0, 2.05, 0.1); aw.rotation.x = 0.18; aw.castShadow = true; g.add(aw);
  for (let i = 0; i < 5; i++) ball(0.13, goods[i % goods.length], -0.6 + i * 0.3, 0.92, 0.15, g, 0);
  scene.add(g);
  blockRects.push({ x0: x - 0.95, x1: x + 0.95, z0: z - 0.5, z1: z + 0.5 });
}
function house(x, z, wall, roof) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  box(2.6, 2, 2.2, wall, 0, 1, 0, g);
  const rg = new THREE.CylinderGeometry(1.5, 1.5, 3, 3); rg.rotateY(Math.PI / 2); rg.rotateZ(Math.PI / 2);
  const r = new THREE.Mesh(rg, mat(roof)); r.scale.set(1, 0.6, 1); r.position.y = 2.45; r.castShadow = true; g.add(r);
  box(0.6, 1, 0.05, 0x8b6a4e, 0.5, 0.5, 1.11, g);
  box(0.6, 0.5, 0.05, 0x9fd1e0, -0.6, 1.2, 1.11, g);
  scene.add(g);
  blockRects.push({ x0: x - 1.3, x1: x + 1.3, z0: z - 1.1, z1: z + 1.1 });
}
house(-4.6, 21.4, 0xf6e7c8, C.red); house(-1.4, 21.6, 0xdcecf0, C.orange);
stall(0.4, 19, [C.red, C.yellow]);
stall(3.2, 19, [0x86b86a, 0xf29bb5]);
stall(6.0, 19, [0xf2a33a, C.red]);
sakura(-6, 15.4, 0.8); lamp(6.3, 14.6);
festiveTree(-6.2, 23.6, 0.95); wreath(-4.6, 1.35, 22.52); wreath(-1.4, 1.35, 22.72);
snowman(6.4, 22.5, -0.8);

// ---------------- 旋轉金幣（收集物） ----------------
const coinMat = new THREE.MeshLambertMaterial({ color: 0xffd700, emissive: 0x664400, emissiveIntensity: 0.35 });
const coinGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.09, 16);
coinGeo.rotateZ(Math.PI / 2);

const coinCoords = [
  [-4.5, 1.2], [2.5, 3.2], [6.5, -0.5],        // New York
  [-11, 2], [-18, -3.5], [-24, 5.2],           // Bridge & Boston
  [2, -10.5], [-3.2, -15.5], [6.2, -17.5],     // Bridge & Chicago
  [11, -1], [19.5, -6.5], [22.5, -2.5],        // Bridge & Seattle
  [4, 10.5], [-2.5, 16.5], [1.8, 22.5],        // Bridge & San Francisco
];
const coins = coinCoords.map(([x, z], idx) => {
  const m = new THREE.Mesh(coinGeo, coinMat);
  m.position.set(x, 0.7, z);
  m.castShadow = true;
  scene.add(m);
  return { mesh: m, x, z, collected: false, phase: idx * 0.7 };
});
let coinScore = 0;

// ---------------- 公仔角色 ----------------
function makeChibi({ skin = 0xf3cba5, shirt = 0x5b8def, pants = 0x4a5370, hair = 0x3b2a20, helmet = null, bag = null, ponytail = null, glasses = false } = {}) {
  const g = new THREE.Group();
  const limb = (r, len, color, x, y) => {
    const pivot = new THREE.Group(); pivot.position.set(x, y, 0);
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 3, 8), mat(color));
    m.position.y = -len / 2 - r * 0.5; m.castShadow = true;
    pivot.add(m); g.add(pivot);
    return pivot;
  };
  const legL = limb(0.11, 0.3, pants, -0.13, 0.5);
  const legR = limb(0.11, 0.3, pants, 0.13, 0.5);
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 0.3, 4, 10), mat(shirt));
  body.position.y = 0.8; body.castShadow = true; g.add(body);
  const armL = limb(0.08, 0.28, shirt, -0.36, 1.0);
  const armR = limb(0.08, 0.28, shirt, 0.36, 1.0);
  const head = new THREE.Group(); head.position.y = 1.45; g.add(head);
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.38, 16, 12), mat(skin));
  face.castShadow = true; head.add(face);
  for (const s of [-0.13, 0.13]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), mat(0x2b2b30));
    eye.position.set(s, 0.02, 0.35); head.add(eye);
  }
  let hairMesh = null;
  if (helmet) {
    const hm = new THREE.Mesh(new THREE.SphereGeometry(0.42, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(helmet));
    hm.position.y = 0.04; hm.castShadow = true; head.add(hm);
    box(0.5, 0.05, 0.2, helmet, 0, 0.06, 0.4, head);
  } else {
    hairMesh = new THREE.Mesh(new THREE.SphereGeometry(0.4, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2.2), mat(hair));
    hairMesh.position.set(0, 0.03, -0.03); hairMesh.rotation.x = -0.25; hairMesh.castShadow = true; head.add(hairMesh);
  }
  const hatGroup = new THREE.Group(); hatGroup.position.y = 0.08; head.add(hatGroup);
  const hairStyleGroup = new THREE.Group(); head.add(hairStyleGroup);
  if (bag) box(0.4, 0.45, 0.2, bag, 0, 0.85, -0.3, g);
  let tail = null;
  if (ponytail) {
    tail = new THREE.Group(); tail.position.set(0, 0.05, -0.36); head.add(tail);
    ball(0.13, ponytail, 0, 0, -0.06, tail);
    ball(0.15, ponytail, 0, -0.2, -0.12, tail);
    ball(0.1, ponytail, 0, -0.38, -0.12, tail);
    box(0.2, 0.06, 0.06, C.red, 0, 0.02, -0.02, tail);
  }
  if (glasses) for (const s of [-0.13, 0.13]) {
    const r = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.018, 4, 12), mat(0x2b2b30));
    r.position.set(s, 0.02, 0.37); head.add(r);
  }
  g.userData = { legL, legR, armL, armR, body, head, hairMesh, hairStyleGroup, hatGroup, tail, phase: Math.random() * 6 };
  scene.add(g);
  return g;
}
function animateWalk(ch, amount, dt) {
  const u = ch.userData;
  u.phase += dt * 10 * amount;
  const sw = Math.sin(u.phase) * 0.7 * amount;
  u.legL.rotation.x = sw; u.legR.rotation.x = -sw;
  u.armL.rotation.x = -sw; u.armR.rotation.x = sw;
  const bob = Math.abs(Math.sin(u.phase)) * 0.06 * amount;
  u.body.position.y = 0.8 + bob; u.head.position.y = 1.45 + bob;
  if (u.tail) u.tail.rotation.z = Math.sin(u.phase) * 0.35 * amount;
}
const faceTo = (ch, dx, dz) => { ch.rotation.y = Math.atan2(dx, dz); };

// ---- 玩家 ----
const player = makeChibi({ shirt: C.green, pants: 0x2f3a5c, hair: 0x2b1d14, bag: C.yellow });
player.position.set(0, 0.06, 1);
let playerName = '冒險者';
const hairColors = { brown: 0x2b1d14, black: 0x17151a, blonde: 0xe5bd67, chestnut: 0x8b4b2f, pink: 0xd979a3 };
function applyHairStyle(style, color) {
  const group = player.userData.hairStyleGroup;
  group.clear();
  if (style !== 'long') return;
  const hairMaterial = mat(color).clone();
  const back = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 10), hairMaterial);
  back.position.set(0, -0.18, -0.2); back.scale.set(0.9, 1.35, 0.72); back.castShadow = true; group.add(back);
  for (const x of [-0.29, 0.29]) {
    const lock = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.68, 4, 8), hairMaterial);
    lock.position.set(x, -0.3, 0.03); lock.castShadow = true; group.add(lock);
  }
}
function applyHat(type) {
  const group = player.userData.hatGroup;
  group.clear();
  if (type === 'santa') {
    cyl(0.29, 0.29, 0.09, C.white, 0, 0.2, 0, group, 12);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.23, 0.55, 8), mat(C.red));
    tip.position.set(0, 0.48, 0); tip.rotation.z = -0.18; tip.castShadow = true; group.add(tip);
    ball(0.09, C.white, -0.06, 0.77, 0, group, 1);
  } else if (type === 'beanie') {
    cyl(0.29, 0.29, 0.12, 0x8e5ca6, 0, 0.2, 0, group, 12);
    ball(0.27, 0x8e5ca6, 0, 0.32, 0, group, 1);
    ball(0.08, C.white, 0, 0.59, 0, group, 1);
  } else if (type === 'cap') {
    const crown = new THREE.Mesh(new THREE.SphereGeometry(0.29, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(0x4f78bd));
    crown.position.y = 0.16; crown.castShadow = true; group.add(crown);
    box(0.48, 0.05, 0.36, 0x4f78bd, 0, 0.14, 0.18, group);
  }
}
const playerRing = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 24), new THREE.MeshBasicMaterial({ color: C.yellow, transparent: true, opacity: 0.85 }));
playerRing.rotation.x = -Math.PI / 2; scene.add(playerRing);

// ---- 小狗 ----
function makeDog() {
  const g = new THREE.Group();
  const fur = 0xd9a066, dark = 0x8b5a33;
  box(0.34, 0.3, 0.62, fur, 0, 0.48, 0, g);
  const head = new THREE.Group(); head.position.set(0, 0.74, 0.36); g.add(head);
  box(0.32, 0.3, 0.3, fur, 0, 0, 0, head);
  box(0.16, 0.12, 0.14, 0xf0d2a8, 0, -0.06, 0.2, head);
  box(0.07, 0.06, 0.05, 0x2b2b30, 0, -0.02, 0.28, head);
  for (const s of [-1, 1]) {
    box(0.09, 0.16, 0.06, dark, s * 0.13, 0.17, -0.04, head);
    box(0.05, 0.05, 0.03, 0x2b2b30, s * 0.08, 0.05, 0.16, head);
  }
  const legs = [];
  for (const [x, z] of [[-0.11, 0.2], [0.11, 0.2], [-0.11, -0.2], [0.11, -0.2]]) {
    const pv = new THREE.Group(); pv.position.set(x, 0.36, z); g.add(pv);
    box(0.09, 0.32, 0.09, fur, 0, -0.16, 0, pv); legs.push(pv);
  }
  const tail = new THREE.Group(); tail.position.set(0, 0.58, -0.3); g.add(tail);
  const tm = box(0.06, 0.06, 0.28, dark, 0, 0.08, -0.12, tail); tm.rotation.x = -0.6;
  g.userData = { legs, tail, head, phase: 0 };
  scene.add(g);
  return g;
}
function makeCompanion(type) {
  if (type === 'dog') return makeDog();
  const g = new THREE.Group(), legs = [];
  const petBall = (r, color, x, y, z, scale) => {
    const m = ball(r, color, x, y, z, g, 1);
    if (scale) m.scale.set(...scale);
    return m;
  };
  const leg = (x, z, color) => {
    const pivot = new THREE.Group(); pivot.position.set(x, 0.3, z); g.add(pivot);
    box(0.08, 0.24, 0.08, color, 0, -0.12, 0, pivot);
    legs.push(pivot);
  };
  let tail = null, wings = [];
  if (type === 'gingerbread') {
    const cookie = 0xa85d32, icing = 0xfff1d6;
    petBall(0.37, cookie, 0, 0.88, 0, [0.9, 1.15, 0.62]);
    petBall(0.29, cookie, 0, 1.58, 0.04);
    for (const x of [-0.11, 0.11]) {
      petBall(0.045, 0x2b2b30, x, 1.62, 0.3);
      const arm = cyl(0.09, 0.1, 0.56, cookie, x < 0 ? -0.39 : 0.39, 1.02, 0, g, 8);
      arm.rotation.z = x < 0 ? -0.55 : 0.55;
      box(0.2, 0.08, 0.16, icing, x < 0 ? -0.53 : 0.53, 1.23, 0, g);
    }
    for (const y of [0.83, 1.02, 1.21]) petBall(0.065, icing, 0, y, 0.24);
    for (const x of [-0.13, 0.13]) {
      leg(x, 0.04, cookie);
      box(0.2, 0.07, 0.16, icing, x, 0.08, 0.03, g);
    }
    box(0.16, 0.05, 0.04, 0xd9483b, 0, 1.47, 0.31, g);
  } else if (type === 'dinosaur') {
    const scales = 0x40b85a, lightScales = 0x9bdc45, belly = 0xffd166;
    const accentScales = 0x2c8a9e, spots = 0x216c54;
    petBall(0.72, scales, 0, 1.35, 0, [1.05, 0.9, 1.4]);
    petBall(0.5, lightScales, 0, 2.65, 0.86, [1.1, 0.85, 1.15]);
    cyl(0.27, 0.38, 1.1, scales, 0, 2.05, 0.55, g, 8);
    box(0.62, 0.35, 0.62, lightScales, 0, 2.42, 1.22, g);
    petBall(0.38, belly, 0, 1.16, 0.25, [0.9, 0.9, 1.2]);
    for (const x of [-0.62, 0.62]) {
      for (const [y, z] of [[1.22, -0.35], [1.52, 0], [1.32, 0.42]]) {
        petBall(0.1, spots, x, y, z, [1, 0.9, 0.8]);
      }
    }
    for (const x of [-0.27, 0.27]) {
      petBall(0.09, 0xffffff, x, 2.77, 1.15);
      petBall(0.045, 0x2b2b30, x, 2.77, 1.22);
      const arm = cyl(0.08, 0.1, 0.42, accentScales, x * 1.65, 1.72, 0.5, g, 7);
      arm.rotation.z = x < 0 ? -0.45 : 0.45;
    }
    for (const x of [-0.14, 0.14]) petBall(0.035, spots, x, 2.52, 1.54);
    const tailMesh = new THREE.Mesh(new THREE.ConeGeometry(0.38, 1.5, 8), mat(accentScales));
    tail = new THREE.Group(); tail.position.set(0, 1.42, -0.72); g.add(tail);
    tailMesh.rotation.x = -Math.PI / 2; tailMesh.position.z = -0.45; tailMesh.castShadow = true; tail.add(tailMesh);
    for (const [i, z] of [-0.45, -0.05, 0.35, 0.72].entries()) {
      const spikeColor = i % 2 === 0 ? 0xf27b4b : 0xffc857;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.28, 5), mat(spikeColor));
      spike.position.set(0, 2.08, z); spike.castShadow = true; g.add(spike);
    }
    for (const x of [-0.43, 0.43]) {
      const pivot = new THREE.Group(); pivot.position.set(x, 0.85, 0); g.add(pivot);
      box(0.32, 0.82, 0.38, scales, 0, -0.36, 0, pivot);
      box(0.48, 0.18, 0.48, accentScales, 0, -0.78, 0.08, pivot);
      legs.push(pivot);
    }
    g.scale.setScalar(1.35);
  } else if (type === 'cat') {
    petBall(0.28, 0xe7a46d, 0, 0.46, 0, [0.95, 0.75, 1.2]);
    petBall(0.25, 0xf0c18f, 0, 0.73, 0.28);
    for (const x of [-0.15, 0.15]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.22, 6), mat(0xe7a46d));
      ear.position.set(x, 0.96, 0.28); g.add(ear);
      leg(x, 0.19, 0xe7a46d); leg(x, -0.19, 0xe7a46d);
    }
    tail = new THREE.Group(); tail.position.set(0, 0.52, -0.33); g.add(tail);
    const tailMesh = box(0.07, 0.07, 0.42, 0xe7a46d, 0, 0.1, -0.19, tail); tailMesh.rotation.x = -0.35;
  } else if (type === 'rabbit') {
    petBall(0.28, 0xf2eee8, 0, 0.45, 0, [0.95, 0.9, 1.15]);
    petBall(0.23, 0xffffff, 0, 0.72, 0.28);
    for (const x of [-0.12, 0.12]) {
      const ear = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.38, 3, 8), mat(0xf2eee8));
      ear.position.set(x, 1.12, 0.26); ear.rotation.z = x < 0 ? -0.12 : 0.12; g.add(ear);
      leg(x, 0.2, 0xf2eee8); leg(x, -0.2, 0xf2eee8);
    }
    petBall(0.1, 0xf4a9bd, 0, 0.43, -0.3);
  } else if (type === 'bird') {
    petBall(0.3, 0x68b9d1, 0, 0.52, 0, [0.95, 0.9, 1.15]);
    petBall(0.21, 0x82cde0, 0, 0.78, 0.17);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.2, 5), mat(C.orange));
    beak.rotation.x = Math.PI / 2; beak.position.set(0, 0.75, 0.39); g.add(beak);
    for (const x of [-0.23, 0.23]) {
      wings.push(petBall(0.17, 0x4d9fb9, x, 0.55, 0, [0.45, 0.8, 1.1]));
      leg(x * 0.5, 0, C.orange);
    }
    tail = new THREE.Group(); tail.position.set(0, 0.52, -0.27); g.add(tail);
    box(0.05, 0.05, 0.3, 0x4d9fb9, 0, 0, -0.13, tail);
  } else {
    petBall(0.31, 0xdba96f, 0, 0.48, 0, [1, 0.9, 1.15]);
    petBall(0.23, 0xf0c18f, 0, 0.68, 0.26);
    for (const x of [-0.15, 0.15]) {
      petBall(0.09, 0xdba96f, x, 0.86, 0.26);
      leg(x, 0.2, 0xdba96f); leg(x, -0.2, 0xdba96f);
    }
    petBall(0.09, 0xf0c18f, -0.12, 0.62, 0.44);
    petBall(0.09, 0xf0c18f, 0.12, 0.62, 0.44);
    petBall(0.08, 0xdba96f, 0, 0.42, -0.32);
  }
  g.userData = {
    legs, tail, wings, phase: 0,
    radius: type === 'dinosaur' ? 0.65 : 0.35,
    followDistance: type === 'dinosaur' ? 3 : 1.5,
  };
  scene.add(g);
  return g;
}
let companion = makeCompanion('dog');
companion.position.set(0, 0.06, 2.5);
function setCompanion(type) {
  if (companion) scene.remove(companion);
  companion = type === 'none' ? null : makeCompanion(type);
  if (!companion) return;
  if (type === 'dinosaur') {
    const back = new THREE.Vector3(Math.sin(player.rotation.y), 0, Math.cos(player.rotation.y));
    const distance = companion.userData.followDistance;
    companion.position.set(player.position.x - back.x * distance, 0.06, player.position.z - back.z * distance);
  } else {
    companion.position.set(player.position.x, 0.06, player.position.z + 1.5);
  }
}

// ---- NPC 老師、路人、騎士 ----
const teacher = makeChibi({ shirt: 0xffffff, pants: 0x8a8a92, hair: 0x4a3a30, glasses: true });
teacher.position.set(-2.3, 0.06, -16.7);
teacher.rotation.y = 0.4;
blockCircles.push({ x: -2.3, z: -16.7, r: 0.35 });

const walkers = [
  { look: { shirt: 0x7ab07a, hair: 0x6b4a2b }, path: [[-24, -2.5], [-18, -2.5], [-18, 4.5], [-24, 4.5]], speed: 1.6 },
  { look: { shirt: 0xd9d9d9, hair: 0xdddddd, pants: 0x777777 }, path: [[23, -8], [23, 4]], speed: 0.9 },
  { look: { shirt: 0xf2a6b8, helmet: C.yellow, bag: C.orange }, path: [[-1, -17.5], [5, -17.5]], speed: 1.4 },
  { look: { shirt: 0x5b8def, helmet: C.yellow, bag: 0x7ab07a }, path: [[2, -13], [2, -8], [2, -13]], speed: 1.2 },
].map(w => ({ ...w, ch: makeChibi(w.look), i: 0 }));
walkers.forEach(w => w.ch.position.set(w.path[0][0], 0.06, w.path[0][1]));

const cyclist = new THREE.Group(); scene.add(cyclist);
const cycleBike = bike(0x5b8def); cyclist.add(cycleBike);
const rider = makeChibi({ shirt: 0x7ab07a, helmet: C.yellow });
scene.remove(rider); cyclist.add(rider);
rider.position.set(0, 0.35, -0.15);
rider.userData.armL.rotation.x = rider.userData.armR.rotation.x = -1.1;
const cyclePath = [[0, 1.4], [6.3, 1.4], [6.3, 5.6], [0, 5.6]];
let cycleIdx = 0;
cyclist.position.set(cyclePath[0][0], 0.06, cyclePath[0][1]);

// ---------------- 集章點 ----------------
const spotRingGeometry = new THREE.RingGeometry(0.7, 0.95, 32);
const spotDiskGeometry = new THREE.CircleGeometry(0.825, 32);
const spots = [
  { id: 1, name: 'NY Crosswalk',   x: -2.5, z: 6 },
  { id: 2, name: 'NY Bike Hub',    x: 4.6,  z: -1.6 },
  { id: 3, name: 'Boston Park',    x: -21,  z: 4.6 },
  { id: 4, name: 'Seattle Pier',   x: 21,   z: 2 },
  { id: 5, name: 'Chicago Campus', x: 1,    z: -17 },
  { id: 6, name: 'SF Market',      x: 3,    z: 16.2 },
];
spots.forEach(s => {
  const r = new THREE.Mesh(
    spotRingGeometry,
    new THREE.MeshBasicMaterial({ color: C.orange, transparent: true, opacity: 0.92 })
  );
  r.rotation.x = -Math.PI / 2; r.position.set(s.x, 0.09, s.z);
  scene.add(r);
  s.ring = r; s.state = null; s.first = null; s.wasIn = false;
});

// ---------------- 英文單字測驗題庫（每題皆不同，第一個選項為正解） ----------------
const QUIZ = {
  1: { q: '【New York】英文單字 "pedestrian" 的中文意思是？',
       opts: ['行人', '駕駛員', '紅綠燈', '斑馬線'],
       exp: 'pedestrian (n.) 指的是「行人」。例句：Cars must stop for pedestrians at the crosswalk.' },
  2: { q: '【New York】英文單字 "commute" 的中文意思是？',
       opts: ['通勤', '旅遊', '迷路', '停車'],
       exp: 'commute (v.) 指每天往返住家與公司/學校的「通勤」。' },
  3: { q: '【Boston】英文單字 "festive" 的中文意思是？',
       opts: ['充滿節慶氣氛的', '寒冷刺骨的', '安靜無聲的', '擁擠不堪的'],
       exp: 'festive (adj.) 表示「節慶的、歡樂的」，常用來形容聖誕節氣氛（festive atmosphere）。' },
  4: { q: '【Seattle】英文單字 "harbor" 的中文意思是？',
       opts: ['港口、海港', '燈塔', '沙灘', '島嶼'],
       exp: 'harbor (n.) 是「港口、海港」，西雅圖以美麗的海港景觀聞名。' },
  5: { q: '【Chicago】英文單字 "scholarship" 的中文意思是？',
       opts: ['獎學金', '畢業典禮', '圖書館', '學生證'],
       exp: 'scholarship (n.) 是「獎學金」，由 scholar（學者）演變而來。' },
  6: { q: '【San Francisco】英文單字 "souvenir" 的中文意思是？',
       opts: ['紀念品', '明信片', '折扣券', '收據'],
       exp: 'souvenir (n.) 指旅行時買來留念的「紀念品」。' },
};

// ---------------- 六位單字提示角色 ----------------
const HELPERS = [
  { name: 'Alex', role: 'New York 嚮導', q: 1, x: -4.4, z: 6.2, color: '#2f6fb0', look: { shirt: 0x2f6fb0, hair: 0x2b1d14, pants: 0x3f4a66 },
    tips: ['字根 ped- 跟「腳」有關（例如 pedal 腳踏板）', '所以 pedestrian 是用腳走路的人喔！'] },
  { name: 'Chloe', role: '單車通勤族', q: 2, x: 6.3, z: -0.9, color: '#c2577a', look: { shirt: 0xf29bb5, hair: 0x5a3a2a, pants: 0x4a5370, ponytail: 0x5a3a2a },
    tips: ['上班族每天搭捷運或騎車去公司就叫 commute', '名詞 commuter 則是通勤族'] },
  { name: 'Ben', role: 'Boston 聖誕大使', q: 3, x: -18.6, z: 5.8, color: '#5f8f4f', look: { shirt: 0x7ab07a, hair: 0x9a9a9a, pants: 0x4b4b55, glasses: true },
    tips: ['看到 festival（節日）就能聯想到 festive', '形容聖誕樹和彩燈帶來的「節慶氣氛」'] },
  { name: 'Captain Sam', role: 'Seattle 船長', q: 4, x: 19.2, z: 3.6, color: '#2b7a78', look: { shirt: 0x3a86a8, hair: 0xdddddd, pants: 0x777777, helmet: 0xf2c230 },
    tips: ['船隻停靠避風的地方叫做 harbor', '跟 port（港口）意思非常接近'] },
  { name: 'Prof. Lin', role: 'Chicago 教授', q: 5, teacher: true, color: '#26262c',
    tips: ['scholar 是「學者、學生」的意思', '成績優秀在大學能申請到的補助就是 scholarship'] },
  { name: 'Mia', role: 'SF 市集店長', q: 6, x: 5.6, z: 16.0, color: '#d9483b', look: { shirt: 0xd9483b, hair: 0x3b2a20, pants: 0x3f4a66, bag: 0x5fae6e },
    tips: ['去舊金山漁人碼頭逛市集最常買的伴手禮', '法文原意是「記憶」，英文指紀念品'] },
];
HELPERS.forEach(h => {
  if (h.teacher) { h.ch = teacher; h.x = teacher.position.x; h.z = teacher.position.z; return; }
  h.ch = makeChibi(h.look); h.ch.position.set(h.x, 0.06, h.z); h.ch.rotation.y = Math.random() * 6;
  blockCircles.push({ x: h.x, z: h.z, r: 0.35 });
});
const stOf = id => spots.find(s => s.id === id);

// ---------------- 多人連線 ----------------
const SERVER_URL = 'http://127.0.0.1:3000';
const TEACHER_RESET_SERVER_URL = 'http://127.0.0.1:3000';
const ROLE_SHIRTS = [C.green, C.red, 0x5b8def, C.orange];
let characterId = 0;

function applyRoleAppearance(character, id) {
  const shirtMaterial = mat(ROLE_SHIRTS[id] || ROLE_SHIRTS[0]);
  character.userData.body.material = shirtMaterial;
  [character.userData.armL, character.userData.armR].forEach(arm =>
    arm.children.forEach(part => { if (part.isMesh) part.material = shirtMaterial; }));
}
function applyCharacterRole(id) {
  characterId = id;
  applyRoleAppearance(player, id);
}

// ---------------- 夜間模式切換 (N 鍵) ----------------
let isNight = false;
const $ = id => document.getElementById(id);
const nightBtn = $('nightBtn');

function toggleNight() {
  isNight = !isNight;
  scene.background.set(isNight ? C.skyNight : C.sky);
  water.material.color.set(isNight ? C.waterNight : C.water);
  hemiLight.intensity = isNight ? 0.32 : 1.5;
  sun.intensity = isNight ? 0.22 : 1.7;
  sun.color.set(isNight ? 0x7aa2f7 : 0xfff2dd);

  // lampHeads 發光與路燈點光源開啟
  lampHeadMat.emissive.set(isNight ? 0xffd266 : 0x000000);
  lampHeadMat.emissiveIntensity = isNight ? 1.4 : 0;
  lampLights.forEach(pt => { pt.intensity = isNight ? 18 : 0; });

  nightBtn.textContent = isNight ? '☀️ 日間模式 (N)' : '🌙 夜間模式 (N)';
  nightBtn.setAttribute('aria-pressed', String(isNight));
}
nightBtn.addEventListener('click', toggleNight);

// ---------------- MP 多人連線、排行榜與聊天室 ----------------
const MP = window.MP;
const remotePlayers = new Map();
let currentRoster = [];
let rankSnapshot = [];
let unreadMessages = 0;
let connectionStatus = 'offline';
let connectionProfile = null;
let requestedJoinProfile = null;
let gameHasStarted = false;
let teacherRequestTimeout = null;

function setNetworkStatus(status, message) {
  connectionStatus = typeof status === 'string' ? status.toLowerCase() : 'offline';
  const labels = {
    connecting: '⏳ 正在連線到多人伺服器…',
    online: '✅ 多人伺服器已連線',
    offline: '⚪ 多人伺服器尚未連線',
    error: message ? `❌ ${message}` : '❌ 多人伺服器連線失敗'
  };
  const label = labels[connectionStatus] || message || '⚠️ 多人伺服器狀態未知';
  ['networkStatus', 'introNetworkStatus'].forEach(id => {
    const element = $(id);
    element.textContent = label;
    element.dataset.status = connectionStatus;
  });
}
function connectMultiplayer(name, look) {
  connectionProfile = { name, look };
  setNetworkStatus('connecting');
  MP.connect(SERVER_URL, { name, look, room: '' });
}
function rankEntries(data) {
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.rank)) return data.rank;
  if (data && Array.isArray(data.entries)) return data.entries;
  if (data && Array.isArray(data.players)) return data.players;
  return [];
}
function renderLeaderboard() {
  const byId = new Map();
  const addEntries = (entries, fromRank) => entries.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object') return;
    const name = String(entry.name || entry.nickname || entry.playerName || `玩家 ${index + 1}`);
    const id = String(entry.id || name);
    const old = byId.get(id) || {};
    const nValue = Number(entry.n ?? entry.correct ?? entry.score ?? old.n ?? 0);
    const firstValue = Number(entry.firstTry ?? entry.firstCorrect ?? entry.first ?? old.firstTry ?? 0);
    byId.set(id, {
      ...old,
      id,
      name,
      n: Number.isFinite(nValue) ? Math.max(0, Math.min(6, nValue)) : 0,
      firstTry: Number.isFinite(firstValue) ? Math.max(0, Math.min(6, firstValue)) : 0,
      done: Boolean(entry.done) || old.done || nValue >= 6,
      order: fromRank ? Number(entry.order ?? entry.rank ?? index + 1) : old.order,
      fromRank: fromRank || old.fromRank,
    });
  });
  addEntries(rankSnapshot, true);
  addEntries(currentRoster, false);
  const entries = Array.from(byId.values()).sort((a, b) => {
    if (a.fromRank && b.fromRank && Number.isFinite(a.order) && Number.isFinite(b.order) && a.order !== b.order) return a.order - b.order;
    return Number(b.done) - Number(a.done) || b.n - a.n || b.firstTry - a.firstTry || a.name.localeCompare(b.name);
  });
  const list = $('leaderboardList');
  list.replaceChildren();
  if (!entries.length) {
    const empty = document.createElement('li');
    empty.textContent = '等待玩家連線…';
    list.appendChild(empty);
    return;
  }
  entries.forEach((entry, index) => {
    const row = document.createElement('li');
    row.textContent = `${index + 1}. ${entry.name} — ${entry.n}/6 題${entry.done ? ' ✅' : ''}`;
    list.appendChild(row);
  });
}
function appendChatMessage(message) {
  if (!message || typeof message.text !== 'string') return;
  const row = document.createElement('p');
  row.className = message.sys ? 'chat-message chat-system' : 'chat-message';
  row.textContent = message.sys ? message.text : `${String(message.name || '玩家')}：${message.text}`;
  const messages = $('chatMessages');
  messages.appendChild(row);
  while (messages.children.length > 100) messages.firstElementChild.remove();
  messages.scrollTop = messages.scrollHeight;
  if (!$('chatPanel').classList.contains('on')) {
    unreadMessages++;
    $('chatToggle').textContent = `💬 聊天 (${unreadMessages})`;
  }
}
function updateRemotePlayers(list) {
  if (!Array.isArray(list)) return;
  currentRoster = list.filter(entry => entry && typeof entry === 'object');
  renderLeaderboard();
  const activeIds = new Set();
  currentRoster.forEach(remote => {
    if (remote.me || remote.id === MP.me || typeof remote.id !== 'string' ||
        !Number.isFinite(remote.x) || !Number.isFinite(remote.z) || !Number.isFinite(remote.r)) return;
    activeIds.add(remote.id);
    const look = Number.isInteger(remote.look) && remote.look >= 0 && remote.look < ROLE_SHIRTS.length ? remote.look : 0;
    let state = remotePlayers.get(remote.id);
    if (!state) {
      const model = makeChibi({ shirt: ROLE_SHIRTS[look], pants: 0x4a5370, hair: 0x3b2a20 });
      model.position.set(remote.x, 0.06, remote.z);
      state = { model, name: String(remote.name || '玩家'), look, x: remote.x, z: remote.z, facing: remote.r };
      remotePlayers.set(remote.id, state);
    } else {
      state.name = String(remote.name || '玩家');
      state.x = remote.x;
      state.z = remote.z;
      state.facing = remote.r;
      if (state.look !== look) {
        state.look = look;
        applyRoleAppearance(state.model, look);
      }
    }
  });
  remotePlayers.forEach((state, id) => {
    if (activeIds.has(id)) return;
    scene.remove(state.model);
    state.model.traverse(part => { if (part.geometry) part.geometry.dispose(); });
    remotePlayers.delete(id);
  });
}
if (MP) {
  MP.on('status', setNetworkStatus);
  MP.on('welcome', info => {
    if (info && typeof info.name === 'string') playerName = info.name;
    if (requestedJoinProfile) {
      if (connectionProfile && connectionProfile.name === requestedJoinProfile.name &&
          connectionProfile.look === requestedJoinProfile.look) {
        requestedJoinProfile = null;
      } else {
        connectMultiplayer(requestedJoinProfile.name, requestedJoinProfile.look);
        return;
      }
    }
    if (gameHasStarted) MP.send('game-start', {});
    MP.progress(spots.filter(s => s.state === 'ok').length, spots.filter(s => s.first === true).length);
  });
  MP.on('players', updateRemotePlayers);
  MP.on('rank', data => {
    rankSnapshot = rankEntries(data);
    renderLeaderboard();
  });
  MP.on('chat', appendChatMessage);
  MP.onMessage('teacher-reset-result', data => {
    if (teacherRequestTimeout) clearTimeout(teacherRequestTimeout);
    teacherRequestTimeout = null;
    $('teacherSubmit').disabled = false;
    $('teacherCancel').disabled = false;
    $('teacherPassword').value = '';
    $('teacherStatus').textContent = data && typeof data.message === 'string'
      ? data.message
      : '伺服器沒有回傳驗證結果。';
    if (data && data.ok) $('mTeacher').classList.remove('on');
  });
  MP.onMessage('teacher-reset', () => {
    resetLocalRound(false);
    appendChatMessage({ name: '系統', text: '老師已清空排行榜並開啟新一局。', sys: true });
  });
  connectMultiplayer(playerName, characterId);
} else setNetworkStatus('error', '多人連線工具載入失敗');

$('chatToggle').onclick = () => {
  const open = $('chatPanel').classList.toggle('on');
  $('chatToggle').setAttribute('aria-expanded', String(open));
  if (open) {
    unreadMessages = 0;
    $('chatToggle').textContent = '💬 聊天';
    $('chatMessages').scrollTop = $('chatMessages').scrollHeight;
    $('chatInput').focus();
  }
};
$('chatClose').onclick = () => {
  $('chatPanel').classList.remove('on');
  $('chatToggle').setAttribute('aria-expanded', 'false');
};
$('chatForm').onsubmit = event => {
  event.preventDefault();
  const text = Array.from($('chatInput').value.trim()).slice(0, 200).join('');
  if (!text) return;
  if (!MP || !MP.joined) {
    setNetworkStatus('offline', '連線後才能傳送訊息');
    return;
  }
  MP.chat(text);
  $('chatInput').value = '';
};

function resetLocalRound(reportProgress = true) {
  if (teacherRequestTimeout) clearTimeout(teacherRequestTimeout);
  teacherRequestTimeout = null;
  spots.forEach(spot => { spot.state = null; spot.first = null; });
  coins.forEach(coin => { coin.collected = false; coin.mesh.visible = true; });
  coinScore = 0;
  player.position.set(0, 0.06, 1);
  moveTo = null;
  UI.cur = null;
  ['mQuiz', 'mHelp', 'mEnd', 'mTeacher'].forEach(id => $(id).classList.remove('on'));
  $('teacherForm').reset();
  $('teacherSubmit').disabled = false;
  $('teacherCancel').disabled = false;
  $('teacherStatus').textContent = '';
  UI.refresh();
  if (reportProgress && MP?.joined) MP.progress(0, 0);
}

// ---------------- 測驗與分數介面 ----------------
const UI = {
  open: () => document.querySelector('.mask.on') !== null,
  cur: null,
  refresh() {
    const correct = spots.filter(s => s.state === 'ok').length;
    const firstOk = spots.filter(s => s.first === true).length;
    $('stat').textContent = `英文單字測驗 ${correct} / ${spots.length} 答對・一次答對 ${firstOk} 題`;
    $('scoreBar').textContent = `🪙 金幣分數：${coinScore}`;
    $('dots').innerHTML = spots.map(s => `<span class="${s.state || ''}">${s.state === 'ok' ? '✓' : s.state === 'bad' ? '✗' : s.id}</span>`).join('');
    spots.forEach(s => {
      s.ring.geometry = s.state === 'ok' ? spotDiskGeometry : spotRingGeometry;
      s.ring.material.color.set(C.orange);
    });
  },
  quiz(s) {
    const Q = QUIZ[s.id]; UI.cur = s;
    const order = [0, 1, 2, 3].sort(() => Math.random() - 0.5);
    $('quizCard').innerHTML = `<span class="tag">第 ${s.id} 題・${s.name}</span>${s.state === 'bad' ? ' <span class="tag" style="background:#a8332a">再試一次</span>' : ''}
      <h2>${Q.q}</h2>${order.map((o, i) => `<button class="opt" data-o="${o}"><i>${i + 1}</i><span>${Q.opts[o]}</span></button>`).join('')}
      <div class="fb" id="fb"></div><button class="btn" id="qClose">稍後再答</button>`;
    $('quizCard').querySelectorAll('.opt').forEach(b => b.onclick = () => UI.answer(+b.dataset.o));
    $('qClose').onclick = () => UI.close('mQuiz');
    $('mQuiz').classList.add('on');
  },
  answer(o) {
    const s = UI.cur, Q = QUIZ[s.id], ok = o === 0, h = HELPERS.find(x => x.q === s.id);
    if (!s.quizBusy) {
      s.quizBusy = true;
      if (s.first === null) s.first = ok;
      s.state = ok ? 'ok' : 'bad';
      $('quizCard').querySelectorAll('.opt').forEach(b => {
        b.disabled = true; const v = +b.dataset.o;
        if (ok && v === 0) b.classList.add('ok');
        else if (!ok && v === o) b.classList.add('bad');
      });
      const fb = $('fb'); fb.className = 'fb ' + (ok ? 'ok' : 'bad');
      fb.innerHTML = ok ? `✅ <b>答對了！地上的圓圈已變成實心橘色。</b><br>${Q.exp}` : `❌ <b>答錯了！</b>可以找附近的 💡<b>${h.name}</b> 看單字提示，再回來挑戰。`;
      $('qClose').textContent = '繼續'; s.quizBusy = false; UI.cur = ok ? null : s;
      UI.refresh();
      if (MP?.joined) MP.progress(spots.filter(spot => spot.state === 'ok').length, spots.filter(spot => spot.first === true).length);
      if (ok && spots.every(spot => spot.state === 'ok')) {
        fb.innerHTML = `🎉 <b>全部答對！測驗完成！</b><br>${Q.exp}`;
        $('qClose').textContent = '查看完成結果';
        setTimeout(() => {
          UI.close('mQuiz');
          UI.end();
        }, 900);
      }
    }
  },
  close(id) {
    $(id).classList.remove('on');
  },
  help() {
    $('helpCard').innerHTML = `<span class="tag" style="background:#f2c230;color:#26262c">💡 HELP</span><h2>單字提示角色</h2>` +
      HELPERS.map((h, i) => {
        const s = stOf(h.q);
        return `<div class="hcard"><div class="av" style="background:${h.color}">${h.name[0]}</div>
        <div><b>${h.name}</b> <em>${h.role}</em><small>在「${s.name}」旁・第 ${h.q} 題 ${s.state === 'ok' ? '✓' : '（待完成）'}</small>
        <ul>${h.tips.map(t => `<li>${t}</li>`).join('')}</ul></div><button class="go" data-i="${i}">帶我去</button></div>`;
      }).join('') + `<button class="btn" id="hClose">關閉</button>`;
    $('helpCard').querySelectorAll('.go').forEach(b => b.onclick = () => {
      const h = HELPERS[+b.dataset.i]; moveTo = { x: h.x + 0.9, z: h.z + 0.9 }; UI.close('mHelp');
    });
    $('hClose').onclick = () => UI.close('mHelp');
    $('mHelp').classList.add('on');
  },
  near(h) {
    const el = $('near'), show = h && !UI.open();
    el.style.display = show ? 'block' : 'none'; $('tipline').style.display = show ? 'none' : '';
    if (!show || el.dataset.h === h.name) return;
    el.dataset.h = h.name;
    el.innerHTML = `<div class="who"><div class="av" style="background:${h.color}">${h.name[0]}</div><b>${h.name}</b><em>${h.role}</em>
      <span style="margin-left:auto;font-size:12px;color:#7b7b86">第 ${h.q} 題提示</span></div><ul>${h.tips.map(t => `<li>${t}</li>`).join('')}</ul>`;
  },
  end() {
    const firstOk = spots.filter(s => s.first === true).length;
    $('endCard').innerHTML = `<span class="tag" style="background:#5fae6e">Merry Christmas!</span><h2>六個英文單字測驗全部通關 🎉</h2>
      <div style="font-size:14px;color:#6b6b75">一次答對題數 / 金幣總分</div>
      <div class="big">${firstOk} / 6 🪙 ${coinScore}</div>` +
      spots.map(s => `<div class="row"><span>第 ${s.id} 題・${s.name}</span><span>${s.first ? '✅ 一次答對' : '🔁 看提示後答對'}</span></div>`).join('') +
      `<button class="btn" id="again">再玩一次</button>`;
    $('again').onclick = () => {
      resetLocalRound();
      UI.close('mEnd');
    };
    $('mEnd').classList.add('on');
  },
};
function startAdventure(resetProgress = false) {
  if (resetProgress) resetLocalRound();
  playerName = $('characterName').value.trim().slice(0, 12) || '冒險者';
  applyCharacterRole(Number($('characterSelect').value));
  const hair = hairColors[$('hairSelect').value];
  if (player.userData.hairMesh) player.userData.hairMesh.material = mat(hair).clone();
  applyHairStyle($('hairStyleSelect').value, hair);
  applyHat($('hatSelect').value);
  setCompanion($('petSelect').value);
  gameHasStarted = true;
  if (MP) {
    requestedJoinProfile = { name: playerName, look: characterId };
    if (MP.joined) {
      if (!connectionProfile || connectionProfile.name !== playerName || connectionProfile.look !== characterId) {
        connectMultiplayer(playerName, characterId);
      } else {
        requestedJoinProfile = null;
        MP.send('game-start', {});
      }
    } else if (connectionStatus !== 'connecting') connectMultiplayer(playerName, characterId);
  }
  $('teacherStartBtn').hidden = false;
  startDefaultMusic();
  UI.close('mIntro');
}
$('startBtn').onclick = () => startAdventure();
$('teacherStartBtn').onclick = () => {
  if (!TEACHER_RESET_SERVER_URL || SERVER_URL !== TEACHER_RESET_SERVER_URL) {
    setNetworkStatus('error', '老師驗證尚未啟用；請先部署 server.js 並設定伺服器網址。');
    return;
  }
  if (!MP?.joined) {
    setNetworkStatus('offline', '連線後才能使用老師開局');
    return;
  }
  $('teacherForm').reset();
  $('teacherSubmit').disabled = false;
  $('teacherCancel').disabled = false;
  $('teacherStatus').textContent = '';
  $('mTeacher').classList.add('on');
  $('teacherUsername').focus();
};
$('teacherCancel').onclick = () => {
  if (teacherRequestTimeout) clearTimeout(teacherRequestTimeout);
  teacherRequestTimeout = null;
  $('teacherPassword').value = '';
  $('mTeacher').classList.remove('on');
};
$('teacherForm').onsubmit = event => {
  event.preventDefault();
  const username = $('teacherUsername').value.trim();
  const password = $('teacherPassword').value;
  if (!MP?.joined) {
    $('teacherStatus').textContent = '尚未連上多人伺服器。';
    return;
  }
  if (!username || !password) {
    $('teacherStatus').textContent = '請輸入帳號與密碼。';
    return;
  }
  $('teacherSubmit').disabled = true;
  $('teacherCancel').disabled = true;
  $('teacherStatus').textContent = '正在由伺服器驗證…';
  MP.send('teacher-reset-request', { username, password });
  $('teacherPassword').value = '';
  teacherRequestTimeout = setTimeout(() => {
    teacherRequestTimeout = null;
    $('teacherSubmit').disabled = false;
    $('teacherCancel').disabled = false;
    $('teacherStatus').textContent = '伺服器沒有回應，請確認伺服器版本與連線狀態。';
  }, 10_000);
};
$('helpBtn').onclick = () => UI.help();

// ---------------- YouTube 背景音樂 ----------------
const musicBtn = $('musicBtn'), musicPanel = $('musicPanel'), musicStatus = $('musicStatus');
const MUSIC_VIDEO_ID = 'pOIGQ2Zu7a4', MUSIC_PLAYLIST_ID = 'RDEMCmOamoI3aM_Ry_stxj-I4g';
const MUSIC_SOURCE_URL = 'https://youtu.be/pOIGQ2Zu7a4?list=RDEMCmOamoI3aM_Ry_stxj-I4g';
let youtubePlayer = null, youtubeReady = false, musicPlaying = location.protocol !== 'file:', musicPlayRequested = false, youtubeApiLoading = false;
let youtubeUnavailable = false;

function musicError(message, detail) {
  musicPlaying = false;
  musicPlayRequested = false;
  youtubeUnavailable = true;
  musicBtn.disabled = false;
  musicBtn.textContent = '⚠️ 音樂無法播放';
  musicBtn.setAttribute('aria-label', '音樂無法播放');
  musicBtn.setAttribute('aria-pressed', 'false');
  musicBtn.title = `${message} 再按一次可直接開啟音樂來源。`;
  musicPanel.classList.remove('on');
  musicStatus.textContent = message;
  console.error(message, detail || '');
}
function playYouTubeMusic() {
  if (!youtubeReady || !youtubePlayer) return;
  musicPlayRequested = true;
  youtubePlayer.setVolume(100);
  youtubePlayer.playVideo();
  musicStatus.textContent = '正在啟動播放，音量已設為 100%；若無法播放請用下方來源連結。';
}
function startDefaultMusic() {
  if (!musicPlaying || location.protocol === 'file:' || youtubeUnavailable) return;
  musicPlayRequested = true;
  if (youtubeReady) playYouTubeMusic();
}
function initializeYouTubePlayer() {
  if (!window.YT || !window.YT.Player || youtubePlayer) return;
  const playerVars = {
    controls: 1, playsinline: 1, loop: 1,
    listType: 'playlist', list: MUSIC_PLAYLIST_ID,
  };
  if (/^https?:$/.test(location.protocol)) playerVars.origin = location.origin;
  youtubePlayer = new window.YT.Player('youtubePlayer', {
    width: '320',
    height: '200',
    videoId: MUSIC_VIDEO_ID,
    playerVars,
    events: {
      onReady(event) {
        youtubeReady = true;
        musicBtn.disabled = false;
        musicBtn.textContent = musicPlaying ? '🔊 音樂：開' : '🎵 音樂：關';
        musicBtn.setAttribute('aria-label', musicPlaying ? '停止背景音樂' : '播放背景音樂');
        musicBtn.setAttribute('aria-pressed', String(musicPlaying));
        event.target.setVolume(100);
        musicStatus.textContent = '點按播放；播放器音量已設為 100%。';
        if (musicPlayRequested) playYouTubeMusic();
      },
      onError(event) {
        musicError(`YouTube 播放器錯誤（${event.data}），請確認影片可播放或直接開啟來源連結。`, event.data);
      },
      onStateChange(event) {
        if (event.data === window.YT.PlayerState.ENDED && musicPlaying) playYouTubeMusic();
        if (event.data === window.YT.PlayerState.PLAYING) musicStatus.textContent = '正在播放 YouTube 音樂（音量 100%）。';
        if (event.data === window.YT.PlayerState.PAUSED && musicPlaying) {
          musicPlaying = false;
          musicPlayRequested = false;
          musicPanel.classList.remove('on');
          musicBtn.textContent = '🎵 音樂：關';
          musicBtn.setAttribute('aria-label', '播放背景音樂');
          musicBtn.setAttribute('aria-pressed', 'false');
        }
      },
    },
  });
}
window.onYouTubeIframeAPIReady = initializeYouTubePlayer;
function loadYouTubeApi() {
  if (window.YT && window.YT.Player) {
    initializeYouTubePlayer();
    return;
  }
  if (youtubeApiLoading) return;
  youtubeApiLoading = true;
  const script = document.createElement('script');
  script.src = 'https://www.youtube.com/iframe_api';
  script.onerror = () => musicError('YouTube 音樂 API 載入失敗，請檢查網路連線。');
  document.head.appendChild(script);
}
function toggleYouTubeMusic() {
  if (location.protocol === 'file:' || youtubeUnavailable) {
    musicPanel.classList.remove('on');
    musicBtn.title = '已在新分頁開啟 YouTube 音樂來源。';
    musicBtn.textContent = '↗ 音樂來源';
    window.open(MUSIC_SOURCE_URL, '_blank', 'noopener,noreferrer');
    return;
  }
  if (musicPlaying) {
    musicPlaying = false;
    musicPlayRequested = false;
    if (youtubeReady && youtubePlayer) youtubePlayer.pauseVideo();
    musicPanel.classList.remove('on');
    musicBtn.textContent = '🎵 音樂：關';
    musicBtn.setAttribute('aria-label', '播放背景音樂');
    musicBtn.setAttribute('aria-pressed', 'false');
    return;
  }
  musicPlaying = true;
  musicPlayRequested = true;
  musicPanel.classList.remove('on');
  musicBtn.textContent = '🔊 音樂：開';
  musicBtn.setAttribute('aria-label', '停止背景音樂');
  musicBtn.setAttribute('aria-pressed', 'true');
  playYouTubeMusic();
}
musicBtn.addEventListener('click', toggleYouTubeMusic);
if (location.protocol === 'file:') {
  musicBtn.disabled = false;
  musicBtn.textContent = '↗ 音樂來源';
  musicBtn.title = '本機直接開啟的頁面會在新分頁開啟 YouTube 音樂來源。';
} else {
  musicBtn.setAttribute('aria-pressed', 'true');
  musicBtn.textContent = '🔊 音樂：開';
  loadYouTubeApi();
}

// ---------------- 全域鍵盤事件 ----------------
addEventListener('keydown', e => {
  if ($('mQuiz').classList.contains('on')) {
    const n = +e.key; const btns = [...$('quizCard').querySelectorAll('.opt')];
    if (n >= 1 && n <= 4 && btns[n - 1] && !btns[n - 1].disabled) btns[n - 1].click();
    if (e.key === 'Enter' || e.key === 'Escape') $('qClose').click();
    return;
  }
  if (e.target.closest && e.target.closest('input, textarea, select')) return;
  if (e.key === 'Enter' && $('mIntro').classList.contains('on') && e.target.tagName !== 'INPUT') $('startBtn').click();
  if (e.key === 'Escape') UI.close('mHelp');
  if ((e.key === 'h' || e.key === 'H') && !UI.open()) UI.help();
  if ((e.key === 'n' || e.key === 'N') && !UI.open()) toggleNight();
});
UI.refresh();

// ---------------- 攝影機與狀態 ----------------
const target = new THREE.Vector3(0, 0, 1);
let moveTo = null;
const SCREEN_RIGHT = new THREE.Vector3(), SCREEN_UP = new THREE.Vector3();
addEventListener('resize', () => {
  const vps = viewportSize();
  renderer.setPixelRatio(renderPixelRatio());
  renderer.setSize(vps.width, vps.height);
  fitCamera();
});
window.visualViewport?.addEventListener('resize', () => {
  const vps = viewportSize();
  renderer.setPixelRatio(renderPixelRatio());
  renderer.setSize(vps.width, vps.height);
  fitCamera();
});

// =====================================================================
// p5.js：主迴圈、下雪特效、輸入、HUD 介面
// =====================================================================
new p5((p) => {
  const FONT = "'Noto Sans TC', 'PingFang TC', 'Microsoft JhengHei', sans-serif";
  const labelHits = [];
  const snowflakes = [];
  const ray = new THREE.Raycaster();
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.06);

  p.setup = () => {
    p.pixelDensity(renderPixelRatio());
    const vps = viewportSize();
    p.createCanvas(vps.width, vps.height).parent('hud');
    p.textFont(FONT);
    for (let i = 0; i < 210; i++) {
      snowflakes.push({
        x: Math.random() * p.width,
        y: Math.random() * p.height,
        size: 1.8 + Math.random() * 3.8,
        speed: 20 + Math.random() * 40,
        drift: -10 + Math.random() * 20,
        alpha: 130 + Math.random() * 120,
      });
    }
  };
  p.windowResized = () => {
    const vps = viewportSize();
    p.pixelDensity(renderPixelRatio());
    p.resizeCanvas(vps.width, vps.height);
  };

  const toScreen = (x, y, z) => {
    const v = new THREE.Vector3(x, y, z).project(camera);
    return { x: (v.x + 1) / 2 * p.width, y: (1 - v.y) / 2 * p.height };
  };

  let downX = 0, downY = 0, dragging = false, skip = false;
  const onUI = e => UI.open() || (e && e.target && e.target.closest && e.target.closest('.ui'));
  p.mousePressed = (e) => { skip = onUI(e); downX = p.mouseX; downY = p.mouseY; dragging = false; if (!skip) return false; };
  p.mouseDragged = () => {
    if (skip) return;
    if (Math.hypot(p.mouseX - downX, p.mouseY - downY) > 5) dragging = true;
    if (!dragging) return false;
    yawTarget -= (p.mouseX - p.pmouseX) * 0.008;
    pitchTarget = p.constrain(pitchTarget + (p.mouseY - p.pmouseY) * 0.006, PITCH_MIN, PITCH_MAX);
    return false;
  };
  p.mouseReleased = () => {
    if (skip) { skip = false; return; }
    if (dragging) { dragging = false; return false; }
    const hit = labelHits.find(h => p.mouseX > h.x && p.mouseX < h.x + h.w && p.mouseY > h.y && p.mouseY < h.y + h.h);
    if (hit) { moveTo = hit.spot ? { x: hit.spot.x, z: hit.spot.z } : { x: hit.helper.x + 0.9, z: hit.helper.z + 0.9 }; return false; }
    ray.setFromCamera(new THREE.Vector2(p.mouseX / p.width * 2 - 1, -(p.mouseY / p.height) * 2 + 1), camera);
    const pt = new THREE.Vector3();
    if (ray.ray.intersectPlane(groundPlane, pt) && walkable(pt.x, pt.z)) moveTo = { x: pt.x, z: pt.z };
    return false;
  };
  p.mouseWheel = (e) => { if (onUI(e)) return; zoomTarget = p.constrain(zoomTarget + e.delta * 0.02, 8, 65); return false; };
  p.keyPressed = () => {
    if (UI.open() || document.activeElement === $('chatInput')) return;
    if (p.key === 'q' || p.key === 'Q') yawTarget -= Math.PI / 2;
    if (p.key === 'e' || p.key === 'E') yawTarget += Math.PI / 2;
    if (p.key === 'r' || p.key === 'R') {
      yawTarget = YAW0 + Math.round((camYaw - YAW0) / (Math.PI * 2)) * Math.PI * 2;
      pitchTarget = PITCH0; zoomTarget = defaultZoom();
    }
    if ([32, 37, 38, 39, 40].includes(p.keyCode)) return false;
  };

  function tryMove(ch, dx, dz, radius = 0.35) {
    const x = ch.position.x, z = ch.position.z;
    if (isFree(x + dx, z + dz, radius)) { ch.position.x += dx; ch.position.z += dz; return true; }
    if (isFree(x + dx, z, radius)) { ch.position.x += dx; return true; }
    if (isFree(x, z + dz, radius)) { ch.position.z += dz; return true; }
    return false;
  }

  function update(dt, t) {
    // ---- 玩家移動 ----
    let kx = 0, ky = 0;
    if (p.keyIsDown(p.LEFT_ARROW) || p.keyIsDown(65)) kx -= 1;
    if (p.keyIsDown(p.RIGHT_ARROW) || p.keyIsDown(68)) kx += 1;
    if (p.keyIsDown(p.UP_ARROW) || p.keyIsDown(87)) ky += 1;
    if (p.keyIsDown(p.DOWN_ARROW) || p.keyIsDown(83)) ky -= 1;
    if (p.keyIsDown(187) || p.keyIsDown(107) || p.keyIsDown(61)) zoomTarget = Math.max(8, zoomTarget - 18 * dt);
    if (p.keyIsDown(189) || p.keyIsDown(109) || p.keyIsDown(173)) zoomTarget = Math.min(65, zoomTarget + 18 * dt);
    SCREEN_RIGHT.set(Math.cos(camYaw), 0, -Math.sin(camYaw));
    SCREEN_UP.set(-Math.sin(camYaw), 0, -Math.cos(camYaw));
    if (UI.open() || document.activeElement === $('chatInput')) { kx = ky = 0; moveTo = null; }

    let mx = 0, mz = 0;
    if (kx || ky) {
      moveTo = null;
      mx = SCREEN_RIGHT.x * kx + SCREEN_UP.x * ky;
      mz = SCREEN_RIGHT.z * kx + SCREEN_UP.z * ky;
    } else if (moveTo) {
      mx = moveTo.x - player.position.x; mz = moveTo.z - player.position.z;
      if (Math.hypot(mx, mz) < 0.15) { moveTo = null; mx = mz = 0; }
    }
    const len = Math.hypot(mx, mz);
    if (len > 0) {
      const step = 5 * dt;
      if (!tryMove(player, mx / len * step, mz / len * step)) moveTo = null;
      faceTo(player, mx, mz);
      animateWalk(player, 1, dt);
    } else animateWalk(player, 0, dt);
    playerRing.position.set(player.position.x, 0.1, player.position.z);
    if (MP?.joined) MP.move(player.position.x, player.position.z, player.rotation.y);
    remotePlayers.forEach(remote => {
      const blend = 1 - Math.exp(-dt * 12);
      const dx = remote.x - remote.model.position.x, dz = remote.z - remote.model.position.z;
      remote.model.position.x += dx * blend;
      remote.model.position.z += dz * blend;
      const facingDelta = Math.atan2(Math.sin(remote.facing - remote.model.rotation.y), Math.cos(remote.facing - remote.model.rotation.y));
      remote.model.rotation.y += facingDelta * blend;
      animateWalk(remote.model, Math.min(1, Math.hypot(dx, dz) * 3), dt);
    });

    // ---- 旋轉金幣與拾取判定 ----
    coins.forEach(c => {
      if (c.collected) return;
      c.mesh.rotation.y += dt * 3.2;
      c.mesh.position.y = 0.68 + Math.sin(t * 3 + c.phase) * 0.12;
      if (Math.hypot(c.x - player.position.x, c.z - player.position.z) < 0.9) {
        c.collected = true;
        c.mesh.visible = false;
        coinScore += 10;
        UI.refresh();
      }
    });

    // ---- 隨行小動物 ----
    if (companion) {
      const back = new THREE.Vector3(Math.sin(player.rotation.y), 0, Math.cos(player.rotation.y));
      const followDistance = companion.userData.followDistance || 1.5;
      const gx = player.position.x - back.x * followDistance, gz = player.position.z - back.z * followDistance;
      const ddx = gx - companion.position.x, ddz = gz - companion.position.z, dd = Math.hypot(ddx, ddz);
      const du = companion.userData;
      if (dd > 0.25) {
        const sp = Math.min(6, 2 + dd * 3) * dt;
        tryMove(companion, ddx / dd * Math.min(sp, dd), ddz / dd * Math.min(sp, dd), du.radius);
        faceTo(companion, ddx, ddz);
        du.phase += dt * 14;
      }
      const run = dd > 0.25 ? 1 : 0;
      (du.legs || []).forEach((l, i) => l.rotation.x = Math.sin(du.phase + (i % 3 ? Math.PI : 0)) * 0.6 * run);
      if (du.tail) du.tail.rotation.y = Math.sin(t * (run ? 18 : 9)) * 0.6;
      (du.wings || []).forEach((w, i) => w.rotation.z = Math.sin(t * 12 + i * Math.PI) * 0.3 * run);
    }

    // ---- 老師、路人、騎士動畫 ----
    teacher.userData.armL.rotation.z = -2.5 - Math.sin(t * 7) * 0.35;
    walkers.forEach(w => {
      const [tx, tz] = w.path[w.i];
      const dx = tx - w.ch.position.x, dz = tz - w.ch.position.z, d = Math.hypot(dx, dz);
      if (d < 0.1) { w.i = (w.i + 1) % w.path.length; return; }
      w.ch.position.x += dx / d * w.speed * dt; w.ch.position.z += dz / d * w.speed * dt;
      faceTo(w.ch, dx, dz); animateWalk(w.ch, w.speed / 2, dt);
    });
    const [cx, cz] = cyclePath[cycleIdx];
    const cdx = cx - cyclist.position.x, cdz = cz - cyclist.position.z, cd = Math.hypot(cdx, cdz);
    if (cd < 0.1) cycleIdx = (cycleIdx + 1) % cyclePath.length;
    else {
      cyclist.position.x += cdx / cd * 3 * dt; cyclist.position.z += cdz / cd * 3 * dt;
      let diff = Math.atan2(cdx, cdz) - cyclist.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      cyclist.rotation.y += diff * Math.min(1, dt * 6);
    }
    rider.userData.legL.rotation.x = -0.9 + Math.sin(t * 8) * 0.5;
    rider.userData.legR.rotation.x = -0.9 - Math.sin(t * 8) * 0.5;

    // ---- 集章測驗判定 ----
    spots.forEach(s => {
      const inside = Math.hypot(s.x - player.position.x, s.z - player.position.z) < 1.3;
      if (inside && !s.wasIn && s.state !== 'ok' && !UI.open()) UI.quiz(s);
      s.wasIn = inside;
      s.ring.scale.setScalar(s.state === 'ok' ? 1 : 1 + Math.sin(t * 3 + s.id) * 0.08);
    });

    // ---- 提示角色 ----
    let nearH = null;
    HELPERS.forEach(h => {
      const dx = player.position.x - h.x, dz = player.position.z - h.z, d = Math.hypot(dx, dz);
      if (d < 2.4) { nearH = h; h.ch.rotation.y += (Math.atan2(dx, dz) - h.ch.rotation.y) * Math.min(1, dt * 6); }
      if (!h.teacher) h.ch.userData.armL.rotation.z = d < 2.4 ? -2.5 - Math.sin(t * 7) * 0.35 : 0;
    });
    UI.near(nearH);

    // ---- 環境動畫 ----
    flag.rotation.y = Math.sin(t * 2) * 0.25;
    boats.forEach((b, i) => { b.position.y = -1 + Math.sin(t * 1.5 + i) * 0.06; b.rotation.z = Math.sin(t + i) * 0.04; });
    ripples.forEach(r => { r.position.x += dt * 0.4; if (r.position.x > 45) r.position.x = -45; r.scale.x = 0.7 + 0.3 * Math.sin(t + r.userData.phase); });

    // ---- 攝影機跟隨 ----
    target.lerp(new THREE.Vector3(player.position.x, 0, player.position.z), 1 - Math.pow(0.02, dt));
    const k = 1 - Math.pow(0.004, dt);
    camYaw += (yawTarget - camYaw) * k; camPitch += (pitchTarget - camPitch) * k;
    viewSize += (zoomTarget - viewSize) * k; fitCamera();
    camera.position.set(
      target.x + CAM_DIST * Math.cos(camPitch) * Math.sin(camYaw),
      CAM_DIST * Math.sin(camPitch),
      target.z + CAM_DIST * Math.cos(camPitch) * Math.cos(camYaw)
    );
    camera.lookAt(target);
    sun.position.copy(target).add(new THREE.Vector3(12, 25, 8));
    sun.target.position.copy(target);
  }

  function pill(x, y, label, num, done) {
    p.textSize(14); p.textStyle(p.BOLD);
    const w = p.textWidth(label) + 46, h = 30;
    const lx = x - w / 2, ly = y - h;
    p.noStroke(); p.fill(0, 0, 0, 45); p.rect(lx + 1, ly + 3, w, h, 15);
    p.fill(255, 255, 255, 128); p.rect(lx, ly, w, h, 15);
    p.fill(done === 'ok' ? hex(C.green) : hex(C.red)); p.circle(lx + 16, ly + 15, 22);
    p.fill(255); p.textAlign(p.CENTER, p.CENTER); p.text(done === 'ok' ? '✓' : done === 'bad' ? '✗' : num, lx + 16, ly + 15.5);
    p.fill('#33333a'); p.textAlign(p.LEFT, p.CENTER); p.text(label, lx + 32, ly + 15.5);
    p.stroke(255); p.strokeWeight(2); p.line(x, y, x, y + 14); p.noStroke();
    return { x: lx, y: ly, w, h };
  }
  function areaTag(x, y, no, name) {
    p.textSize(14); p.textStyle(p.BOLD);
    const w = p.textWidth(name) + 56, h = 34;
    p.noStroke(); p.fill(38, 38, 44, 128); p.rect(x - w / 2, y - h / 2, w, h, 17);
    p.fill(hex(C.yellow)); p.textAlign(p.LEFT, p.CENTER); p.textSize(11); p.text(no, x - w / 2 + 14, y + 1);
    p.fill(255); p.textSize(14); p.text(name, x - w / 2 + 36, y + 1);
  }
  function drawSnow(t) {
    const dt = Math.min(p.deltaTime / 1000, 0.05);
    p.push(); p.noStroke();
    snowflakes.forEach(f => {
      f.y += f.speed * dt;
      f.x += (f.drift + Math.sin(t * 0.8 + f.y * 0.015) * 9) * dt;
      if (f.y > p.height + 5) { f.y = -5; f.x = Math.random() * p.width; }
      if (f.x < -5) f.x = p.width + 5;
      if (f.x > p.width + 5) f.x = -5;
      p.fill(255, 255, 255, f.alpha);
      p.circle(f.x, f.y, f.size);
    });
    p.pop();
  }
  function drawHUD(t) {
    p.clear();
    drawSnow(t);
    labelHits.length = 0;
    platforms.forEach(pl => {
      const s = toScreen(pl.x + pl.w / 2 - 2, 0, pl.z + pl.d / 2);
      areaTag(s.x, s.y + 22, pl.no, pl.name);
    });
    remotePlayers.forEach(remote => {
      const position = toScreen(remote.model.position.x, 2.45, remote.model.position.z);
      p.textSize(12); p.textStyle(p.BOLD);
      const width = p.textWidth(remote.name) + 22;
      p.noStroke(); p.fill(0, 0, 0, 45); p.rect(position.x - width / 2 + 1, position.y - 27, width, 23, 12);
      p.fill('#fff'); p.rect(position.x - width / 2, position.y - 30, width, 23, 12);
      p.fill(hex(ROLE_SHIRTS[remote.look] || ROLE_SHIRTS[0]));
      p.circle(position.x - width / 2 + 12, position.y - 18.5, 14);
      p.fill('#33333a'); p.textAlign(p.CENTER, p.CENTER);
      p.text(remote.name, position.x + 5, position.y - 18.5);
    });
    const namePosition = toScreen(player.position.x, 2.45, player.position.z);
    p.textSize(13); p.textStyle(p.BOLD);
    const nameWidth = p.textWidth(playerName) + 22;
    p.noStroke(); p.fill(0, 0, 0, 45); p.rect(namePosition.x - nameWidth / 2 + 1, namePosition.y - 28, nameWidth, 25, 13);
    p.fill('#fff'); p.rect(namePosition.x - nameWidth / 2, namePosition.y - 31, nameWidth, 25, 13);
    p.fill('#33333a'); p.textAlign(p.CENTER, p.CENTER); p.text(playerName, namePosition.x, namePosition.y - 18.5);
    spots.forEach(s => {
      const sc = toScreen(s.x, 2.4, s.z);
      const r = pill(sc.x, sc.y + Math.sin(t * 2 + s.id) * 3, `Q${s.id} ${s.name}`, String(s.id), s.state);
      labelHits.push({ ...r, spot: s });
    });
    HELPERS.forEach((h, i) => {
      const sc = toScreen(h.x, 2.5, h.z), y = sc.y + Math.sin(t * 3 + i) * 3;
      p.textSize(13); p.textStyle(p.BOLD);
      const w = p.textWidth(h.name) + 42, lx = sc.x - w / 2, ly = y - 28;
      p.noStroke(); p.fill(0, 0, 0, 40); p.rect(lx + 1, ly + 3, w, 28, 14);
      p.fill('#f2c230'); p.rect(lx, ly, w, 28, 14);
      p.fill('#26262c'); p.circle(lx + 15, ly + 14, 20);
      p.fill('#f2c230'); p.textAlign(p.CENTER, p.CENTER); p.text('?', lx + 15, ly + 14.5);
      p.fill('#26262c'); p.textAlign(p.LEFT, p.CENTER); p.text(h.name, lx + 30, ly + 14.5);
      p.fill('#f2c230'); p.triangle(sc.x - 6, ly + 27, sc.x + 6, ly + 27, sc.x, ly + 35);
      labelHits.push({ x: lx, y: ly, w, h: 28, helper: h });
    });
  }

  p.draw = () => {
    const dt = Math.min(p.deltaTime / 1000, 0.05);
    const t = p.millis() / 1000;
    update(dt, t);
    renderer.render(scene, camera);
    drawHUD(t);
  };
});