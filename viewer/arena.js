import * as THREE from "three";
import { arenaZone } from "./goal.js?v=circuit1";

// Use a longer camera boom for the map so raised platforms do not crowd out
// lower ones. Its projection is also used for pointer picking.
export const MAP_DISTANCE = 40;

export function arenaBounds(blocks, skills = []) {
  const bounds = new THREE.Box2();
  // Include the top of each climb, well above the flat approach decks.
  for (const skill of skills) {
    for (const { pos, quat, size } of skill.boxes) {
      const [w, x, y, z] = quat;
      const rotation = new THREE.Quaternion(x, y, z, w).normalize();
      const extent = new THREE.Box3()
        .setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(...size))
        .applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(rotation));
      const scale = MAP_DISTANCE / (MAP_DISTANCE - pos[2] - extent.max.z);
      for (const p of [extent.min, extent.max]) {
        bounds.expandByPoint(new THREE.Vector2(pos[0] + p.x, pos[1] + p.y).multiplyScalar(scale));
      }
    }
  }
  for (const b of blocks) {
    if (b.kind === "ground") continue;
    const scale = MAP_DISTANCE / (MAP_DISTANCE - b.z);
    const dx = Math.abs(b.c) * b.hx + Math.abs(b.s) * b.hy;
    const dy = Math.abs(b.s) * b.hx + Math.abs(b.c) * b.hy;
    for (const sign of [-1, 1]) {
      bounds.expandByPoint(new THREE.Vector2(b.x + sign * dx, b.y + sign * dy).multiplyScalar(scale));
    }
  }
  const center = bounds.getCenter(new THREE.Vector2());
  const size = bounds.getSize(new THREE.Vector2());
  return { center, size };
}

function gutters(w, h, explore) {
  const panel = w >= 670 && h >= 420 ? 230 : 0;
  const map = explore && w >= 760 && h >= 420 ? 20 + THREE.MathUtils.clamp(w * 0.28, 196, 232) : 0;
  return { map, panel };
}

export function frameArena(camera, bounds, w, h, explore) {
  const { map, panel } = gutters(w, h, explore);
  const top = explore ? 58 : panel ? 83 : Math.min(79, h * 0.25);
  const bottom = h >= 400 ? 46 : 28;
  // Reserve room for the terrain labels, including on short split screens.
  const usableHeight = Math.max(h * 0.46, h - top - bottom - 32);
  const usableWidth = Math.max(w * (map ? 0.25 : 0.5), w - map - panel - (explore ? 93 : 54));
  const metresPerPixel = Math.max(bounds.size.y / usableHeight, bounds.size.x / usableWidth);
  camera.setViewOffset(w, h, (panel - map) / 2, (bottom - top) / 2, w, h);
  return (2 * MAP_DISTANCE * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / (h * metresPerPixel);
}

// The textured planes show the selectable areas, not extra collision shapes.
// Reuse their materials when replacing a run or switching to another goal.
function areaMaterial(color, opacity) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 160;
  const ctx = c.getContext("2d");
  ctx.fillStyle = color;
  ctx.globalAlpha = opacity;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.globalAlpha = 0.82;
  ctx.strokeStyle = color;
  ctx.lineWidth = 5;
  ctx.strokeRect(2, 2, 252, 156);
  ctx.globalAlpha = 1;
  for (const x of [0, 256]) {
    for (const y of [0, 160]) {
      ctx.fillRect(x, y, x ? -34 : 34, y ? -11 : 11);
      ctx.fillRect(x, y, x ? -11 : 11, y ? -34 : 34);
    }
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map, transparent: true, fog: false, depthWrite: false });
}

