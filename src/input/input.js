import * as THREE from 'three';
import { V3, damp } from '../core/math.js';
const Q = () => new THREE.Quaternion();
const blank = () => ({ move: [0, 0], turn: 0, fire: false, fireDown: false, finger: false, command: false, reload: false, rack: false, dropMag: false, swap: false, mode: false, menu: false, grab: false, crouch: false });

export class Input {
  constructor(renderer, camera, rig, el, settings) {
    Object.assign(this, { renderer, camera, rig, el, settings }); this.s = blank(); this.prev = {}; this.keys = new Set(); this.mouse = [false, false, false]; this.edge = new Set(); this.yaw = 0; this.pitch = 0; this.ads = 0; this.eyeH = 1.65; this.src = [null, null]; this.lift = this.side = 0; // how far recoil has moved the view on a computer
    this.ctl = [0, 1].map((i) => { const ray = renderer.xr.getController(i), grip = renderer.xr.getControllerGrip(i); ray.addEventListener('connected', (e) => (this.src[i] = e.data)); ray.addEventListener('disconnected', () => (this.src[i] = null)); rig.add(ray, grip); return { ray, grip }; });
    addEventListener('keydown', (e) => { if (e.repeat || e.target.matches?.('input')) return; this.keys.add(e.code); this.edge.add(e.code); if (['Space', 'Tab'].includes(e.code)) e.preventDefault(); }); addEventListener('keyup', (e) => this.keys.delete(e.code)); addEventListener('blur', () => { this.keys.clear(); this.mouse = [false, false, false]; });
    el.addEventListener('mousedown', (e) => { if (!this.locked) return; this.mouse[e.button] = true; this.edge.add('M' + e.button); }); addEventListener('mouseup', (e) => (this.mouse[e.button] = false)); addEventListener('contextmenu', (e) => this.locked && e.preventDefault());
    addEventListener('mousemove', (e) => { if (!this.locked) return; const k = .0021 * (1 - this.ads * .45); this.yaw -= e.movementX * k; this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch - (e.movementY > 0 && this.absorb ? this.absorb(e.movementY * k) : e.movementY * k))); });
  }
  get xr() { return this.renderer.xr.isPresenting; }
  get locked() { return document.pointerLockElement === this.el || this.forceDesk; }
  hand(which) { const h = which === 'gun' ? this.settings.hand : this.settings.hand === 'right' ? 'left' : 'right', i = this.src.findIndex((s) => s?.handedness === h); return i < 0 ? null : { ...this.ctl[i], src: this.src[i] }; }
  pulse(which, a, ms) { const h = this.hand(which)?.src?.gamepad; const act = h?.hapticActuators?.[0]; if (act?.pulse) act.pulse(a, ms); else h?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: a, weakMagnitude: a }); }
  update(dt) {
    const s = (this.s = blank()), p = this.prev, once = (k, v) => { const r = v && !p[k]; p[k] = v; return r; };
    if (this.xr) {
      const g = this.hand('gun')?.src?.gamepad, o = this.hand('off')?.src?.gamepad, b = (q, i) => !!q?.buttons[i]?.pressed, ax = (q, i) => { const v = q?.axes[i] || 0; return Math.abs(v) < .16 ? 0 : v; };
      s.move = [ax(o, 2), ax(o, 3)]; s.turn = ax(g, 2); s.scrub = ax(g, 2); s.fire = b(g, 0) && g.buttons[0].value > .55; s.fireDown = once('t', s.fire); s.finger = !!(g?.buttons[0]?.touched || g?.buttons[0]?.value > .05); s.squeeze = b(g, 1); s.reload = once('a', b(g, 4)); s.dropMag = once('b', b(g, 5)); s.swap = once('rs', b(g, 3)); s.command = once('lt', b(o, 0)); s.grab = b(o, 1); s.mode = once('x', b(o, 4)); s.menu = once('y', b(o, 5));
    } else {
      const k = (c) => this.keys.has(c), e = (c) => this.edge.has(c); s.move = [(k('KeyD') ? 1 : 0) - (k('KeyA') ? 1 : 0), (k('KeyS') ? 1 : 0) - (k('KeyW') ? 1 : 0)]; s.scrub = (k('ArrowRight') ? 1 : 0) - (k('ArrowLeft') ? 1 : 0); s.fire = this.mouse[0]; s.fireDown = e('M0'); s.finger = this.mouse[0]; s.reload = e('KeyR'); s.rack = e('KeyT'); s.swap = e('KeyF') || e('Digit1') || e('Digit2'); s.mode = e('KeyV'); s.command = e('Space'); s.menu = e('KeyQ') || e('Tab'); s.crouch = k('KeyC') || k('ControlLeft'); s.run = k('ShiftLeft'); this.edge.clear();
      this.ads = damp(this.ads, this.mouse[2] ? 1 : 0, 14, dt); this.eyeH = damp(this.eyeH, s.crouch ? .95 : 1.65, 9, dt); this.camera.position.set(0, this.eyeH, 0); this.camera.quaternion.setFromEuler(new THREE.Euler(Math.min(1.5, this.pitch + this.lift), this.yaw + this.side, 0, 'YXZ')); this.camera.updateMatrixWorld(true);
    } return s;
  }
  // world pose of the head, corrected for the giant after-action rig scale
  eye() { const q = Q(), p = V3(); this.camera.getWorldPosition(p); this.camera.getWorldQuaternion(q); return { pos: p, quat: q, fwd: V3(0, 0, -1).applyQuaternion(q) }; }
  gunPose(eye) {
    if (!this.xr) return { desktop: true, eye, ads: this.ads, low: this.s.crouch }; const g = this.hand('gun'), o = this.hand('off'), P = (h) => { const pos = h.grip.getWorldPosition(V3()), quat = h.ray.getWorldQuaternion(Q()).multiply(Q().setFromAxisAngle(V3(1, 0, 0), THREE.MathUtils.degToRad(this.settings.pitch))); return { pos, quat }; };
    return { grip: g ? P(g) : { pos: eye.pos.clone().addScaledVector(eye.fwd, .4).add(V3(.15, -.35, 0)), quat: eye.quat }, fore: o ? { ...P(o), on: this.s.grab } : null, eye, low: this.camera.position.y < 1.25, side: this.settings.hand === 'left' ? -1 : 1 };
  }
  pointer(eye) { if (!this.xr) return { o: eye.pos, d: eye.fwd }; const g = this.hand('gun') || this.hand('off'); if (!g) return { o: eye.pos, d: eye.fwd }; const q = g.ray.getWorldQuaternion(Q()); return { o: g.ray.getWorldPosition(V3()), d: V3(0, 0, -1).applyQuaternion(q) }; }
  // place the trainee at `at`, facing yaw, wherever they physically stand in the room
  place(at, yaw = 0, scale = 1) { const r = this.rig; r.scale.setScalar(scale); if (!this.xr) { r.position.set(at[0], at[1] || 0, at[2]); r.rotation.y = 0; this.yaw = yaw; this.pitch = 0; r.updateMatrixWorld(true); return; }
    const c = this.camera, f = V3(0, 0, -1).applyQuaternion(c.quaternion), hy = Math.atan2(-f.x, -f.z); r.rotation.y = yaw - hy; const l = V3(c.position.x, 0, c.position.z).multiplyScalar(scale).applyAxisAngle(V3(0, 1, 0), r.rotation.y); r.position.set(at[0] - l.x, at[1] || 0, at[2] - l.z); r.updateMatrixWorld(true); }
}
