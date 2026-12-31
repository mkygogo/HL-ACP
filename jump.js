const cm = (m) => (Number.isFinite(m) ? (m * 100).toFixed(1) + " cm" : "—");
const events = [
  ["takeoff_s", "起跳"],
  ["apex_s", "最高"],
  ["landing_s", "落地"],
];

export class JumpPanel {
  constructor(seek) {
    const stage = document.getElementById("stage");
    const panel = document.createElement("aside");
    this.panel = panel;
    panel.id = "jump";
    panel.hidden = true;
    panel.innerHTML = `
      <button type="button" aria-expanded="true" aria-controls="jumpBody">
        <svg aria-hidden="true" viewBox="0 0 20 16" fill="none" stroke="currentColor" stroke-width="1.6">
          <path d="M2 13Q10 -8 18 13M14 12L18 13L19 9"/>
          <circle cx="2" cy="13" r="1.5"/>
        </svg>
        <span>跳跃</span><strong></strong>
      </button>
      <div id="jumpBody">
        <div class="duration">腾空时长<b></b></div>
        <div title="腾空时双脚最低点相对起跳面的最大高度">峰值净空<b></b></div>
        <div>足部前移<b></b></div>
        <div title="起跳前脚尖和落地后脚跟到障碍边缘的最小水平距离">边缘余量<b></b></div>
        <div title="触地后 250 ms 内双脚竖直载荷之和的最大值">落地峰值<b></b></div>
        <nav aria-label="跳转到跳跃关键帧"></nav>
      </div>`;
    stage.append(panel);
    const toggle = panel.querySelector("button");
    const body = panel.querySelector("#jumpBody");
    this.name = toggle.querySelector("span");
    this.status = toggle.querySelector("strong");
    this.values = body.querySelectorAll("b");
    this.buttons = events.map(([key, label]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.event = key;
      button.innerHTML = label + "<time></time>";
      button.onclick = () => seek(this.result[key]);
      body.querySelector("nav").append(button);
      return button;
    });

    function expand(open) {
      body.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
    }
    toggle.onclick = () => expand(body.hidden);
    let compact;
    new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      const small = width < 560 || height < 330;
      if (small !== compact) expand(!small);
      compact = small;
    }).observe(stage);
  }

  setRun(meta) {
    const course = meta.jump;
    this.panel.hidden = !course;
    if (!course) return;
    this.dt = meta.dt ?? 0.005;
    this.name.textContent =
      {
        gap: "沟宽 " + cm(course.width),
        bar: "杆高 " + cm(course.height),
        vertical: "原地跳",
      }[course.kind] ?? "跳跃";
    this.summary(meta.result);
    this.update({ airborne: false, t: 0 });
  }

  // As with the ankle panel, a streamed run receives final metrics at the end.
  summary(row) {
    if (this.panel.hidden) return;
    this.result = row ?? {};
    const [flight, peak, travel, margin, force] = this.values;
    force.textContent = Number.isFinite(this.result.landing_peak_n)
      ? Math.round(this.result.landing_peak_n) + " N"
      : "—";
    const { flight_s, peak_clearance_m, foot_travel_m, margin_m } = this.result;
    flight.textContent = Number.isFinite(flight_s) ? Math.round(1000 * flight_s) + " ms" : "—";
    peak.textContent = cm(peak_clearance_m);
    travel.textContent = cm(foot_travel_m);
    margin.parentElement.hidden = !Number.isFinite(margin_m);
    margin.textContent = cm(margin_m);
    margin.classList.toggle("over", margin_m < 0);
    this.buttons.forEach((button, i) => {
      const [key, label] = events[i];
      const time = this.result[key];
      button.disabled = !Number.isFinite(time);
      button.querySelector("time").textContent = button.disabled ? "—" : time.toFixed(3);
      button.title = button.disabled ? "等待仿真结果" : `跳至${label} · ${time.toFixed(3)} s`;
    });
  }

  update(frame, t = frame.t) {
    if (this.panel.hidden) return;
    const { landing_s } = this.result;
    const landed = Number.isFinite(landing_s) && t >= landing_s - this.dt / 2;
    const status = frame.airborne ? "腾空" : landed ? "已落地" : "支撑";
    if (this.status.textContent !== status) this.status.textContent = status;
    this.panel.classList.toggle("flying", Boolean(frame.airborne));
    this.buttons.forEach((button, i) => {
      const active = !button.disabled && Math.abs(t - this.result[events[i][0]]) < this.dt / 2;
      if (active) button.setAttribute("aria-current", "time");
      else button.removeAttribute("aria-current");
    });
  }
}
