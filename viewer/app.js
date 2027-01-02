import { itinerary } from "./itinerary.js?v=incline1";
import { GoalPanel, crossingStep, arenaZone } from "./goal.js?v=circuit1";
import { depthView } from "./depth.js";
import { createScene } from "./scene.js?v=circuit1";
const $ = (id) => document.getElementById(id);
const icons = {
  down: "M6 9l6 6 6-6",
  layers: "M12 3 2 8l10 5 10-5zM2 12l10 5 10-5M2 16l10 5 10-5",
  refresh: "M20 10a8 8 0 0 0-14-4L3 9m0-6v6h6M4 14a8 8 0 0 0 14 4l3-3m0 6v-6h-6",
  help: "M22 12a10 10 0 1 0-20 0 10 10 0 1 0 20 0M9 9a3 3 0 1 1 5 2c-2 1.5-2 1.5-2 3M12 17h.01",
  focus: "M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5M8 12h8m-3-3 3 3-3 3",
  function: "M16 4c-2-2-6-1-6 3L7 18c0 2-3 3-5 2M5 10h8m1 4 6 6m0-6-6 6",
  prevLine: "M12 19V5M6 11l6-6 6 6M5 2h14",
  nextLine: "M12 4v14m-6-6 6 6 6-6M5 21h14",
  braces:
    "M9 3H7c-1 0-2 1-2 3v3q0 3-3 3 3 0 3 3v3c0 2 1 3 2 3h2M15 3h2c1 0 2 1 2 3v3q0 3 3 3-3 0-3 3v3c0 2-1 3-2 3h-2",
  expand: "M14 3h7v7M10 21H3v-7M21 3l-7 7M3 21l7-7",
  close: "M5 5l14 14M19 5 5 19",
  camera: "M3 6h4l2-3h6l2 3h4v14H3zM16 13a4 4 0 1 0-8 0 4 4 0 1 0 8 0",
  foot: "M5 16h4v3a2 2 0 0 1-4 0zM5 13C3 6 3 3 6 3c3 0 5 5 3 10zM15 11h4v3a2 2 0 0 1-4 0zM15 8c-1-3 0-7 3-7s3 4 1 7z",
  track: "M12 2v4m0 12v4M2 12h4m12 0h4M20 12a8 8 0 1 0-16 0 8 8 0 1 0 16 0M14 12a2 2 0 1 0-4 0 2 2 0 1 0 4 0",
  home: "M3 10l9-7 9 7v11h-6v-7H9v7H3z",
  start: "M4 5v14M20 5 9 12l11 7z",
  prev: "M6 5v14M18 5l-9 7 9 7z",
  next: "M18 5v14M6 5l9 7-9 7z",
  loop: "M17 2l4 4-4 4m4-4H7q-4 0-4 4v1m4 11-4-4 4-4m-4 4h14q4 0 4-4v-1",
  play: "M7 4l12 8-12 8z",
  pause: "M6 5h3v14H6zM15 5h3v14h-3z",
};
function icon(node, name) {
  const fill = ["pause", "play", "next", "prev"].includes(name) ? "currentColor" : "none";
  node.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="' + fill + '" d="' + icons[name] + '"/></svg>';
}
document.querySelectorAll("i[data-icon]").forEach((node) => icon(node, node.dataset.icon));
const depth = depthView();
const goalPanel = new GoalPanel(seekTime);
const params = new URLSearchParams(location.search);
const ladderOnly = params.get("mode") === "ladder_full";
const trip = ladderOnly
  ? { initial: 0, keys: ["ladder_full"], mark() {} }
  : itinerary(params, (index) => run(null, index));
