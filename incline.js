import * as T from "three";
import { buildRobot, poseBody, showTerrain } from "./viewer/robot-view.js";

const $ = (id) => document.getElementById(id);
const path = "./runs/incline/";
const bar = new T.MeshStandardMaterial({ color: 0xddab68, roughness: 0.74 });
const deck = new T.MeshStandardMaterial({ color: 0x455c72 });
function ladder(group, boxes) {
  showTerrain(group, boxes);
  group.children.forEach((obj, i) => {
    obj.material = boxes[i][10] ? bar : deck;
    obj.receiveShadow = true;
  });
}

function ghostMaterial(original, ghost) {
  original.traverse((obj) => {
    if (!obj.isMesh) return;
    const mat = obj.material;
    mat.userData.base ??= mat.color.clone();
    mat.color.copy(ghost ? new T.Color(0x52ffda) : mat.userData.base);
    mat.transparent = ghost;
    mat.opacity = ghost ? 0.28 : 1;
    mat.depthWrite = !ghost;
    obj.castShadow = !ghost;
    mat.needsUpdate = true;
  });
}

export async function initIncline({ spec, buf, scene, terrain, file, params, change }) {
  document.body.classList.add("inclined");
  document.querySelector("aside").hidden = true;
  $("incline-panel").hidden = false;
  document.title = "RP1 Ladder Comparison · HL-ACP Motion Viewer";
  document.querySelector("header strong").textContent = "RP1 Ladder Comparison";
  document.querySelector("header small").textContent = "Kinematic references";
  const [meta, bytes] = await Promise.all([file(path + "index.json", true), file(path + "baseline.bin")]);
  const reference = new Float32Array(bytes);
  if (reference.length !== meta.frames * 37 || !reference.every(Number.isFinite))
    throw Error("Invalid 58° simulation data");
  const group = new T.Group(),
    original = new T.Group(),
    baseTerrain = new T.Group();
  scene.add(group);
  group.add(original, baseTerrain);
  const rp = buildRobot(spec, buf, original, false);
  ladder(baseTerrain, meta.terrain[58]);
  const angles = Object.keys(meta.terrain);
  let angle = angles.includes(params.get("angle")) ? params.get("angle") : "58";
  let pace = params.get("pace") === "slow" ? "slow" : "normal";
  const tracks = new Map();
  const choice = () => angle + "-" + pace;
  function select(a, p) {
    angle = a;
    pace = p;
    const data = tracks.get(choice());
    ladder(terrain, meta.terrain[angle]);
    const url = new URL(location.href);
    url.searchParams.set("angle", angle);
    url.searchParams.set("pace", pace);
    history.replaceState(null, "", url);
    document
      .querySelectorAll("[data-angle]")
      .forEach((b) => b.setAttribute("aria-pressed", b.dataset.angle === angle));
    document
      .querySelectorAll("[data-pace]")
      .forEach((b) => b.setAttribute("aria-pressed", b.dataset.pace === pace));
    const top = meta.terrain[angle][25];
    const step = meta.terrain[angle][1][2] - meta.terrain[angle][0][2];
    $("dimensions").textContent =
      "Rise per rung " + (100 * step).toFixed(1) + " cm · Deck " + top[2].toFixed(2) + " m";
    const { marginDeg, supportMm } = meta.metrics[choice()];
    $("margin").textContent =
      "Min. joint margin " + marginDeg.toFixed(2) + "° · Max. support gap " + supportMm.toFixed(2) + " mm";
    $("margin").title = "When the original vertical force exceeds 3 N, this measures how far the corresponding wrist or foot is from the support surface in the new motion.";
    change(data, meta.tempo[pace]);
  }
  await Promise.all(
    Object.keys(meta.metrics).map(async (key) => {
      const data = new Float32Array(await file(path + key + ".bin"));
      if (data.length !== meta.frames * 33 || !data.every(Number.isFinite)) throw Error(key + " has invalid motion data");
      tracks.set(key, data);
    }),
  );
  for (const a of angles) {
    const b = document.createElement("button");
    b.dataset.angle = a;
    b.textContent = a + "°";
    b.onclick = () => select(a, pace);
    $("angles").append(b);
  }
  document.querySelectorAll("[data-pace]").forEach((b) => (b.onclick = () => select(angle, b.dataset.pace)));
  const forces = ["L foot", "R foot", "L wrist", "R wrist"].map((name) => {
    const el = document.createElement("div");
    el.append(name);
    const value = document.createElement("b");
    el.append(value);
    $("forces").append(el);
    return value;
  });
  const [left, right] = $("labels").children;
  const pos = new T.Vector3();
  const end = meta.frames - 1;
  const baseCenter = new T.Vector3().fromArray(reference).lerp(pos.fromArray(reference, end * 37), 0.5);
  let lastDisplay;
  return {
    meta,
    start: () => select(angle, pace),
    pose(data, frame, display) {
      const time = Math.min(meta.duration, frame / meta.fps);
      poseBody(reference, frame, rp.bodies, rp.hinges, rp.rest, 37);
      // Align bases in the two camera views. The original ladder moves with its robot.
      if ($("view").value === "wide" && display === "split") {
        group.position
          .fromArray(data)
          .lerp(pos.fromArray(data, end * 33), 0.5)
          .sub(baseCenter);
      } else group.position.fromArray(data, frame * 33).sub(pos.fromArray(reference, frame * 37));
      const title = angle + "° · " + (pace === "slow" ? "Slow" : "Normal");
      left.textContent = title + " · Kinematic";
      right.textContent = "58° simulation · " + time.toFixed(2) + " s";
      $("height").textContent =
        display === "overlay"
          ? "Cyan · 58° simulation, bases aligned"
          : "Base rise " + (data[frame * 33 + 2] - data[2]).toFixed(2) + " m";
      $("original").href = "index.html?mode=ladder_full&t=" + time.toFixed(3);
      forces.forEach((el, j) => (el.textContent = Math.round(reference[frame * 37 + 33 + j]) + " N"));
      if (display !== lastDisplay) {
        const ghost = display === "overlay";
        ghostMaterial(original, ghost);
        lastDisplay = display;
      }
      return title;
    },
    draw(i, overlay) {
      terrain.visible = i === 0;
      group.visible = i === 1 || overlay;
      baseTerrain.visible = i === 1;
    },
  };
}

