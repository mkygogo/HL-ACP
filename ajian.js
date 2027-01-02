import * as T from "three";
import { OrbitControls } from "./OrbitControls.js";
import { buildRobot, poseBody } from "./viewer/robot-view.js";
import { initIncline, initTrio } from "./incline.js?v=s4";

const clips = {
  down: [
    "Downstairs",
    "11 steps, each 13.3 cm high. Watch the forefoot land as the knee bends and the opposite arm swings.",
    [
      [0, "Approach"],
      [2.18, "Entry"],
      [2.63, "Descend"],
      [6.7, "Last step"],
      [7.57, "Exit"],
    ],
  ],
  up: [
    "Upstairs",
    "12 steps, each 14.7 cm high. Compare the forward lean during push-off with the timing of the knee lift.",
    [
      [0, "Approach"],
      [0.57, "Step up"],
      [1.55, "Upstairs"],
      [6.25, "Last step"],
      [7, "Exit"],
    ],
  ],
  mixed: [
    "Uneven steps",
    "Five steps rise by 7.0, 11.3, 16.1, 12.9 and 9.8 cm. The third step is the tallest.",
    [
      [0, "Approach"],
      [1.5, "Step up"],
      [2.45, "Peak"],
      [3.5, "Last step"],
      [4.2, "Exit"],
    ],
  ],
  turn: [
    "Descent and turn",
    "Nine steps, each 13.2 cm high. Watch the last two steps lead into a right turn.",
    [
      [0, "Approach"],
      [2, "Descend"],
      [5.05, "Last step"],
      [5.7, "Turn"],
      [7.25, "Exit"],
    ],
  ],
  ladder: [
    "90° ladder",
    "Use this vertical ladder to compare poses. RP1 has no articulated fingers. Gripping and weight support are unverified. Open the HL 58° ladder simulation above to see measured loads.",
    [
      [0, "Approach"],
      [1.3, "Mount"],
      [2, "Climb"],
      [4.55, "Brace"],
      [5.58, "Pull over"],
      [6.65, "Exit"],
    ],
  ],
};
const walks = {
  walk30: [
    "0.30",
    "Short steps at 0.75 s per step",
    [
      [0, "Start"],
      [1.25, "Slow"],
      [7.25, "Stop"],
    ],
  ],
  walk50: [
    "0.50",
    "Short steps at 0.60 s per step",
    [
      [0, "Start"],
      [1.1, "Walk"],
      [5.9, "Stop"],
    ],
  ],
  ...Object.fromEntries(
    [66, 78, 92, 104, 115].map((speed) => [
      "walk" + speed,
      [
        (speed / 100).toFixed(2),
        "Steady walking",
        [
          [0, "Early"],
          [2, "Middle"],
          [4, "Late"],
        ],
      ],
    ]),
  ),
  pace: [
    "Vary pace",
    "RP1 starts from rest, builds speed, slows down and stops. ",
    [
      [0, "Start"],
      [1.75, "Slow"],
      [3.65, "Faster"],
      [4.81, "Fast"],
      [7.21, "Ease off"],
      [9.95, "Stop"],
    ],
  ],
};
Object.assign(clips, walks);
const $ = (id) => document.getElementById(id);
const vec = (...args) => new T.Vector3(...args);
const params = new URLSearchParams(location.search);
const trio = params.get("clip") === "trio";
const isIncline = trio || params.get("clip") === "incline";
const width = isIncline ? 33 : 33 + 19 * 3;
const decimal = (value) => (Math.abs(value) < 0.005 ? 0 : value).toFixed(2);
let comparison,
  tempo = 1;
const canvas = $("canvas");
const scene = new T.Scene();
const camera = new T.PerspectiveCamera(34, 1, 0.03, 100);
camera.up.set(0, 0, 1);
const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFShadowMap;
const controls = new OrbitControls(camera, canvas);
controls.minDistance = 0.5;
controls.maxDistance = 30;
controls.maxPolarAngle = Math.PI * 0.53;
const terrain = new T.Group(),
  robot = new T.Group(),
  human = new T.Group();
