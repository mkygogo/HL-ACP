// Draw only what the robot has measured. The simulator's terrain and destination
// pads never enter this view. X is right and Y is up, as in the overhead camera.
const low = "#5082dd",
  level = "#35b29d",
  high = "#efbe63";
const elevation = (() => {
  const strip = document.createElement("canvas");
  strip.width = 201;
  strip.height = 1;
  const ctx = strip.getContext("2d");
  const ramp = ctx.createLinearGradient(0, 0, 201, 0);
  [low, level, high].forEach((color, i) => ramp.addColorStop(i / 2, color));
  ctx.fillStyle = ramp;
  ctx.fillRect(0, 0, 201, 1);
  const rgb = ctx.getImageData(0, 0, 201, 1).data;
  return Array.from({ length: 201 }, (_, i) => "rgb(" + rgb.slice(i * 4, i * 4 + 3).join(",") + ")");
})();

function drawSurvey(canvas, survey, origin, goal, rolling) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (w <= 24 || h <= 24) return null;
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * ratio);
  canvas.height = Math.round(h * ratio);
  const ctx = canvas.getContext("2d");
  ctx.scale(ratio, ratio);
  const { resolution: step, cells, path } = survey;
  // Fit the current observation, never the extent of a future survey.
  let x0 = origin[0],
    x1 = x0,
    y0 = origin[1],
    y1 = y0;
  function include(x, y) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  for (const [i, j] of cells) include(i * step, j * step);
  for (const [x, y] of path) include(x, y);
  if (goal) include(goal.x, goal.y);
  const scale = Math.min((w - 24) / Math.max(3, x1 - x0), (h - 24) / Math.max(3, y1 - y0));
  const project = (x, y) => [w / 2 + (x - (x0 + x1) / 2) * scale, h / 2 - (y - (y0 + y1) / 2) * scale];
  const [cx, cy] = project(0, 0);
  ctx.fillStyle = "#1c2e40";
  for (let x = cx % scale; x < w; x += scale) ctx.fillRect(Math.floor(x), 0, 1, h);
  for (let y = cy % scale; y < h; y += scale) ctx.fillRect(0, Math.floor(y), w, 1);
  // Snap both sides to device pixel boundaries to avoid seams when adjacent
  // height cells are smaller than a CSS pixel.
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const size = scale * step * ratio;
  for (const [i, j, z] of cells) {
    const left = cx * ratio + (i - 0.5) * size,
      top = cy * ratio - (j + 0.5) * size;
    ctx.fillStyle = z < -135 ? "#2b3b4d" : elevation[Math.max(0, Math.min(200, 100 + Math.round(z)))];
    const x = Math.round(left),
      y = Math.round(top);
    ctx.fillRect(x, y, Math.max(1, Math.round(left + size) - x), Math.max(1, Math.round(top + size) - y));
  }
  ctx.restore();
  if (path.length) {
    ctx.beginPath();
    // A rolling route includes the complete sampled bend in every leg.
    // Linking it to this leg's origin would draw a spurious shortcut.
    ctx.moveTo(...project(...(rolling ? path[0] : origin)));
    for (const point of path) ctx.lineTo(...project(...point));
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#10202daf";
    ctx.lineWidth = 3.5;
    ctx.stroke();
    ctx.strokeStyle = "#efffff";
    ctx.setLineDash([4, 2]);
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.setLineDash([]);
    for (const point of rolling ? [path[0], path.at(-1)] : path) {
      ctx.beginPath();
      ctx.arc(...project(...point), 2.3, 0, 2 * Math.PI);
      ctx.fillStyle = "#efffff";
      ctx.fill();
    }
  }
  if (goal) {
    const [x, y] = project(goal.x, goal.y);
    ctx.beginPath();
    ctx.arc(x, y, 5.3, 0, 2 * Math.PI);
    ctx.strokeStyle = "#171f2e";
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.strokeStyle = "#ffd270";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 2.4, 0, 2 * Math.PI);
    ctx.fillStyle = "#ffbf4f";
    ctx.fill();
  }
  ctx.fillStyle = "#afc3d8";
  ctx.fillRect(7, h - 7, scale, 1);
  ctx.font = "10px sans-serif";
  ctx.fillText("1 m", 7, h - 10);
  return project;
}

