import { GoalPanel, crossingStep } from "./goal.js";
import { JumpPanel } from "./jump.js";
import { climbView, isClimb, timelineValues } from "./climb.js";
import { ankleView } from "./ankle.js";
import { depthView } from "./depth.js";
import { createScene } from "./scene.js";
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
const depth = depthView(seek);
const ankle = ankleView(seek);
const jump = new JumpPanel(seekTime);
const climb = climbView(seekTime, (selection) => {
  $("mode").value = selection;
  run();
});
const isArena = name => name === "arena" || name === "explore";
function selectReplay(key) {
  $("mode").value = key;
  run();
}
function switchGait(gait) {
  const natural = gait === "natural";
  if (mode.startsWith("course")) {
    selectReplay(mode.replace(/_natural$/, "") + (natural ? "_natural" : ""));
  } else if (mode.startsWith("acp")) {
    selectReplay(natural ? "acp" : "acp_classic");
  } else {
    const suffix = $("mode").value.endsWith("-straight") ? "-straight" : "";
    selectReplay((natural ? "natural" : "goal") + suffix);
  }
}
const goalPanel = new GoalPanel(switchGait, seekTime);
goalPanel.onVariant = variant => selectReplay(variant ? "explore-2" : "explore");

const phases = {
  crouch: "屈膝下蹲",
  load: "前倾蓄力",
  drive: "蹬地起跳",
  tuck: "屈膝收腿",
  absorb: "落地缓冲",
  recover: "恢复站姿",
  stand: "双脚站立",
  prepare: "起步准备",
  transfer: "重心转移",
  left: "左脚摆动",
  right: "右脚摆动",
  settle: "收步换重",
};
const routeLabels = { walk: "平地", align: "调步", climb: "上楼", done: "顶层", stop: "停步" };
const failureLabels = {
  no_support: "未找到可行落脚点",
  no_route: "未探测到可行通路",
  joint_speed: "关节速度越限",
  joint_angle: "关节角度越限",
  joint_limit: "关节角度越限",
  lost_support: "失去支撑",
  support_sequence: "换撑或站稳未通过",
  torque: "力矩超限",
  wbc_torque: "全身控制力矩超限",
  body_contact: "碰到侧墙或发生身体接触",
  posture: "身体姿态超出允许范围",
  landings: "未按地形顺序落脚",
  obstacle: "碰到障碍物或落入沟底",
  target: "未在目标范围内停稳",
  stop: "未能双脚站稳",
  gap: "未能完整跨沟",
  slip: "脚底滑移过大",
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
  request,
  mode;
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
  set("fps", ($("world").dataset.quality === "lite" ? "轻量 · " : "") + fps + " FPS");
  fpsStart = now;
  fpsCount = 0;
}
function playback(on) {
  playing = on;
  buffering = false;
  resetFps();
  lastTime = performance.now();
  position = index;
  const label = on ? "暂停" : "播放";
  $("play").setAttribute("aria-label", label);
  $("play").title = label + "  空格";
  icon($("play").firstElementChild, on ? "pause" : "play");
  status();
}
function status() {
  const done = row && index === frames.length - 1;
  let state = row ? "播放中" : "加载中";
  if (!ready) state = "加载中";
  else if (done) state = meta.climb && !meta.climb.physics ? "参考回放结束" : row.passed ? "仿真结束" : "仿真终止";
  else if (!playing) state = "已暂停";
  else if (buffering) state = "缓冲中";
  set("status", state);
  const style = done && !row.passed && (!meta.climb || meta.climb.physics) ? "warn" : playing ? "live" : "";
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
  // Both traces use the same scale, including signed wrist signals on a climb.
  const units = meta.climb && !meta.climb.physics ? "mm" : "N";
  $("waves").title =
    (meta.climb ? "双腕" : "双脚载荷") +
    "共用量程 " +
    Math.floor(loadMin) +
    " 至 " +
    Math.ceil(loadScale) +
    " " +
    units;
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
        load = f.climb ? f.climb.values[j + 2] : Math.max(f.normal[j], 0);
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
  // Command edges and saturation are measured events, independent of the playhead.
  for (let i = 1; i < frames.length; i++) {
    const f = frames[i];
    if (f.cmd !== frames[i - 1].cmd || f.ratio > 1 || f.riser || f.strike) {
      ctx.fillStyle = f.ratio > 1 || f.riser || f.strike ? "#ff7665" : "#94b6ce";
      ctx.fillRect(xAt(i), h * 0.23, 1.5, h * 0.75);
    }
  }
  if (meta.climb) {
    ctx.fillStyle = "#d1e4f4bb";
    for (const mark of meta.climb.marks) ctx.fillRect((mark.t * w) / duration, h * 0.23, 2, h * 0.75);
  }
  if (mode === "push") {
    ctx.fillStyle = "#fd965755";
    ctx.fillRect((2.15 / duration) * w, h * 0.23, (0.1 / duration) * w, h * 0.75);
  }
}
new ResizeObserver(() => {
  dirty = true;
  nextTimeline = 0;
}).observe(scrub);

