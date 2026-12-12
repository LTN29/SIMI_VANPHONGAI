// Trang trí Giáng sinh cho Sảnh và Văn phòng 3D: cây thông lớn (dây đèn nhấp nháy, quả châu, ngôi sao xoay), hộp quà,
// dây đèn màu dọc tường và hàng rào sân, vòng nguyệt quế trên cột cổng, người tuyết, tuyết rơi ngoài sân.
// Dựng toàn bộ bằng code; quả châu / bóng đèn dùng InstancedMesh → cả cây chỉ vài lần vẽ.
import * as THREE from 'three';
import { std, rng, compact, free } from './tet.js';

// pref: 'auto' (mặc định) | 'on' | 'off' – dùng chung cài đặt «Trang trí lễ hội» với Tết.
// Tự động: 1/12 → hết 1/1.
export function xmasOn(pref, now = new Date()) {
  if (pref === 'off') return false;
  if (pref === 'on') return true;
  return now.getMonth() === 11 || (now.getMonth() === 0 && now.getDate() <= 1);
}

const GREENS = ['#1d6b3c', '#237a45', '#1a5e35'];
const BALL_COLORS = ['#e0242b', '#f5c518', '#e8edf3', '#2f6fe0', '#e0242b', '#f5c518'];
const BULB_COLORS = ['#ffcf5a', '#ff4d4d', '#5ee07a', '#5aa9ff', '#ffcf5a', '#ff8ad8'];
const WARM = '#ffe6a3';

// ---------- quả châu / bóng đèn: InstancedMesh, nhấp nháy bằng cách đổi màu từng bóng ----------
function instanced(geo, mat, items, parent) {
  if (!items.length) return null;
  const m = new THREE.InstancedMesh(geo, mat, items.length);
  const M = new THREE.Matrix4(), c = new THREE.Color();
  items.forEach((it, i) => { M.makeTranslation(it.x, it.y, it.z); m.setMatrixAt(i, M); m.setColorAt(i, c.set(it.c)); });
  m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
  m.frustumCulled = false; parent.add(m);
  return m;
}
// bóng đèn sáng (không chịu ánh sáng cảnh) + nhấp nháy: 2 nhịp lệch nhau, đổi ~3 lần mỗi giây (không tính lại mỗi khung hình)
function bulbs(items, parent, r = 0.055) {
  const mesh = instanced(new THREE.SphereGeometry(r, 8, 6), new THREE.MeshBasicMaterial({ toneMapped: false }), items, parent);
  let last = -1; const c = new THREE.Color(), base = items.map((it) => new THREE.Color(it.c));
  const tick = (t) => {
    if (!mesh) return;
    const step = Math.floor(t * 3); if (step === last) return; last = step;
    items.forEach((it, i) => {
      const on = (step + (it.g || 0)) % 3 !== 0; // mỗi bóng tắt 1/3 thời gian, các nhóm lệch nhịp
      mesh.setColorAt(i, on ? base[i] : c.copy(base[i]).multiplyScalar(0.28));
    });
    mesh.instanceColor.needsUpdate = true;
  };
  return { mesh, tick };
}

