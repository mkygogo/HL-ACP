import { SurveyMap } from "./map.js";

const states = {
  stand: "准备",
  turn: "转向",
  curve: "转弯",
  stride: "跨沟",
  walk: "行进",
  lift: "抬脚",
  brake: "收步",
  done: "停步",
  survey: "观测",
  up: "上楼",
  down: "下楼",
  jump: "跨沟",
  goal: "接近终点",
  stop: "已停步",
};
const terrainNames = {
  flat: "平地",
  footholds: "落脚规划",
  stairs_up: "上楼梯",
  stairs_down: "下楼梯",
  stepping_stones: "踏脚石",
  balance_beam: "平衡木",
  pallets: "间隔木板",
  gap: "沟槽",
};
const flatEvents = ["turn", "walk", "lift", "brake", "done"];
const courseEvents = ["up", "down", "jump", "done"];
const footEvents = ["walk", "previous", "next", "done"];

// The skill stays active for the approach and exit. Only this swing
// targets the first landing across the measured trench.
export function crossingStep(course) {
  return (
    course?.skill === "gap_stride" && course.commit?.index != null && course.footing?.index === course.commit.index
  );
}

// Test the world-space point against each pad in that pad's own axes.
export function arenaZone(arena, x, y) {
  return arena.zones.find((pad) => {
    const c = Math.cos(pad.yaw),
      s = Math.sin(pad.yaw);
    const dx = x - pad.x,
      dy = y - pad.y;
    return Math.abs(c * dx + s * dy) <= pad.length / 2 + 1e-8 && Math.abs(c * dy - s * dx) <= pad.width / 2 + 1e-8;
  });
}

export function plannerFor(kind) {
  if (["stairs_up", "stairs_down"].includes(kind)) return "stair_steps";
  if (["stepping_stones", "balance_beam", "pallets", "footholds"].includes(kind)) return "footholds";
  return null;
}

const degrees = (radians) => Math.round((radians * 180) / Math.PI);
const meters = (v) => (Math.abs(v) < 0.005 ? "0.00" : v.toFixed(2));
const cm = (v) => (Number.isFinite(v) ? (100 * v).toFixed(1) : "—");

function swingSide(frame) {
  return frame.phase === "left" ? 0 : frame.phase === "right" ? 1 : null;
}

// Pick the middle walking step so the bookmark skips turns and braking.
// Locate its peak from the measured foot position, independently of cadence.
function middleLift(frames) {
  const peaks = [];
  let previous = null;
  for (const [i, frame] of frames.entries()) {
    const side = frame.nav.state === "walk" ? swingSide(frame) : null;
    if (side != null) {
      if (previous !== side) peaks.push(i);
      else if (frame.sole[side][2] > frames[peaks.at(-1)].sole[side][2]) peaks[peaks.length - 1] = i;
    }
    previous = side;
  }
  // A side view looks at the right leg. Keep the lifted foot in front.
  const near = peaks.filter((i) => frames[i].phase === "right");
  const visible = near.length ? near : peaks;
  return visible[Math.floor(visible.length / 2)];
}

function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

function setHidden(node, hidden) {
  if (node.hidden !== hidden) node.hidden = hidden;
}