const sun = new T.DirectionalLight(0xfff8ea, 2.15);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2, near: 0.1, far: 15 });
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.normalBias = 0.002;
sun.shadow.bias = -0.0002;
const rim = new T.DirectionalLight(0xb3deff, 1.8);
rim.position.set(-2, 3, 2);
const sky = new T.HemisphereLight(0xe4f2ff, 0x9ca9c5, 1.6);
sky.position.set(0, 0, 1);
scene.add(terrain, robot, human, sun, sun.target, rim, sky);
const cube = new T.BoxGeometry();
const materials = [0x3d5268, 0x455c72, 0x84a8bd, 0xe3ae6a].map(
  (color) => new T.MeshStandardMaterial({ color, roughness: 0.78 }),
);
function block(box, material) {
  const m = new T.Mesh(cube, materials[material]);
  m.position.fromArray(box);
  m.scale.fromArray(box, 3);
  m.receiveShadow = true;
  terrain.add(m);
}
function setTerrain() {
  terrain.clear();
  const ladder = clip === "ladder";
  meta.boxes.forEach(([x, y, z, a, b, c], i) => {
    const bar = ladder && i >= 3;
    block([x, y, z, a, b, c], bar ? (b > 0.3 ? 3 : 2) : i % 2);
    if (bar || (ladder && i === 2)) return;
    if (Object.hasOwn(walks, clip)) {
      // Lines at one-metre intervals give the moving camera a distance reference.
      for (let x = 0; x < a - 1; x += 0.25) {
        const major = Number.isInteger(x);
        block([x, 0, 0.0006, major ? 0.013 : 0.005, major ? b : 0.28, 0.001], 2);
      }
    }
    const edge = clip === "up" || clip === "mixed" || (ladder && i === 1) ? -1 : 1;
    const h = z + c / 2 + 0.001;
    block([x + edge * (a / 2 - 0.01), y, h, 0.018, b, 0.002], 2);
    for (const side of [-1, 1]) block([x, y + side * (b / 2 - 0.035), h, a, 0.008, 0.002], 2);
  });
}
const mint = new T.MeshBasicMaterial({ color: 0x69f4ce });
const spheres = Array.from({ length: 19 }, (_, id) => {
  const m = new T.Mesh(new T.SphereGeometry(id === 4 ? 0.068 : 0.022, 14, 10), mint);
  human.add(m);
  return m;
});
const bones = [0, 1, 2, 3, 2, 5, 6, 2, 8, 9, 0, 11, 12, 13, 0, 15, 16, 17].map((parent, i) => {
  const m = new T.Mesh(new T.CylinderGeometry(0.012, 0.012, 1, 10), mint);
  human.add(m);
  return { m, parent, id: i + 1 };
});
const axis = vec(0, 1, 0),
  v = vec();
let rp,
  clip,
  meta,
  data,
  frame,
  playing,
  cursor,
  last,
  ticket = 0;
let display = "robot",
  dirty = true,
  reset = true;