function showDescent(f) {
  const side = f.normal[0] >= f.normal[1] ? 0 : 1;
  const pose = f.normal[side] > 20 ? scene.footPose(side) : null;
  const foot = pose ? (side ? "右" : "左") : "";
  set("heelLabel", foot + "脚抬跟角");
  set("pelvisLabel", "骨盆−" + (foot || "脚") + "踝");
  set("heelPitch", pose ? fixed((pose.pitch * 180) / Math.PI, 1) : "—");
  const arena = meta.course?.arena;
  const yaw = arena?.legs?.[f.course.leg ?? 0]?.yaw ?? arena?.yaw ?? 0;
  const dx = pose && (f.q[0] * Math.cos(yaw) + f.q[1] * Math.sin(yaw) - pose.ankleX) * 100;
  set("pelvisOffset", pose ? (dx >= 0.05 ? "+" : "") + fixed(dx, 1) : "—");
  $("heelPitch").style.color = pose ? colors[side] : "";
}

function show(i) {
  if (!ready) return;
  index = clamp(i, 0, frames.length - 1);
  const f = frames[index];
  const t = index * meta.dt;
  const last = row && index === frames.length - 1;
  set("clock", t.toFixed(3));
  set("duration", meta.last.toFixed(3));
  set("frame", "帧 " + pad(index) + " / " + pad(Math.round(meta.last / meta.dt)));
  $("cursor").style.left = (100 * t) / meta.last + "%";
  scrub.setAttribute("aria-valuenow", t.toFixed(3));
  scrub.setAttribute("aria-valuemax", meta.last);
  const step = f.route ? f.route.level : f.step;
  const terrain =
    step && (!f.route || f.route.state === "climb") ? "第 " + step + " 级" : routeLabels[f.route?.state];
  const action = crossingStep(f.course) ? "stride" : f.course?.state;
  const label = {
    turn: "转向",
    curve: "弧线转弯",
    stride: "跨步过沟",
    survey: "观察地形",
    walk: "平地",
    up: "上楼",
    down: "下楼",
    jump: "跨沟",
    goal: "走向目标",
    done: "到达",
    stop: "停止",
  }[action];
  const section = label && terrain ? label + " · " + terrain : label || terrain;
  const phase =
    section && (!f.course?.footing || action === "curve" || action === "stride")
      ? section + " · " + phases[f.phase]
      : phases[f.phase];
  const finish = meta.goal
    ? "到达目标 · 已停稳"
    : meta.jump
      ? "落地停稳"
      : meta.version === "descend"
        ? "底层停稳"
        : meta.stairs
          ? "顶层停稳"
          : phase;
  const surveying = meta.footholds && f.course.state === "survey";
  const waiting = meta.course?.arena && !meta.course.arena.active;
  set(
    "phase",
    f.climb?.stage ??
      (waiting
        ? "等待选点"
        : last && row.passed
          ? finish
          : surveying || f.course?.state === "turn"
            ? label
            : f.airborne
              ? "双脚腾空"
              : phase),
  );
  goalPanel.update(f, last && !row.passed, t);
  jump.update(f, t);
  climb.show(f, (frames.length - 1) * meta.dt);
  depth.show(f);
  ankle.show(f);
  $("phase").parentElement.style.setProperty(
    "--phase",
    f.phase === "right" ? colors[1] : f.phase === "left" ? colors[0] : "#acc6f9",
  );
  const pushed = mode === "push" && t >= 2.15 && t < 2.25;
  $("forceEvent").hidden = !pushed;
  set("target", fixed(f.climb ? f.q[2] : f.cmd));
  set("actual", fixed(f.nav?.forward ?? f.vx));
  const axis = f.climb ? 2 : 0;
  set("distance", fixed(meta.goal ? Math.hypot(f.q[0], f.q[1]) : f.q[axis] - frames[0].q[axis]));
  if (f.climb && !meta.climb.physics) {
    const [, , , w, x, y, z] = f.q;
    set("effort", fixed((Math.asin(clamp(2 * (w * y - x * z), -1, 1)) * 180) / Math.PI, 1));
  } else set("effort", last && !f.climb ? "—" : fixed(f.ratio * 100, 1));
  $("effort").classList.toggle("hot", f.ratio > 1);
  const signals = timelineValues(f);
  const reading = (n) => (f.climb ? fixed(n, 1) : Math.round(n) + " N");
  set("leftForce", reading(signals[0]));
  set("rightForce", reading(signals[1]));
  const notice = $("notice");
  const stopReason = {
    no_support: "未找到可行落脚点 · 已停步",
    gap_width: "沟宽超出跳跃范围 · 已在沟前停步",
    stairs: "观测到的台阶超出可行范围 · 已停步",
    alignment: "未能对齐边缘 · 已停步",
    depth: "深度信息不足 · 已停步",
  }[f.course?.issue];
  notice.hidden = f.climb
    ? !meta.climb.physics || !last || row.passed
    : !stopReason && !(last && !row.passed) && f.ratio <= 1 && !f.riser && !f.strike;
  if (!notice.hidden)
    set(
      "notice",
      stopReason ??
        (last
          ? "仿真终止 · " + (failureLabels[row.reason] || row.reason)
          : f.strike
            ? meta.course
              ? "触碰台阶或沟壁"
              : "触碰跳跃障碍"
            : f.riser
              ? "触碰台阶立面或棱边"
              : meta.joints[f.maxJoint].replace("_joint", "") + " 力矩超限"),
    );
  if (f !== rendered) {
    scene.update(f, f.prints, pushed, frames, index);
    const leg = meta.course?.arena?.legs?.[f.course.leg];
    if (leg) $("meters").classList.toggle("descent", leg.kind === (leg.reverse ? "stairs_up" : "stairs_down"));
    if ($("meters").classList.contains("descent")) showDescent(f);
    rendered = f;
  }
  status();
}

