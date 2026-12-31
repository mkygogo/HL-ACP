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
export function depthView() {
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
      </svg>Depth camera<time title="Capture time"></time>
    </button>
    <div id="depthBody">
      <canvas width="160" height="96" aria-label="Axial depth image" title="Dark lines mark abrupt increases in depth"></canvas>
      <div class="range" title="Range 0.10–4.00 m. Black pixels have no depth reading.">
        ≤0.75 m<i></i>≥2.60 m
      </div>
      <div class="summary"><span></span><b></b></div>
      <div class="measure"></div>
      <div class="plan" hidden></div>
      <div class="preview" title="Planned foot heights for the next three steps, in cm above the start" hidden><span></span><span></span><span></span></div>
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
  const ctx = panel.querySelector("canvas").getContext("2d");
  const image = ctx.createImageData(160, 96);
  const pixels = new Uint32Array(image.data.buffer);
  const colors = depthColors();
  let current, drawn, compact, planning, legs;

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
    current = drawn = undefined;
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
    heading.textContent = "Terrain";
    summary.textContent = "Scanning…";
    measure.title = "Support surfaces and planned steps from the depth camera";
    measure.textContent = "";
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
      let name = preview.hidden ? "Surfaces" : "Treads";
      const patches = footing?.patches?.length ?? 0;
      let label = patches + (patches === 1 ? " patch" : " patches");
      if (stride && state !== "curve") {
        name = "Gap width";
        label = commit ? cm(commit.width) : "Measuring";
      } else if (leg?.rolling) {
        name = "Footsteps";
        label = state === "curve" ? "Turning" : arc ? "Walking" : "Planning";
        if (state === "done") label = "Stopped";
      }
      if (heading.textContent !== name) heading.textContent = name;
      if (!plan.hidden) plan.hidden = true;
      const details =
        `Step ${footing?.index ?? 0} · Planned ${footing?.steps.length ?? 0}` +
        (preview.hidden ? "" : arc ? " · Yaw" : " · Height (cm)");
      if (summary.textContent !== label) summary.textContent = label;
      if (measure.textContent !== details) measure.textContent = details;
      if (!preview.hidden) {
        const title = arc ? "Planned foot angles for the next three steps, counterclockwise from the X axis" : heightTitle;
        if (preview.title !== title) preview.title = title;
        for (let i = 0; i < preview.children.length; i++) {
          const cell = preview.children[i];
          const [side, , , z, yaw] = footing?.steps[i] ?? [];
          const angle = arc ? Math.round(((yaw + leg.yaw) * 180) / Math.PI) : null;
          const value = arc
            ? Number.isFinite(angle) && (((angle % 360) + 360) % 360) + "°"
            : Number.isFinite(z) && (100 * z).toFixed(1);
          const text = value ? (side ? "R " : "L ") + value : "—";
          if (cell.textContent !== text) {
            cell.textContent = text;
            cell.dataset.side = side ?? "";
          }
        }
      }
      draw();
      return;
    }
    heading.textContent = "Terrain";
    summary.textContent = "Level";
    measure.textContent = "";
    draw();
  }
  return { configure, show };
}