if (ladderOnly) {
  document.body.classList.add("ladder-only");
  document.title = "HL-ACP · 58° Ladder | RP1 Motion Viewer";
  document.querySelector("h1").textContent = "58° Ladder";
  document.querySelector(".scenario").hidden = true;
  document.querySelector("#instructions h2").textContent = "58° Ladder · RP1";
  $("ladderHelp").hidden = false;
  $("terrainHelp").hidden = true;
  $("marks").hidden = $("layers").hidden = true;
  $("distanceLabel").textContent = "From start";
}
let stopIndex = trip.initial;
let nextFile;
const replayUrl = (key) => "./runs/" + key + ".bin?v=public";

const layers = { plan: true, actual: true, force: true, limb: -1 };
for (const button of $("layers").children) {
  button.id = "layer-" + button.dataset.layer;
  toggle(button.id, (on) => {
    layers[button.dataset.layer] = on;
    if ($("marks").getAttribute("aria-pressed") === "false") $("marks").click();
    document.dispatchEvent(new CustomEvent("contactview", { detail: layers }));
  });
}
for (const limb of (ladderOnly ? ["Foot", "Wrist", "Knee"] : ["Foot", "Wrist", "Knee", "Elbow"])) {
  const tr = $("loads").insertRow();
  tr.insertCell().textContent = limb;
  tr.insertCell();
  tr.insertCell();
}
function configureClimb(ascent) {
  $("jumpClimb").hidden = !ascent || ladderOnly;
  if (!ascent) return;
  $("jumpClimb").onclick = () => {
    seek(frames[index].climb ? 0 : ascent.start);
    playback(true);
  };
  set("climbTitle", ascent.kind === "ladder" ? "58° Ladder" : "76 cm Ledge");
  $("milestone").replaceChildren(...ascent.marks.map((mark) => new Option(mark.label, mark.t)));
  $("milestone").onchange = () => seekTime(Number($("milestone").value));
}
function showClimb(frame, time) {
  const active = !!frame.climb;
  if (active !== !!rendered?.climb) {
    $("climb").hidden = !active;
    $("goal").hidden = active;
    if (!ladderOnly) $("surveyRail").hidden = active;
    $("footingLegend").hidden = active || !meta.footholds;
    if (!ladderOnly) scene.ascent(active ? meta.ascent : null, meta.ascent.start);
    set("jumpClimb", active ? "Back to walk" : "Jump to climb");
    set("targetLabel", active ? "Base height" : "Target speed");
    set("targetUnit", active ? "m" : "m/s");
    set("speedLabel", active ? "Vertical speed" : "Forward speed");
  }
  if (!active) return;
  $("milestone").selectedIndex = (meta.ascent ?? meta.climb).marks.findLastIndex((m) => m.t <= time + 1e-6);
  frame.climb.values.forEach((v, i) => {
    const cell = $("loads").rows[Math.floor(i / 2)].cells[1 + i % 2];
    cell.textContent = Math.round(v);
    cell.classList.toggle("loaded", v > 1);
  });
}
const phases = {
  crouch: "Crouching", load: "Loading", drive: "Takeoff", tuck: "In flight",
  absorb: "Landing", recover: "Recovering", stand: "Standing", prepare: "Preparing", transfer: "Weight shift",
  left: "Left swing", right: "Right swing", settle: "Settling",
};
const colors = ["#50daba", "#f8b674"];
const scrub = $("scrub"),
  canvas = $("waves"),
  // Avoid sending long filled paths through software WebGL on every batch.
  ctx = canvas.getContext("2d", { willReadFrequently: true });
const set = (id, text) => {
  const node = $(id);
  if (node.textContent !== String(text)) node.textContent = text;
};
const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
const fixed = (n, k = 2) => (Math.abs(n) < 0.5 * 10 ** -k ? (0).toFixed(k) : n.toFixed(k));
const pad = (n) => String(n).padStart(4, "0");
function toggle(id, handler) {
  $(id).onclick = () => {
    const on = $(id).getAttribute("aria-pressed") !== "true";
    $(id).setAttribute("aria-pressed", String(on));
    handler(on);
  };
}

let scene,
  meta,
  frames = [],
  row,
  request;
let ready = false,
  playing = false,
  loop = true,
  index = 0,
  position = 0;
