// Fixed colour scale across the whole replay, independent of terrain geometry.
const palette = ["#ffe77d", "#7de0a0", "#21b5ae", "#3774b1", "#44357b"];
const near = 750,
  far = 2600;

function depthColors() {
  const ramp = document.createElement("canvas");
  ramp.width = far - near + 1;
  ramp.height = 1;
  const ctx = ramp.getContext("2d");
  const gradient = ctx.createLinearGradient(0, 0, ramp.width, 0);
  palette.forEach((color, i) => gradient.addColorStop(i / (palette.length - 1), color));
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, ramp.width, 1);
  return new Uint32Array(ctx.getImageData(0, 0, ramp.width, 1).data.buffer);
}

const cm = (x) => (Number.isFinite(x) ? (Math.round(1000 * x) / 10).toFixed(1) + " cm" : "—");
const terrainLabels = { flat: "平地", unknown: "暂不可测", gap: "沟槽", up: "上行台阶", down: "下行台阶" };

export function depthView(seek) {
  const stage = document.getElementById("stage");
  const panel = document.createElement("aside");
  panel.id = "depth";
  panel.hidden = true;
  panel.innerHTML = `
    <style>
      #depth {
        position:absolute; top:61px; left:20px; width:clamp(196px,28%,232px);
        max-width:calc(100% - 28px); max-height:calc(100% - 122px); overflow:auto;
        border:1px solid #41556a; border-radius:8px; background:#101b28ed;
        font-size:12px; color:#cbd9e6; scrollbar-width:thin;
      }
      #depth:has([aria-expanded="false"]) { width:auto }
      #depth button { width:100%; height:31px; color:#e3edf7; gap:8px }
      #depth button svg { color:var(--mint); width:15px; height:15px }
      #depth time { margin-left:auto; font:11px var(--mono); color:#a7bccf }
      #depth button::after {
        content:""; width:6px; height:6px; border:solid #9eb3c8;
        border-width:1px 1px 0 0; transform:translateY(2px) rotate(-45deg);
      }
      #depth [aria-expanded="false"]::after { transform:translateY(-2px) rotate(135deg) }
      #depth [aria-expanded="false"] time { display:none }
      #depthBody { padding:0 9px 8px }
      #depth canvas { display:block; width:100%; border-radius:3px; background:#0b111b; image-rendering:pixelated }
      #depth .range, #depth .summary { display:flex; align-items:center; gap:6px }
      #depth .range { font:10px/25px var(--mono); color:#b2c6d8 }
      #depth .range i { height:4px; flex:1; border-radius:2px; background:linear-gradient(to right, ${palette.join(",")}) }
      #depth .summary { justify-content:space-between; border-top:1px solid #304153; padding:6px 0 3px }
      #depth .summary b { font-weight:500; color:var(--mint) }
      #depth .measure, #depth .plan { font-size:11px; color:#b2c6d8; font-variant-numeric:tabular-nums }
      #depth .plan { margin-top:3px; color:#e3edf7 }
      #depth .preview { display:flex; gap:4px; margin-top:5px }
      #depth .preview span {
        flex:1; padding:4px 0; text-align:center; border-radius:4px;
        background:#233548; color:#8095a9; font:11px var(--sans, sans-serif); font-variant-numeric:tabular-nums;
      }
      #depth .preview [data-side="0"] { color:#87c3ff; background:#193a58 }
      #depth .preview [data-side="1"] { color:#ffb575; background:#4a3324 }
      #depth .route { margin-top:8px; display:flex; gap:3px }
      #depth .route input {
        flex:1; min-width:0; padding:4px 0; border:0; border-top:2px solid #526980;
        background:#203041; color:#bdccdb; font:inherit; font-size:11px; cursor:pointer;
      }
      #depth .route input:hover:enabled { background:#30475d; color:white }
      #depth .route input:disabled { cursor:default; opacity:.52 }
      #depth .route input[aria-current] { color:var(--mint); background:#173936; border-color:currentColor }
      #depth .route input[data-state="stop"] { color:#ff8b86; border-color:currentColor }
      #depth:is(.moving, .course), #depth:is(.moving, .course) #depthBody { display:flex; flex-direction:column; min-height:0 }
      #depth:is(.moving, .course) button { flex:none }
      #depth:is(.moving, .course) canvas { min-height:58px; object-fit:contain }
      @media (max-width:1110px) { #depth { top:55px; left:14px } }
      @media (max-width:700px) { #depth { top:44px; left:9px; max-height:calc(100% - 90px) } }
      @media (max-width:700px) and (max-height:828px) {
        #depth.moving canvas { min-height:48px }
        #depth.moving .range { display:none }
        #depth.moving .route { margin-top:4px }
        #depth.moving .summary { padding-top:3px }
      }
    </style>
    <button type="button" aria-controls="depthBody" aria-expanded="true">
      <svg viewBox="0 0 18 18" stroke="currentColor" stroke-width="1.6" fill="none">
        <path d="M2 6V2h4M12 2h4v4m0 6v4h-4m-6 0H2v-4M2 9h14"/>
      </svg>深度图<time title="深度采样时刻"></time>
    </button>
    <div id="depthBody">
      <canvas width="160" height="96" aria-label="实时轴向深度图" title="深色细线标出沿图像向下深度突增的位置"></canvas>
      <div class="range" title="量程 0.10–4.00 m，色带两端饱和，黑色表示无效值">
        ≤0.75 m<i></i>≥2.60 m
      </div>
      <div class="summary"><span></span><b></b></div>
      <div class="measure"></div>
      <div class="plan" hidden></div>
      <div class="preview" title="当前和后续两步的计划落脚高度，相对起点，单位厘米" hidden><span></span><span></span><span></span></div>
      <nav class="route" aria-label="跳转到步态阶段" hidden>
        <input type="button" data-state="walk" value="平地" />
        <input type="button" data-state="align" value="调步" />
        <input type="button" data-state="climb" value="上楼" />
        <input type="button" data-state="done" value="收步" />
      </nav>
    </div>`;
  stage.append(panel);
  const button = panel.querySelector("button");
  const body = panel.querySelector("#depthBody");
  const time = panel.querySelector("time");
  const heading = panel.querySelector(".summary span");
  const summary = panel.querySelector("b");
  const measure = panel.querySelector(".measure");
  const plan = panel.querySelector(".plan");
  const preview = panel.querySelector(".preview");
  const heightTitle = preview.title;
  const route = panel.querySelector(".route");
  const stages = [...route.querySelectorAll("input")];
  const ctx = panel.querySelector("canvas").getContext("2d");
  const image = ctx.createImageData(160, 96);
  const pixels = new Uint32Array(image.data.buffer);
  const colors = depthColors();
  let current, drawn, compact, active, dt, planning, legs;

  function draw() {
    if (!current || body.hidden) return;
    const stamp = current.depth && Number.isFinite(current.depthTime) ? current.depthTime.toFixed(3) + " s" : "—";
    if (time.textContent !== stamp) time.textContent = stamp;
    if (drawn === current.depth) return;
    drawn = current.depth;
    const raw = atob(drawn || "");
    if (raw.length === pixels.length * 2) {
      const at = (i) => raw.charCodeAt(2 * i) | (raw.charCodeAt(2 * i + 1) << 8);
      for (let i = 0; i < pixels.length; i++) {
        const mm = at(i);
        pixels[i] = mm ? colors[Math.min(far, Math.max(near, mm)) - near] : 0;
        // Mark positive depth jumps down a column. No mesh edges or labels enter this view.
        if (i >= 160 && at(i - 160) > 0 && mm - at(i - 160) > 10) pixels[i] = colors[colors.length - 1];
      }
    } else pixels.fill(0);
    ctx.putImageData(image, 0, 0);
  }

  function expand(open) {
    button.setAttribute("aria-expanded", String(open));
    body.hidden = !open;
    if (open) draw();
  }
  button.onclick = () => expand(body.hidden);
  const angle = document.getElementById("angle");
  function fit() {
    const { clientWidth: width, clientHeight: height } = stage;
    const overhead = panel.classList.contains("course") && angle.value === "top";
    const small =
      (overhead && panel.classList.contains("arena")) || width < 620 || height < (overhead ? 530 : 345);
    if (small !== compact) expand(!small);
    compact = small;
  }
  new ResizeObserver(fit).observe(stage);
  angle.addEventListener("change", fit);

  function configure(meta) {
    panel.hidden = !meta.stairs?.length && !meta.course;
    current = drawn = active = undefined;
    ctx.clearRect(0, 0, 160, 96);
    time.textContent = "—";
    const moving = meta.version === "approach";
    planning = Boolean(meta.footholds);
    legs = meta.course?.arena?.legs;
    preview.hidden = !meta.stair_steps;
    panel.classList.toggle("moving", moving);
    panel.classList.toggle("course", Boolean(meta.course));
    panel.classList.toggle("arena", Boolean(meta.course?.arena));
    fit();
    heading.textContent = meta.stair_steps
      ? "深度踏面"
      : planning
        ? "深度支撑面"
        : meta.course
          ? "前方地形"
          : moving
            ? "可见台阶"
            : meta.version === "descend"
              ? "首帧估计 · 下行"
              : "首帧估计";
    summary.textContent = "未识别";
    measure.title = moving ? "支撑脚中心至下一级前缘的距离" : "起始双脚中心至第一级前缘的距离";
    plan.title = meta.course
      ? "退距是起跳前双脚中心到近侧沟沿的距离。跳距是起跳至落地的足底中心水平位移。"
      : "计划落脚点相对支撑脚的位置，并脚时步长和高差为零";
    measure.textContent = plan.textContent = "";
    if (planning) measure.title = "深度图识别的水平支撑面和当前步序，含可见的平地部分";
    route.hidden = plan.hidden = !moving;
    if (!moving) return;
    dt = meta.dt;
    const last = stages.at(-1);
    last.dataset.state = "done";
    last.value = "收步";
    for (const stage of stages) {
      stage.disabled = true;
      stage.onclick = null;
      stage.removeAttribute("aria-current");
      stage.removeAttribute("title");
    }
  }

  // Bookmark measured transitions as the stream arrives, independently of playback and seeking.
  function record({ state }, index) {
    const stage = state === "stop" ? stages.at(-1) : stages.find((s) => s.dataset.state === state);
    if (!stage?.disabled) return;
    if (state === "stop") {
      stage.dataset.state = state;
      stage.value = "停步";
    }
    stage.disabled = false;
    stage.title = `跳至${stage.value} · ${(index * dt).toFixed(3)} s`;
    stage.onclick = () => seek(index);
  }
  function show(frame) {
    if (panel.hidden) return;
    current = frame;
    const leg = legs?.[frame.course.leg];
    const stride = frame.course?.skill === "gap_stride";
    const arc = Boolean(leg?.rolling && frame.course?.footing?.arc);
    const supports = leg ? stride || leg.rolling || (leg.kind !== "gap" && leg.kind !== "flat") : planning;
    if (leg) preview.hidden = !leg.stairs.length && !arc;
    if (supports) {
      const { footing, commit, state } = frame.course;
      let name = preview.hidden ? "深度支撑面" : "深度踏面";
      let label = `${footing?.patches?.length ?? 0} 块`;
      if (stride && state !== "curve") {
        name = "跨步过沟";
        label = commit ? cm(commit.width) : "测量中";
      } else if (leg?.rolling) {
        name = "连续落脚";
        label = state === "curve" ? "弧线转弯" : arc ? "行进中" : "规划中";
        if (state === "done") label = "已停稳";
      }
      if (heading.textContent !== name) heading.textContent = name;
      if (!plan.hidden) plan.hidden = true;
      const details =
        `已走 ${footing?.index ?? 0} 步 · 计划 ${footing?.steps.length ?? 0} 步` +
        (preview.hidden ? "" : arc ? " · 脚尖朝向" : " · 高度 cm");
      if (summary.textContent !== label) summary.textContent = label;
      if (measure.textContent !== details) measure.textContent = details;
      if (!preview.hidden) {
        const title = arc ? "当前和后续两步的计划脚尖朝向，世界 X 正向为 0°，逆时针为正" : heightTitle;
        if (preview.title !== title) preview.title = title;
        for (let i = 0; i < preview.children.length; i++) {
          const cell = preview.children[i];
          const [side, , , z, yaw] = footing?.steps[i] ?? [];
          const angle = arc ? Math.round(((yaw + leg.yaw) * 180) / Math.PI) : null;
          const value = arc
            ? Number.isFinite(angle) && (((angle % 360) + 360) % 360) + "°"
            : Number.isFinite(z) && (100 * z).toFixed(1);
          const text = value ? (side ? "右 " : "左 ") + value : "—";
          if (cell.textContent !== text) {
            cell.textContent = text;
            cell.dataset.side = side ?? "";
          }
        }
      }
      draw();
      return;
    }
    if (frame.course) {
      if (heading.textContent !== "前方地形") heading.textContent = "前方地形";
      const { view, jump_plan: jump, state } = frame.course;
      const { kind, edge, rise, count, width } = view ?? { kind: "unknown" };
      const airborne = frame.airborne && state === "jump";
      const label = airborne ? "双脚腾空" : terrainLabels[kind];
      const title = airborne ? "腾空时没有支撑脚可用作深度参考" : "深度图测得的下一道边缘，相对支撑脚中心";
      const details = airborne
        ? `起跳前测得沟宽 ${cm(frame.course.commit?.width ?? jump?.width)}`
        : kind === "gap"
          ? `前缘 ${cm(edge)} · 沟宽 ${cm(width)}`
          : count
            ? `前缘 ${cm(edge)} · ${count} 级 × ${cm(Math.abs(rise))}`
            : kind === "flat"
              ? "视野内无明显高差"
              : "等待有效地面参考";
      if (summary.textContent !== label) summary.textContent = label;
      if (measure.title !== title) measure.title = title;
      if (measure.textContent !== details) measure.textContent = details;
      const hidePlan = !jump || (state !== "walk" && state !== "jump");
      if (plan.hidden !== hidePlan) plan.hidden = hidePlan;
      if (!hidePlan) {
        const text = `起跳退距 ${cm(jump.setback)} · 跳距 ${cm(jump.distance)}`;
        if (plan.textContent !== text) plan.textContent = text;
      }
      draw();
      return;
    }
    const r = frame.route;
    const est = r ?? frame.estimate;
    const label = est?.count ? `${est.count} 级 × ${cm(Math.abs(est.rise))}` : r ? "0 级" : "未识别";
    const pitch = r || est?.tread ? ` · 踏深 ${cm(est.tread)}` : "";
    const details = est ? `前缘 ${cm(r ? r.distance : est.edge)}${pitch}` : "";
    if (summary.textContent !== label) summary.textContent = label;
    if (measure.textContent !== details) measure.textContent = details;
    if (r) {
      const stride = `步长 ${cm(r.dx)} · 高差 ${cm(r.dz)}`;
      if (plan.textContent !== stride) plan.textContent = stride;
      if (active !== r.state) {
        active = r.state;
        for (const stage of stages) {
          if (stage.dataset.state === active) stage.setAttribute("aria-current", "step");
          else stage.removeAttribute("aria-current");
        }
      }
    }
    draw();
  }
  return { configure, show, record };
}
