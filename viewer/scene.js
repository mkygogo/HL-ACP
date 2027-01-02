import * as THREE from "three";
import { contactLayer } from "./contact-layer.js";

import { arenaBounds, arenaOverlay, frameArena, MAP_DISTANCE } from "./arena.js?v=circuit1";

import { OrbitControls } from "../OrbitControls.js";
import { buildRobot, poseBody } from "./robot-view.js";

const vec = (...xyz) => new THREE.Vector3(...xyz);
const color = ["#50daba", "#ffad62"];

// One repeat is a metre. Mipmaps keep the 25 cm subdivisions legible at a distance.
function floorMap(size, lite) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#15212e";
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i <= 512; i += 128) {
    const major = i % 512 === 0;
    ctx.fillStyle = major ? "#32455b" : "#253548";
    const w = major ? 3 : 2;
    ctx.fillRect(i - w / 2, 0, w, 512);
    ctx.fillRect(0, i - w / 2, 512, w);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(size, size);
  map.anisotropy = lite ? 1 : 4;
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

async function asset(name, ext) {
  const response = await fetch("./" + name + "." + ext);
  if (!response.ok) throw Error("Could not load the RP1 model");
  return ext === "json" ? response.json() : response.arrayBuffer();
}

function routeLegs(arena, goal) {
  return (
    arena?.legs ?? [
      {
        origin: [0, 0, 0],
        goal: [goal.x, goal.y],
        yaw: arena?.yaw ?? 0,
        kind: arena?.active,
      },
    ]
  );
}

// The ACP boxes include overlapping stair blocks and rotated landings.
// Use their actual horizontal extents for the marks, route and camera profile.
function acpLayout(course, goal) {
  const blocks = course.boxes.map(({ x0, x1, y = 0, width, yaw = 0, ...rest }) => ({
    ...rest,
    x0,
    x1,
    width,
    yaw,
    y,
    x: (x0 + x1) / 2,
    hx: (x1 - x0) / 2,
    hy: width / 2,
    c: Math.cos(yaw),
    s: Math.sin(yaw),
  }));
  const floor = blocks.find((b) => b.kind === "ground");
  const tops = blocks.filter((b) => b !== floor && b.kind !== "wall").sort((a, b) => b.z - a.z);
  const raised =
    ["combo", "gap", "stepping_stones", "balance_beam", "pallets"].includes(course.acp?.kind) ||
    Boolean(course.arena);
  function surface(x, y) {
    for (const b of tops) {
      const dx = x - b.x,
        dy = y - b.y;
      if (b.kind === "hub" && Math.abs(dx) / Math.sqrt(3) + Math.abs(dy) > b.hy) continue;
      if (Math.abs(dx * b.c + dy * b.s) <= b.hx && Math.abs(dy * b.c - dx * b.s) <= b.hy) return b.z;
    }
    // Do not project footsteps onto the bottom of a pit.
    return raised ? null : floor.z;
  }
  let left = 0,
    right = goal.x,
    radius = Math.abs(goal.y);
  for (const b of blocks) {
    if (b === floor) continue;
    const dx = Math.abs(b.c) * b.hx + Math.abs(b.s) * b.hy;
    left = Math.min(left, b.x - dx);
    right = Math.max(right, b.x + dx);
    radius = Math.max(radius, Math.abs(b.y) + Math.abs(b.s) * b.hx + Math.abs(b.c) * b.hy);
  }
  // The combined course extends the start pad four metres behind RP1.
  // Keep the same one-metre start margin as the standalone fixtures.
  left = Math.max(left, -1);
  const overview = { x: (left + right) / 2, z: Math.max(0, tops[0]?.z ?? 0), length: right - left, radius };

  // Split the heading at box faces. Selecting the uppermost
  // surface between successive cuts also handles the hidden lower treads.
  function profile(end, ux, uy, [ox, oy, oz]) {
    const cuts = [0, end];
    function cut(center, half, speed) {
      if (Math.abs(speed) < 1e-8) return;
      for (const x of [(center - half) / speed, (center + half) / speed]) {
        if (x > 0 && x < end) cuts.push(x);
      }
    }
    for (const { x, y, hx, hy, c, s } of tops) {
      cut((x - ox) * c + (y - oy) * s, hx, ux * c + uy * s);
      cut((y - oy) * c - (x - ox) * s, hy, uy * c - ux * s);
    }
    cuts.sort((a, b) => a - b);
    const changes = [];
    let last = oz;
    for (let i = 1; i < cuts.length; i++) {
      const x0 = cuts[i - 1],
        mid = (x0 + cuts[i]) / 2;
      if (mid - x0 < 1e-6) continue;
      const z = surface(ox + ux * mid, oy + uy * mid);
      if (z == null || Math.abs(z - last) < 1e-6) continue;
      changes.push({ x0, z, rise: z - last });
      last = z;
    }
    return changes;
  }
  // Split the route at each turn. The guide joins waypoints, while the
  // tracking camera follows a smoothed height profile along each lane.
  function projectLeg({ origin, goal, yaw, kind, rolling, survey }) {
    // The initial stationary survey has no destination.
    const [gx, gy] = goal ?? origin,
      [ox, oy, oz] = origin,
      dx = gx - ox,
      dy = gy - oy;
    const length = course.arena ? Math.hypot(dx, dy) : dx;
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    const start = ox * c + oy * s,
      end = gx * c + gy * s;
    const z = surface(gx, gy) ?? oz;
    return {
      origin,
      goal: [gx, gy, z],
      kind,
      yaw,
      rolling,
      path: rolling ? survey?.path : null,
      start,
      end,
      length,
      guide: length ? profile(length, dx / length, dy / length, origin) : [],
      grade: profile(Math.max(0, end - start), c, s, origin),
      descending: z < oz - 0.02,
      stairs: Math.abs(z - oz) > 0.02,
    };
  }
  return {
    blocks,
    floor,
    raised,
    surface,
    overview: course.arena ? arenaBounds(blocks, course.arena.skills) : overview,
    projectLeg,
    route: routeLegs(course.arena, goal).map(projectLeg),
  };
}

function courseTerrain(scene, ground, lite) {
  const group = new THREE.Group();
  scene.add(group);
  // All courses share meshes and materials. The ground grid sits below the
  // physical launch and landing surfaces on courses with a drop.
  const box = new THREE.BoxGeometry();
  // MuJoCo cylinders run along local Z, Three.js cylinders along local Y.
  const bar = new THREE.CylinderGeometry(0.5, 0.5, 1, 20).rotateX(Math.PI / 2);
  const hub = new THREE.CylinderGeometry(1, 1, 1, 6).rotateX(Math.PI / 2);
  const material = (color) =>
    lite ? new THREE.MeshLambertMaterial({ color }) : new THREE.MeshStandardMaterial({ color, roughness: 0.9 });
  const concrete = material(0x394d61),
    stripe = material(0x95b7d1);
  const caution = material(0xf8b450),
    landing = material(0x52d5af);
  // Separate shading for the vertical faces keeps the drop legible
  // even when the camera cannot see the bottom of the narrow trench.
  const wall = material(0x1d2d40),
    pit = material(0x0c1521);
  const deck = material(0x4b6883),
    summit = material(0x669bd1),
    tread = material(0x415972);
  // The exploration world can have treads and boards along either axis.
  // A single edge pass keeps all horizontal boundaries visible from above.
  const outline = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: 0x86a7c2, transparent: true, opacity: 0.72 }),
  );
  outline.raycast = () => {};
  const sideWall = material(0x8daeca);
  Object.assign(sideWall, { transparent: true, opacity: 0.24, depthWrite: false });
  const floorGrid = ground.material.clone();
  floorGrid.map = ground.material.map.clone();
  floorGrid.map.needsUpdate = true;
  let surfaces = [],
    grade = [],
    acp,
    gap;
  function block({ x0, x1, y = 0, z, width, yaw = 0, lane, kind, thickness }, tint = concrete) {
    const base = thickness == null ? ground.position.z : z - thickness;
    const hex = kind === "hub";
    const mesh = new THREE.Mesh(hex ? hub : box, hex ? [wall, deck, wall] : tint);
    mesh.userData.lane = lane;
    if (hex) mesh.scale.set(width / 2, width / 2, z - base);
    else mesh.scale.set(x1 - x0, width, z - base);
    mesh.position.set((x0 + x1) / 2, y, (z + base) / 2);
    mesh.rotation.z = yaw;
    mesh.castShadow = mesh.receiveShadow = tint !== sideWall;
    group.add(mesh);
    return mesh;
  }
  function lip({ x0, x1, y = 0, z, width, yaw = 0 }, tint, far = false) {
    const edge = new THREE.Mesh(box, tint);
    const depth = Math.min(0.016, (x1 - x0) / 8);
    const drop = Math.min(0.006, (z - ground.position.z) / 4);
    const inset = depth / 2 - 0.0005;
    edge.scale.set(depth, width + 0.001, drop);
    const offset = ((x1 - x0) / 2 - inset) * (far ? 1 : -1);
    edge.position.set((x0 + x1) / 2 + offset * Math.cos(yaw), y + offset * Math.sin(yaw), z - drop / 2 + 0.0005);
    edge.rotation.z = yaw;
    edge.receiveShadow = true;
    edge.raycast = () => {};
    group.add(edge);
  }
  function fixture(shapes, skill) {
    // Batch the 26 rungs in all views, including the large practice worlds.
    const count = shapes.filter((shape) => shape.type === "cylinder").length;
    const rungs = count && new THREE.InstancedMesh(bar, [stripe, caution, caution], count);
    const pose = new THREE.Object3D();
    let index = 0;
    for (const { pos, quat, size, type } of shapes) {
      const cylinder = type === "cylinder";
      const mesh = cylinder ? pose : new THREE.Mesh(box, [concrete, concrete, wall, wall, skill ? summit : deck, wall]);
      mesh.position.fromArray(pos);
      mesh.quaternion.set(quat[1], quat[2], quat[3], quat[0]).normalize();
      mesh.scale.fromArray(size);
      if (cylinder) {
        mesh.updateMatrix();
        rungs.setMatrixAt(index++, mesh.matrix);
      } else {
        mesh.userData.skill = skill;
        mesh.castShadow = mesh.receiveShadow = true;
        group.add(mesh);
      }
    }
    if (rungs) {
      rungs.userData.skill = skill;
      rungs.castShadow = rungs.receiveShadow = true;
      group.add(rungs);
    }
  }
  function configure({ stairs, jump, course, goal, climb }, sameWorld) {
    if (sameWorld) {
      acp.route = routeLegs(course.arena, goal).map(acp.projectLeg);
      return;
    }
    for (const mesh of group.children) if (mesh.isInstancedMesh) mesh.dispose();
    group.clear();
    surfaces = [];
    grade = [];
    gap = null;
    acp = null;
    ground.position.z = 0;
    // The ladder fixture has a finite launch platform at z=0.
    ground.visible = climb?.kind !== "ladder";
    if (climb) {
      fixture(climb.boxes);
    } else if (course?.acp || course?.arena) {
      ground.position.z = course.bottom;
      acp = acpLayout(course, goal);
      for (const skill of course.arena?.skills ?? []) fixture(skill.boxes, skill.kind);
      const rims = [];
      floorGrid.map.repeat.set(acp.floor.x1 - acp.floor.x0, acp.floor.width);
      for (const step of acp.blocks) {
        if (step === acp.floor) {
          const base = block(step, [wall, wall, wall, wall, floorGrid, wall]);
          base.castShadow = false;
          // The local shadow frustum covers the moving robot, not the full
          // span of a suspended course over a metre above the pit floor.
          base.receiveShadow = !acp.raised;
          continue;
        }
        if (step.kind === "wall") {
          block(step, sideWall);
          continue;
        }
        const top = step.kind === "deck" ? deck : ["up", "down"].includes(step.kind) ? tread : concrete;
        block(step, [wall, wall, wall, wall, top, wall]);
        if (course.arena?.explore) {
          const y0 = step.y - step.hy,
            y1 = step.y + step.hy,
            z = step.z + 0.001;
          const a = vec(step.x0, y0, z),
            b = vec(step.x1, y0, z),
            c = vec(step.x1, y1, z),
            d = vec(step.x0, y1, z);
          rims.push(a, b, b, c, c, d, d, a);
        } else if (course.arena) {
          if (step.kind === "gap" || step.kind === "landing") lip(step, landing);
          else if (step.kind === "floor" && step.lane === "gap") lip(step, caution, true);
          else if (!["hub", "floor"].includes(step.kind)) lip(step, stripe, step.kind === "down");
        } else if (step.kind === "runout" || (step.kind === "gap" && step.x0 < 0)) lip(step, caution, true);
        else if (step.kind === "landing" || step.kind === "gap") lip(step, landing);
        else {
          if (step.x0 > 0 && step.kind !== "down") lip(step, stripe);
          if (["deck", "down"].includes(step.kind)) lip(step, stripe, true);
        }
      }
      if (rims.length) {
        outline.geometry.dispose();
        outline.geometry = new THREE.BufferGeometry().setFromPoints(rims);
        group.add(outline);
      }
    } else if (course) {
      ground.position.z = course.bottom;
      surfaces = course.boxes;
      grade = surfaces.filter((s) => s.kind !== "pit");
      for (const [i, step] of surfaces.entries()) {
        const before = surfaces[i - 1],
          after = surfaces[i + 1];
        if (step.kind === "pit") {
          block(step, pit);
          continue;
        }
        const surface = step.kind === "deck" ? deck : step.z > 0 ? tread : concrete;
        const front = before?.kind === "pit" ? pit : wall;
        const rear = after?.kind === "pit" ? pit : wall;
        block(step, [rear, front, surface, surface, surface, wall]);
        if (before?.kind === "pit") lip(step, landing);
        else if (before && step.z > before.z) lip(step, stripe);
        if (after?.kind === "pit") lip(step, caution, true);
        else if (after && step.z > after.z) lip(step, stripe, true);
      }
    } else if (stairs?.length) {
      grade = stairs;
      const first = stairs[0];
      if (first.z < 0) {
        ground.position.z = Math.min(...stairs.map((step) => step.z)) - 0.25;
        surfaces = [{ x0: -4, x1: first.x0, z: 0, width: first.width }, ...stairs];
        for (const step of surfaces) {
          block(step);
          if (step === surfaces.at(-1)) lip(step, landing);
          else lip(step, caution, true);
        }
      } else {
        surfaces = stairs;
        for (const step of stairs) {
          block(step);
          lip(step, stripe);
        }
      }
    } else if (jump) {
      const { kind, edge, width, height } = jump;
      if (kind === "gap") {
        ground.position.z = height;
        gap = { start: edge, end: edge + width };
        const takeoff = { x0: -4, x1: gap.start, z: 0, width: 1.4 };
        const target = { x0: gap.end, x1: 4, z: 0, width: 1.4 };
        surfaces = [takeoff, target];
        block(takeoff);
        block(target);
        lip(takeoff, caution, true);
        lip(target, landing);
      } else if (kind === "bar") {
        const bar = { x0: edge, x1: edge + width, z: height, width: 1.4 };
        surfaces = [bar];
        block(bar, caution);
      }
    }
  }
  function surface(x, y) {
    if (acp) return acp.surface(x, y);
    if (gap && x > gap.start && x < gap.end) return null;
    const step = surfaces.find((s) => x >= s.x0 && x < s.x1 && Math.abs(y) <= s.width / 2);
    return step?.kind === "pit" ? null : (step?.z ?? ground.position.z);
  }
  // Follow the grade, never a bar, the bottom of a gap or a jump apex.
  function elevation(x, leg = acp?.route[0]) {
    const crossed = (edge) => THREE.MathUtils.smoothstep(x, edge - 0.2, edge + 0.2);
    if (leg) return leg.grade.reduce((z, step) => z + step.rise * crossed(leg.start + step.x0), leg.origin[2]);
    return grade.reduce((z, step) => z + step.z * (crossed(step.x0) - crossed(step.x1)), 0);
  }
  return {
    configure,
    surface,
    elevation,
    group,
    get acp() {
      return acp;
    },
  };
}

