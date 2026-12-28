// 鼠标：走动时收起来，动一动就是转头；带按钮的界面一开就放出来，关掉就自己收回去。
// 收不住的地方（浏览器不给、窗口太小、触屏）照旧按住左键拖着看。
import { W, bus } from 'cw/core.js';

export async function init() {
  const el = W.renderer.domElement, root = document.documentElement, want = new Set(), now = () => performance.now() / 1000, nap = ms => new Promise(r => setTimeout(r, ms));
  let play = false, real = false, mine = false, asking = false, ever = false, none = false, tries = 0, again = 0, raw = true, moved = false, since = 0, freeAt = -9, escAt = -9, alt = false, spike = false, gain = 1; try { gain = +localStorage.getItem('cw-turn') || 1; } catch {}      // play：你在走动；real：浏览器真的收住了；mine：是我们自己放开的
  const able = () => !!el.requestPointerLock && !none && innerWidth >= 620 && innerHeight >= 420, can = () => able() && !W.tape && document.hasFocus(), open = () => want.size > 0 || alt, on = () => play && !open();
  const paint = () => { const v = on(); if (root.classList.contains('nomouse') === v) return; root.classList.toggle('nomouse', v); bus.emit('mouse', v); };
  // 真的收住它。刚按过 Esc 的一秒多里浏览器不许再收，那会儿先藏着，到点了自己补上。
  // Esc 还按着的时候也不收：收了，一抬手浏览器又给放掉，还当成你想停下
  async function grab() {
    if (real || asking || !on() || !document.hasFocus()) return; const w = Math.max(freeAt + 1.5, escAt + 1.2) - now();
    if (w > 0) { clearTimeout(again); again = setTimeout(() => { if (navigator.userActivation?.isActive !== false) grab(); }, w * 1000 + 30); return; }      // 你刚点过、按过键它才许收；这会儿硬试会失败，还会误当成这台机器收不住
    asking = true; let bad = null;
    try { await Promise.race([el.requestPointerLock(raw ? { unadjustedMovement: true } : undefined), nap(1500)]); for (let i = 0; i < 12 && document.pointerLockElement !== el; i++) await nap(25); if (document.pointerLockElement !== el && on()) bad = { name: 'Quiet' }; } catch (e) { bad = e; }
    asking = false; if (!bad) { ever = true; tries = 0; return; } if (!on() || !document.hasFocus()) return;
    if (raw && (!ever || bad.name === 'NotSupportedError')) { raw = false; return grab(); }
    if (!ever || ++tries > 4) { none = true; play = false; paint(); bus.emit('mouse:none'); }
  }
  const drop = () => { if (real) { mine = true; document.exitPointerLock(); } }, sync = () => { paint(); on() ? grab() : drop(); }, pause = () => { if (play) { play = false; sync(); } };
  document.addEventListener('pointerlockchange', () => {
    const had = real; real = document.pointerLockElement === el; if (real) { since = now(); moved = false; if (!on()) drop(); return; }
    if (!had) return; if (mine) { mine = false; return; } freeAt = now();
    setTimeout(() => { if (!document.hasFocus() || document.hidden) return; const e = new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true, cancelable: true }); e.byLock = true; document.body.dispatchEvent(e); }, 60);      // 窗口还在前面就没了：是你按的 Esc。浏览器不把这一下告诉网页，这里替它补上
  });
  document.addEventListener('mousemove', e => {
    if (!on()) return; const x = e.movementX, y = e.movementY; if (!x && !y) return; moved = true;
    if (Math.abs(x) > 260 || Math.abs(y) > 260) { if (!spike) { spike = true; return; } } else spike = false;             // 偶尔冒出来的一下大跳不算
    W.mods.player?.turn?.(x * gain, y * gain);
  });
  addEventListener('keydown', e => { if (e.key === 'Escape' && !e.byLock) escAt = now(); if (e.key === 'Alt') { if (play) { e.preventDefault(); if (!alt) { alt = true; sync(); } } return; } if (!e.byLock && e.key !== 'Escape') grab(); }, true);      // 按住 Alt 把鼠标放出来一会儿
  addEventListener('keyup', e => { if (e.key === 'Escape') setTimeout(() => { escAt = -9; grab(); }, 60); if (e.key === 'Alt' && alt) { e.preventDefault(); alt = false; sync(); } }, true);
  addEventListener('pointerdown', () => grab(), true);
  addEventListener('blur', () => setTimeout(() => { if (document.hasFocus()) return; alt = false; pause(); }));               // 切去别的窗口：停在原地，鼠标还给你；点进预览的小窗口里不算
  addEventListener('resize', () => { if (play && !able()) pause(); });
  return {
    need(n, v) { if (want.has(n) === !!v) return; v ? want.add(n) : want.delete(n); sync(); },                                 // 哪个界面要用鼠标
    go() { if (play) return true; if (!can()) return false; play = true; bus.emit('play'); sync(); return true; }, pause, can, able,
    get on() { return on(); }, get play() { return play; }, get real() { return real; }, get gain() { return gain; }, set gain(v) { gain = v; try { localStorage.setItem('cw-turn', v); } catch {} },
    update() { if (real && raw && !moved && now() - since > 6) { raw = false; since = now(); el.requestPointerLock()?.catch?.(() => {}); } },      // 触摸板、远程桌面有时不报"原始移动"：走了几秒一下都没动过，就换成普通的
  };
}