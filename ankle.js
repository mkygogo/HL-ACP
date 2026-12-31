const degrees = (rad) => (rad * 180) / Math.PI;
const angle = (rad, digits = 1) => {
  if (!Number.isFinite(rad)) return "—";
  const n = degrees(rad);
  return (Math.abs(n) < 0.5 * 10 ** -digits ? 0 : n).toFixed(digits) + "°";
};

export function ankleView(seek) {
  const stage = document.getElementById("stage");
  const panel = document.createElement("aside");
  panel.id = "ankle";
  panel.hidden = true;
  panel.innerHTML = `
    <style>
      #ankle {
        position:absolute; top:61px; right:18px; width:clamp(196px,28%,232px);
        max-width:calc(100% - 28px); max-height:calc(100% - 122px); overflow:auto;
        border:1px solid #41556a; border-radius:8px; background:#101b28ed;
        font-size:12px; color:#cbd9e6; scrollbar-width:thin;
      }
      #ankle:has([aria-expanded="false"]) { width:auto }
      #ankle button { width:100%; height:31px; color:#e3edf7; gap:8px }
      #ankle button svg { color:var(--mint); width:15px; height:15px }
      #ankle button[aria-expanded]::after {
        content:""; width:6px; height:6px; border:solid #9eb3c8;
        border-width:1px 1px 0 0; transform:translateY(2px) rotate(-45deg);
      }
      #ankle [aria-expanded="false"]::after { transform:translateY(-2px) rotate(135deg) }
      #ankle button span { margin-right:auto }
      #ankle button strong { font-size:11px; font-weight:500 }
      #ankleBody { padding:0 9px 6px }
      #ankle table { width:100%; border-collapse:collapse; font-size:11px; text-align:right }
      #ankle th, #ankle td { font-weight:400; padding:3px 0 }
      #ankle th:first-child { text-align:left; color:#b2c6d8 }
      #ankle th:nth-child(2) { color:var(--left) }
      #ankle th:nth-child(3) { color:var(--right) }
      #ankle td { font:12px var(--mono); color:#e4edf7; width:33% }
      #ankle .margin td { color:var(--mint) }
      #ankle .margin td.near { color:var(--right) }
      #ankle .margin td.over, #ankle.over button strong, #ankle.over button svg { color:#ff8b86 }
      #ankle.over { border-color:#e97574 }
      #ankle .base { border-top:1px solid #304153 }
      #ankle .base td, #ankle .base th { padding-top:6px }
      #ankle .jump { border-top:1px solid #304153; padding:0; font-size:11px; height:26px; color:#b2c6d8 }
      #ankle .jump b { margin-left:auto; color:var(--mint); font:12px var(--mono) }
      #ankle .jump b.over { color:#ff8b86 }
      #ankle .jump::after { content:"↗"; color:#90a9c1 }
      @media (max-width:1110px) { #ankle { top:55px; right:11px } }
      @media (max-width:700px) { #ankle { top:44px; right:8px; max-height:calc(100% - 90px) } }
    </style>
    <button type="button" aria-controls="ankleBody" aria-expanded="true">
      <svg viewBox="0 0 18 18" stroke="currentColor" stroke-width="1.6" fill="none">
        <path d="M4 2 8 11.5M10 13h7M10 5a8 8 0 0 1 5 5"/>
        <circle cx="8" cy="13" r="2"/>
      </svg>
      <span>踝关节</span><strong></strong>
    </button>
    <div id="ankleBody">
      <table aria-label="踝关节与足部状态">
        <thead><tr><th></th><th scope="col">左脚</th><th scope="col">右脚</th></tr></thead>
        <tbody>
          <tr><th scope="row">踝俯仰</th><td>—</td><td>—</td></tr>
          <tr class="margin" title="距最近限位的角度，低于 2° 标橙，越限标红"><th scope="row">俯仰余量</th><td>—</td><td>—</td></tr>
          <tr><th scope="row">踝侧倾</th><td>—</td><td>—</td></tr>
          <tr class="margin" title="距最近限位的角度，低于 2° 标橙，越限标红"><th scope="row">侧倾余量</th><td>—</td><td>—</td></tr>
          <tr class="base" title="脚掌相对水平面的俯仰角，正值表示脚尖朝下"><th scope="row">脚掌俯仰</th><td>—</td><td>—</td></tr>
          <tr title="世界坐标系下基座原点的高度"><th scope="row">骨盆高度</th><td colspan="2">—</td></tr>
        </tbody>
      </table>
      <button type="button" class="jump" hidden>最小踝余量<b></b></button>
      <button type="button" class="jump" hidden>过沿净空估计<b></b></button>
    </div>`;
  stage.append(panel);
  const button = panel.querySelector("button");
  const alarm = panel.querySelector("strong");
  const body = panel.querySelector("#ankleBody");
  const [pitch, pitchGap, roll, rollGap, sole, base] = panel.querySelectorAll("tbody tr");
  const jumps = panel.querySelectorAll(".jump");
  let compact, joints;

  function expand(open) {
    button.setAttribute("aria-expanded", String(open));
    body.hidden = !open;
  }
  button.onclick = () => expand(body.hidden);
  new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect;
    const small = width < 620 || height < 345;
    if (small !== compact) expand(!small);
    compact = small;
  }).observe(stage);

  function configure(meta) {
    panel.hidden = !meta.stairs?.length;
    if (panel.hidden) return;
    for (const jump of jumps) jump.hidden = true;
    alarm.textContent = "";
    panel.classList.remove("over");
    for (const cell of body.querySelectorAll("td")) {
      cell.textContent = "—";
      cell.className = "";
    }
    joints = [
      ["pitch", pitch, pitchGap],
      ["roll", roll, rollGap],
    ].flatMap(([axis, value, margin]) =>
      ["left", "right"].map((side, i) => {
        const index = meta.joints.indexOf(side + "_ankle_" + axis + "_joint");
        const [lo, hi] = meta.jointRanges[index];
        const cell = value.cells[i + 1];
        cell.title = `关节范围 ${angle(lo, 2)} ～ ${angle(hi, 2)}`;
        return { index: index + 7, lo, hi, cell, gapCell: margin.cells[i + 1] };
      }),
    );
  }

  function show(frame) {
    if (panel.hidden) return;
    let over = false;
    for (const { index, lo, hi, cell, gapCell } of joints) {
      const q = frame.q[index];
      const gap = Math.min(q - lo, hi - q);
      cell.textContent = angle(q, 2);
      gapCell.textContent = gap < 0 && degrees(gap) > -0.005 ? "<0°" : angle(gap, 2);
      gapCell.className = gap < 0 ? "over" : degrees(gap) < 2 ? "near" : "";
      if (gap < 0) over = true;
    }
    for (const [side, pitch] of frame.footPitch.entries()) {
      sole.cells[side + 1].textContent = angle(pitch);
    }
    base.cells[1].textContent = frame.q[2].toFixed(3) + " m";
    panel.classList.toggle("over", over);
    alarm.textContent = over ? "越限" : "";
  }

  function summary(row, dt) {
    if (panel.hidden) return;
    const gap = Math.min(...row.ankle_pitch_margin_deg, ...row.ankle_roll_margin_deg);
    function link(button, t, label, over) {
      if (t == null) return;
      button.hidden = false;
      button.title = `跳到 ${t.toFixed(3)} s 附近的采样帧`;
      const value = button.querySelector("b");
      value.textContent = label;
      value.classList.toggle("over", over);
      button.onclick = () => seek(Math.round(t / dt));
    }
    link(jumps[0], row.min_ankle_margin_s, gap.toFixed(2) + "°", gap < 0);
    const heel = "min_heel_clearance_s" in row;
    const clearance = heel ? row.min_heel_clearance_m : row.min_toe_clearance_m;
    jumps[1].firstChild.textContent = heel ? "脚跟过沿估计" : "过沿净空估计";
    link(
      jumps[1],
      heel ? row.min_heel_clearance_s : row.min_toe_clearance_s,
      (clearance * 1000).toFixed(1) + " mm",
      clearance < 0,
    );
  }

  return { configure, show, summary };
}