export function arenaOverlay(host, scene, choose, draw) {
  const labels = document.createElement("div");
  labels.id = "arena-labels";
  labels.hidden = true;
  host.append(labels);
  const plane = new THREE.PlaneGeometry(1, 1);
  const idle = areaMaterial("#4ff6c1", 0.25);
  const picked = areaMaterial("#ffce6e", 0.32);
  const queued = areaMaterial("#d4a4ff", 0.42);
  const hover = areaMaterial("#8affdb", 0.58);
  const trial = areaMaterial("#82bcff", 0.42);
  const areas = new THREE.Group();
  // In a full-world overview a physical 4 cm rung can be narrower than a
  // pixel. Draw the measured centre lines so no rungs disappear at low zoom.
  const rails = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: 0xbedbfa, fog: false }),
  );
  rails.visible = false;
  const cursor = new THREE.Mesh(
    new THREE.RingGeometry(0.055, 0.078, 32),
    new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }),
  );
  // Match the cyan measured trail, distinct from the gold destination.
  const departure = new THREE.Mesh(
    new THREE.RingGeometry(0.065, 0.11, 32),
    new THREE.MeshBasicMaterial({ color: 0x6ce7f3, fog: false }),
  );
  const nextGoal = new THREE.Mesh(
    departure.geometry,
    new THREE.MeshBasicMaterial({ color: 0xeacaff, fog: false }),
  );
  scene.add(areas, cursor, departure, nextGoal, rails);
  let arena, highlighted, mapView, nextZone, obstacles;
  const items = new Map();
  function configure(data, blocks) {
    items.clear();
    areas.clear();
    labels.replaceChildren();
    cursor.visible = departure.visible = nextGoal.visible = rails.visible = false;
    highlighted = mapView = nextZone = undefined;
    prior.identity();
    arena = data;
    labels.hidden = !arena;
    if (!arena) return;
    const vertices = [];
    for (const skill of arena.skills ?? []) {
      for (const { type, pos, quat, size } of skill.boxes) {
        if (type !== "cylinder") continue;
        const rotation = new THREE.Quaternion(quat[1], quat[2], quat[3], quat[0]);
        for (const sign of [-1, 1]) {
          const end = new THREE.Vector3(0, 0, (sign * size[2]) / 2);
          vertices.push(end.applyQuaternion(rotation).add(new THREE.Vector3(...pos)));
        }
      }
    }
    rails.geometry.dispose();
    rails.geometry = new THREE.BufferGeometry().setFromPoints(vertices);
    // Use projected support boundaries for tag placement. Avoid obscuring
    // the narrow bridges and breaks in the terrain, even when zoomed out.
    obstacles = arena.explore
      ? blocks
          .filter((b) => b.kind !== "ground")
          .map((b) => [
            new THREE.Vector3(b.x0, b.y - b.width / 2, b.z),
            new THREE.Vector3(b.x1, b.y + b.width / 2, b.z),
          ])
      : [];
    const origin = arena.origin ?? arena.legs?.[0]?.origin;
    const source = origin && arenaZone(arena, origin[0], origin[1]);
    if (origin) departure.position.set(origin[0], origin[1], origin[2] + 0.014);
    for (const zone of [...arena.zones, ...(arena.skills ?? [])]) {
      const active = zone.kind === arena.active;
      const material = zone.mode ? trial : active ? picked : idle;
      const mesh = new THREE.Mesh(plane, material);
      mesh.scale.set(zone.length, zone.width, 1);
      mesh.position.set(zone.x, zone.y, zone.z + 0.009);
      mesh.rotation.z = zone.yaw;
      areas.add(mesh);
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.kind = zone.kind;
      let label = zone.mode ? zone.label + " ↗" : zone.label;
      if (source === zone && !active) {
        if (!arena.explore) label += " · Start";
        else if (!label.endsWith("Start")) label = zone.kind + " Start";
      }
      button.textContent = label;
      if (arena.explore) button.setAttribute("aria-label", label);
      if (zone.mode) {
        button.dataset.skill = zone.kind;
        button.title = "Play the walk and climb";
        button.onclick = () => choose(zone.approach.x, zone.approach.y, zone.kind);
      } else {
        button.setAttribute("aria-pressed", String(active));
        button.title = zone.kind === "A" ? "Replay from A" : "Play route to " + zone.label;
        button.onclick = () => choose(zone.x, zone.y);
      }
      button.onpointerenter = () => highlight(zone) && draw();
      button.onpointerleave = () => highlight() && draw();
      labels.append(button);
      const corners = [];
      for (const x of [-0.5, 0.5])
        for (const y of [-0.5, 0.5]) corners.push(mesh.localToWorld(new THREE.Vector3(x, y, 0)));
      items.set(zone.kind, { mesh, material, button, zone, corners, label });
    }
  }
  function pending(point) {
    if (!arena) return;
    if (arena.explore) prior.identity();
    nextZone = point && arenaZone(arena, point.x, point.y);
    if (nextZone) nextGoal.position.set(point.x, point.y, nextZone.z + 0.017);
    for (const { zone, button, label } of items.values()) {
      button.toggleAttribute("data-pending", zone === nextZone);
      button.textContent =
        zone === nextZone ? (arena.explore ? zone.kind + " Queued" : zone.label + " · Queued") : label;
      if (arena.explore) button.setAttribute("aria-label", button.textContent);
    }
    refreshZones();
  }
  function refreshZones() {
    rails.visible = !!mapView;
    departure.visible = mapView && (!!arena.origin || !!arena.legs?.length);
    nextGoal.visible = mapView && !!nextZone;
    for (const { zone, mesh, material, button } of items.values()) {
      const hot = highlighted === zone;
      mesh.material = hot ? hover : mapView && zone === nextZone && material !== picked ? queued : material;
      button.classList.toggle("hot", hot);
      mesh.visible = mapView || highlighted === zone || arena.active === zone.kind;
    }
  }
  function highlight(zone, point) {
    if (zone === highlighted && !point && !cursor.visible) return false;
    highlighted = zone;
    refreshZones();
    cursor.visible = Boolean(point);
    if (point) cursor.position.set(point.x, point.y, point.z + 0.013);
    return true;
  }

  function selection(hit) {
    if (!hit) return null;
    const skill = items.get(hit.object.userData.skill);
    if (skill) return { zone: skill.zone };
    if (hit.face.normal.z < 0.99) return null;
    const { x, y, z } = hit.point;
    const zone = arenaZone(arena, x, y);
    if (zone && Math.abs(zone.z - z) < 0.03) return { zone, point: hit.point };
    if (arena.explore) return null;
    // A click on a beam, tread, stone or board selects that lane's safe
    // destination. Clicking the pit or a wall never launches a run.
    const item = items.get(hit.object.userData.lane);
    return item ? { zone: item.zone } : null;
  }

  const projected = new THREE.Vector3();
  const prior = new THREE.Matrix4();
  const next = new THREE.Matrix4();
  function explorerLabels(camera, w, h) {
    const { map, panel } = gutters(w, h, true);
    function point(p) {
      projected.copy(p).project(camera);
      return { x: (w * (1 + projected.x)) / 2, y: (h * (1 - projected.y)) / 2 };
    }
    const blocked = obstacles.map(([a, b]) => {
      const lo = point(a),
        hi = point(b);
      return {
        x: (lo.x + hi.x) / 2,
        y: (lo.y + hi.y) / 2,
        rx: Math.abs(hi.x - lo.x) / 2,
        ry: Math.abs(hi.y - lo.y) / 2,
      };
    });
    // Prefer free space beside each deck. Penalize a tag over another
    // tag more heavily than a tag slightly overlapping its own platform.
    const small = h < 420 || w - map - panel < 290;
    // Even a collapsed map has two controls at the top left.
    if (!map) blocked.push({ x: 66, y: 68, rx: 66, ry: 68, label: true });
    const ry = w <= 510 ? 10 : 12;
    for (const { mesh, button, zone, corners, label } of items.values()) {
      const p = point(mesh.position);
      button.hidden = p.x < 0 || p.x > w || p.y < 0 || p.y > h;
      if (button.hidden) continue;
      const r = Math.abs(point(corners[0]).x - p.x);
      const rx = zone.mode ? (small ? 32 : 51) : small ? 17 : 40;
      const short = zone.mode ? zone.label.split(" ").at(-1) + " ↗" : zone.kind;
      const text = small ? short : zone === nextZone ? zone.kind + " Queued" : label;
      if (button.textContent !== text) button.textContent = text;
      let best,
        score = Infinity;
      for (const dx of [-1, 0, 1])
        for (const dy of [-1, 0, 1]) {
          if (!dx && !dy) continue;
          const x = p.x + dx * (r + rx + 4),
            y = p.y + dy * (r + ry + 4);
          let cost = dx * dy ? 15 : 0;
          if (x - rx < map || x + rx > w - panel || y - ry < 52 || y + ry > h - 41) cost += 2000;
          for (const b of blocked) {
            const ox = Math.max(0, b.rx + rx - Math.abs(x - b.x));
            const oy = Math.max(0, b.ry + ry - Math.abs(y - b.y));
            cost += ox * oy * (b.label ? 30 : 1);
          }
          if (cost < score) {
            score = cost;
            best = { x, y, rx: rx + 3, ry: ry + 3, label: true };
          }
        }
      blocked.push(best);
      button.style.transform = `translate(${Math.round(best.x)}px,${Math.round(best.y)}px) translate(-50%,-50%)`;
    }
  }
  function update(camera, map) {
    const refresh = mapView !== map;
    if (refresh) {
      mapView = map;
      labels.hidden = !map;
      refreshZones();
    }
    if (!map) return;
    next.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (!refresh && next.equals(prior)) return;
    prior.copy(next);
    const w = host.clientWidth,
      h = host.clientHeight;
    if (arena.explore) return explorerLabels(camera, w, h);
    for (const { mesh, button, corners, zone } of items.values()) {
      const center = projected.copy(mesh.position).project(camera);
      const screenX = ((1 + center.x) * w) / 2;
      // Put the central tag opposite the active lane, leaving the robot
      // visible while it turns and takes its first few steps off the hub.
      const above = zone.kind === "flat" ? items.get(arena.active)?.zone.y < -0.01 : center.y > -0.25;
      const visible = Math.abs(center.x) < 1.02 && Math.abs(center.y) < 1.02 && Math.abs(center.z) < 1;
      button.hidden = !visible;
      if (!visible) continue;
      let edge = center.y;
      for (const corner of corners) {
        const { y } = projected.copy(corner).project(camera);
        edge = above ? Math.max(y, edge) : Math.min(y, edge);
      }
      const px = THREE.MathUtils.clamp(screenX, 43, w - 43);
      const py = THREE.MathUtils.clamp(((1 - edge) * h) / 2 + (above ? -16 : 16), 13, h - 13);
      button.style.transform = `translate(${Math.round(px)}px,${Math.round(py)}px) translate(-50%,-50%)`;
    }
  }
  return { configure, update, pending, highlight, selection };
}