function seekTime(t) {
  // The previous trip's bookmarks remain visible until the first new pose.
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
    if (loop && (row.passed || (meta.climb && !meta.climb.physics))) {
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
    if (meta.stairs || meta.course) {
      frame.depthTime = frame.depth ? frames.length * meta.dt : prev?.depthTime;
      frame.depth ??= prev?.depth;
      // A plan is sampled only when it changes. Share its immutable snapshot
      // with subsequent frames so a seek never shows a future decision.
      if (meta.footholds && prev?.course.leg === frame.course.leg) frame.course.footing ??= prev?.course.footing;
      if (frame.route) depth.record(frame.route, frames.length);
      else frame.estimate ??= frames[0]?.estimate;
    }
    frame.sample = frames.length;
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
    const values = timelineValues(frame);
    loadScale = Math.max(loadScale, ...values);
    if (frame.climb) loadMin = Math.min(loadMin, ...values);
    frames.push(frame);
  }
  dirty = true;
}

function fail(error) {
  ready = false;
  playback(false);
  $("loading").hidden = false;
  $("loading").firstElementChild.hidden = true;
  $("loading").lastElementChild.textContent = "无法启动 · " + error.message;
  set("status", "加载失败");
  console.error(error);
}

function configureRun() {
  scene.configure(meta, false);
  depth.configure(meta);
  ankle.configure(meta);
  jump.setRun(meta);
  climb.configure(meta);
  if (meta.climb) loadScale = 1;
  goalPanel.setRun(meta);
  $("footingLegend").hidden = !meta.footholds;
  $("meters").classList.toggle(
    "descent",
    !!meta.stair_steps && (meta.course?.acp?.kind ?? meta.course?.arena?.active) === "stairs_down",
  );
  set("speedLabel", meta.climb ? "X 轴速度" : meta.goal ? "前向速度" : "实际速度");
  set(
    "distanceLabel",
    meta.climb
      ? "上升高度"
      : mode === "explore"
        ? "距 A 点"
        : meta.course?.arena
          ? "距中央"
          : meta.goal
            ? "距起点"
            : "前进距离",
  );
}

async function run(startTime = null) {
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
  const key = $("mode").value;
  mode = key.split("-")[0];
  if (!loopChosen) {
    loop = !isArena(mode) && !isClimb(mode) && !mode.startsWith("course");
    $("loop").setAttribute("aria-pressed", String(loop));
  }
  const url = new URL(location.href);
  if (startTime == null) url.searchParams.delete("t");
  url.searchParams.set("mode", key);
  history.replaceState(null, "", url);
  $("notice").hidden = true;
  $("loading").hidden = false;
  $("loading").firstElementChild.hidden = false;
  $("loading").lastElementChild.textContent =
    isClimb(mode) && !mode.endsWith("_test") ? "正在加载参考动作" : "正在加载 MuJoCo 回放";
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  try {
    const response = await fetch("./runs/" + key + ".bin", {signal: id.signal});
    if (id !== request) return;
    if (!response.ok) throw Error("回放加载失败 " + response.status);
    if (!window.DecompressionStream) throw Error("请用新版 Chrome、Edge、Safari 或 Firefox 查看回放");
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
          if (!frames.length) configureRun();
          append(data.frames);
          if (mode === "explore" && frames.length * meta.dt > meta.last - 5) meta.last += 30;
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
          ankle.summary(row, meta.dt);
          jump.summary(row);
          climb.summary(row);
          goalPanel.summary(row, frames, meta.dt);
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
    if (!row) throw Error("回放数据不完整，请刷新重试");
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
      if (!ready) return run();
      show(0);
      playback(true);
      const url = new URL(location.href);
      url.searchParams.delete("t");
      history.replaceState(null, "", url);
    };
    $("mode").onchange = () => run();
    const params = new URLSearchParams(location.search);
    const scenario = params.get("mode") || "mantle_test";
    climb.selectSlope(scenario);
    if ([...$("mode").options].some((o) => o.value === scenario)) $("mode").value = scenario;
    // Apply a shared starting view only once. Replays retain the user's orbit.
    const view = params.get("view");
    if (!isArena(scenario.split("-")[0]) && [...$("angle").options].some((o) => o.value === view)) scene.setView(view);
    const time = parseFloat(params.get("t"));
    await run(Number.isFinite(time) ? time : null);
  } catch (error) {
    fail(error);
  }
}
init();
