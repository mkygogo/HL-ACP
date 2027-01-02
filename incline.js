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