// The goal and both paths live in the same world XY coordinates as MuJoCo.
function goalOverlay(scene, terrain) {
  const group = new THREE.Group();
  const marker = new THREE.Group();
  const gold = new THREE.MeshBasicMaterial({ color: 0xffca69, side: THREE.DoubleSide, fog: false });
  const zone = new THREE.Group();
  zone.add(
    new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 64), gold),
    new THREE.Mesh(
      new THREE.CircleGeometry(0.82, 64),
      new THREE.MeshBasicMaterial({ color: 0xffc05d, opacity: 0.21, transparent: true, depthWrite: false }),
    ),
  );
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.34, 8), gold);
  pole.rotation.x = Math.PI / 2;
  pole.position.z = 0.17;
  const cloth = new THREE.Shape();
  cloth.moveTo(0, 0);
  cloth.lineTo(0.15, 0);
  cloth.lineTo(0.115, 0.05);
  cloth.lineTo(0.15, 0.1);
  cloth.lineTo(0, 0.1);
  const flag = new THREE.Mesh(new THREE.ShapeGeometry(cloth), gold);
  flag.rotation.x = Math.PI / 2;
  flag.position.z = 0.23;
  marker.add(zone, pole, flag);
  const reference = new THREE.Line(
    new THREE.BufferGeometry(),
    new THREE.LineDashedMaterial({ color: 0xffca69, dashSize: 0.065, gapSize: 0.055, fog: false }),
  );
  const trace = new THREE.Line(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: 0x6ce7f3, fog: false }),
  );
  const waypoint = new THREE.Mesh(
    new THREE.RingGeometry(0.105, 0.145, 32),
    new THREE.MeshBasicMaterial({ color: 0xffe9ae, fog: false }),
  );
  trace.frustumCulled = false;
  group.add(marker, reference, trace, waypoint);
  group.visible = false;
  scene.add(group);
  let written = 0,
    prefix = 0,
    exploring = false,
    displayed = 0;
  function configure({ goal, dt, duration, course }, continuing) {
    group.visible = Boolean(goal && (!course?.arena || course.arena.active));
    if (!group.visible) return;
    const floor = terrain.surface(goal.x, goal.y) ?? 0;
    marker.position.set(goal.x, goal.y, floor + 0.005);
    zone.scale.setScalar(goal.tolerance);
    // Project onto each tread with a short vertical segment at each riser.
    // Bridge the pit at lip height so the dashed heading remains visible.
    exploring = Boolean(course?.arena?.explore);
    const segments = terrain.acp?.route ?? [
      {
        origin: [0, 0, 0],
        goal: [goal.x, goal.y, floor],
        length: goal.x,
        guide: course?.boxes ?? [],
      },
    ];
    displayed = 0;
    setGuide(exploring ? [] : segments);
    // Keep a bounded tail of the measured path across stops. Old frames
    // stay out of this trip's scrubber and never accumulate in memory.
    const end = continuing ? trace.geometry.drawRange.count : 0;
    prefix = Math.min(end, Math.round(20 / dt));
    const previous = trace.geometry.attributes.position;
    allocateTrace(prefix + Math.ceil(duration / dt) + 1);
    if (prefix) trace.geometry.attributes.position.array.set(previous.array.subarray(3 * (end - prefix), 3 * end));
    written = 0;
  }
  function setGuide(segments) {
    waypoint.visible = false;
    reference.visible = segments.length > 0;
    if (!reference.visible) return;
    const path = [];
    for (const [i, segment] of segments.entries()) {
      const {
        origin: [ox, oy, oz],
        goal: [gx, gy, gz],
        length,
        guide,
      } = segment;
      // Legs in one rolling plan share the same world-space centreline.
      // Further plans can start from a new survey on another platform.
      if (segment.path?.length) {
        const [x0, y0] = segment.path[0];
        const start = segments[i - 1]?.path?.[0];
        if (x0 !== start?.[0] || y0 !== start?.[1]) {
          for (const [x, y] of segment.path) path.push(vec(x, y, oz + 0.002));
        }
        continue;
      }
      if (!path.length) path.push(vec(ox, oy, oz + 0.002));
      for (const step of guide) {
        if (step.x0 <= 0 || step.x0 >= length || step.kind === "pit") continue;
        const z = step.z + 0.002;
        const previous = path.at(-1).z;
        if (z === previous) continue;
        const edge = (step.x0 + Math.sign(previous - z) * 0.002) / length;
        const x = ox + edge * (gx - ox),
          y = oy + edge * (gy - oy);
        path.push(vec(x, y, previous), vec(x, y, z));
      }
      path.push(vec(gx, gy, gz + 0.002));
    }
    reference.geometry.dispose();
    reference.geometry = new THREE.BufferGeometry().setFromPoints(path);
    reference.computeLineDistances();
    if (exploring && path.at(-1).distanceTo(marker.position) > 0.25) {
      waypoint.position.copy(path.at(-1));
      waypoint.position.z += 0.018;
      waypoint.visible = true;
    }
  }
  function allocateTrace(n) {
    trace.geometry.dispose();
    trace.geometry = new THREE.BufferGeometry();
    trace.geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(3 * n), 3));
  }
  function update(frames, index, remaining) {
    if (!group.visible) return;
    // Hide the pole between the feet on arrival. Keep the tolerance circle.
    pole.visible = flag.visible = remaining > 0.19;
    if (exploring) {
      // New legs may arrive while a user is studying a much earlier frame.
      // Only show plans the robot had already made at the playback instant.
      const count = Math.min((frames[index].course.leg ?? 0) + 1, terrain.acp.route.length);
      if (count !== displayed) {
        displayed = count;
        setGuide(terrain.acp.route.slice(0, count));
      }
    }
    let positions = trace.geometry.attributes.position;
    if (prefix + index >= positions.count) {
      const old = positions;
      allocateTrace(Math.max(prefix + frames.length, 2 * old.count));
      positions = trace.geometry.attributes.position;
      positions.array.set(old.array);
    }
    if (written <= index) {
      const start = written;
      for (; written <= index; ++written) {
        const { q, airborne, sole } = frames[written];
        const floor = terrain.surface(q[0], q[1]) ?? 0;
        const z = airborne ? Math.max(floor, Math.min(sole[0][2], sole[1][2])) : floor;
        positions.setXYZ(prefix + written, q[0], q[1], z + 0.006);
      }
      positions.addUpdateRange(3 * (prefix + start), 3 * (written - start));
      positions.needsUpdate = true;
    }
    trace.geometry.setDrawRange(0, prefix + index + 1);
  }
  return { configure, update, marker, ascent(active) { group.visible = !active; } };
}