let loopChosen = false;
let loadScale = 460,
  loadMin = 0,
  nextTimeline = 0,
  buffering = false,
  fpsStart = 0,
  fpsCount = 0;
let lastTime = 0,
  rendered,
  dirty = false;
function resetFps() {
  fpsStart = 0;
  fpsCount = 0;
  set("fps", "");
}
function countFrame(now) {
  if (!fpsStart) {
    fpsStart = now;
    return;
  }
  fpsCount++;
  if (now - fpsStart < 1200) return;
  const fps = Math.round((1000 * fpsCount) / (now - fpsStart));
  if (fps < 30 && Number($("rate").value) >= 1) scene.reduceQuality();
  set("fps", ($("world").dataset.quality === "lite" ? "Lite · " : "") + fps + " FPS");
  fpsStart = now;
  fpsCount = 0;
}
function playback(on) {
  playing = on;
  buffering = false;
  resetFps();
  lastTime = performance.now();
  position = index;
  const label = on ? "Pause" : "Play";
  $("play").setAttribute("aria-label", label);
  $("play").title = label + "  Space";
  icon($("play").firstElementChild, on ? "pause" : "play");
  status();
}
function status() {
  const done = row && index === frames.length - 1;
  let state = "Playing";
  if (!ready) state = "Loading";
  else if (done) state = row.passed ? "Complete" : "Stopped";
  else if (!playing) state = "Paused";
  else if (buffering) state = "Buffering";
  set("status", state);
  const style = done && !row.passed ? "warn" : playing ? "live" : "";
  if ($("status").className !== style) $("status").className = style;
}

