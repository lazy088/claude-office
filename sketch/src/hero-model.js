// 克劳德娘的模型：读进来、穿上上色。每帧接过 hero.js 算好的姿势，再管坐姿、头发裙子的飘动、手型、眼神和光。
import { THREE, W, clamp, lerp, damp, byTime, numByTime, v3 } from 'cw/core.js';
import { wear, sit, settle, hand, carrier, setLight, irisReady } from 'cw/claude-chan.js';
import * as CC from 'cw/claude-chan.js';
import { shades } from 'cw/hero-shade.js';

// 手臂姿势的名字 → 手指怎么摆；没写的都是自然放松
const GRIP = { EDGE: 'desk', EDGE1: 'desk', ARM: 'rest', ARMB: 'rest', ARMr: 'lay', ARMBr: 'lay', LAPr: 'lapd', H4: 'fold', H4r: 'overf', H5r: 'cup', H5sr: 'cup', KB: 'type', KBup: 'type', ENT: 'type', ENTd: 'type', PHD: 'type', POINT: 'point', H10: 'open', H10b: 'open', HI: 'open', H8: 'open', SHOW: 'open', SHOWd: 'open', SWIPE: 'flat', SWIPE2: 'flat', SWIPEu: 'flat', PAT: 'flat', PATd: 'flat', CUPD: 'cupo', H5: 'cup', H5s: 'cup', BOARD: 'hold', PLAN: 'hold', FOLD: 'foldd', FOLDR: 'overd', LAP: 'lapu', LAPR: 'lapd', LAPs: 'fold', LAPsr: 'over', CHIN: 'chin', H3: 'fold', H15: 'chin', H4c: 'over', H7L: 'fold', H7R: 'over', H12c: 'fold', H13: 'over', H14: 'over', H6: 'hold', H6w: 'hold', PEN: 'hold', CELL: 'hold' };

// 两只手叠着的那几种（左手姿势 右手姿势）：上面那只跟着下面那只走，见 claude-chan.js 的 PAIRS
const PAIR = { 'LAP LAPR': 'lap', 'LAP LAPr': 'lap', 'FOLD FOLDR': 'desk', 'H4 H4r': 'front' };