// Draw the planner's estimate directly in world coordinates. Do not clip these marks
// against the simulator's boxes, so a depth or odometry error stays visible.
function footingOverlay(scene) {
  const patches = new THREE.Group();
  const steps = new THREE.Group();
  scene.add(patches, steps);
  const plane = new THREE.PlaneGeometry(1, 1);
  const border = new THREE.EdgesGeometry(plane);
  const translucent = { transparent: true, depthWrite: false, fog: false };
  const tint = new THREE.MeshBasicMaterial({ ...translucent, color: 0x28ffd0, opacity: 0.16 });
  const stroke = new THREE.LineBasicMaterial({ ...translucent, color: 0x6affe2, opacity: 0.9 });

  // A filled heel and toe distinguish a plan from the measured footprint rings.
  function sole(color, current) {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 96;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(6, 6, 244, 84, [28, 42, 42, 28]);
    ctx.fill();
    ctx.lineWidth = 12;
    ctx.strokeStyle = current ? "white" : color;
    ctx.stroke();
    ctx.strokeStyle = "#0e2645";
    ctx.beginPath();
    ctx.moveTo(80, 13);
    ctx.lineTo(80, 83);
    ctx.moveTo(160, 24);
    ctx.lineTo(190, 48);
    ctx.lineTo(160, 72);
    ctx.stroke();
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshBasicMaterial({ ...translucent, map, opacity: current ? 1 : 0.75 });
  }
  const materials = ["#73baff", "#ffad62"].map((color) => [sole(color, true), sole(color, false)]);
  let last;
  function update(plan) {
    if (plan === last) return;
    last = plan;
    // Reuse the small mesh pools across updates and backward seeks.
    const areas = plan?.patches ?? [];
    for (const [i, [x0, x1, y0, y1, z = 0]] of areas.entries()) {
      if (!patches.children[i]) {
        const patch = new THREE.Mesh(plane, tint);
        patch.add(new THREE.LineSegments(border, stroke));
        patches.add(patch);
      }
      const patch = patches.children[i];
      patch.visible = true;
      patch.scale.set(x1 - x0, y1 - y0, 1);
      patch.position.set((x0 + x1) / 2, (y0 + y1) / 2, z + 0.003);
    }
    for (let i = areas.length; i < patches.children.length; i++) patches.children[i].visible = false;
    const targets = plan?.steps ?? [];
    for (const [i, [side, x, y, z = 0, yaw = 0]] of targets.entries()) {
      const material = materials[side][i === 0 ? 0 : 1];
      if (!steps.children[i]) steps.add(new THREE.Mesh(plane, material));
      const step = steps.children[i];
      step.visible = true;
      step.material = material;
      step.renderOrder = i === 0 ? 2 : 1;
      step.scale.set(0.23, 0.085, 1);
      step.position.set(x, y, z + 0.007);
      step.rotation.z = yaw;
    }
    for (let i = targets.length; i < steps.children.length; i++) steps.children[i].visible = false;
  }
  return { patches, steps, update };
}