export class SurveyMap {
  constructor(stage, goalButton) {
    const depth = document.getElementById("depth");
    const camera = document.getElementById("angle");
    const rail = document.createElement("div");
    rail.id = "surveyRail";
    rail.hidden = true;
    rail.innerHTML = `
      <aside id="survey" aria-label="Elevation map">
        <button type="button" aria-expanded="true" aria-controls="surveyBody">
          <svg aria-hidden="true" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linejoin="round">
            <path d="M1.5 4 6 2l6 2 4.5-2v12L12 16l-6-2-4.5 2zM6 2v12m6-10v12"/>
          </svg>Elevation map<output></output>
        </button>
        <div id="surveyBody">
          <div id="surveyArea" title="The arrow tracks RP1. The yellow ring marks the goal and the dashed line shows the planned route.">
            <canvas aria-label="Measured elevations. X points right and Y points up."></canvas>
            <svg aria-hidden="true" width="20" height="20" viewBox="-10 -10 20 20" hidden>
              <path d="M9 0 -7 -7 -4 0 -7 7z" fill="#fff" stroke="#071824" stroke-width="1.8" stroke-linejoin="round"/>
            </svg>
          </div>
          <div id="surveyKey" title="Measured elevation from −1 m to +1 m">
            Low<i></i>High<span></span>
          </div>
        </div>
      </aside>`;
    stage.append(rail);
    const panel = rail.querySelector("#survey");
    const button = panel.querySelector("button");
    const body = panel.querySelector("#surveyBody");
    this.canvas = panel.querySelector("canvas");
    this.marker = panel.querySelector("#surveyArea svg");
    this.count = panel.querySelector("output");
    this.note = panel.querySelector("#surveyKey span");
    this.rail = rail;
    const depthButton = depth.querySelector("button");
    const opened = (b) => b.getAttribute("aria-expanded") === "true";
    const toggle = (on) => {
      button.setAttribute("aria-expanded", String(on));
      body.hidden = !on;
      if (on && this.single && opened(depthButton)) depthButton.click();
      this.visible = on;
    };
    button.onclick = () => {
      if (stage.clientWidth < 480 && body.hidden && opened(goalButton)) goalButton.click();
      toggle(body.hidden);
    };
    depthButton.addEventListener("click", () => {
      if (!rail.hidden && this.single && opened(depthButton)) toggle(false);
    });
    goalButton.addEventListener("click", () => {
      if (!rail.hidden && stage.clientWidth < 480 && opened(goalButton)) toggle(false);
    });
    let layout;
    this.fit = () => {
      if (rail.hidden) return;
      const w = stage.clientWidth,
        h = stage.clientHeight;
      const top = camera.value === "top";
      const compact = w < (top ? 760 : 670) || h < 420;
      this.single = compact || h < 530;
      const next = [top, compact, this.single].join();
      if (layout !== next) toggle(!compact);
      layout = next;
    };
    this.setActive = (on) => {
      if (on === !rail.hidden) return;
      layout = null;
      rail.hidden = !on;
      if (on) rail.prepend(depth);
      else rail.before(depth);
    };
    new ResizeObserver(this.fit).observe(stage);
    new ResizeObserver(() => this.draw()).observe(this.canvas);
    camera.addEventListener("change", this.fit);
  }

  configure(arena, goal) {
    this.setActive(Boolean(arena?.explore));
    this.survey = arena?.legs?.[0]?.survey ?? null;
    this.rolling = Boolean(arena?.legs?.[0]?.rolling);
    this.arrival = false;
    this.point = null;
    this.project = null;
    this.goal = arena?.active ? goal : null;
    this.start = arena?.origin ?? [0, 0];
    this.origin = this.start;
    this.fit();
    this.draw();
  }

  draw() {
    if (!this.visible || this.rail.hidden) return;
    const data = this.survey;
    this.count.textContent = data ? `${data.explored.toLocaleString("en-US")} cells` : "";
    let note = "Scanning…";
    if (data) {
      if (!this.goal) note = "Mapped";
      else if (this.arrival) note = "Final scan";
      else if (!data.path.length) note = "No path yet";
      else if (this.rolling) note = "Walking";
      else note = data.frontier ? "Exploring" : "Planned";
    }
    this.note.textContent = note;
    this.project = data ? drawSurvey(this.canvas, data, this.origin, this.goal, this.rolling) : null;
    if (!data) this.canvas.getContext("2d").clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.drawMarker();
  }

  drawMarker() {
    const show = Boolean(this.project && this.point);
    this.marker.toggleAttribute("hidden", !show);
    if (!show) return;
    const [x, y] = this.project(...this.point);
    this.marker.style.transform = `translate(${x - 10}px,${y - 10}px) rotate(${-this.yaw}rad)`;
  }

  update(leg, frame) {
    if (this.rail.hidden) return;
    this.point = frame.nav?.estimate;
    this.yaw = frame.nav?.yaw ?? 0;
    const survey = frame.course?.survey ?? leg?.survey ?? null;
    if (survey !== this.survey) {
      this.survey = survey;
      this.arrival = Boolean(frame.course?.survey);
      this.rolling = Boolean(leg?.rolling && !this.arrival);
      this.origin = (this.arrival && this.point) || leg?.origin || this.start;
      this.draw();
    } else if (this.visible) this.drawMarker();
  }
}
