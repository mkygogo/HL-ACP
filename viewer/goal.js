import { SurveyMap } from "./map.js";

const states = {
  jump: "Jumping", stand: "Ready", turn: "Turning", curve: "Turning", stride: "Crossing",
  walk: "Walking", brake: "Slowing", done: "Stopped", survey: "Scanning",
  up: "Ascending", down: "Descending", goal: "Approaching", stop: "Stopped",
};
const terrainNames = {flat: "Level", stairs_up: "Stairs up", stairs_down: "Stairs down", gap: "Gap", stepping_stones: "Stones", balance_beam: "Beam", pallets: "Planks"};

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

const meters = (v) => (Math.abs(v) < 0.005 ? "0.00" : v.toFixed(2));
const cm = (v) => (Number.isFinite(v) ? (100 * v).toFixed(1) : "—");

function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

function setHidden(node, hidden) {
  if (node.hidden !== hidden) node.hidden = hidden;
}

export class GoalPanel {
  constructor(seek) {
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
        <span id="goalTitle">Goal</span><small>m</small><span id="goalCompact"></span><strong id="goalState"></strong>
      </button>
      <div id="goalBody">
        <section id="arenaViews" role="group" aria-label="Camera presets" hidden>
          <button type="button" data-view="top">Overview</button>
          <button type="button" data-view="oblique">Follow</button>
        </section>
        <p id="goalHint" role="status"></p>
        <section id="arenaRoute" role="group" aria-label="Route segments" hidden></section>
        <div class="remaining">To goal<b id="goalDistance"></b></div>
        <div id="footTarget" title="Planned foot center in world coordinates (m)" hidden><span></span><b></b></div>
        <div id="footHeight" title="Target tread height above A" hidden>Step height<b></b></div>
        <div id="stairLoads" title="Select a tread to see when the foot took the load" hidden>Contact<span role="group" aria-label="Stair contacts"></span></div>
        <div title="Horizontal position of the robot base">Position<b id="goalPosition"></b></div>
        <nav aria-label="Movement bookmarks"></nav>
      </div>`;
    stage.append(panel);
    this.panel = panel;

    this.target = panel.querySelector("#footTarget");
    this.height = panel.querySelector("#footHeight");
    this.loads = panel.querySelector("#stairLoads");
    this.nav = panel.querySelector("nav");
    this.seek = seek;
    this.state = panel.querySelector("#goalState");
    this.hint = panel.querySelector("#goalHint");
    this.position = panel.querySelector("#goalPosition");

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
      button.dataset.name = terrainNames[leg.kind] ?? "Survey";
      button.hidden = true;
      button.disabled = true;
    } else {
      const name = this.arena.zones.find((pad) => pad.kind === leg.kind)?.label ?? "Level";
      button.textContent = leg.reverse ? `${name} return` : name;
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
    const { tolerance } = this.goal;
    setText(this.panel.querySelector("#goalTitle"), "Platform " + this.arena.active);
    setText(this.panel.querySelector("small"), this.arena ? "XY · m" : "m");
    this.panel.querySelector("small").hidden = !!this.acp;
    this.description = "Route " + (this.arena.departure ?? "A") + " → " + this.arena.active;
    this.fit();
    const events = ["walk", "previous", "next", "curve", "done"];
    this.events = events.map((key) => {
      const button = document.createElement("button");
      button.dataset.state = key;
      button.textContent = { done: "End", curve: "Turn", previous: "Prev", next: "Next" }[key] ?? states[key];
      if (this.planning && key === "walk") button.textContent = "Start";
      return button;
    });
    this.nav.replaceChildren(...this.events);
    this.distance.title = `Goal radius ${(tolerance * 100).toFixed(1)} cm`;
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
        ? "No path found"
        : row?.reason === "no_support"
          ? "No foothold"
          : "Run failed";
    this.atFailure = false;
    // A second planner can restart its own step index at zero. The scrubber
    // still uses one chronological list, including the change of direction.
    const starts = [];
    let bend;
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
        const foot = side ? "R" : "L";
        button.type = "button";
        button.onclick = () => this.seek(t);
        button.title = `Stair ${tread} · ${foot} foot contact · ${t.toFixed(3)} s`;
        return { t, side, foot, tread, button, leg };
      });
      const group = this.loads.firstElementChild;
      group.replaceChildren(...this.landings.map((v) => v.button));
      if (!this.landings.length) group.textContent = row ? "None" : "Loading…";
    }
    const bookmarks = { walk: this.stepTimes[0], curve: bend, done: row?.last_s };
    for (const button of this.events) {
      const key = button.dataset.state;
      if (key === "curve" || key === "stride") button.hidden = bookmarks[key] == null;
      this.bookmark(button, bookmarks[key], row);
    }
  }

  bookmark(button, t, ready) {
    button.disabled = t == null;
    button.title = button.disabled ? (ready ? "Unavailable" : "Loading…") : `Seek to ${t.toFixed(3)} s`;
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
      setText(this.state, "No goal");
      setText(this.compact, "");
      this.panel.classList.remove("near", "airborne");
      return;
    }
    const [x, y] = frame.q;
    const dx = this.goal.x - x;
    const dy = this.goal.y - y;
    const { state } = frame.nav ?? {};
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
        if (button.getAttribute("aria-label") !== `Leg ${i + 1} ${label}`)
          button.setAttribute("aria-label", `Leg ${i + 1} ${label}`);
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
        next ? `Step ${index + 1} · ${next[0] ? "R" : "L"}` : `${index} steps`,
      );
      setText(
        this.target.lastElementChild,
        next ? `(${meters(px)}, ${meters(py)}) m` : state === "survey" ? "Planning" : "—",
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
    const near = !failed && remaining <= this.goal.tolerance;
    const activeStage = state;
    for (const button of this.events) {
      const active = button.dataset.state === activeStage;
      if (button.hasAttribute("aria-current") === active) continue;
      if (active) button.setAttribute("aria-current", "step");
      else button.removeAttribute("aria-current");
    }
    this.panel.classList.toggle("near", near);
    const airborne = this.course && time > 0 && frame.airborne && !(this.planning && state === "survey");
    this.panel.classList.toggle("airborne", Boolean(airborne));
    let activity = explore && state === "done" && !near ? "Stopped" : (states[state] ?? "");
    if (state === "curve") activity = "Turning";
    if (crossing) activity = "Crossing";
    if (onStairs && (state === "walk" || state === "goal")) {
      const change = frame.course?.footing?.rise ?? 0;
      activity = Math.abs(change) > 0.02 ? (change > 0 ? "Ascending" : "Descending") : remaining > 0.65 ? "Walking" : "Approaching";
    }
    setText(
      this.state,
      failed && state !== "stop"
        ? "Failed"
        : airborne
          ? "Airborne"
          : near && state === "done"
            ? "Arrived"
            : activity,
    );
    setText(this.position, `(${meters(x)}, ${meters(y)}) m`);
    setText(this.distance, remaining.toFixed(3) + " m");
    this.compactValue =
      this.planning && frame.course?.footing?.steps.length
        ? this.target.firstElementChild.textContent
        : meters(remaining) + " m";
    setText(this.compact, this.compactValue);
  }
}