// Comparison only. Detect the first sustained foot loads after leaving the ground.
function loadFrames(reference, meta) {
  const hits = [];
  const start = Math.round(meta.marks[1].t * meta.fps);
  for (let i = start; i < meta.frames && hits.length < 26; i++) {
    const k = 33 + (hits.length % 2);
    const loaded = (f) => reference[f * 37 + k] > 30;
    if (!loaded(i) || loaded(i - 1)) continue;
    let j = i;
    while (j < meta.frames && loaded(j)) j++;
    if (j - i >= 0.3 * meta.fps) hits.push(i);
  }
  if (hits.length !== 26) throw Error("Could not match foot contacts in the simulation");
  return hits;
}

export async function initTrio({ spec, buf, scene, terrain, file, params, change }) {
  document.body.classList.add("inclined", "trio");
  document.querySelector("aside").hidden = true;
  $("trio-panel").hidden = false;
  document.title = "58° Ladder Comparison · HL-ACP Motion Viewer";
  document.querySelector("header strong").textContent = "RP1 · 58° Ladder";
  document.querySelector("header small").textContent = "Two references · One simulation";
  for (const [i, b] of [...$("compare").children].entries())
    b.textContent = ["Ajian S4", "Compare all", "Overlay"][i];
  const [source, old, ...arrays] = await Promise.all([
    file(path + "independent.json", true),
    file(path + "index.json", true),
    ...["independent", "58-normal", "baseline"].map((k) => file(path + k + ".bin")),
  ]);
  const [fresh, prior, base] = arrays.map((b) => new Float32Array(b));
  if (
    fresh.length !== source.frames * 33 ||
    prior.length !== old.frames * 33 ||
    base.length !== old.frames * 37 ||
    ![fresh, prior, base].every((a) => a.every(Number.isFinite))
  )
    throw Error("Invalid ladder comparison data");
  const timed = params.get("sync") === "time";
  const mode = timed ? "Original timing" : "Match rungs";
  const meta = { ...source };
  let data = fresh;
  if (timed) {
    meta.duration = old.duration;
    meta.frames = Math.ceil(meta.duration * source.fps) + 1;
    data = new Float32Array(meta.frames * 33);
    data.set(fresh);
    for (let i = source.frames; i < meta.frames; i++) data.set(fresh.subarray(-33), i * 33);
  }
  const landmarks = [0, ...source.landings, source.frames - 1];
  const matching = [0, ...loadFrames(base, old), old.frames - 1];
  function oldFrame(frame) {
    if (timed) return Math.min(old.frames - 1, Math.round((frame * old.fps) / source.fps));
    let i = 1;
    while (landmarks[i] < frame) i++;
    const ratio = (frame - landmarks[i - 1]) / (landmarks[i] - landmarks[i - 1]);
    return Math.round(matching[i - 1] + ratio * (matching[i] - matching[i - 1]));
  }
  for (const b of $("sync").children) {
    b.setAttribute("aria-pressed", b.dataset.sync === (timed ? "time" : "rung"));
    b.onclick = () => {
      if (b.getAttribute("aria-pressed") === "true") return;
      const url = new URL(location.href);
      url.searchParams.set("sync", b.dataset.sync);
      location.href = url;
    };
  }
  $("sync-note").textContent = timed
    ? "Each motion plays at its own pace. The first to finish holds its final pose."
    : "Ajian S4 sets the pace. The other views line up at each foot landing. Each clock shows the time in its own recording.";
  if (timed) $("joint-diff").hidden = true;
  $("new-metrics").textContent =
    source.duration.toFixed(2) + " s · 60 Hz · Min. joint margin " + source.metrics.minMarginDeg.toFixed(2) + "°";
  ladder(terrain, old.terrain[58]);
  const others = [prior, base].map((track, i) => {
    const g = new T.Group(),
      floor = new T.Group();
    const rp = buildRobot(spec, buf, g, false);
    g.traverse((o) => {
      if (o.isMesh) o.castShadow = true;
    });
    ladder(floor, old.terrain[58]);
    scene.add(g, floor);
    return { g, floor, rp, track, stride: i ? 37 : 33 };
  });
  $("labels").append(document.createElement("span"));
  const labels = $("labels").children;
  const pos = new T.Vector3();
  let overlay;
  return {
    meta,
    mode,
    start: () => change(data, 1),
    pose(q, frame, display) {
      const j = oldFrame(frame);
      const a = Math.min(frame / source.fps, source.duration),
        b = Math.min(j / old.fps, old.duration);
      for (const { g, floor, rp, track, stride } of others) {
        poseBody(track, j, rp.bodies, rp.hinges, rp.rest, stride);
        if ($("view").value === "wide" && display === "split") g.position.set(0, 0, 0);
        else g.position.fromArray(q, frame * 33).sub(pos.fromArray(track, j * stride));
        floor.position.copy(g.position);
      }
      if (overlay !== (display === "overlay")) {
        overlay = display === "overlay";
        ghostMaterial(others[1].g, overlay);
      }
      if (!timed) {
        const mean = (track, idx) => {
          let sum = 0;
          for (let k = 7; k < 31; k++) sum += Math.abs(track[idx * 33 + k] - base[j * 37 + k]);
          return ((sum * 180) / Math.PI / 24).toFixed(2) + "°";
        };
        $("diff1").textContent = mean(q, frame);
        $("diff2").textContent = mean(prior, j);
      }
      labels[0].textContent = "Ajian S4 · " + a.toFixed(2) + " s";
      labels[1].textContent = "Previous · " + b.toFixed(2) + " s";
      labels[2].textContent = "HL simulation · " + b.toFixed(2) + " s";
      $("base-link").href = "index.html?mode=ladder_full&t=" + b.toFixed(3);
      $("height").textContent = overlay
        ? "Cyan · HL simulation, bases aligned"
        : frame >= source.frames
          ? "Ajian S4 finished"
          : mode;
      return "Ajian S4";
    },
    draw(i, ghost) {
      terrain.visible = i === 0;
      others.forEach(({ g, floor }, k) => {
        g.visible = i === k + 1 || (ghost && k === 1);
        floor.visible = i === k + 1;
      });
    },
  };
}