export class GoalPanel {
  constructor(switchGait, seek) {
    const stage = document.getElementById("stage");
    const panel = document.createElement("aside");
    panel.id = "goal";
    panel.hidden = true;
    panel.innerHTML = `
      <button type="button" aria-expanded="true" aria-controls="goalBody">
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6">
          <circle cx="10" cy="10" r="6.4"/>
          <path d="M10 0v6m0 8v6M0 10h6m8 0h6"/>
        </svg>
        <span id="goalTitle">目标点</span><small>m</small><span id="goalCompact"></span><strong id="goalState"></strong>
      </button>
      <div id="goalBody">
        <section id="exploreVariants" role="group" aria-label="切换地形布局" hidden>
          <button type="button" data-variant="0" title="切换到布局 1">布局 1</button>
          <button type="button" data-variant="1" title="切换到布局 2">布局 2</button>
        </section>
        <section id="arenaViews" role="group" aria-label="测试场视角" hidden>
          <button type="button" data-view="top">全景视角</button>
          <button type="button" data-view="oblique">跟随视角</button>
        </section>
        <section id="goalGait" role="group" aria-label="切换步态并重新出发">
          <button type="button" data-gait="natural" title="用拟人步态走向同一目标">拟人步态</button>
          <button type="button" data-gait="classic" title="用原版步态走向同一目标">原版步态</button>
        </section>
        <p id="goalHint" role="status"></p>
        <section id="arenaRoute" role="group" aria-label="定位行程路段" hidden></section>
        <div class="remaining">距目标<b id="goalDistance"></b></div>
        <div id="goalFixed" title="随场景固定的目标坐标，按 X、Y 排列" hidden>目标点<b></b></div>
        <div id="footTarget" title="计划足底中心坐标（X，Y），由深度与里程计估算，单位米" hidden><span></span><b></b></div>
        <div id="footHeight" title="当前目标踏面相对起点的高度，向上为正" hidden>落脚高度<b></b></div>
        <div id="stairLoads" title="实测承重顺序，点击各级可定位到承重帧" hidden>实测脚序<span role="group" aria-label="按楼梯承重顺序跳转"></span></div>
        <div title="目标方向相对当前朝向的偏角">航向差<b id="goalBearing"></b></div>
        <div title="基座在地面上的投影，按 X、Y 排列">当前位置<b id="goalPosition"></b></div>
        <div id="swingHeight" title="摆动脚足底中心相对平地的实测高度" hidden><span></span><b></b></div>
        <div id="swingKnee" title="摆动侧膝关节屈曲角，伸直为 0°" hidden><span></span><b></b></div>
        <div id="goalCrossing" title="起跳前的测量与本次连续腾空时长" hidden>沟宽 / 腾空<b></b></div>
        <div id="goalJumpDistance" title="计划跳距与本次仿真实测的足底中心水平位移" hidden>跳距 计划 / 实测<b></b></div>
        <nav aria-label="定位导航阶段"></nav>
      </div>`;
    stage.append(panel);
    this.panel = panel;
    this.fixed = panel.querySelector("#goalFixed");
    this.target = panel.querySelector("#footTarget");
    this.height = panel.querySelector("#footHeight");
    this.swingHeight = panel.querySelector("#swingHeight");
    this.swingKnee = panel.querySelector("#swingKnee");
    this.loads = panel.querySelector("#stairLoads");
    this.crossing = panel.querySelector("#goalCrossing");
    this.flight = this.crossing.querySelector("b");
    this.jumpDistance = panel.querySelector("#goalJumpDistance");
    this.jumpValues = this.jumpDistance.querySelector("b");
    this.nav = panel.querySelector("nav");
    this.seek = seek;
    this.gait = panel.querySelector("#goalGait");
    for (const button of this.gait.children) {
      button.onclick = () => {
        if (button.getAttribute("aria-pressed") !== "true") switchGait(button.dataset.gait);
      };
    }
    this.state = panel.querySelector("#goalState");
    this.hint = panel.querySelector("#goalHint");
    this.position = panel.querySelector("#goalPosition");
    this.bearing = panel.querySelector("#goalBearing");
    this.distance = panel.querySelector("#goalDistance");
    this.compact = panel.querySelector("#goalCompact");
    const toggle = panel.querySelector("button");
    const body = panel.querySelector("#goalBody");
    this.expand = (open) => {
      body.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
    };
    toggle.onclick = () => this.expand(body.hidden);
    const angle = document.getElementById("angle");
    const track = document.getElementById("track");
    this.views = panel.querySelector("#arenaViews");
    this.layouts = panel.querySelector("#exploreVariants");
    for (const b of this.layouts.children) {
      b.onclick = () => {
        const variant = Number(b.dataset.variant);
        if (variant !== this.arena.variant) this.onVariant?.(variant);
      };
    }
    this.route = panel.querySelector("#arenaRoute");
    for (const button of this.views.children) {
      button.onclick = () => {
        if (button.dataset.view === "oblique" && track.getAttribute("aria-pressed") !== "true") track.click();
        angle.value = button.dataset.view;
        angle.dispatchEvent(new Event("change"));
        if (this.compactView) this.expand(false);
      };
    }
    const syncCamera = () => {
      if (!this.arena) return;
      const top = angle.value === "top";
      const follow = !top && track.getAttribute("aria-pressed") === "true";
      this.views.firstElementChild.setAttribute("aria-pressed", String(top));
      this.views.lastElementChild.setAttribute("aria-pressed", String(follow));
    };
    track.addEventListener("click", () => queueMicrotask(syncCamera));
    this.fit = () => {
      syncCamera();
      const { clientWidth: width, clientHeight: height } = stage;
      // In a short overhead view the landing area would lie under the panel.
      this.panel.classList.toggle("short", height < 565);
      const small = this.arena
        ? width < 670 || height < 420
        : this.course
          ? width < 670 || height < (angle.value === "top" ? 620 : 410)
          : width < 560 || height < 365;
      if (small !== this.compactView) this.expand(!small);
      this.compactView = small;
    };
    new ResizeObserver(this.fit).observe(stage);
    angle.addEventListener("change", this.fit);
  }