// ---------- cây thông ----------
// trả về: nhóm tĩnh (thân, tầng lá, váy cây, quà), danh sách quả châu + bóng đèn (toạ độ trong nhóm), ngôi sao (xoay)
function xmasTree({ h = 4.2, r = 1.55, seed = 1, gifts = 7 } = {}) {
  const R = rng(seed);
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14 * r, 0.18 * r, 0.6, 8), std('#6b4426', 0.8)); trunk.position.y = 0.3; trunk.castShadow = true; g.add(trunk);
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.95, r * 1.0, 0.05, 28), std('#b3161c', 0.8)); skirt.position.y = 0.025; g.add(skirt);
  const tiers = 4, base = 0.5, span = h - base - 0.25;
  const balls = [], lights = [];
  for (let i = 0; i < tiers; i++) {
    const tr = r * (1 - i * 0.2), th = span * 0.42, y0 = base + i * span * 0.2;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(tr, th, 12, 1), std(GREENS[i % GREENS.length], 0.85, { flatShading: true }));
    cone.position.y = y0 + th / 2; cone.rotation.y = R() * Math.PI; cone.castShadow = true; g.add(cone);
    // quả châu treo quanh mép tầng lá, bóng đèn chạy vòng ngay trên
    const nb = Math.round(4 + tr * 6), nl = Math.round(10 + tr * 10); // cây nhỏ ít quả châu hơn, đỡ rối
    for (let k = 0; k < nb; k++) { const a = (k / nb) * Math.PI * 2 + R() * 0.3; balls.push({ x: Math.cos(a) * tr * 0.93, y: y0 + 0.06, z: Math.sin(a) * tr * 0.93, c: BALL_COLORS[(k + i) % BALL_COLORS.length] }); }
    for (let k = 0; k < nl; k++) {
      const a = (k / nl) * Math.PI * 2 + i * 0.4; const f = 0.32 + (k % 2) * 0.12; const rr = tr * (1 - f) * 0.98;
      lights.push({ x: Math.cos(a) * rr, y: y0 + th * f, z: Math.sin(a) * rr, c: k % 3 ? WARM : BULB_COLORS[(k + i) % BULB_COLORS.length], g: k % 3 });
    }
  }
  // ngôi sao vàng trên đỉnh (phát sáng, xoay chậm)
  const shape = new THREE.Shape();
  for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2 + Math.PI / 2, rr = k % 2 ? 0.13 : 0.3; const x = Math.cos(a) * rr, y = Math.sin(a) * rr; if (k) shape.lineTo(x, y); else shape.moveTo(x, y); }
  const star = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: false }), new THREE.MeshStandardMaterial({ color: '#ffd23f', emissive: '#ffb800', emissiveIntensity: 0.9, roughness: 0.35, metalness: 0.3 }));
  star.geometry.translate(0, 0, -0.04); star.position.y = base + span * 0.6 + span * 0.42 * 0.98 + 0.18;
  // hộp quà quanh gốc (phía trước – phía camera nhìn tới)
  const boxCols = [['#d7261e', '#f5c518'], ['#1f7a43', '#e0242b'], ['#f5c518', '#d7261e'], ['#2f6fe0', '#ffffff'], ['#ffffff', '#d7261e'], ['#8a4fd8', '#f5c518'], ['#d7261e', '#ffffff']];
  for (let k = 0; k < gifts; k++) {
    const a = -0.55 + (k / Math.max(1, gifts - 1)) * 2.3 + R() * 0.12, d = r * (0.78 + R() * 0.3);
    const s = 0.26 + R() * 0.2, hh = 0.2 + R() * 0.22; const [bc, rc] = boxCols[k % boxCols.length];
    const gift = new THREE.Group();
    const b = new THREE.Mesh(new THREE.BoxGeometry(s, hh, s), std(bc, 0.6)); b.position.y = hh / 2; b.castShadow = true; gift.add(b);
    for (const [w, dd] of [[s + 0.01, 0.06], [0.06, s + 0.01]]) { const rib = new THREE.Mesh(new THREE.BoxGeometry(w, hh + 0.01, dd), std(rc, 0.5)); rib.position.y = hh / 2; gift.add(rib); }
    const bow = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.018, 6, 12), std(rc, 0.5)); bow.position.y = hh + 0.03; bow.rotation.y = Math.PI / 4; gift.add(bow);
    gift.position.set(Math.cos(a) * d, 0, Math.sin(a) * d); gift.rotation.y = R() * Math.PI; g.add(gift);
  }
  return { group: g, balls, lights, star };
}