const center = vec();
function pose() {
  const off = frame * width;
  poseBody(data, frame, rp.bodies, rp.hinges, rp.rest, width);
  if (!comparison) {
    spheres.forEach((m, i) => m.position.fromArray(data, off + 33 + i * 3));
    bones.forEach(({ m, parent, id }) => {
      const a = spheres[parent].position,
        b = spheres[id].position;
      m.position.lerpVectors(a, b, 0.5);
      m.scale.y = v.subVectors(b, a).length();
      m.quaternion.setFromUnitVectors(axis, v.normalize());
    });
  }
  const phases = comparison ? meta.marks.map((m) => [m.t, m.label]) : clips[clip][2];
  const current = phases.findLastIndex(([time]) => time <= frame / meta.fps);
  const title = comparison ? comparison.pose(data, frame, display) : clips[clip][0],
    phase = phases[current][1];
  $("phase").textContent = title === phase ? title : title + " · " + phase;
  Array.from($("markers").children).forEach((b, i) => b.setAttribute("aria-pressed", i === current));
  if (Object.hasOwn(walks, clip)) {
    const start = Math.max(0, frame - meta.fps / 2);
    const stop = Math.min(meta.frames - 1, frame + meta.fps / 2);
    const speed = ((data[stop * width] - data[start * width]) * meta.fps) / (stop - start);
    $("phase").textContent = (meta.speed ? meta.speed.toFixed(2) + " m/s" : title) + " · " + phase;
    $("height").textContent = decimal(data[off] - data[0]) + " m  /  " + decimal(speed) + " m/s";
  } else if (!comparison) {
    $("height").textContent = "Base Δz " + decimal(data[off + 2] - data[2]) + " m";
  }
  $("time").textContent =
    ((comparison ? Math.min(meta.duration, frame / meta.fps) : frame / meta.fps) * tempo).toFixed(2) +
    " / " +
    ((meta.duration ?? (meta.frames - 1) / meta.fps) * tempo).toFixed(2) +
    " s";
  $("frame").textContent =
    frame +
    1 +
    " / " +
    meta.frames +
    (trio ? " frames · " + comparison.mode : comparison ? " frames · synced" : " frames · 60 Hz");
  $("scrub").value = frame;
  dirty = true;
}
function cameraPose(w, h) {
  const view = $("view").value;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  const next = vec();
  if (view === "wide") {
    next.fromArray(data, 0).lerp(v.fromArray(data, (meta.frames - 1) * width), 0.5);
  } else {
    // Average only the follow target. Each pose remains an exact source frame.
    for (let i = -8; i <= 8; i++)
      next.add(v.fromArray(data, width * Math.min(meta.frames - 1, Math.max(0, frame + i))));
    next.divideScalar(17);
  }
  if (trio && display === "split" && view !== "wide" && view !== "front") next.x += 0.16;
  else if (comparison && view !== "wide" && camera.aspect < 0.6) next.x += 0.11;
  if (reset) {
    const wide = view === "wide";
    const look =
      view === "side"
        ? [0, -1, 0.06]
        : view === "front"
          ? [1, 0, 0.2]
          : wide
            ? [0.18, -1, 0.52]
            : comparison
              ? [-0.48, -1, 0.24]
              : [clip === "ladder" ? -0.65 : 0.53, -1, 0.31];
    const dist = wide
      ? (comparison ? 13 : clip === "ladder" ? 8.6 : 8) + (comparison ? 8 : 4) / camera.aspect
      : Math.max(3.4, (comparison ? 2.12 : 1.77) / camera.aspect);
    controls.target.copy(next);
    camera.position.copy(next).addScaledVector(vec(...look).normalize(), dist);
    reset = false;
  } else {
    v.subVectors(next, center);
    controls.target.add(v);
    camera.position.add(v);
  }
  center.copy(next);
  controls.update();
  sun.target.position.copy(robot.children[0].position);
  sun.position.copy(sun.target.position).add(vec(2, -2.5, 4));
}
function draw() {
  const split = display === "split";
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (!w || !h) return;
  const count = split ? (trio ? 3 : 2) : 1;
  const pane = w / count;
  cameraPose(pane, h);
  mint.transparent = display === "overlay";
  mint.opacity = mint.transparent ? 0.64 : 1;
  mint.depthTest = !mint.transparent;
  renderer.setScissorTest(true);
  for (let i = 0; i < count; i++) {
    comparison?.draw(i, display === "overlay");
    human.visible = !comparison && (i === 1 || display === "overlay");
    robot.visible = i === 0;
    renderer.setViewport(pane * i, 0, pane, h);
    renderer.setScissor(pane * i, 0, pane, h);
    renderer.render(scene, camera);
  }
  dirty = false;
}
function play(on) {
  playing = on;
  last = performance.now();
  $("play").textContent = on ? "Ⅱ" : "▶";
  $("play").setAttribute("aria-label", on ? "Pause" : "Play");
}
function seek(index) {
  if (!data) return;
  play(false);
  frame = cursor = Math.min(meta.frames - 1, Math.max(0, Math.round(index)));
  pose();
  const url = new URL(location.href);
  url.searchParams.set("t", (frame / meta.fps).toFixed(3));
  history.replaceState(null, "", url);
}
function animate(now) {
  if (playing && data) {
    cursor +=
      ((Math.max(0, Math.min(0.15, (now - last) / 1000)) * meta.fps) / tempo) * Number($("speed").value);
    if (cursor >= meta.frames) {
      if ($("loop").getAttribute("aria-pressed") === "true") cursor %= meta.frames;
      else {
        cursor = meta.frames - 1;
        play(false);
      }
    }
    if (frame !== Math.floor(cursor)) {
      frame = Math.floor(cursor);
      pose();
    }
  }
  last = now;
  if (dirty && data) draw();
  requestAnimationFrame(animate);
}
async function file(path, json = false) {
  const res = await fetch(path);
  if (!res.ok) throw Error(path + " · " + res.status);
  return json ? res.json() : res.arrayBuffer();
}
function error(e) {
  $("loading").hidden = false;
  $("loading").textContent = "Load failed · " + e.message;
}
async function load(name, time = null) {
  const current = ++ticket;
  play(false);
  data = null;
  $("loading").hidden = false;
  $("loading").textContent = "Loading motion…";
  try {
    const path = "./runs/ajian/" + name;
    const [m, bytes] = await Promise.all([file(path + ".json", true), file(path + ".bin")]);
    if (ticket !== current) return;
    const q = new Float32Array(bytes);
    if (q.length !== width * m.frames || !q.every(Number.isFinite)) throw Error("Invalid motion data");
    clip = name;
    meta = m;
    data = q;
    const url = new URL(location.href);
    url.searchParams.set("clip", clip);
    url.searchParams.delete("t");
    history.replaceState(null, "", url);
    document
      .querySelectorAll("[data-clip]")
      .forEach((b) => b.setAttribute("aria-pressed", b.dataset.clip === clip));
    $("description").textContent = clips[clip][1];
    if (Object.hasOwn(walks, clip)) {
      const origin = meta.sourceSpeed ? "Source speed " + meta.sourceSpeed.toFixed(2) + " m/s. " : "";
      $("source").textContent = "Ajian · " + meta.source + " ↗";
      $("source").href =
        "https://github.com/Ajian-Motion/ajian-motion/blob/2d329f2ec9a47d89b6d7850d6c161ccfe47b88ab/movement/" +
        (meta.source === "walking-scene" ? "compose.py" : "stride/__init__.py");
      $("description").textContent +=
        (meta.speed ? ". " : "") + origin + "Long ticks mark meters. The readout shows forward travel and speed averaged over about one second.";
    } else {
      $("source").textContent = meta.source + " ↗";
      $("source").href = "https://ajian-motion.github.io/ajian-motion/gallery/#" + meta.source;
    }
    markers(clips[clip][2]);
    setTerrain();
    reset = true;
    seek(Number(time) * meta.fps);
    if (time === null) toggle();
    $("loading").hidden = true;
  } catch (e) {
    if (current === ticket) error(e);
  }
}
function markers(phases) {
  $("markers").replaceChildren(
    ...phases.map(([sec, text], i, arr) => {
      const b = document.createElement("button");
      b.textContent = text;
      b.style.flex = Math.max(0.85, (arr[i + 1]?.[0] ?? meta.frames / meta.fps) - sec);
      b.onclick = () => seek(Math.ceil(sec * meta.fps - 1e-7));
      return b;
    }),
  );
  $("scrub").max = meta.frames - 1;
}
function toggle() {
  if (!data) return;
  if (playing) {
    seek(frame);
    return;
  }
  if (frame === meta.frames - 1) seek(0);
  const url = new URL(location.href);
  url.searchParams.delete("t");
  history.replaceState(null, "", url);
  play(true);
}
async function start() {
  const [spec, buf] = await Promise.all([file("./robot-lite.json", true), file("./robot-lite.mesh")]);
  rp = buildRobot(spec, buf, robot, false);
  robot.traverse((o) => {
    if (o.isMesh) o.castShadow = true;
  });
  if (isIncline) {
    comparison = await (trio ? initTrio : initIncline)({
      spec,
      buf,
      scene,
      terrain,
      file,
      params,
      change: (track, stretch) => {
        data = track;
        tempo = stretch;
        pose();
      },
    });
    meta = comparison.meta;
    clip = trio ? "trio" : "incline";
    frame = cursor = 0;
    markers(meta.marks.map((m) => [m.t, m.label]));
    comparison.start();
  } else
    Object.entries(clips).forEach(([key, [title]], i) => {
      const b = document.createElement("button");
      b.dataset.clip = key;
      b.innerHTML = "<span>0" + (i + 1) + "</span>" + title;
      b.onclick = () => load(key);
      if (Object.hasOwn(walks, key)) {
        b.textContent = title;
        b.title = key === "pace" ? title : title + " m/s";
        $("walks").append(b);
      } else $("clips").append(b);
    });
  function setOption(key, value) {
    const url = new URL(location.href);
    url.searchParams.set(key, value);
    history.replaceState(null, "", url);
    dirty = reset = true;
  }
  document.querySelectorAll("[data-display]").forEach((button) => {
    button.onclick = () => {
      display = button.dataset.display;
      document
        .querySelectorAll("[data-display]")
        .forEach((b) => b.setAttribute("aria-pressed", b === button));
      $("labels").hidden = display !== "split";
      setOption("display", display);
      if (comparison) pose();
    };
  });
  for (const button of document.querySelectorAll("[data-display]")) {
    if (button.dataset.display === (params.get("display") ?? (isIncline ? "split" : "robot"))) button.click();
  }
  if (comparison) $("view").value = "side";
  if ([...$("view").options].some((o) => o.value === params.get("view")))
    $("view").value = params.get("view");
  $("view").onchange = () => {
    setOption("view", $("view").value);
    if (comparison) pose();
  };
  for (const id of ["view", "speed"]) $(id).addEventListener("change", (e) => e.target.blur());
  $("prev").onclick = () => seek(frame - 1);
  $("next").onclick = () => seek(frame + 1);
  $("play").onclick = toggle;
  $("loop").onclick = () =>
    $("loop").setAttribute("aria-pressed", $("loop").getAttribute("aria-pressed") !== "true");
  $("scrub").oninput = (e) => seek(+e.target.value);
  window.onkeydown = (e) => {
    if (!data || e.altKey || e.ctrlKey || e.metaKey || e.target.tagName === "SELECT") return;
    const action = {
      Space: toggle,
      ArrowRight: () => seek(frame + 1),
      ArrowLeft: () => seek(frame - 1),
      Home: () => seek(0),
      End: () => seek(meta.frames - 1),
    }[e.code];
    if (action) {
      e.preventDefault();
      action();
    }
  };
  controls.addEventListener("change", () => {
    dirty = true;
  });
  new ResizeObserver(() => {
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    dirty = reset = true;
  }).observe(canvas);
  requestAnimationFrame(animate);
  const t = parseFloat(params.get("t"));
  if (comparison) {
    seek(Number.isFinite(t) ? t * meta.fps : 0);
    if (!Number.isFinite(t)) toggle();
    $("loading").hidden = true;
    return;
  }
  await load(
    Object.hasOwn(clips, params.get("clip")) ? params.get("clip") : "pace",
    Number.isFinite(t) ? t : null,
  );
}
start().catch(error);