export async function build(buf, bones, TALL) {
  const [{ GLTFLoader }, { VRMLoaderPlugin }] = await Promise.all([import('three/addons/loaders/GLTFLoader.js'), import('@pixiv/three-vrm')]);
  const loader = new GLTFLoader(); loader.register(p => new VRMLoaderPlugin(p)); const vrm = (await loader.parseAsync(buf, '')).userData.vrm; if (!vrm) throw new Error('模型里没有人形');
  const S = vrm.scene, big = []; S.traverse(o => { if (!o.isMesh) return; o.frustumCulled = false; if (o.geometry.index.count > 1500 && /mane|weave|palm|skin/.test(o.userData.kind)) big.push(o); });
  S.updateMatrixWorld(true); const box = new THREE.Box3(), p = v3(); for (const o of big) { const P = o.geometry.attributes.position; for (let i = 0; i < P.count; i += 7) box.expandByPoint(p.fromBufferAttribute(P, i)); }
  const k = 1; S.scale.setScalar(k); S.updateMatrixWorld(true); const H = {}, at = {}; for (const n of bones) { H[n] = vrm.humanoid.getNormalizedBoneNode(n); at[n] = H[n].getWorldPosition(v3()); }
  await irisReady; wear(vrm); for (const o of big) o.castShadow = true;               // 只有大块的投影子
  S.traverse(o => { if (o.isSkinnedMesh) { o.boundingSphere = new THREE.Sphere(v3(0, .8, 0), 1.7); o.frustumCulled = true; } });      // 包围球手工给一个大的：不用拿几十万个顶点去算；你背对着她时也不用画她
  const ink = []; S.traverse(o => { if (o.userData.lookExtra && /^(weave|mane)$/.test(o.parent.userData.kind)) ink.push(o); });      // 衣服和头发的描边，占她一半的面；省电画质时不画，脸和手的留着
  const E = vrm.expressionManager, eye = new THREE.Object3D(), sun = v3(0, 1, 1), win = v3(1, 0, 0), C = () => new THREE.Color(), L = { color: C(), sky: C(), ground: C(), rim: C(), dir: sun, rimDir: win, rimWide: 1 }; let fresh = true, open = 0, sat = false, lit = 1, drift = [0, 0], next = 0, yaw = 0, pitch = 0;
  const soft = shades(S, vrm); if (vrm.lookAt) vrm.lookAt.autoUpdate = false; const aim = v3(), C2 = carrier(vrm), fwd = v3();
  // 敲键盘：量出每个指腹离键帽顶面多高，从指根转一点点，让它正好搭在键帽上；轮到哪根，哪根自己抬起来、落下去、弹回来，不越过键帽顶面。
  // 先把上一帧加的拿掉，手型照常慢慢过渡，再加这一帧的
  const TAPS = [], PAD = { Index: .0164, Middle: .0194, Ring: .0164, Little: .0146 }; for (const [s, side, sg] of [['L', 'left', 1], ['R', 'right', -1]]) Object.keys(PAD).forEach((f, i) => { const bone = n => vrm.humanoid.getNormalizedBoneNode(side + f + n), b = bone('Proximal'), d = bone('Distal'); if (b && d) TAPS.push({ b, d, s, i, sg, pad: PAD[f], was: b.quaternion.clone(), on: false }); });
  const Z = v3(0, 0, 1), turn = new THREE.Quaternion(), _p = v3(), _d = v3(), ease = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); }, stroke = t => t < -.07 || t > .24 ? .2 : t < -.02 ? lerp(.2, 1, ease(-.07, -.02, t)) : t < .03 ? lerp(1, 0, ease(-.02, .03, t)) : t < .06 ? 0 : t < .13 ? lerp(0, .6, ease(.06, .13, t)) : lerp(.6, .2, ease(.13, .24, t));      // 一根手指离键帽多高（1 是抬到顶）
  const lift = () => { for (const o of TAPS) if (o.on) { o.b.quaternion.copy(o.was); o.on = false; } };
  const press = tap => { if (!tap) return; const { c, n } = tap; for (const o of TAPS) { if (!tap.near[o.s]) continue; o.b.getWorldPosition(_p); o.d.getWorldPosition(_d); const h = _d.x * n.x + _d.y * n.y + _d.z * n.z - (c.x * n.x + c.y * n.y + c.z * n.z) - o.pad, side = _d.x - c.x, deep = _d.z - c.z; if (side * side + deep * deep > .04 || h > .05) continue;
    const K0 = tap[o.s]; let go = stroke(K0[o.i]); for (let j = 0; j < 4; j++) if (Math.abs(j - o.i) === 1) go = Math.max(go, .2 + .3 * (stroke(K0[j]) - .2)); let e = Math.max(0, .0004 - h); if (tap.on[o.s]) e = lerp(e, go * .008 - h, tap.on[o.s]); if (!e) continue;
    _p.subVectors(_d, _p); const up = _p.dot(n), arm = Math.sqrt(Math.max(1e-4, _p.lengthSq() - up * up)) + .013; o.was.copy(o.b.quaternion); o.on = true; o.b.quaternion.multiply(turn.setFromAxisAngle(Z, o.sg * clamp(e / arm, -.2, .32))); } };
  // 前臂别扎进桌面。手摆好以后查一遍：从肘到手腕，哪一截离台面、台沿近得袖子要碰上了，就绕着"肩膀到手腕"这条线把胳膊肘抬起来，抬到刚好不碰。手在哪、手朝哪都不变，抓着的东西也就不动
  const SLEEVE = [[.1, .052], [.3, .048], [.5, .04], [.68, .037], [.84, .038], [.97, .036]], SLAB = .045, AR = ['left', 'right'].map(s => { const n = b => vrm.humanoid.getNormalizedBoneNode(s + b); return { s, k: s === 'left' ? 1 : -1, U: n('UpperArm'), L: n('LowerArm'), H: n('Hand'), a: 0, up: 0, uv: 0 }; }), PALM = [[0, .034], [.045, .024], [.085, .019], [.13, .012], [.165, .01]], _h = v3(), _S = v3(), _E = v3(), _W = v3(), _ax = v3(), _e = v3(), _q = new THREE.Quaternion(), _qu = new THREE.Quaternion(), _ql = new THREE.Quaternion(), _qh = new THREE.Quaternion(), _r = new THREE.Quaternion();      // SLEEVE：前臂上走到几成、那里连袖子多粗；SLAB 台面多厚
  const twist = p => { let t = 2 * Math.atan2(p.x, p.w); if (t > Math.PI) t -= 2 * Math.PI; if (t < -Math.PI) t += 2 * Math.PI; return t; };
  // 手腕换到 _W 这儿，肘还在原来那一侧，手的朝向不变
  function regrip(o) {
    const la = _S.distanceTo(_E), lb = _E.distanceTo(o.H.getWorldPosition(_h)); _ax.subVectors(_W, _S); const d = clamp(_ax.length(), .06, la + lb - .002), c = clamp((la * la + d * d - lb * lb) / (2 * la * d), -1, 1); _ax.normalize(); _e.subVectors(_E, _S); _e.addScaledVector(_ax, -_e.dot(_ax)).normalize(); _p.copy(_S).addScaledVector(_ax, la * c).addScaledVector(_e, la * Math.sqrt(1 - c * c));
    o.U.getWorldQuaternion(_qu); o.L.getWorldQuaternion(_ql); o.H.getWorldQuaternion(_qh); _qu.premultiply(_q.setFromUnitVectors(_e.subVectors(_E, _S).normalize(), _d.subVectors(_p, _S).normalize())); _ql.premultiply(_q.setFromUnitVectors(_e.subVectors(_h, _E).normalize(), _d.subVectors(_W, _p).normalize())); write(o); _E.copy(_p);
  }
  const write = o => { o.U.quaternion.copy(o.U.parent.getWorldQuaternion(_q).invert()).multiply(_qu); o.L.quaternion.copy(_qu.invert()).multiply(_ql); o.H.quaternion.copy(_ql.invert()).multiply(_qh); o.U.updateWorldMatrix(false, true); };
  function offDesk(desk, K, dt, held, rest) {
    const off = (x, y, z) => { const a = desk.r - Math.hypot(x - desk.x, z - desk.z), b = Math.max(y - desk.y, desk.y - SLAB - y); return a > 0 && b > 0 ? Math.hypot(a, b) : Math.max(a, b); };      // 离台面多远，里头是负的
    for (const o of AR) {
      o.U.updateWorldMatrix(true, true); o.U.getWorldPosition(_S); o.L.getWorldPosition(_E); o.H.getWorldPosition(_W);
      // 空着的手陷进台面、台沿了：整只手先抬上来。抓着、捏着桌上东西的手不动它
      let up = 0; if (K > .5 && desk) { _h.set(o.k, 0, 0).applyQuaternion(o.H.getWorldQuaternion(_qh)); for (const [d, r] of PALM) { const x = _W.x + _h.x * d - desk.x, y = _W.y + _h.y * d - desk.y, z = _W.z + _h.z * d - desk.z, a = desk.r - Math.hypot(x, z); if (y < r) up = Math.max(up, (r - y) * ease(-.15, -.08, y) * ease(.11, .004, a)); } up *= held.under?.[o.s] ? 0 : 1 - clamp(held.hold?.[o.s] ?? 0); }      // 离台沿还有十厘米就开始抬，到台沿正好高过台面
      for (let left = Math.min(dt, .1); left > 1e-5; left -= .01) { const h = Math.min(left, .01); o.uv = clamp(o.uv + (400 * (up - o.up) - 40 * o.uv) * h, -.8, .8); o.up += o.uv * h; } if (o.up > 5e-4) { _W.y += o.up; regrip(o); }
      _ax.subVectors(_W, _S).normalize(); _e.subVectors(_E, _S);
      const soft = o.soft = damp(o.soft ?? 0, rest?.[o.s] ?? 0, 8, dt), s = _d.crossVectors(_ax, _e).y < 0 ? -1 : 1, tip = Math.max(0, off(_W.x, _W.y, _W.z)), clear = a => { _p.copy(_e).applyAxisAngle(_ax, s * a).add(_S); let m = 1; for (const [t, r] of SLEEVE) m = Math.min(m, off(_p.x + (_W.x - _p.x) * t, _p.y + (_W.y - _p.y) * t, _p.z + (_W.z - _p.z) * t) - Math.min(lerp(r, .024, soft), tip + (1 - t) * .05 - .002)); return m; };      // soft：手搁稳了，袖子就压在桌沿上，软的，不用再把肘端着。tip：手腕本来就贴着台面放的（按着、捏着桌上的东西），挨着手腕那一小截抬肘也没用，别为它把肘抬得老高
      // 手伸到台面底下的抽屉里去取东西的，不归这儿管
      let want = 0; if (K > .5 && desk && (_W.y > desk.y - .02 || Math.hypot(_W.x - desk.x, _W.z - desk.z) < desk.r - .06)) { let best = clear(0); if (best < 0) for (let a = .08, was = 0; a < 1.7; a += .08) { const c = clear(a); if (c >= 0) { let lo = was, hi = a; for (let i = 0; i < 5; i++) { const m = (lo + hi) / 2; if (clear(m) >= 0) hi = m; else lo = m; } want = hi; break; } if (c > best + 1e-4) { best = c; want = a; } was = a; } }
      o.a = want > o.a ? lerp(o.a, want, 1 - Math.exp(-dt * 30)) : damp(o.a, want, 7, dt); if (o.a < 1e-3) continue;
      o.U.getWorldQuaternion(_qu); o.L.getWorldQuaternion(_ql); o.H.getWorldQuaternion(_qh); const t0 = twist(_r.copy(_ql).invert().multiply(_qh)); _q.setFromAxisAngle(_ax, s * o.a); _qu.premultiply(_q); _ql.premultiply(_q); _ql.multiply(_r.setFromAxisAngle(_d.set(1, 0, 0), (twist(_q.copy(_ql).invert().multiply(_qh)) - t0) * .5));      // 手腕因此多拧的那点，前臂分走一半
      write(o);
    }
  }
  return {
    vrm, H, at, k, hipsLocal: H.hips.position.clone(), height: box.max.y - box.min.y, face: (n, v) => E.setValue(n, v),
    // 每帧：hero.js 写完骨头以后调。K 坐下几成，pose 左右手现在的姿势名，props 手里的东西（手会贴上去捏住），gaze 眼睛看着世界里哪一点（没有就随头），sunDir / winDir 主光和窗光的方向
    frame(dt, { K, pose, props, desk, tap, far, rest, gaze, sunDir, winDir }) {
      if (ink.length && ink[0].visible === !!W.low) for (const o of ink) o.visible = !W.low;
      const held = props ? C2.reach(props, fwd.set(0, 0, 1).transformDirection(S.matrixWorld), desk, dt) : {};
      CC.arms?.(vrm, { K, dt, hold: held.hold, pair: PAIR[pose.L + ' ' + pose.R], walk: pose.L === 'WALK' }); offDesk(desk, K, dt, held, rest);                                                     // 胳膊别扎进裙子，也别扎进桌面
      sit(vrm, K); const h = 1 - Math.exp(-dt * 13), quick = n => /^phone[olhi]$/.test(n) ? 1 - Math.exp(-dt * 28) : h, grip = (s, was) => was ?? (far?.[s] > .5 ? 'relax' : GRIP[pose[s]] ?? 'relax'); lift(); hand(vrm, 'left', grip('L', held.left), quick(held.left)); hand(vrm, 'right', grip('R', held.right), quick(held.right)); press(tap); if (props) C2.pen(props);
      let ty = 0, tp = 0; if (gaze) { vrm.humanoid.getNormalizedBoneNode('head').updateWorldMatrix(true, false); vrm.lookAt.lookAt(gaze); ty = clamp(vrm.lookAt.yaw, -45, 45); tp = clamp(vrm.lookAt.pitch, -30, 30); }
      if (W.t > next) { next = W.t + .6 + Math.random() * 2.2; const a = gaze ? 1.5 : 7; drift = [(Math.random() - .5) * a * 2, (Math.random() - .5) * a]; }              // 眼珠隔一会儿小小地挪一下，不是死盯着
      yaw = damp(yaw, ty + drift[0], 26, dt); pitch = damp(pitch, tp + drift[1], 26, dt); vrm.lookAt.yaw = yaw; vrm.lookAt.pitch = pitch; vrm.lookAt._needsUpdate = true; E.setValue('lookUp', clamp(-pitch / 15)); E.setValue('lookDown', .55 * clamp(pitch / 24));      // 眼皮跟着眼珠走：抬眼看人时上眼皮也抬，低头看键盘时落下来一点
      const seated = W.mods?.hero?.seated !== false && K > .99; if (seated) sat = true; else if (K < .01) sat = false; open = damp(open, sat && !seated ? 1 : 0, sat && !seated ? 9 : 3.2, dt); CC.furniture?.(vrm, { chair: W.mods?.boss?.chair, open, still: seated, dt });      // 刚要站起来：趁椅子还没往后滑，长发先让到扶手外侧。坐下的时候看椅子到哪了，不用提前说；坐稳了就不用让
      vrm.humanoid.update(); S.updateMatrixWorld(true); settle(vrm);                                    // 长发垂在原处，不跟着前倾、点头整片甩
      if (fresh) { vrm.update(0); S.updateMatrixWorld(true); vrm.springBoneManager?.reset(); fresh = false; }
      vrm.humanoid.update(); vrm.lookAt.update(dt); E.update(); const s = vrm.springBoneManager, d = W.reduce ? 0 : Math.min(dt, .1), n = Math.max(1, Math.ceil(d * 70)); if (s && d) for (let i = 0; i < n; i++) s.update(d / n); else if (s && W.reduce) s.reset();      // 减少动画：不飘，但跟着坐、站、走
      soft({ K, pose });
      // 光：白天是窗外的亮白，黄昏一边橙一边紫，夜里头顶一盏暖灯、窗外冷光打边
      byTime(L.color, '#FFFDFA', '#FFEEDE', '#F2DDD2'); byTime(L.sky, '#F4EEF2', '#DECDD8', '#BFB4CA'); byTime(L.ground, '#FAEDE8', '#F1D2BF', '#CBB4AE'); byTime(L.rim, '#FFFDF6', '#FFCB9C', '#B9CCFF'); L.rimWide = numByTime(1, 1.7, 1.7); L.side = numByTime(.20, .50, .13);
      lit = damp(lit, W.power ?? 1, 2.2, dt); const dim = 1 - (1 - lit) * numByTime(.12, .22, .3); for (const c of ['color', 'sky', 'ground']) L[c].multiplyScalar(dim); L.post = W.renderer?.toneMappingExposure ?? 1; sun.copy(sunDir); { _d.set(0, 0, 1).transformDirection(S.matrixWorld); const a = sun.dot(_d); if (a < .55) sun.addScaledVector(_d, .55 - a).normalize(); } win.copy(winDir); setLight(S, L);      // 主光总有一点从她正面来：背着灯走开时脸也不会闷成一片棕
    },
    settle() { fresh = true; },
  };
}