// dây đèn: các bóng dọc một đường (chùng nhẹ giữa các điểm treo) + dây điện mảnh
function stringLights(x1, z1, x2, z2, y, { gap = 0.38, sag = 0.16, every = 2.2, colors = BULB_COLORS } = {}) {
  const len = Math.hypot(x2 - x1, z2 - z1), n = Math.max(2, Math.round(len / gap));
  const items = [], pts = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n, d = t * len, ph = (d % every) / every;
    const yy = y - Math.sin(ph * Math.PI) * sag;
    const p = { x: x1 + (x2 - x1) * t, y: yy, z: z1 + (z2 - z1) * t };
    pts.push(new THREE.Vector3(p.x, p.y + 0.05, p.z));
    items.push({ ...p, c: colors[k % colors.length], g: k % 3 });
  }
  return { items, pts };
}

// vòng nguyệt quế (lá xanh + quả đỏ + nơ đỏ), mặt hướng +z
function wreath(scale = 1) {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.1, 6, 18), std('#1f6b3a', 0.85, { flatShading: true })); g.add(ring);
  const R = rng(5);
  for (let k = 0; k < 9; k++) { const a = (k / 9) * Math.PI * 2 + R() * 0.3; const berry = new THREE.Mesh(new THREE.SphereGeometry(0.04, 6, 5), std('#d7261e', 0.4)); berry.position.set(Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0.09); g.add(berry); }
  for (const s of [-1, 1]) { const loop = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.025, 6, 10), std('#d7261e', 0.5)); loop.position.set(s * 0.08, -0.3, 0.1); loop.scale.set(1.3, 0.8, 1); g.add(loop); }
  g.scale.setScalar(scale);
  return g;
}

// người tuyết: 3 khối tuyết, mắt, mũi cà rốt, mũ đen, khăn đỏ – mặt hướng +z
function snowman() {
  const g = new THREE.Group(); const snow = std('#f7fbff', 0.9);
  for (const [r, y] of [[0.42, 0.38], [0.3, 0.95], [0.22, 1.38]]) { const s = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), snow); s.position.y = y; s.castShadow = true; g.add(s); }
  for (const dx of [-0.08, 0.08]) { const eye = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 5), std('#1b1b22', 0.5)); eye.position.set(dx, 1.44, 0.19); g.add(eye); }
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.2, 8), std('#f28a1a', 0.6)); nose.rotation.x = Math.PI / 2; nose.position.set(0, 1.38, 0.3); g.add(nose);
  for (const y of [0.85, 1.0]) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 5), std('#1b1b22', 0.5)); b.position.set(0, y, 0.29); g.add(b); }
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.03, 16), std('#1b1b22', 0.6)); brim.position.y = 1.56; g.add(brim);
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.26, 16), std('#1b1b22', 0.6)); crown.position.y = 1.7; g.add(crown);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.155, 0.05, 16), std('#d7261e', 0.6)); band.position.y = 1.62; g.add(band);
  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.05, 6, 18), std('#d7261e', 0.7)); scarf.rotation.x = Math.PI / 2; scarf.position.y = 1.2; g.add(scarf);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.3, 0.04), std('#d7261e', 0.7)); tail.position.set(0.12, 1.05, 0.2); tail.rotation.z = 0.2; g.add(tail);
  return g;
}