// The ring is on the ground at the measured sole XY. This isn't a collision shape.
function mark(side) {
  const group = new THREE.Group();
  const shape = new THREE.Shape();
  shape.moveTo(-0.082, -0.047);
  shape.lineTo(0.073, -0.047);
  shape.bezierCurveTo(0.145, -0.047, 0.145, 0.047, 0.073, 0.047);
  shape.lineTo(-0.082, 0.047);
  shape.bezierCurveTo(-0.134, 0.047, -0.134, -0.047, -0.082, -0.047);
  const fill = new THREE.Mesh(
    new THREE.ShapeGeometry(shape),
    new THREE.MeshBasicMaterial({ color: color[side], transparent: true, opacity: 0.19, depthWrite: false }),
  );
  const edge = new THREE.Mesh(
    new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(
        shape
          .getSpacedPoints(60)
          .slice(0, -1)
          .map((p) => vec(p.x, p.y, 0.001)),
        true,
      ),
      48,
      0.0025,
      3,
      true,
    ),
    new THREE.MeshBasicMaterial({ color: color[side], transparent: true, depthWrite: false }),
  );
  group.add(fill, edge);
  return group;
}

function compass(camera, canvas) {
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const inverse = camera.quaternion.clone().invert();
  const dirs = [vec(1, 0, 0), vec(0, 1, 0), vec(0, 0, 1)].map((d) => d.applyQuaternion(inverse));
  ctx.lineCap = "round";
  ctx.font = "bold 19px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineWidth = 3;
  for (const i of [0, 1, 2].sort((a, b) => dirs[a].z - dirs[b].z)) {
    const { x, y } = dirs[i];
    if (Math.hypot(x, y) < 0.2) continue;
    ctx.fillStyle = ctx.strokeStyle = ["#fb9e91", "#70e6b7", "#8bbdff"][i];
    ctx.beginPath();
    ctx.moveTo(77, 75);
    ctx.lineTo(77 + 38 * x, 75 - 38 * y);
    ctx.stroke();
    ctx.fillText("XYZ"[i], 77 + 55 * x, 75 - 55 * y);
  }
  ctx.beginPath();
  ctx.arc(77, 75, 5, 0, Math.PI * 2);
  ctx.fillStyle = "#dfecff";
  ctx.fill();
}

