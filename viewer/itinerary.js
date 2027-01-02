// Each key identifies the full history leading to a saved destination.
// For example, LM starts at L with the survey from A → L still in memory.
const trips = new Map([
  ["tour", ["Full circuit", "LMCNGD"]],
  ["jump", ["Gap out and back", "LBA"]],
  ["stones", ["Stones to narrow gap", "IAE"]],
  ["ladder", ["58° Ladder climb", "J"]],
  ["mantle", ["76 cm Ledge climb", "K"]],
]);
const stops = {
  A: "Start", B: "Beam", C: "Planks", D: "North", E: "Narrow gap",
  F: "West", G: "West roof", H: "Descent", I: "Stones", J: "Ladder base",
  K: "Ledge base", L: "18 cm jump", M: "East", N: "East roof",
};
for (const [letter, label] of Object.entries(stops)) {
  if (letter !== "A") trips.set(letter, [letter + " · " + label, letter + "A"]);
}

export function itinerary(params, openStop) {
  const route = document.getElementById("route");
  const layout = document.getElementById("layout");
  const strip = document.getElementById("trip");
  const skill = params.get("skill");
  const climb = skill === "ladder" || skill === "mantle";
  const variant = params.get("variant");
  const requested = params.get("route");
  // Preserve links shared before the circuit was added.
  const legacy = !variant && (climb || /^[B-K]$/.test(requested));
  const map = variant === "1" ? "1" : variant === "0" || legacy ? "0" : "all";
  const circuit = map === "all";
  layout.value = map;
  if (circuit) {
    route.replaceChildren(...Array.from(trips, ([id, [title]]) => new Option(title, id)));
  } else if (map === "1") route.options[0].text = "G · High Platform";
  const desired = climb ? (circuit ? skill : skill === "ladder" ? "J" : "K") : requested;
  const id = [...route.options].some((option) => option.value === desired) ? desired : route.options[0].value;
  route.value = id;
  const path = circuit ? trips.get(id)[1] : id;
  const keys = [...path].map((letter, i) => {
    if (!circuit) return id + map;
    return "all/" + (path.length === 1 ? id : path.slice(0, i + 1));
  });
  const initial = Math.max(0, path.indexOf(params.get("stop") || ""));
  const buttons = [];
  if (path.length > 1) {
    strip.hidden = false;
    document.body.classList.add("has-trip");
    document.getElementById("tripTitle").textContent = path.length === 2 ? "Round trip" : "From A";
    for (const [i, letter] of [...path].entries()) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.stop = letter;
      const from = i ? path[i - 1] : "A";
      const label = letter === "A" ? "Return" : stops[letter];
      button.title = from + " → " + letter + " · " + label;
      button.setAttribute("aria-label", button.title);
      button.textContent = letter;
      const span = document.createElement("span");
      span.textContent = label;
      button.append(span);
      button.onclick = () => openStop(i);
      buttons.push(button);
      strip.append(button);
    }
  }
  function navigate(destination) {
    const url = new URL(location.href);
    for (const param of ["skill", "t", "mode", "stop"]) url.searchParams.delete(param);
    url.searchParams.set("route", destination);
    url.searchParams.set("variant", layout.value);
    location.assign(url);
  }
  layout.onchange = () => navigate(layout.value === "all" ? "tour" : /^[B-K]$/.test(id) ? id : "G");
  route.add(new Option("58° · Compare three climbs ↗", "ajian-trio"));
  route.add(new Option("Compare ladders · 50°–65° ↗", "ajian-incline"));
  route.onchange = () => {
    if (route.value === "ajian-trio") location.assign("ajian.html?clip=trio");
    else if (route.value === "ajian-incline") location.assign("ajian.html?clip=incline");
    else navigate(route.value);
  };
  window.addEventListener("pageshow", () => {
    route.value = id;
    layout.value = map;
  });
  return {
    initial, keys,
    select(letter, skill) {
      const destination = circuit && skill ? skill : letter;
      if (destination === "A" || destination === id) document.getElementById("rerun").click();
      else navigate(destination);
    },
    mark(index, url) {
      if (!index) url.searchParams.delete("stop");
      else url.searchParams.set("stop", path[index]);
      buttons.forEach((button, i) => {
        button.classList.toggle("passed", i < index);
        if (index === i) button.setAttribute("aria-current", "step");
        else button.removeAttribute("aria-current");
      });
    },
  };
}