// tuyết rơi: điểm tròn trắng, kích thước theo điểm ảnh (camera trực giao không thu nhỏ điểm theo khoảng cách)
function snowfall(x1, x2, z1, z2, n = 260) {
  const R = rng(311);
  const pos = new Float32Array(n * 3), sp = [];
  for (let i = 0; i < n; i++) { pos.set([x1 + R() * (x2 - x1), R() * 5, z1 + R() * (z2 - z1)], i * 3); sp.push({ v: 0.35 + R() * 0.4, w: R() * 6, a: 0.15 + R() * 0.3 }); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d');
  const grd = x.createRadialGradient(16, 16, 0, 16, 16, 16); grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.55, 'rgba(255,255,255,.85)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = grd; x.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(c);
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 7, map: tex, transparent: true, opacity: 0.95, depthWrite: false, sizeAttenuation: false }));
  pts.frustumCulled = false;
  const tick = (t, dt = 0.016) => {
    const a = geo.attributes.position.array;
    for (let i = 0; i < n; i++) {
      const s = sp[i];
      a[i * 3 + 1] -= s.v * dt; a[i * 3] += Math.sin(t * 0.8 + s.w) * s.a * dt; a[i * 3 + 2] += Math.cos(t * 0.6 + s.w) * s.a * 0.5 * dt;
      if (a[i * 3 + 1] < 0.03) { a[i * 3 + 1] = 4.6 + R() * 0.6; a[i * 3] = x1 + R() * (x2 - x1); a[i * 3 + 2] = z1 + R() * (z2 - z1); }
    }
    geo.attributes.position.needsUpdate = true;
  };
  return { pts, tick };
}

// đặt cây + gom quả châu / bóng đèn của mọi cây vào chung 2 InstancedMesh
function treeKit(still) {
  const balls = [], lights = [], stars = [];
  return {
    add(tree, x, z, ry = 0) {
      const { group, star } = tree; group.position.set(x, 0, z); group.rotation.y = ry; still.add(group);
      const c = Math.cos(ry), s = Math.sin(ry);
      const tf = (p) => ({ ...p, x: x + p.x * c + p.z * s, z: z - p.x * s + p.z * c });
      balls.push(...tree.balls.map(tf)); lights.push(...tree.lights.map(tf));
      star.position.x = x; star.position.z = z; stars.push(star);
    },
    finish(root) {
      instanced(new THREE.SphereGeometry(0.075, 10, 8), new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0.45 }), balls, root);
      stars.forEach((st) => root.add(st));
      return { lights, stars };
    },
  };
}

// ================= Sảnh =================
// lay: { minX, maxX, minZ, maxZ, inZ, wallH, gate: {x, z, half}, treeSpots: [[x, z]…], smallSpots, snowmanSpots }
export function buildXmasLobby(scene, out, lay) {
  const root = new THREE.Group(); root.name = 'xmas'; scene.add(root);
  const still = new THREE.Group(); root.add(still);
  const place = (obj, x, z, r, kit) => {
    if (!free(out.obstacles, x, z, r)) return false;
    out.obstacles.push([x - r, z - r, x + r, z + r]);
    if (kit) kit(x, z); else { obj.position.set(x, 0, z); still.add(obj); }
    return true;
  };
  const trees = treeKit(still);
  // cây thông lớn ngoài sân, gần cổng (chỗ trống đầu tiên trong danh sách)
  for (const [x, z] of lay.treeSpots) if (place(null, x, z, 1.35, (px, pz) => trees.add(xmasTree({ h: 4.6, r: 1.6, seed: 7, gifts: 8 }), px, pz))) break;
  // vài cây nhỏ trong nhà
  let nSmall = 0;
  for (const [x, z] of lay.smallSpots) { if (nSmall >= 3) break; if (place(null, x, z, 0.8, (px, pz) => trees.add(xmasTree({ h: 2.5, r: 0.95, seed: 20 + nSmall, gifts: 4 }), px, pz, nSmall))) nSmall++; }
  for (const [x, z] of lay.snowmanSpots) if (place(snowman(), x, z, 0.45)) break;
  // vòng nguyệt quế trên 2 cột cổng
  const { gate } = lay;
  for (const dx of [-gate.half, gate.half]) { const w = wreath(1.05); w.position.set(gate.x + dx, 2.05, gate.z + 0.2); still.add(w); }
  // dây đèn: mép trên 3 bức tường trong nhà + đỉnh hàng rào sân (chừa cổng)
  const y = lay.wallH - 0.2;
  const runs = [
    stringLights(lay.minX + 0.3, lay.minZ + 0.25, lay.maxX - 0.3, lay.minZ + 0.25, y),
    stringLights(lay.minX + 0.25, lay.minZ + 0.3, lay.minX + 0.25, lay.inZ - 0.2, y),
    stringLights(lay.maxX - 0.25, lay.minZ + 0.3, lay.maxX - 0.25, lay.inZ - 0.2, y),
    stringLights(lay.minX + 0.6, lay.maxZ - 0.35, gate.x - gate.half - 0.3, lay.maxZ - 0.35, 0.95, { sag: 0.06, every: 1.4 }),
    stringLights(gate.x + gate.half + 0.3, lay.maxZ - 0.35, lay.maxX - 0.6, lay.maxZ - 0.35, 0.95, { sag: 0.06, every: 1.4 }),
    stringLights(lay.minX + 0.3, lay.inZ + 0.6, lay.minX + 0.3, lay.maxZ - 0.35, 0.95, { sag: 0.06, every: 1.4 }),
    stringLights(lay.maxX - 0.3, lay.inZ + 0.6, lay.maxX - 0.3, lay.maxZ - 0.35, 0.95, { sag: 0.06, every: 1.4 }),
  ];
  const cordMat = new THREE.LineBasicMaterial({ color: '#1f3b26' });
  for (const r of runs) root.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(r.pts), cordMat));
  compact(still);
  const { lights, stars } = trees.finish(root);
  const treeBulbs = bulbs(lights, root, 0.05);
  const wallBulbs = bulbs(runs.flatMap((r) => r.items), root, 0.06);
  const snow = snowfall(lay.minX + 0.5, lay.maxX - 0.5, lay.inZ + 0.3, lay.maxZ - 0.3, 280);
  root.add(snow.pts);
  out.animated.push((time, dt) => {
    treeBulbs.tick(time + 0.17); wallBulbs.tick(time);
    for (const st of stars) st.rotation.y = time * 0.6;
    snow.tick(time, Math.min(0.05, dt || 0.016));
  });
  out.xmas = root;
  return root;
}