function drawTimeline() {
  if (!meta || !frames.length) return;
  const w = scrub.clientWidth,
    h = scrub.clientHeight;
  if (!w || !h) return;
  const ratio = Math.min(devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(w * ratio)) canvas.width = Math.round(w * ratio);
  if (canvas.height !== Math.round(h * ratio)) canvas.height = Math.round(h * ratio);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const duration = meta.last;
  const step = duration <= 2 ? 0.25 : duration <= 10 ? 1 : duration <= 60 ? 2 : duration <= 125 ? 5 : 10;
  const skip = w < 650 ? 2 : 1;
  ctx.font = '11px "Noto Sans Mono", monospace';
  ctx.textBaseline = "middle";
  for (let i = 0; i <= Math.round(duration / step); i++) {
    const t = i * step,
      x = (t / duration) * w;
    if (t > duration || i % skip) continue;
    ctx.fillStyle = "#8394a9";
    ctx.textAlign = i === 0 ? "left" : x > w - 20 ? "right" : "center";
    ctx.fillText(t + "s", x, h * 0.117);
    ctx.fillStyle = "#2c3949";
    ctx.fillRect(Math.min(w - 1, x), h * 0.235, 1, h * 0.75);
  }
  const xAt = (i) => ((i * meta.dt) / duration) * w;
  $("waves").title = `Foot force · 0 to ${Math.ceil(loadScale)} N`;
  for (let j = 0; j < 2; j++) {
    const top = h * (0.31 + j * 0.36),
      bottom = top + h * 0.267;
    ctx.fillStyle = "#1c2836";
    ctx.fillRect(0, top, w, bottom - top);
    const toY = (value) => bottom - ((bottom - top) * (value - loadMin)) / (loadScale - loadMin);
    const zero = toY(0);
    if (loadMin < 0) {
      ctx.fillStyle = "#586679";
      ctx.fillRect(0, zero, w, 1);
    }
    ctx.beginPath();
    for (let i = 0; i < frames.length; i++) {
      const f = frames[i],
        x = xAt(i),
        load = Math.max(f.normal[j], 0);
      const y = toY(load);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = colors[j];
    ctx.lineWidth = 1.25;
    ctx.stroke();
    ctx.lineTo(xAt(frames.length - 1), zero);
    ctx.lineTo(0, zero);
    ctx.closePath();
    ctx.fillStyle = colors[j] + "55";
    ctx.fill();
  }
  if ((meta.jump || meta.course) && row?.takeoff_s != null) {
    ctx.fillStyle = "#5be1c538";
    ctx.fillRect((row.takeoff_s / duration) * w, h * 0.23, (row.flight_s / duration) * w, h * 0.75);
  }
  if (meta.ascent) {
    ctx.fillStyle = "#9eeaff";
    ctx.fillRect(xAt(meta.ascent.start), h * 0.23, 2, h * 0.75);
  }
  // Command edges and saturation are measured events, independent of the playhead.
  for (let i = 1; i < frames.length; i++) {
    const f = frames[i];
    if (f.cmd !== frames[i - 1].cmd || f.ratio > 1 || f.riser || f.strike) {
      ctx.fillStyle = f.ratio > 1 || f.riser || f.strike ? "#ff7665" : "#94b6ce";
      ctx.fillRect(xAt(i), h * 0.23, 1.5, h * 0.75);
    }
  }
}
new ResizeObserver(() => {
  dirty = true;
  nextTimeline = 0;
}).observe(scrub);

function show(i) {
  if (!ready) return;
  index = clamp(i, 0, frames.length - 1);
  const f = frames[index];
  const t = index * meta.dt;
  const last = row && index === frames.length - 1;
  set("clock", t.toFixed(3));
  set("duration", meta.last.toFixed(3));
  set("frame", "Frame " + pad(index) + " / " + pad(Math.round(meta.last / meta.dt)));
  $("cursor").style.left = (100 * t) / meta.last + "%";
  scrub.setAttribute("aria-valuenow", t.toFixed(3));
  scrub.setAttribute("aria-valuemax", meta.last);
  if (meta.ascent || meta.climb) showClimb(f, t);
  const state = f.course?.state;
  const phase = f.climb ? f.climb.stage : state === "survey" ? "Scanning" : state === "turn" ? "Turning"
    : state === "jump" && f.airborne ? "In flight" : crossingStep(f.course) ? "Crossing gap" : phases[f.phase] ?? "Walking";
  set("phase", last && row.passed ? "Goal reached" : phase);
  if (!f.climb) {
    goalPanel.update(f, last && !row.passed, t);
    depth.show(f);
  }
  $("phase").parentElement.style.setProperty(
    "--phase",
    f.phase === "right" ? colors[1] : f.phase === "left" ? colors[0] : "#acc6f9",
  );
  set("target", fixed(f.climb ? f.q[2] : f.cmd));
  const speed = f.climb ? (f.q[2] - (frames[index - 1] ?? f).q[2]) / meta.dt : f.nav.forward ?? f.vx;
  set("actual", fixed(speed));
  set("distance", fixed(Math.hypot(f.q[0], f.q[1])));
  set("effort", last ? "—" : fixed(f.ratio * 100, 1));
  $("effort").classList.toggle("hot", f.ratio > 1);
  set("leftForce", Math.round(f.normal[0]) + " N");
  set("rightForce", Math.round(f.normal[1]) + " N");
  $("notice").hidden = f.ratio <= 1 && !(last && !row.passed);
  if (!$("notice").hidden)
    set("notice", last ? "Simulation stopped" : meta.joints[f.maxJoint].replace("_joint", "") + " torque limit exceeded");
  if (f !== rendered) {
    scene.update(f, f.prints, false, frames, index);
    rendered = f;
  }
  status();
}

function seekTime(t) {
  if (ready) seek(Math.round(t / meta.dt));
}
function seek(i) {
  if (!ready) return;
  playback(false);
  show(i);
}
function togglePlay() {
  if (!ready) return;
  if (!playing && row && index === frames.length - 1) {
    if (stopIndex + 1 < trip.keys.length) return run(null, stopIndex + 1, true);
    if (stopIndex) return run(null, 0);
    show(0);
  }
  playback(!playing);
}
function animate(now) {
  requestAnimationFrame(animate);
  if (document.hidden) {
    lastTime = now;
    return;
  }
  // The live plot grows in batches. The playhead still follows every displayed pose.
  if (dirty && now >= nextTimeline) {
    dirty = false;
    nextTimeline = now + 200;
    drawTimeline();
  }
  if (!playing || !ready) {
    lastTime = now;
    return;
  }
  // Start with a short reserve and refill it after a network stall. A finished
  // trace (even a very short failed trial) never waits for another batch.
  const ahead = (frames.length - 1 - index) * meta.dt;
  const wait = !row && (buffering || index === 0 || ahead <= 0) && ahead < 0.45;
  if (wait !== buffering) {
    buffering = wait;
    lastTime = now;
    resetFps();
    status();
  }
  if (wait) return;
  const elapsed = clamp(now - lastTime, 0, 200) / 1000;
  lastTime = now;
  position = Math.min(frames.length - 1, position + (elapsed * Number($("rate").value)) / meta.dt);
  const next = Math.floor(position);
  if (index !== next) {
    countFrame(now);
    show(next);
  }
  if (row && index === frames.length - 1) {
    if (row.passed && stopIndex + 1 < trip.keys.length) {
      run(null, stopIndex + 1, true);
    } else if (loop && row.passed) {
      if (stopIndex) return run(null, 0);
      position = 0;
      show(0);
    } else playback(false);
  }
}
requestAnimationFrame(animate);
document.addEventListener("visibilitychange", () => {
  lastTime = performance.now();
  resetFps();
});

function append(batch) {
  for (const frame of batch) {
    const prev = frames.at(-1);
    if (!frame.climb) {
      frame.depthTime = frame.depth ? frames.length * meta.dt : prev?.depthTime;
      frame.depth ??= prev?.depth;
      // A plan is sampled only when it changes. Share its immutable snapshot
      // with subsequent frames so a seek never shows a future decision.
      if (meta.footholds && prev?.course.leg === frame.course.leg) frame.course.footing ??= prev?.course.footing;

    }

    frame.prints = [0, 1].map((side) => {
      const recent = prev?.prints?.[side] ?? [];
      if (
        prev &&
        prev.normal[side] > 20 &&
        frame.normal[side] <= 20 &&
        (!recent[0] || Math.hypot(recent[0][0] - prev.sole[side][0], recent[0][1] - prev.sole[side][1]) > 0.035)
      ) {
        const print = prev.nav ? [...prev.sole[side], prev.nav.feetYaw[side]] : prev.sole[side];
        return [print, ...recent.slice(0, 5)];
      }
      return recent;
    });
    const values = frame.normal;
    loadScale = Math.max(loadScale, ...values);

    frames.push(frame);
  }
  dirty = true;
}

function fail(error) {
  ready = false;
  playback(false);
  $("loading").hidden = false;
  $("loading").firstElementChild.hidden = true;
  $("loading").lastElementChild.textContent = "Could not start · " + error.message;
  set("status", "Load failed");
  console.error(error);
}

function configureRun(continuing) {
  $("jumpGap").hidden = meta.jumpTime == null;
  $("jumpGap").disabled = true;
  $("jumpGap").onclick = () => {
    seekTime(meta.jumpTime - 1.2);
    playback(true);
  };
  configureClimb(meta.ascent ?? meta.climb);
  scene.configure(meta, continuing);
  if (ladderOnly) return;
  scene.pickGoal((x, y, skill) => {
    const zone = arenaZone(meta.course.arena, x, y);
    if (zone && ready) trip.select(zone.kind, skill);
  });
  depth.configure(meta);
  goalPanel.setRun(meta);
  $("footingLegend").hidden = !meta.footholds;
}

async function run(startTime = null, stop = stopIndex, continuing = false) {
  stopIndex = stop;
  const key = trip.keys[stop];
  delete scrub.dataset.complete;
  request?.abort();
  const id = (request = new AbortController());
  frames = [];
  row = null;
  meta = null;
  rendered = null;
  index = 0;
  loadScale = 460;
  loadMin = 0;
  nextTimeline = 0;
  ready = false;
  playback(false);
  if (!loopChosen) {
    loop = trip.keys.length === 1;
    $("loop").setAttribute("aria-pressed", String(loop));
  }
  const url = new URL(location.href);
  if (startTime == null) url.searchParams.delete("t");
  if (!ladderOnly) url.searchParams.delete("mode");
  trip.mark(stop, url);
  history.replaceState(null, "", url);
  $("notice").hidden = true;
  $("loading").hidden = false;
  $("loading").firstElementChild.hidden = false;
  $("loading").lastElementChild.textContent = "Loading the MuJoCo replay…";
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  try {
    // Keep at most one compressed segment ahead. Reuse it only for the matching history.
    const pendingFile = nextFile;
    nextFile = null;
    if (pendingFile?.key !== key) pendingFile?.controller.abort();
    const buffered = pendingFile?.key === key ? await pendingFile.data : null;
    if (id !== request) return;
    const response = buffered ? new Response(buffered) : await fetch(replayUrl(key), { signal: id.signal });
    if (id !== request) return;
    if (!response.ok) throw Error("Replay unavailable " + response.status);
    if (!window.DecompressionStream) throw Error("Update Chrome, Edge, Safari or Firefox to view the replay");
    const reader = response.body
      .pipeThrough(new DecompressionStream("gzip"))
      .pipeThrough(new TextDecoderStream())
      .getReader();
    let pending = "";
    let sliceStart = performance.now();
    while (true) {
      const beforeRead = performance.now();
      const { done, value } = await reader.read();
      if (id !== request) return;
      if (done) break;
      if (performance.now() - beforeRead > 1) sliceStart = performance.now();
      const lines = (pending + value).split("\n");
      pending = lines.pop();
      for (const text of lines) {
        const data = JSON.parse(text);
        if (data.type === "meta") {
          meta = data;
          meta.last = meta.duration;
        } else if (data.type === "leg") {
          const arena = meta.course.arena;
          arena.legs.push(data.leg);
          arena.stairs.push(...data.leg.stairs);
          if (frames.length) {
            scene.addLeg(data.leg);
            goalPanel.addLeg(data.leg);
          }
        } else if (data.type === "frames") {
          // Commit the new map, first leg and pose in one paint. The previous
          // scene remains interactive while the next survey is running.
          if (!frames.length) configureRun(continuing);
          append(data.frames);
          if (meta.jumpTime != null && frames.length * meta.dt > meta.jumpTime) $("jumpGap").disabled = false;
          if (meta.ascent && frames.length > meta.ascent.start) $("jumpClimb").disabled = false;
          if (!ready && startTime === null) {
            ready = true;
            $("loading").hidden = true;
            show(0);
            playback(
              (!meta.course?.arena || !!meta.course.arena.active) && !document.querySelector("dialog[open]"),
            );
          }
        } else if (data.type === "end") {
          row = data.row;
          meta.last = row.last_s;
          if (meta.ascent) {
            const end = meta.ascent.start;
            goalPanel.summary({ ...row, last_s: (end - 1) * meta.dt }, frames.slice(0, end), meta.dt);
          } else if (!ladderOnly) goalPanel.summary(row, frames, meta.dt);
          scrub.dataset.complete = "true";
          const nextKey = trip.keys[stop + 1];
          if (nextKey) {
            const controller = new AbortController();
            const data = fetch(replayUrl(nextKey), { signal: controller.signal, priority: "low" })
              .then((r) => r.ok ? r.blob() : null).catch(() => null);
            nextFile = { key: nextKey, controller, data };
          }
          dirty = true;
          nextTimeline = 0;
          if (startTime !== null) {
            ready = true;
            $("loading").hidden = true;
            seek(Math.round(startTime / meta.dt));
          } else show(index);
        } else if (data.type === "error") {
          throw Error(data.message);
        }
        // A proxy can release several megabytes at once. Let input and paint
        // run between groups of decoded batches even when read() stays ready.
        if (performance.now() - sliceStart > 7) {
          await new Promise((resolve) => setTimeout(resolve, 0));
          if (id !== request) return;
          sliceStart = performance.now();
        }
      }
    }
    if (!row) throw Error("Incomplete replay. Refresh to try again.");
  } catch (error) {
    if (id === request) fail(error);
  }
}

$("play").onclick = togglePlay;
$("start").onclick = () => seek(0);
$("prev").onclick = () => seek(index - 1);
$("next").onclick = () => seek(index + 1);
$("rate").onchange = () => {
  resetFps();
  position = index;
  lastTime = performance.now();
  status();
};
toggle("loop", (x) => {
  loopChosen = true;
  loop = x;
});
toggle("marks", (x) => {
  $("actualSteps").setAttribute("aria-pressed", String(x));
  scene?.marks(x);
});
$("actualSteps").onclick = () => $("marks").click();
toggle("patches", (x) => scene?.patches(x));
toggle("steps", (x) => scene?.steps(x));
toggle("track", (x) => scene?.follow(x));
$("angle").onchange = () => scene?.setView($("angle").value);
$("reset").onclick = () => scene?.setView($("angle").value);
$("help").onclick = () => {
  playback(false);
  $("instructions").showModal();
};
document.querySelectorAll("dialog").forEach((d) => {
  d.querySelector("button").onclick = () => d.close();
  d.onclick = (e) => {
    const b = d.getBoundingClientRect();
    if (e.target === d && (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom))
      d.close();
  };
});
// Return shortcuts to the transport after choosing a menu item with the mouse.
document.querySelectorAll("select").forEach((menu) => {
  let mouse = false;
  menu.addEventListener("pointerdown", () => (mouse = true));
  menu.addEventListener("keydown", () => (mouse = false));
  menu.addEventListener("change", () => {
    if (mouse) menu.blur();
  });
});
document.addEventListener("keydown", (e) => {
  if (
    !ready ||
    e.ctrlKey ||
    e.altKey ||
    e.metaKey ||
    document.querySelector("dialog[open]") ||
    e.target.matches("select")
  )
    return;
  const actions = {
    Space: togglePlay,
    ArrowLeft: () => seek(index - 1),
    ArrowRight: () => seek(index + 1),
    Home: () => seek(0),
    End: () => seek(frames.length - 1),
  };
  if (actions[e.code]) {
    e.preventDefault();
    actions[e.code]();
  }
});

scrub.onpointerdown = (e) => {
  if (!ready) return;
  scrub.setPointerCapture(e.pointerId);
  scrub.onpointermove(e);
};
scrub.onpointermove = (e) => {
  if (!ready) return;
  const x = clamp(e.clientX - scrub.getBoundingClientRect().left, 0, scrub.clientWidth);
  const i = clamp(Math.round(((x / scrub.clientWidth) * meta.last) / meta.dt), 0, frames.length - 1);
  if (scrub.hasPointerCapture(e.pointerId)) seek(i);
  $("tooltip").style.left = clamp(x, 30, scrub.clientWidth - 35) + "px";
  $("tooltip").hidden = false;
  set("tooltip", (i * meta.dt).toFixed(3) + " s");
};
scrub.onpointerleave = () => {
  $("tooltip").hidden = true;
};
scrub.onpointerup = () => {
  $("tooltip").hidden = true;
};
async function init() {
  try {
    scene = await createScene($("world"));
    $("rerun").onclick = () => {
      if (!ready || stopIndex) return run(null, 0);
      show(0);
      playback(true);
      const url = new URL(location.href);
      url.searchParams.delete("t");
      history.replaceState(null, "", url);
    };
    const time = parseFloat(params.get("t"));
    await run(Number.isFinite(time) ? time : null);
  } catch (error) {
    fail(error);
  }
}
init();