  setArena(arena) {
    this.arena = arena;
    this.panel.classList.toggle("arena", !!arena);
    this.panel.classList.toggle("explore", !!arena?.explore);
    if (arena?.explore && !this.map)
      this.map = new SurveyMap(this.panel.parentElement, this.panel.firstElementChild);
    this.map?.configure(arena, this.goal);
    this.layouts.hidden = !arena?.explore;
    if (arena?.explore) {
      for (const b of this.layouts.children)
        b.setAttribute("aria-pressed", String(Number(b.dataset.variant) === arena.variant));
    }
    this.views.hidden = !arena;
    this.route.hidden = !arena?.legs?.length;
    this.route.replaceChildren();
    if (!arena) return;
    for (const leg of arena.legs ?? []) this.addLeg(leg);
  }

  addLeg(leg) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.leg = this.route.children.length;
    if (this.arena.explore) {
      // Incoming legs may be ahead of playback. Never reveal their terrain
      // labels until the playhead arrives at the corresponding survey.
      button.dataset.name = terrainNames[leg.kind] ?? "探路";
      button.hidden = true;
      button.disabled = true;
    } else {
      const name = this.arena.zones.find((pad) => pad.kind === leg.kind)?.label ?? "平地";
      button.textContent = leg.reverse ? `${name}回程` : name;
    }
    this.route.append(button);
    this.route.hidden = false;
  }

  message(error) {
    setText(this.hint, error || this.description);
    this.hint.classList.toggle("error", Boolean(error));
    if (error) this.expand(true);
  }

  setRun(meta) {
    this.goal = meta.goal;
    this.course = Boolean(meta.course);
    this.acp = meta.course?.acp;
    this.setArena(meta.course?.arena);
    this.stairs = Boolean(meta.stair_steps || this.arena?.explore);
    this.planning = this.stairs ? "stair_steps" : meta.footholds ? "footholds" : null;
    this.stepTimes = [];
    this.stepOffsets = [];
    this.panel.hidden = !this.goal;
    if (!this.goal) return;
    const { x, y, tolerance } = this.goal;
    const pad = this.arena?.zones.find((zone) => zone.kind === this.arena.active);
    setText(this.panel.querySelector("#goalTitle"), pad?.label ?? (this.acp ? "instantACP" : "目标点"));
    setText(this.panel.querySelector("small"), this.arena ? "XY · m" : "m");
    this.panel.querySelector("small").hidden = !!this.acp;
    this.fixed.hidden = !this.acp;
    this.gait.hidden = !!this.arena || !!this.planning || (!!this.acp && this.acp.kind !== "combo");
    this.description = this.acp ? this.acp.description
      : this.arena?.explore ? "已记录路线 · A 到 G"
      : this.arena ? "已记录路线 · 中央到平衡木"
      : this.course ? "场景沟宽 " + cm(meta.course.gap) + " cm"
      : "目标 (" + meters(x) + ", " + meters(y) + ") m";
    this.target.hidden = !this.planning;
    this.swingHeight.hidden = this.swingKnee.hidden = this.course;
    this.height.hidden = this.loads.hidden = !this.stairs;
    if (this.stairs && !this.arena) this.stairCount = meta.course.boxes.length - 1;
    this.height.title = this.arena?.explore
      ? "落脚高度相对初始平台，向上为正"
      : this.arena
        ? "落脚高度相对中央平台，向上为正"
        : "当前目标踏面相对起点的高度，向上为正";
    if (this.acp) setText(this.fixed.querySelector("b"), `(${meters(x)}, ${meters(y)}) m`);
    for (const button of this.gait.children) {
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.gait === (this.planning ?? meta.gait ?? "classic")),
      );
    }
    this.fit();
    const hasGap = this.arena?.legs?.some((leg) => leg.kind === "gap") || this.arena?.active === "gap";
    const arenaEvents = hasGap ? ["turn", "walk", "jump", "done"] : ["turn", "walk", "done"];
    const events = this.planning
      ? [...footEvents]
      : this.arena
        ? arenaEvents
        : this.course
          ? courseEvents
          : flatEvents;
    if (this.arena?.explore) events.splice(-1, 0, "curve");
    if (this.planning && this.arena) events.splice(-1, 0, "stride");
    this.events = events.map((key) => {
      const button = document.createElement("button");
      button.dataset.state = key;
      button.textContent = { done: "停稳", jump: "起跳", previous: "上一步", next: "下一步" }[key] ?? states[key];
      if (this.planning && key === "walk") button.textContent = "起步";
      return button;
    });
    this.nav.replaceChildren(...this.events);
    this.distance.title = `距目标 ${(tolerance * 100).toFixed(1)} cm 以内为到达范围`;
    this.summary();
    this.message();
    this.update({
      q: this.arena?.origin ?? this.arena?.legs?.[0]?.origin ?? [0, 0],
      nav: { state: this.course ? "survey" : "stand", yaw: 0 },
    });
  }

  summary(row, frames, dt) {
    if (this.panel.hidden) return;
    this.stepIndex = null;
    this.ready = Boolean(row);
    this.failure =
      row?.reason === "no_route"
        ? "未探测到可行通路"
        : row?.reason === "no_support"
          ? "缺少可落脚的支撑面"
          : "本程未通过";
    this.atFailure = false;
    this.flightTime = Number.isFinite(row?.flight_s) ? Math.round(row.flight_s * 1000) + " ms" : "—";
    this.measuredJump = cm(row?.jump_distance_m);
    // A second planner can restart its own step index at zero. The scrubber
    // still uses one chronological list, including the change of direction.
    const starts = [];
    let bend, stride;
    if ((this.planning || this.arena?.legs) && frames) {
      for (const [i, frame] of frames.entries()) {
        const leg = frame.course?.leg ?? 0;
        starts[leg] ??= i * dt;
        if (frame.course?.state === "curve") bend ??= i * dt;
        // The next survey can start in mid-stride on a continuous route.
        // The same swing must still have just one entry in the scrubber.
        this.stepOffsets[leg] ??= frame.course?.section > 0 ? this.stepOffsets[leg - 1] : this.stepTimes.length;
        const plan = frame.course?.footing;
        if (plan?.steps.length) {
          this.stepTimes[this.stepOffsets[leg] + plan.index] ??= i * dt;
          if (crossingStep(frame.course)) stride ??= i * dt;
        }
      }
    }
    for (const button of this.route.children) this.bookmark(button, starts[button.dataset.leg], row);
    if (this.stairs) {
      // These are measured loads from the evaluator, independent of the planned
      // swing sequence. Do not fill in an alternating pattern on a failed run.
      this.landings = (row?.stair_landings ?? []).map(({ t, side, level, leg = 0 }) => {
        const button = document.createElement("button");
        const stairs = this.arena?.legs?.[leg]?.stairs ?? this.arena?.stairs;
        const tread = this.arena
          ? stairs.indexOf(level) + 1
          : this.acp.kind === "stairs_up"
            ? level
            : level === 0
              ? this.stairCount
              : level - 1;
        const foot = side ? "右" : "左";
        button.type = "button";
        button.onclick = () => this.seek(t);
        button.title = `第 ${tread} 级 · ${foot}脚承重 · ${t.toFixed(3)} s`;
        return { t, side, foot, tread, button, leg };
      });
      const group = this.loads.firstElementChild;
      group.replaceChildren(...this.landings.map((v) => v.button));
      if (!this.landings.length) group.textContent = row ? "无楼梯承重记录" : "等待承重记录";
    }
    if (this.course && row?.transitions?.stop != null) {
      const last = this.events.at(-1);
      last.dataset.state = "stop";
      last.textContent = "停步";
    } else if ((this.acp || this.arena) && row && !row.passed) {
      const last = this.events.at(-1);
      last.dataset.state = "end";
      last.textContent = "末帧";
    }
    this.lift = frames && !this.course ? middleLift(frames) : undefined;
    const bookmarks = {
      ...row?.transitions,
      lift: this.lift == null ? null : this.lift * dt,
      curve: bend,
      stride,
      walk: this.stepTimes[0] ?? row?.transitions?.walk ?? (this.arena ? row?.transitions?.goal : null),
      jump: this.acp && row?.transitions?.jump == null ? null : row?.takeoff_s,
      done: row?.passed ? row.last_s : null,
      end: row?.last_s,
    };
    for (const button of this.events) {
      const key = button.dataset.state;
      if (key === "curve" || key === "stride") button.hidden = bookmarks[key] == null;
      this.bookmark(button, bookmarks[key], row);
      if (key === "lift" && !button.disabled) button.title = `抬脚最高点 · ${bookmarks.lift.toFixed(3)} s`;
    }
  }

  bookmark(button, t, ready) {
    button.disabled = t == null;
    button.title = button.disabled ? (ready ? "本次未执行" : "等待仿真结果") : `定位到 ${t.toFixed(3)} s`;
    button.onclick = button.disabled ? null : () => this.seek(t);
  }

  update(frame, failed = false, time = 0) {
    if (this.panel.hidden) return;
    const legIndex = frame.course?.leg ?? 0;
    const leg = this.arena?.legs?.[legIndex];
    const explore = this.arena?.explore;
    if (explore) {
      this.map.update(leg, frame);
      if (this.atFailure !== failed) {
        this.atFailure = failed;
        this.message(failed ? this.failure : undefined);
      }
    }
    if (this.arena && !this.arena.active) {
      setText(this.state, "请选择目标");
      setText(this.compact, "");
      this.panel.classList.remove("near", "airborne");
      return;
    }
    const [x, y] = frame.q;
    const dx = this.goal.x - x;
    const dy = this.goal.y - y;
    const { bearing, yaw, state } = frame.nav ?? {};
    const stride = frame.course?.skill === "gap_stride";
    const crossing = crossingStep(frame.course);
    const remaining = leg ? Math.hypot(dx, dy) : (frame.nav?.remaining ?? Math.hypot(dx, dy));
    for (const button of this.route.children) {
      const i = Number(button.dataset.leg);
      const active = i === legIndex;
      if (explore) {
        setHidden(button, i > legIndex && !this.ready);
        const label = i <= legIndex ? button.dataset.name : "";
        setText(button, active || this.route.children.length <= 3 ? label : "");
        if (button.getAttribute("aria-label") !== `第 ${i + 1} 段 ${label}`)
          button.setAttribute("aria-label", `第 ${i + 1} 段 ${label}`);
      }
      if (button.hasAttribute("aria-current") !== active) {
        if (active) button.setAttribute("aria-current", "step");
        else button.removeAttribute("aria-current");
      }
    }
    const onStairs = this.stairs && ((!explore && !leg) || !!leg?.stairs?.length);
    if (this.planning) {
      const { index = 0, steps = [] } = frame.course?.footing ?? {};
      const hasPlan = leg?.rolling || stride || plannerFor(leg?.kind);
      setHidden(this.target, (explore || !!leg) && !hasPlan);
      setHidden(this.height, !onStairs);
      setHidden(this.loads, !onStairs);
      const next = steps[0];
      const [ox, oy, oz] = leg?.origin ?? [0, 0, 0];
      let px = next?.[1],
        py = next?.[2];
      if (next && this.arena) {
        const heading = leg?.yaw ?? this.arena.yaw;
        const c = Math.cos(heading),
          s = Math.sin(heading);
        [px, py] = [ox + c * px - s * py, oy + s * px + c * py];
      }
      setText(
        this.target.firstElementChild,
        next ? `第 ${index + 1} 步 · ${next[0] ? "右脚" : "左脚"}` : `已走 ${index} 步`,
      );
      setText(
        this.target.lastElementChild,
        next ? `(${meters(px)}, ${meters(py)}) m` : state === "survey" ? "规划中" : "—",
      );
      if (onStairs) {
        const z = oz + next?.[3];
        setText(
          this.height.firstElementChild,
          Number.isFinite(z) ? (z >= 0.0005 ? "+" : "") + cm(z) + " cm" : "—",
        );
        for (const { t, side, foot, tread, button, leg } of this.landings) {
          setHidden(button, leg !== legIndex);
          const loaded = time + 1e-6 >= t;
          setText(button, loaded ? foot : String(tread));
          const mark = loaded ? String(side) : "";
          if (button.dataset.side !== mark) button.dataset.side = mark;
        }
      }
      // Between planners, point "next" at the first step of the upcoming leg.
      const current = (this.stepOffsets[legIndex] ?? 0) + index;
      const following = next ? current + 1 : current;
      if (this.stepIndex !== current || this.followingStep !== following) {
        this.stepIndex = current;
        this.followingStep = following;
        this.target.dataset.side = next?.[0] ?? "";
        this.bookmark(this.events[1], this.stepTimes[current - 1], this.ready);
        this.bookmark(this.events[2], this.stepTimes[following], this.ready);
      }
    }
    if (!this.course) {
      const side = swingSide(frame);
      const name = side == null ? "" : side ? "右" : "左";
      setText(this.swingHeight.firstElementChild, name ? name + "脚抬高" : "抬脚高度");
      setText(this.swingHeight.lastElementChild, name ? cm(Math.max(0, frame.sole[side][2])) + " cm" : "—");
      setText(this.swingKnee.firstElementChild, name ? name + "膝屈曲" : "膝关节屈曲");
      setText(this.swingKnee.lastElementChild, name ? degrees(Math.abs(frame.q[side ? 16 : 10])) + "°" : "—");
    }
    const near = !failed && remaining <= this.goal.tolerance;
    const activeStage = crossing ? "stride" : this.lift != null && this.lift === frame.sample ? "lift" : state;
    for (const button of this.events) {
      const active = button.dataset.state === activeStage;
      if (button.hasAttribute("aria-current") === active) continue;
      if (active) button.setAttribute("aria-current", "step");
      else button.removeAttribute("aria-current");
    }
    const delta = Math.atan2(dy, dx) - yaw;
    const angle = degrees(bearing ?? Math.atan2(Math.sin(delta), Math.cos(delta)));
    this.panel.classList.toggle("near", near);
    const airborne = this.course && time > 0 && frame.airborne && !(this.planning && state === "survey");
    this.panel.classList.toggle("airborne", Boolean(airborne));
    let activity = explore && state === "done" && !near ? "中途停稳" : (states[state] ?? "");
    if (state === "curve") activity = "弧线转弯";
    if (crossing) activity = "跨步过沟";
    if (onStairs && (state === "walk" || state === "goal")) {
      const change = frame.course?.footing?.rise ?? 0;
      activity = Math.abs(change) > 0.02 ? (change > 0 ? "上楼" : "下楼") : remaining > 0.65 ? "行进" : "接近终点";
    }
    setText(
      this.state,
      failed && state !== "stop"
        ? "未通过"
        : airborne
          ? "双脚腾空"
          : near && state === "done"
            ? "已到达"
            : activity,
    );
    const jumping = this.course && state === "jump";
    const plan = frame.course?.jump_plan;
    const showDistance = jumping && !!plan;
    const width = frame.course?.commit?.width ?? plan?.width;
    const stepping = stride && Number.isFinite(width);
    setHidden(this.crossing, !jumping && !stepping);
    setHidden(this.jumpDistance, !showDistance);
    setHidden(this.bearing.parentElement, !!this.acp || !!this.arena || showDistance);
    if (jumping || stepping) {
      const label = stepping ? "跨步 · 沟宽" : "沟宽 / 腾空";
      if (this.crossing.firstChild.nodeValue !== label) {
        this.crossing.firstChild.nodeValue = label;
        this.crossing.title = stepping ? "跨步前深度图测得的沟宽" : "起跳前的测量与本次连续腾空时长";
      }
      const gap = Number.isFinite(width) ? cm(width) + " cm" : "—";
      setText(this.flight, stepping ? gap : gap + " / " + this.flightTime);
      if (showDistance) setText(this.jumpValues, `${cm(plan.distance)} / ${this.measuredJump} cm`);
    }
    setText(this.position, `(${meters(x)}, ${meters(y)}) m`);
    setText(this.distance, remaining.toFixed(3) + " m");
    this.compactValue =
      this.planning && frame.course?.footing?.steps.length
        ? this.target.firstElementChild.textContent
        : meters(remaining) + " m";
    setText(this.compact, this.compactValue);
    setText(
      this.bearing,
      near || !Number.isFinite(angle)
        ? "—"
        : angle === 0
          ? "0°"
          : (angle > 0 ? "左 " : "右 ") + Math.abs(angle) + "°",
    );
  }
}
