import * as THREE from "three";

// Keep the marks readable when their world position is behind the wrist or
// sole. Both the rings and the vectors use the rendered camera projection.
const ink = "#0a1625";
const blue = "#65b6ff";
const tone = (c) => (c.bad ? "#ff7372" : c.load ? "#4cf0b0" : "#ffc35e");

export function contactLayer(host) {
  const canvas = document.createElement("canvas");
  canvas.id = "contactOverlay";
  canvas.style.pointerEvents = "none";
  canvas.setAttribute("aria-hidden", "true");
  host.append(canvas);
  const ctx = canvas.getContext("2d");
  const v = new THREE.Vector3();
  let width, height, ratio;
  function resize(w, h) {
    width = w;
    height = h;
    ratio = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }
  function project(p, camera, delta = null, factor = 0) {
    v.fromArray(p);
    if (delta) v.set(v.x + delta[0] * factor, v.y + delta[1] * factor, v.z + delta[2] * factor);
    v.project(camera);
    if (v.z < -1 || v.z > 1) return null;
    return { x: ((v.x + 1) * width) / 2, y: ((1 - v.y) * height) / 2 };
  }
  function circle(pt, r, fill, stroke, lineWidth) {
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r, 0, 2 * Math.PI);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
  function vector(c, camera, applied = false) {
    const n = Math.hypot(...c.f);
    if (n < 1) return;
    // A common, compressed scale preserves direction even for brief impacts.
    const end = project(c.p, camera, c.f, (applied ? 0.57 : Math.min(0.41, Math.sqrt(n) * 0.015)) / n);
    if (!end) return;
    const dx = end.x - c.x,
      dy = end.y - c.y,
      length = Math.hypot(dx, dy);
    if (length < 8) return;
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(Math.atan2(dy, dx));
    const head = Math.min(length * 0.48, applied ? 12 : 8);
    const half = applied ? 2.1 : 1.35;
    ctx.beginPath();
    ctx.moveTo(0, -half);
    ctx.lineTo(length - head, -half);
    ctx.lineTo(length - head, -head * 0.62);
    ctx.lineTo(length, 0);
    ctx.lineTo(length - head, head * 0.62);
    ctx.lineTo(length - head, half);
    ctx.lineTo(0, half);
    ctx.closePath();
    ctx.lineWidth = 2;
    ctx.strokeStyle = ink + "ca";
    ctx.stroke();
    ctx.fillStyle = applied ? "#ff965a" : tone(c);
    ctx.fill();
    ctx.restore();
  }
  function label(pt, text, color, placements, left, right, side) {
    const w = Math.ceil(ctx.measureText(text).width) + 16;
    const gap = Math.min((right - left) * 0.17, 88);
    let x = side > 0 ? pt.x + gap : pt.x - gap - w;
    if (side > 0 && pt.x + 22 + w > right - 5) x = pt.x - gap - w;
    if (side < 0 && pt.x - w < left + (left ? 12 : 27)) x = pt.x + gap;
    x = THREE.MathUtils.clamp(x, left + 6, right - w - 6);
    let y;
    // Resolve overlapping labels at the same image height without moving the
    // actual markers. Recompute only from this frame for reproducible seeks.
    for (const offset of [-15, 14, -41, 40, -67, 66, -93, 92]) {
      const test = THREE.MathUtils.clamp(pt.y + offset, 68, height - 62);
      if (placements.every((b) => Math.abs(b.y - test) > 23 || x > b.x + b.w + 3 || x + w + 3 < b.x)) {
        y = test;
        break;
      }
    }
    if (y == null) return;
    placements.push({ x, y, w });
    const edge = Math.abs(x - pt.x) < Math.abs(x + w - pt.x) ? x : x + w;
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    ctx.lineTo(edge - Math.sign(edge - pt.x) * 11, y);
    ctx.lineTo(edge, y);
    ctx.strokeStyle = color + "c0";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(x, y - 10, w, 20, 5);
    ctx.fillStyle = ink + "eb";
    ctx.fill();
    ctx.strokeStyle = color + "88";
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fillText(text, x + 8, y + 0.5);
  }
  function draw(camera, climb, frame, view, enabled, left = 0, mantleStress = null) {
    if (!enabled || !frame || !climb) {
      if (canvas.style.display !== "none") canvas.style.display = "none";
      return;
    }
    if (canvas.style.display === "none") canvas.style.display = "";
    ctx.clearRect(0, 0, width, height);
    const right = width - (camera.view?.enabled ? 2 * camera.view.offsetX : 0) - left;
    const want = (c) => view.limb === -1 || c.i === view.limb;
    const points = (rows) => {
      const projected = [];
      for (const row of rows ?? []) {
        if (!want(row)) continue;
        const pt = project(row.p, camera);
        if (pt && pt.x >= -10 && pt.y >= -10 && pt.x < width + 10 && pt.y < height + 10)
          projected.push({ ...row, ...pt });
      }
      return projected;
    };
    const plan = view.plan ? points(frame.plan) : [];
    const actual = view.actual || view.force ? points(frame.actual) : [];
    // This point is on the lower capsule. The upper capsule can be firmly
    // planted on the deck at the same instant, so keep their markers distinct.
    const gap = frame.decision?.knee_gap_mm;
    const near = frame.decision?.knee_near_xyz;
    const knee = mantleStress && view.actual && want({ i: 5 }) && near && Number.isFinite(gap) && gap < 15
      ? project(near, camera) : null;
    const kneeColor = gap < 0 ? "#ff7372" : "#9eeaff";
    if (right - left > 310 && height > 218) {
      const placed = [];
      ctx.font = '500 12px system-ui,"Microsoft YaHei",sans-serif';
      ctx.textBaseline = "middle";
      const shown = new Set();
      if (knee) {
        for (const pt of [...plan, ...actual]) placed.push({ x: pt.x - 10, y: pt.y, w: 20 });
        label(knee, "Right knee gap  " + gap.toFixed(3) + " mm", kneeColor, placed, left, right, -1);
      }
      const labels = view.actual ? actual.slice().sort((a,b) => Number(b.bad) - Number(a.bad) || b.fn - a.fn) : [];
      for (const c of labels) {
        if (shown.has(c.i)) continue;
        shown.add(c.i);
        const name = c.name ?? climb.bodies[c.i];
        const suffix = c.late_ms ? "late release" : c.s === "wall" ? "wall" : c.s === "edge" ? "edge" : c.bad ? "unexpected" : "";
        const value = Math.abs(c.f[2]) < 1 ? c.f[2].toFixed(1) : Math.round(c.f[2]);
        label(c, name + (suffix ? " " + suffix : "") + "  " + value + " N", tone(c), placed, left, right, c.i % 2 ? 1 : -1);
      }
      for (const g of plan) {
        if (shown.has(g.i) || (right - left < 425 && g.next)) continue;
        const surface = g.s.startsWith("r") ? " #" + g.s.slice(1) : "";
        const state = g.next ? "next" : climb.physics && view.actual ? "open" : "planned";
        label(g, climb.bodies[g.i] + surface + "  " + state, blue, placed, left, right, g.i % 2 ? 1 : -1);
      }
    }
    if (view.actual) {
      for (const c of actual) {
        const target = plan.find((g) => g.i === c.i && g.s === c.s);
        if (target && Math.hypot(c.x - target.x, c.y - target.y) > 12) {
          ctx.beginPath();
          ctx.moveTo(c.x, c.y);
          ctx.lineTo(target.x, target.y);
          ctx.strokeStyle = "#cfe9ff";
          ctx.lineWidth = 1.4;
          ctx.setLineDash([3, 3]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    }
    for (const g of plan) {
      if (g.next) ctx.setLineDash([4, 3]);
      circle(g, 10, blue + "22", ink + "ce", 4.2);
      circle(g, 10, null, blue, 2.3);
      if (g.next) ctx.setLineDash([]);
    }
    if (view.force) for (const c of actual) vector(c, camera);
    if (view.force && mantleStress?.arrow) {
      const base = project(mantleStress.arrow.p, camera);
      if (base) vector({ ...base, ...mantleStress.arrow }, camera, true);
    }
    if (view.actual) for (const c of actual) circle(c, 5.2, tone(c), ink, 1.8);
    if (knee) {
      ctx.save();
      ctx.translate(knee.x, knee.y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = kneeColor;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1.5;
      ctx.fillRect(-4, -4, 8, 8);
      ctx.strokeRect(-4, -4, 8, 8);
      ctx.restore();
    }
  }
  return { draw, resize };
}