export async function createScene(host) {
  const quality = new URLSearchParams(location.search).get("quality");
  const full = quality === "full";
  const renderer = new THREE.WebGLRenderer({ antialias: quality !== "lite", powerPreference: "high-performance" });
  const gl = renderer.getContext();
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const gpu = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "";
  let lite = quality === "lite" || (!full && /swiftshader|llvmpipe|software|softpipe|basic render/i.test(gpu));
  host.dataset.quality = lite ? "lite" : full ? "full" : "auto";
  renderer.shadowMap.enabled = !lite;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  host.append(renderer.domElement);
  const contacts = contactLayer(host);
  let contactFrame, mantleStress, contactView = { plan: true, actual: true, force: true, limb: -1 };
  document.addEventListener("contactview", (e) => {
    contactView = e.detail;
    if (!climb) return;
    highlight(contactFrame);
    draw();
  });
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x213041);
  scene.fog = new THREE.FogExp2(0x213041, 0.105);
  // Built once from the viewer asset. Pose and joint mapping stay identical.
  const model = "robot-lite";
  const [spec, buffer] = await Promise.all([asset(model, "json"), asset(model, "mesh")]);
  const robot = buildRobot(spec, buffer, scene, false);
  const feet = ["left", "right"].map((side) => robot.bodies.find((b) => b.name === side + "_ankle_roll_link"));
  const limbs = ["ankle_roll", "wrist", "knee", "elbow"].flatMap((part) =>
    ["left", "right"].map((side, index) => {
      const link = robot.bodies.find((body) => body.name === side + "_" + part + "_link");
      return link.children
        .filter((mesh) => mesh.isMesh)
        .map((mesh) => ({ mesh, base: mesh.material.color.clone(), tint: new THREE.Color(color[index]) }));
    }),
  );
  let marksEnabled = true;
  function highlight(frame) {
    contactFrame = frame;
    limbs.forEach((links, i) => {
      const active = frame && marksEnabled && (contactView.limb === -1 || contactView.limb === i)
        && contactView.actual && frame.actual?.some((c) => c.i === i && c.load && !c.bad);
      // Tint the measured link only. The knee link includes the shank.
      for (const { mesh, base, tint } of links) {
        mesh.material.color.copy(active ? tint : base);
        mesh.material.emissive.copy(tint);
        mesh.material.emissiveIntensity = active ? 0.22 : 0;
      }
    });
  }
  const q = new Float32Array(spec.nq);
  robot.bodies[0].traverse((part) => {
    if (!part.isMesh) return;
    if (lite) {
      part.material = new THREE.MeshLambertMaterial({ color: part.material.color, fog: false });
      return;
    }
    part.castShadow = true;
    part.material.roughness = 0.64;
    part.material.metalness = 0.12;
    part.material.fog = false;
  });
  const hemi = new THREE.HemisphereLight(0xe4f2ff, 0x9ca9c5, 1.6);
  hemi.position.set(0, 0, 1);
  const key = new THREE.DirectionalLight(0xfff6e8, 1.85);
  const rim = new THREE.DirectionalLight(0xb4dfff, 1.65);
  rim.position.set(-2, 3, 2);
  key.castShadow = !lite;
  const shadowSize = full ? 1024 : 512;
  key.shadow.mapSize.set(shadowSize, shadowSize);
  Object.assign(key.shadow.camera, { left: -1.8, right: 1.8, top: 1.8, bottom: -1.8, near: 0.2, far: 14 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.normalBias = 0.003;
  key.shadow.bias = -0.0001;
  key.shadow.radius = 3;
  scene.add(hemi, key, key.target, rim);
  const map = floorMap(150, lite);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(150, 150),
    lite ? new THREE.MeshBasicMaterial({ map }) : new THREE.MeshStandardMaterial({ map, roughness: 1 }),
  );
  ground.receiveShadow = true;
  scene.add(ground);
  const terrain = courseTerrain(scene, ground, lite);
  const navigation = goalOverlay(scene, terrain);
  let footing, arenaMap, lastPreset;
  const light = new THREE.PointLight(0xbde7ff, 0.85, 5, 1.8);
  scene.add(light);

  const marks = new THREE.Group();
  const pads = [mark(0), mark(1)];
  const trails = Array.from({ length: 12 }, (_, i) => mark(i % 2));
  marks.add(...pads, ...trails);
  scene.add(marks);
  const force = new THREE.ArrowHelper(vec(0, -1, 0), vec(), 0.57, 0xff965a, 0.13, 0.07);
  scene.add(force);
  const axes = document.getElementById("axes");
  const camera = new THREE.PerspectiveCamera(32, 1, 0.065, 100);
  camera.up.set(0, 0, 1);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.screenSpacePanning = true;
  controls.maxPolarAngle = Math.PI * 0.494;
  controls.minDistance = 1.05;
  controls.maxDistance = 13;
  controls.zoomSpeed = 0.8;
  const goalDistance = 5;
  const heading = vec(1, 0, 0);
  let following = true,
    ready = false,
    root = vec(),
    cameraX = 0,
    cameraY = 0,
    cameraZ = 0,
    climb,
    changePhase = false,
    climbYaw = 0,
    climbStart = 0,
    approachBlend = 1,
    swayWindow = 1,
    mapping = [],
    preset = "oblique",
    offset = vec(),
    distance = 3.45,
    approachEdge,
    course,
    leg,
    frameIndex = 0,
    frameTime,
    planning = false,
    stairSteps = false,
    goal,
    onGoal,
    jumping = false,
    descending = false;
  // Start wide enough to see the staircase. Ease back to the usual scale
  // near the first tread, using position so seeking is deterministic.
  function approachWidth(x) {
    return approachEdge != null && preset === "oblique"
      ? THREE.MathUtils.smoothstep(approachEdge - x, 0.35, 2.2)
      : 0;
  }
  function trackingX(x) {
    return x + 0.22 * approachWidth(x);
  }
  function targetAt(x, y) {
    if (climb && !(course?.arena && preset === "top")) {
      const lead = preset === "front" ? 0 : 0.14 * approachBlend;
      const z = THREE.MathUtils.lerp(0.61, cameraZ + 0.04, approachBlend);
      return vec(x + lead * Math.cos(climbYaw), y + lead * Math.sin(climbYaw), z);
    }
    if (course?.arena) {
      if (preset === "top") {
        const { center } = terrain.acp.overview;
        return vec(center.x, center.y, 0);
      }
      if (!leg) return vec(x, y, 0.61 + (terrain.surface(x, y) ?? 0));
      if (leg.rolling) return vec(x, y, 0.61 + leg.origin[2]);
      const lead = course.arena.legs ? Math.min(leg.end - x, x - leg.start) : leg.length - x;
      const ahead = preset === "oblique" && leg.length >= 1 ? THREE.MathUtils.clamp(lead, 0, 0.23) : 0;
      return vec(-heading.y * y, heading.x * y, 0.61 + terrain.elevation(x, leg)).addScaledVector(
        heading,
        x + ahead,
      );
    }
    if (course) {
      if (preset === "top") {
        const view = terrain.acp?.overview;
        return view ? vec(view.x, 0, view.z + 0.85) : vec(goal.x / 2, 0, 0);
      }
      // Leave space between the depth and goal panels on narrow views.
      if (planning && preset === "oblique") {
        const lead = THREE.MathUtils.clamp((camera.aspect - 1) * 0.42 + 0.08, 0.12, 0.48);
        const ahead = Math.min(lead, Math.max(0, (goal.x - x) * 0.45));
        return vec(x + ahead, y, stairSteps ? 0.59 + terrain.elevation(x + ahead * 0.35) : 0.5);
      }
      const lead =
        preset === "oblique" ? Math.max(0, Math.min(0.22, (camera.aspect - 0.97) * 0.5, (goal.x - x) * 0.25)) : 0;
      return vec(x + lead, y, 0.73 + terrain.elevation(x));
    }
    if (goal) {
      if (preset === "top") return vec(goal.x / 2, goal.y / 2, 0);
      // Follow progress along the walking line. Lateral weight transfer stays
      // visible on the robot without swaying the camera at every step.
      const progress = x * heading.x + y * heading.y;
      const ahead = Math.min(0.14, Math.max(0, Math.hypot(goal.x, goal.y) - progress) * 0.2);
      return vec(0, 0, 0.73).addScaledVector(heading, progress + ahead);
    }
    const climbing = jumping || terrain.group.children.length > 0;
    return vec(trackingX(x) + (climbing ? 0.14 : 0), 0, 0.73 + terrain.elevation(x));
  }
  // Fixed world views can put either endpoint under the coordinate panel.
  // Shift the projection for these views, including when raycasting clicks.

  function reservePanel() {
    const { clientWidth: w, clientHeight: h } = host;
    const occupied = document.getElementById("climb").offsetWidth;
    if (climb && occupied && w > 620 && preset !== "top") {
      camera.setViewOffset(w, h, (occupied + 16) * approachBlend / 2, 0, w, h);
    } else if (course && !course.arena && preset === "top" && w >= 620 && h >= 345) {
      camera.setViewOffset(w, h, 0, -0.18 * h, w, h);
    } else if (!course && goal && w >= 560 && h >= 365) {
      camera.setViewOffset(w, h, 115, 0, w, h);
    } else if (camera.view?.enabled) {
      camera.clearViewOffset();
    }
  }
  function frameRoute(x) {
    const wide = approachWidth(x);
    let zoom = 1 / (1 + 0.46 * wide + (jumping ? 0.08 : 0));
    if (climb && !(course?.arena && preset === "top")) {
      const available =
        camera.aspect * (1 - 2 * (camera.view?.enabled ? camera.view.offsetX / camera.view.width : 0));
      // The high-step view has a second panel on the left. A tighter
      // horizontal fit keeps the torso and its contact rings legible.
      const height = Math.max(preset === "side" ? 2.1 : 2.35, 1.7 / available);
      zoom = (2 * goalDistance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / height;
    } else if (course?.arena && preset === "top") {
      zoom = frameArena(camera, terrain.acp.overview, host.clientWidth, host.clientHeight, course.arena.explore);
    } else if (course) {
      // Oblique and side views follow the robot. Top is a fixed overview
      // so picking a point on another platform does not chase the camera.
      const view = terrain.acp?.overview;
      const height =
        preset === "top"
          ? view
            ? Math.max(3.6, 3.2 * view.radius, (view.length + 1.2) / camera.aspect)
            : Math.max(3.45, (goal.x + 1.55) / camera.aspect)
          : Math.max(preset === "oblique" ? 2.3 : 2.12, 2.5 / camera.aspect);
      zoom = (2 * goalDistance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / height;
    } else if (goal) {
      // Use the same close-up scale for both gaits and keep the entire
      // route in the overhead view for picking a new destination.
      const view = camera.view;
      const aspect = camera.aspect * (view?.enabled ? 1 - (2 * view.offsetX) / view.width : 1);
      const height =
        preset === "top"
          ? Math.max(2.15, (1.45 * Math.abs(goal.x) + 0.8) / aspect, 1.45 * Math.abs(goal.y) + 0.8)
          : Math.max(2.06, 1.45 / aspect);
      zoom = (2 * goalDistance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / height;
    }
    if (camera.zoom !== zoom) {
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
    }
  }
  const lastOrientation = new THREE.Quaternion();
  function draw() {
    if (!ready) return;
    // Keep the pennant legible when looking directly down the walking line.
    if (goal) navigation.marker.rotation.z = controls.getAzimuthalAngle();
    if (course?.arena) {
      camera.updateMatrixWorld();
      arenaMap.update(camera, preset === "top");
    }
    renderer.render(scene, camera);
    contacts.draw(camera, climb, contactFrame, contactView, marksEnabled && !(course?.arena && preset === "top"), 0, mantleStress);
    if (lastOrientation.angleTo(camera.quaternion) > 1e-6) {
      compass(camera, axes);
      lastOrientation.copy(camera.quaternion);
    }
  }
  controls.addEventListener("change", draw);
  function viewOffset(segment) {
    const offset = vec();
    const stairs = segment?.stairs ?? stairSteps;
    const down = segment?.descending ?? descending;
    const footprints = segment
      ? segment.rolling || ["balance_beam", "pallets", "stepping_stones", "footholds"].includes(segment.kind)
      : planning;
    const climbing = jumping || terrain.group.children.length > 0;
    // Keep the same side of the robot but look back slightly on a descent,
    // so the near lip cannot obscure all the lower risers.
    const oblique = down
      ? [0.45, -1, 0.32]
      : approachEdge != null
        ? [-0.42, -1, 0.32]
        : climbing
          ? [-0.5, -1, 0.42]
          : [0.59, -1, 0.36];
    offset.set(...{ oblique, front: [1, 0, 0.18], side: [0, -1, 0.14], top: [0, -0.001, 1] }[preset]).normalize();
    if (climb && !segment && preset === "oblique") offset.set(-0.37, -1, 0.31).normalize();
    else if (stairs && preset === "oblique") offset.set(down ? 0.62 : -0.62, -1, 0.89).normalize();
    else if (footprints && preset === "oblique") offset.set(-0.94, -0.87, 1.03).normalize();
    else if (course && preset === "oblique") offset.set(-0.43, -1, 0.47).normalize();
    else if (!course && goal && preset !== "top") {
      if (preset === "oblique") offset.set(0.55, -1, 0.31).normalize();
      offset.applyAxisAngle(camera.up, Math.atan2(goal.y, goal.x));
    }
    if (climb && !segment && preset !== "top") {
      // At the foot of the ladder the raised staircase deck lies to the
      // robot's right. View the approach from the clear side.
      if (course?.arena && climb.kind === "ladder") offset.y *= -1;
      offset.applyAxisAngle(camera.up, climbYaw);
    }
    if (segment && preset !== "top") {
      const c = Math.cos(segment.yaw),
        s = Math.sin(segment.yaw);
      const entry = course.arena?.skills?.find((station) => station.kind === "ladder")?.approach;
      if (preset === "oblique" && entry && Math.hypot(segment.goal[0] - entry.x, segment.goal[1] - entry.y) < 0.38)
        offset.set(-0.37, 1, 0.31).normalize();
      // Look from the opposite side if a raised neighbour would hide the feet.
      if (
        preset === "side" &&
        !segment.rolling &&
        terrain.acp.blocks.some(
          ({ lane, x, y, z }) =>
            lane !== segment.kind &&
            z > 0 &&
            (x - segment.origin[0]) * c + (y - segment.origin[1]) * s > 0 &&
            (y - segment.origin[1]) * c - (x - segment.origin[0]) * s < 0,
        )
      )
        offset.y *= -1;
      if (preset === "front" && stairs && !down) offset.set(1, 0, 0.72).normalize();
      offset.applyAxisAngle(camera.up, segment.yaw);
    }
    return offset;
  }
  // Small platform corrections keep the robot's heading. Their local X
  // axis belongs to the planner and should never steer the camera.
  function viewLeg(segment) {
    return segment?.length < 1 && segment.from ? segment.from : segment;
  }
  function orient(segment, previous) {
    segment.from = viewLeg(previous);
    segment.offset = segment.length < 1 && segment.from ? segment.from.offset : viewOffset(segment);
  }
  function orientRoute(previous) {
    for (const segment of terrain.acp.route) {
      orient(segment, previous);
      previous = segment;
    }
  }
  function setView(name) {
    preset = name;
    if (course?.arena) {
      const prior = terrain.acp.route[0]?.from;
      if (prior) prior.offset = viewOffset(prior);
      orientRoute(prior);
    }
    offset.copy(leg ? routeOffset() : viewOffset());
    const mapView = course?.arena && preset === "top";
    controls.maxDistance = mapView ? MAP_DISTANCE * 1.7 : 13;
    scene.fog.density = mapView ? 0.37 / MAP_DISTANCE : 0.105;
    reservePanel();
    frameRoute(root.x);
    controls.target.copy(targetAt(cameraX, cameraY));
    camera.position
      .copy(controls.target)
      .addScaledVector(offset, mapView ? MAP_DISTANCE : goal || climb ? goalDistance : distance);
    controls.update();
  }
  function resize() {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    const oldTarget = ready && course && following ? targetAt(cameraX, cameraY) : null;
    const ratio = lite ? Math.min(1, Math.sqrt(550000 / (w * h))) : Math.min(1.6, devicePixelRatio || 1);
    renderer.setDrawingBufferSize(w, h, ratio);
    contacts.resize(w, h);
    camera.aspect = w / h;
    reservePanel();
    if (oldTarget) {
      const delta = targetAt(cameraX, cameraY).sub(oldTarget);
      controls.target.add(delta);
      camera.position.add(delta);
    }
    if (goal || climb) frameRoute(root.x);
    camera.updateProjectionMatrix();
    distance = Math.max(3.18, 2.32 / camera.aspect);
    draw();
  }
  function reduceQuality() {
    // Some browsers hide the GPU name. Keep the current pose and camera
    // when switching, and always honour an explicit full-quality choice.
    if (lite || full) return;
    lite = true;
    host.dataset.quality = "lite";
    renderer.shadowMap.enabled = false;
    key.castShadow = false;
    map.anisotropy = 1;
    map.needsUpdate = true;
    ground.material.dispose();
    ground.material = new THREE.MeshBasicMaterial({ map });
    robot.bodies[0].traverse((part) => {
      if (!part.isMesh) return;
      part.material.dispose();
      part.material = new THREE.MeshLambertMaterial({ color: part.material.color, fog: false });
    });
    resize();
  }
  resize();
  new ResizeObserver(resize).observe(host);
  const panelObserver = new ResizeObserver(() => {
    if (!climb || !ready) return;
    reservePanel();
    frameRoute(root.x);
    draw();
  });
  panelObserver.observe(document.getElementById("climb"));

  setView(preset);
  const canvas = renderer.domElement;
  const raycaster = new THREE.Raycaster();
  const floor = new THREE.Plane(vec(0, 0, 1), 0);
  function pointer(e) {
    const bounds = canvas.getBoundingClientRect();
    const x = (2 * (e.clientX - bounds.left)) / bounds.width - 1;
    const y = 1 - (2 * (e.clientY - bounds.top)) / bounds.height;
    raycaster.setFromCamera(new THREE.Vector2(x, y), camera);
    if (course) return raycaster.intersectObjects(terrain.group.children, false)[0];
    return null;
  }
  let tap;
  canvas.addEventListener("pointerdown", (e) => {
    tap = goal && !course?.acp && ready && e.isPrimary && e.button === 0 ? e : null;
  });
  canvas.addEventListener("pointermove", (e) => {
    if (tap && Math.hypot(e.clientX - tap.clientX, e.clientY - tap.clientY) > 4) tap = null;
    if (course?.arena && ready) {
      const selected = !e.buttons && arenaMap.selection(pointer(e));
      canvas.style.cursor = selected ? (selected.point ? "crosshair" : "pointer") : "grab";
      if (arenaMap.highlight(selected?.zone, selected?.point)) draw();
    }
  });
  canvas.addEventListener("pointerleave", () => {
    if (course?.arena && arenaMap.highlight()) draw();
  });
  canvas.addEventListener("pointercancel", () => (tap = null));
  canvas.addEventListener("pointerup", (e) => {
    const start = tap;
    tap = null;
    if (!start || start.pointerId !== e.pointerId || !goal || !onGoal) return;
    if (Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) > 4) return;
    const hit = pointer(e);
    if (course?.arena) {
      const selected = arenaMap.selection(hit);
      if (selected) {
        const { x, y } = selected.zone.approach ?? selected.zone;
        onGoal(x, y, selected.zone.mode ? selected.zone.kind : null);
      }
    } else if (course) {
      if (hit?.face.normal.z > 0.99 && terrain.surface(hit.point.x, hit.point.y) != null)
        onGoal(hit.point.x, hit.point.y);
    } else {
      const hit = raycaster.ray.intersectPlane(floor, vec());
      if (hit) onGoal(hit.x, hit.y);
    }
  });
  // The torso can rise several metres without crossing a horizontal
  // tread. Smooth only the camera and use recorded time for deterministic seeks.
  function trackAscent(frames, index) {
    const prior = targetAt(cameraX, cameraY);
    const blend = climbStart ? THREE.MathUtils.smoothstep((index - climbStart) * frameTime, 0, 0.65) : 1;
    if (blend !== approachBlend) {
      approachBlend = blend;
      if (preset !== "top") {
        reservePanel();
        frameRoute(root.x);
      }
    }
    const start = Math.max(0, index - Math.round(0.22 / frameTime));
    const target = vec();
    for (let i = start; i <= index; i++) {
      const q = frames[i].q;
      target.x += q[0];
      target.y += q[1];
      target.z += q[2];
    }
    target.divideScalar(index - start + 1);
    cameraZ = target.z;
    track(target.x, target.y, prior);
  }
  function track(x, y, previous) {
    if (following) {
      if (!goal) frameRoute(x);
      const delta = targetAt(x, y).sub(previous ?? targetAt(cameraX, cameraY));
      controls.target.add(delta);
      camera.position.add(delta);
    }
    cameraX = x;
    cameraY = y;
  }
  const azimuth = (v) => Math.atan2(v.y, v.x);
  // Smooth the transition to the next viewing angle during the turn.
  // Derive progress from the recorded frames so a seek gives the same view.
  function routeOffset() {
    const moving = leg.rolling && leg.bearing != null && preset !== "top";
    const to = moving ? leg.offset.clone().applyAxisAngle(camera.up, leg.bearing - leg.yaw) : leg.offset;
    if (!leg.from || leg.length < 1 || leg.enter == null) return to;
    const elapsed = (frameIndex - leg.enter) * frameTime;
    const duration = leg.turnTime;
    if (elapsed >= duration) return to;
    // On a walking turn both endpoints of the blend rotate with the
    // measured heading. Only the terrain-dependent framing is blended.
    const from = moving
      ? leg.from.offset.clone().applyAxisAngle(camera.up, leg.bearing - leg.entryBearing)
      : leg.from.offset;
    const t = THREE.MathUtils.smoothstep(elapsed, 0, duration);
    const diff = azimuth(to) - azimuth(from);
    // At a U-turn the shortest camera arc can go against the actual turn,
    // especially when an upcoming staircase calls for a different view.
    let arc = Math.atan2(Math.sin(diff), Math.cos(diff));
    if (!moving && Math.abs(leg.turn) > 0.9 * Math.PI && Math.abs(arc) > Math.PI / 2 && arc * leg.turn < 0)
      arc += Math.sign(leg.turn) * 2 * Math.PI;
    const a = azimuth(from) + t * arc;
    const z = THREE.MathUtils.lerp(from.z, to.z, t);
    const r = Math.sqrt(1 - z * z);
    return vec(r * Math.cos(a), r * Math.sin(a), z);
  }
  function turnCamera() {
    const desired = routeOffset();
    if (desired.distanceToSquared(offset) < 1e-12) return;
    // Preserve user orbit and zoom while rotating the follow frame.
    const v = camera.position.sub(controls.target);
    const a = azimuth(v) + azimuth(desired) - azimuth(offset);
    const tilt = THREE.MathUtils.clamp(
      Math.asin(v.z / v.length()) + Math.asin(desired.z) - Math.asin(offset.z),
      Math.PI / 2 - controls.maxPolarAngle,
      Math.PI / 2 - 0.001,
    );
    const dist = v.length();
    v.set(Math.cos(a) * Math.cos(tilt), Math.sin(a) * Math.cos(tilt), Math.sin(tilt))
      .multiplyScalar(dist)
      .add(controls.target);
    offset.copy(desired);
    controls.update();
  }
  function lateral(frames, index) {
    // Use recorded samples, so a seek and uninterrupted playback give the
    // same view. Only the camera is smoothed, including the final turn.
    const side = ({ q }) => (course?.arena ? q[1] * heading.x - q[0] * heading.y : q[1]);
    let sum = 0,
      count = 0;
    for (let i = index; i >= 0 && count < swayWindow; i--) {
      // Progress on the previous lane can look like sway after a turn.
      if (leg && frames[i].course.leg !== frames[index].course.leg) break;
      sum += side(frames[i]);
      count++;
    }
    return 0.8 * (sum / count) + 0.2 * side(frames[index]);
  }
  // Rolling legs change local axes partway through a step. Average the
  // recorded pose in world coordinates so the camera keeps moving through
  // the handover and a seek to the same frame gives the same result.
  function rollingTarget(frames, index, previous) {
    const route = terrain.acp.route;
    let x = 0,
      y = 0,
      c = 0,
      s = 0,
      count = 0;
    for (let i = index; i >= 0 && count < swayWindow; i--) {
      const { course, q, nav } = frames[i];
      if (!route[course.leg ?? 0]?.rolling) break;
      x += q[0];
      y += q[1];
      c += Math.cos(nav.yaw);
      s += Math.sin(nav.yaw);
      count++;
    }
    leg.bearing = Math.atan2(s, c);
    c = Math.cos(leg.bearing);
    s = Math.sin(leg.bearing);
    const [px, py] = frames[index].q;
    const dx = px - x / count,
      dy = py - y / count;
    const sway = 0.8 * (dy * c - dx * s);
    const lead = preset === "oblique" ? THREE.MathUtils.clamp(dx * c + dy * s, 0, 0.23) : 0;
    track(px + s * sway + c * lead, py - c * sway + s * lead, previous);
  }
  function selectLeg(next) {
    leg = next;
    const yaw = leg?.yaw ?? 0;
    if (leg) heading.set(Math.cos(yaw), Math.sin(yaw), 0);
    if (footing) {
      for (const group of [footing.patches, footing.steps]) {
        group.position.set(...(leg?.origin ?? [0, 0, 0]));
        group.rotation.z = yaw;
      }
    }
  }
  function configure(meta, sameWorld) {
    const arena = meta.course?.arena;
    const sameMantle = ready && !course && climb?.kind === "mantle" && meta.climb?.kind === "mantle";
    // Carry over only the last viewing direction, not the previous trip's
    // chain of legs. The initial selection still opens the tracking view.
    const prior =
      sameWorld && course.arena.active && leg && arena.legs?.length
        ? { ...viewLeg(leg), from: null, offset: offset.clone() }
        : null;
    const sameRoute =
      ready &&
      planning === Boolean(meta.footholds) &&
      Boolean(course) === Boolean(meta.course) &&
      course?.arena?.active === arena?.active &&
      !course?.arena?.legs &&
      !arena?.legs &&
      course?.acp?.kind === meta.course?.acp?.kind &&
      course?.acp?.level === meta.course?.acp?.level &&
      course?.acp?.instance === meta.course?.acp?.instance &&
      goal &&
      meta.goal &&
      goal.x === meta.goal.x &&
      goal.y === meta.goal.y;
    // Keep the user's orbit, zoom and pan on repeats. Planning starts
    // with a steeper look down so the individual footprints are legible.
    if (sameRoute) track(0, 0);
    if (!sameMantle) {
      cameraX = arena?.origin?.[0] ?? 0;
      cameraY = arena?.origin?.[1] ?? 0;
      cameraZ = 0;
    }
    climb = meta.climb;
    mantleStress = climb?.kind === "mantle" && meta.stress ? { arrow: null } : null;
    climbYaw = 0;
    climbStart = 0;
    approachBlend = 1;
    changePhase = false;
    marks.visible = !climb && marksEnabled;
    if (contactFrame) highlight(null);
    if (arena && !course?.arena) lastPreset = preset;
    if (arena && !sameRoute && !prior) preset = arena.active ? "oblique" : "top";
    else if (!arena && course?.arena) preset = lastPreset;
    document.getElementById("angle").value = preset;
    if (arena) arenaMap ??= arenaOverlay(host, scene, (...args) => onGoal?.(...args), draw);
    arenaMap?.configure(arena, meta.course?.boxes);
    swayWindow = Math.max(1, Math.round(0.8 / meta.dt));
    frameTime = meta.dt;
    terrain.configure(meta, sameWorld);
    navigation.configure(meta, prior);
    course = meta.course;
    planning = Boolean(meta.footholds || arena?.explore);
    stairSteps = Boolean(meta.stair_steps);
    if (planning) footing ??= footingOverlay(scene);
    selectLeg(arena ? terrain.acp.route[0] ?? null : null);
    goal = meta.goal;
    if (prior) {
      orientRoute(prior);
      // Express the actual last pose in this leg's axes. The resumed first
      // frame then moves neither the orbit centre nor the user's camera.
      cameraX = leg.rolling ? root.x : root.x * heading.x + root.y * heading.y;
      cameraY = leg.rolling ? root.y : root.y * heading.x - root.x * heading.y;
    } else if (leg) {
      cameraX = leg.rolling ? leg.origin[0] : leg.start;
      cameraY = leg.rolling ? leg.origin[1] : leg.origin[1] * heading.x - leg.origin[0] * heading.y;
    } else if (arena) heading.set(1, 0, 0);
    else if (goal) heading.set(goal.x, goal.y, 0).normalize();
    canvas.style.cursor = goal && !course?.acp ? "crosshair" : "";
    tap = null;
    jumping = Boolean(meta.jump);
    descending = meta.stairs?.[0]?.z < 0 || course?.acp?.kind === "stairs_down" || arena?.active === "stairs_down";
    approachEdge = meta.version === "approach" ? meta.stairs[0].x0 : null;
    mapping = robot.hinges.map(({ qadr, name }) => {
      const src = meta.joints.indexOf(name);
      if (src < 0 && !name.startsWith("head_")) throw Error("Unknown joint " + name);
      return [qadr, src < 0 ? -1 : 7 + src];
    });
    ready = false;
    if (!prior && !sameMantle) {
      root.set(0, 0, 0);
      if (!sameRoute) setView(preset);
    }
  }
  function update(f, prints, pushN, frames, index) {
    // OrbitControls can emit change while we are rotating between lanes.
    // Draw just once, with the matching robot pose, footprints and trace.
    ready = false;
    q.set(f.q.slice(0, 7));
    for (const [to, from] of mapping) q[to] = from < 0 ? 0 : f.q[from];
    poseBody(q, 0, robot.bodies, robot.hinges, robot.rest, spec.nq);
    frameIndex = index;
    const next = course?.arena && !climb ? terrain.acp.route[f.course.leg ?? 0] : null;
    const previous = next !== leg && !changePhase ? targetAt(cameraX, cameraY) : null;
    if (next !== leg) selectLeg(next);
    if (leg?.from && leg.enter == null) {
      // Find the recorded entry even when the user seeks straight into a turn.
      let enter = index;
      while (enter && frames[enter - 1].course.leg === f.course.leg) enter--;
      leg.enter = enter;
      leg.entryBearing = frames[enter].nav.yaw;
      leg.turn = leg.yaw - leg.entryBearing;
      // Even on a straight approach, blend changes of framing for terrain.
      leg.turnTime = f.course.section > 0 ? 0 : (frames[enter].course.turn_s ?? 1);
    }
    const x = leg ? f.q[0] * heading.x + f.q[1] * heading.y : f.q[0];
    const height = terrain.elevation(x, leg ?? undefined);
    if (climb) {
      trackAscent(frames, index);
      highlight(f.climb);
    } else if (leg?.rolling) rollingTarget(frames, index, previous);
    else track(x, course ? lateral(frames, index) : f.q[1], previous);
    root.fromArray(f.q);
    if (changePhase) {
      // Retain the terrain, robot and trace. Only the views change between
      // a walking leg's local axes and the climbing controller's world pose.
      changePhase = false;
      if (following) {
        if (climb && preset === "top") document.getElementById("angle").value = preset = "oblique";
        setView(preset);
      }
    } else if (leg && course?.arena?.legs && following && preset !== "top") turnCamera();
    if (goal) navigation.update(frames, index, Math.hypot(root.x - goal.x, root.y - goal.y));
    footing?.update(planning && !climb ? f.course.footing : undefined);
    key.position.set(root.x + 3, (goal || climb ? root.y : 0) - 4, 6 + (climb ? root.z - 0.75 : 0));
    key.target.position.copy(root);
    light.position.set(root.x + 0.35, (goal || climb ? root.y : 0) - 0.14, climb ? root.z + 1.15 : 1.9 + height);
    force.visible = !!pushN && !mantleStress;
    if (mantleStress) mantleStress.arrow = null;
    if (pushN) {
      const direction = Math.sign(pushN);
      force.setDirection(vec(0, direction, 0));
      force.position.set(root.x, root.y - direction * 0.65, root.z);
      // On the high deck the impulse can be occluded by the pelvis or
      // the deck. Project the same world vector onto the contact layer.
      if (mantleStress) mantleStress.arrow = { p: force.position.toArray(), f: [0, pushN, 0] };
    }
    for (let side = 0; !climb && side < 2; side++) {
      const [x, y] = f.sole[side];
      const pad = pads[side],
        loaded = f.normal[side] > 20;
      const z = terrain.surface(x, y);
      pad.visible = !f.airborne && z !== null;
      if (pad.visible) pad.position.set(x, y, z + 0.004);
      pad.rotation.z = f.nav?.feetYaw?.[side] ?? 0;
      pad.children[0].material.opacity = loaded ? 0.33 : 0;
      pad.children[1].material.opacity = loaded ? 0.99 : 0.28;
      for (let j = 0; j < 6; j++) {
        const prev = prints[side][j],
          trail = trails[2 * j + side];
        const floor = prev ? terrain.surface(prev[0], prev[1]) : null;
        trail.visible = floor !== null;
        if (trail.visible) {
          trail.position.set(prev[0], prev[1], floor + 0.002);
          trail.rotation.z = goal ? (prev[3] ?? 0) : 0;
          trail.children[0].material.opacity = 0.1 * (1 - j / 6);
          trail.children[1].material.opacity = 0.48 * (1 - j / 6);
        }
      }
    }
    ready = true;
    draw();
  }
  return {
    configure,
    ascent(data, start) {
      ready = false;
      climb = data;
      climbYaw = data ? course.arena.skills.find((s) => s.kind === course.arena.skill).yaw : 0;
      climbStart = data ? start : 0;
      approachBlend = 1;
      changePhase = true;
      marks.visible = !climb && marksEnabled;
      navigation.ascent(Boolean(climb));
      if (contactFrame) highlight(null);
    },
    addLeg(data) {
      const segment = terrain.acp.projectLeg(data);
      orient(segment, terrain.acp.route.at(-1));
      terrain.acp.route.push(segment);
    },
    update,
    footPose(side) {
      // draw() has updated the world transform from this frame's measured q.
      // The local +X axis points to the toes. Nose-down is positive pitch.
      const m = feet[side].matrixWorld.elements;
      const ankleX = course?.arena ? m[12] * heading.x + m[13] * heading.y : m[12];
      return { ankleX, pitch: Math.asin(THREE.MathUtils.clamp(-m[2], -1, 1)) };
    },
    reduceQuality,
    setView,
    pickGoal(callback) {
      onGoal = callback;
    },
    pending(point) {
      arenaMap?.pending(point);
      if (course?.arena && preset === "top") draw();
    },
    marks(on) {
      marksEnabled = on;
      marks.visible = !climb && on;
      if (climb) highlight(contactFrame);
      draw();
    },
    patches(on) {
      footing.patches.visible = on;
      draw();
    },
    steps(on) {
      footing.steps.visible = on;
      draw();
    },
    follow(on) {
      following = on;
      if (on) setView(preset);
    },
  };
}
