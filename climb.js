const $ = (id) => document.getElementById(id);

const slopes = new Map([
  ["ladder55", 55],
  ["ladder", 58],
  ["ladder62", 62],
  ["ladder68", 68],
]);
const fixtureOf = (mode) => mode?.replace(/_test$/, "");
export function isClimb(mode) {
  const fixture = fixtureOf(mode);
  return fixture === "mantle" || slopes.has(fixture);
}

// The waveform and the table refer to the same two wrists. A negative
// kinematic sample means overlap, while a negative force acts downwards.
export function timelineValues(frame) {
  return frame.climb ? frame.climb.values.slice(2, 4) : frame.normal;
}

export function activeLimb(physics, value) {
  return Number.isFinite(value) && (physics ? value > 1 : Math.abs(value) <= 5);
}

export function climbView(seek, switchMode) {
  const panel = $("climb");
  const toggle = $("climbToggle");
  const cells = [...panel.querySelectorAll("td")];
  const choices = [...panel.querySelectorAll("[data-track]")];
  const slope = $("climbSlope");
  const nav = panel.querySelector("nav");
  let climb, compact, dt;
  // Keep one pair of ladder modes in the menu, including on direct links.
  function selectSlope(mode) {
    const fixture = fixtureOf(mode);
    const angle = slopes.get(fixture);
    if (!angle) return;
    $("ladderFit").value = fixture;
    $("ladderFit").textContent = `斜梯 ${angle}° · 运动学参考`;
    $("ladderTest").value = fixture + "_test";
    $("ladderTest").textContent = `斜梯 ${angle}° · 物理仿真`;
    for (const button of slope.children) button.setAttribute("aria-pressed", String(button.value === fixture));
  }
  for (const [fixture, angle] of slopes) {
    const button = document.createElement("button");
    button.value = fixture;
    button.textContent = angle + "°";
    button.title = "切换到 " + angle + "° 斜梯";
    button.onclick = () => {
      if (button.getAttribute("aria-pressed") === "true") return;
      selectSlope(fixture);
      switchMode(fixture + (climb.physics ? "_test" : ""));
    };
    slope.append(button);
  }
  function expand(open) {
    toggle.setAttribute("aria-expanded", String(open));
    $("climbBody").hidden = !open;
  }
  toggle.onclick = () => expand($("climbBody").hidden);
  new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect;
    const small = width < 550 || height < 350;
    if (small !== compact) expand(!small);
    compact = small;
  }).observe($("stage"));
  function configure(meta) {
    climb = meta.climb;
    dt = meta.dt;
    panel.hidden = !climb;
    const markLabel = climb ? (climb.physics ? "高亮承重部位" : "高亮间隙在 ±5 mm 内的部位") : "显示承重区和足迹";
    $("marks").title = markLabel;
    $("marks").setAttribute("aria-label", climb ? markLabel : "足迹");
    const fit = climb && !climb.physics;
    $("modelSource").textContent = fit ? "运动学 · 24 DOF" : "MuJoCo · 24 DOF";
    $("targetLabel").textContent = climb ? "骨盆高度" : "指令速度";
    $("targetUnit").textContent = climb ? "m" : "m/s";
    $("effortLabel").textContent = fit ? "骨盆俯仰" : "力矩占比";
    $("effortUnit").textContent = fit ? "°" : "%";
    $("effortBox").title = fit ? "由基座四元数计算的俯仰角" : "本帧各路电机请求力矩相对上限的最大比例";
    $("signalLabel").textContent = climb ? (fit ? "手腕间隙 · mm" : "手腕竖直力 · N") : "足底载荷";
    $("leftLabel").textContent = climb ? "左腕" : "左脚";
    $("rightLabel").textContent = climb ? "右腕" : "右脚";
    if (!climb) return;
    const fixture = climb.fixture ?? climb.kind;
    slope.hidden = climb.kind !== "ladder";
    selectSlope(fixture);
    $("climbTitle").textContent = climb.kind === "ladder" ? "斜梯攀爬" : "高台攀爬";
    $("climbSource").textContent = fit ? "运动学" : "物理仿真";
    $("climbDescription").textContent = climb.description;
    $("climbUnits").textContent = fit ? "间隙 / mm" : "竖直力 / N";
    $("climbHint").textContent = fit ? "负值表示几何穿入，贴近不代表承重" : "向上为正，仿真接触力按部位合计";
    $("climbSummary").hidden = true;
    for (const button of choices) {
      const physics = button.dataset.track === "test";
      button.setAttribute("aria-pressed", String(physics === climb.physics));
      button.onclick = () => {
        if (physics !== climb.physics) switchMode(fixture + (physics ? "_test" : ""));
      };
    }
    nav.replaceChildren();
    for (const { label, t } of climb.marks) {
      const button = document.createElement("button");
      button.textContent = label;
      button.title = label + " · " + t.toFixed(3) + " s";
      button.onclick = () => seek(Math.ceil(t / dt - 1e-8) * dt);
      nav.append(button);
    }
  }

  function summary(row) {
    if (!climb) return;
    const summary = $("climbSummary");
    summary.hidden = !row.summary;
    summary.textContent = row.summary;
    summary.classList.toggle("warning", !row.passed);
  }

  function show(f, buffered) {
    if (!climb) return;
    cells.forEach((cell, i) => {
      const v = f.climb.values[i];
      if (v == null) {
        cell.textContent = "—";
        cell.className = "";
        return;
      }
      const text = (Math.abs(v) < 0.05 ? 0 : v).toFixed(1);
      if (cell.textContent !== text) cell.textContent = text;
      const active = activeLimb(climb.physics, v);
      const style = active ? "active" : !climb.physics && v < -5 ? "overlap" : "";
      if (cell.className !== style) cell.className = style;
    });
    const current = climb.marks.findIndex((mark) => mark.label === f.climb.stage);
    for (const [i, button] of [...nav.children].entries()) {
      const disabled = climb.marks[i].t > buffered + dt / 2;
      if (disabled !== button.disabled) button.disabled = disabled;
      if (i === current) {
        if (!button.hasAttribute("aria-current")) button.setAttribute("aria-current", "step");
      } else button.removeAttribute("aria-current");
    }
  }
  return { configure, show, summary, selectSlope };
}