// ================= Văn phòng =================
// lay: { minX, maxX, minZ, maxZ, wallH }; avoid: vật cản sẵn có; obstacles: nơi ghi vật cản mới cho tìm đường
export function buildXmasOffice(scene, out, lay, avoid = [], obstacles = []) {
  const root = new THREE.Group(); root.name = 'xmas'; scene.add(root);
  const still = new THREE.Group(); root.add(still);
  const trees = treeKit(still);
  const spots = [[lay.maxX - 0.9, lay.minZ + 0.9], [lay.minX + 0.9, lay.maxZ - 0.9], [lay.maxX - 0.9, lay.maxZ - 0.9], [lay.minX + 0.9, lay.minZ + 2.4]];
  for (const [x, z] of spots) {
    if (!free([...avoid, ...obstacles], x, z, 0.7)) continue;
    obstacles.push([x - 0.7, z - 0.7, x + 0.7, z + 0.7]);
    trees.add(xmasTree({ h: 2.3, r: 0.85, seed: 31, gifts: 4 }), x, z); break;
  }
  const y = lay.wallH - 0.18;
  const runs = [stringLights(lay.minX + 0.25, lay.minZ + 0.2, lay.maxX - 0.25, lay.minZ + 0.2, y), stringLights(lay.minX + 0.2, lay.minZ + 0.25, lay.minX + 0.2, lay.maxZ - 0.25, y)];
  const cordMat = new THREE.LineBasicMaterial({ color: '#1f3b26' });
  for (const r of runs) root.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(r.pts), cordMat));
  compact(still);
  const { lights, stars } = trees.finish(root);
  const treeBulbs = bulbs(lights, root, 0.045);
  const wallBulbs = bulbs(runs.flatMap((r) => r.items), root, 0.055);
  out.animated.push((time) => { treeBulbs.tick(time + 0.17); wallBulbs.tick(time); for (const st of stars) st.rotation.y = time * 0.6; });
  out.xmas = root;
  return root;
}
