const points = [
  { name: "Point A", area: "North District", time: "08:00", status: "Available" },
  { name: "Point B", area: "Central District", time: "10:30", status: "Unavailable" },
  { name: "Point C", area: "South District", time: "13:00", status: "Available" }
];

const list = document.getElementById("list");
const empty = document.getElementById("empty");
const search = document.getElementById("search");
const form = document.getElementById("form");

function addText(parent, tag, text) {
  const element = document.createElement(tag);
  element.textContent = text;
  parent.appendChild(element);
  return element;
}

function showPoints() {
  const query = search.value.trim().toLowerCase();
  const results = points.filter(point =>
    (point.name + " " + point.area).toLowerCase().includes(query)
  );

  list.replaceChildren();
  empty.hidden = results.length > 0;

  results.forEach(point => {
    const card = document.createElement("article");
    card.className = "card";
    addText(card, "h2", point.name);
    addText(card, "p", "Area: " + point.area);
    addText(card, "p", "Truck arrival: " + point.time);
    const badge = addText(card, "span", point.status);
    badge.className = "badge " + point.status.toLowerCase();
    list.appendChild(card);
  });
}

search.addEventListener("input", showPoints);

form.addEventListener("submit", event => {
  event.preventDefault();

  const name = document.getElementById("name").value.trim();
  const area = document.getElementById("area").value.trim();
  if (!name || !area) return;

  points.push({
    name: name,
    area: area,
    time: document.getElementById("time").value,
    status: document.getElementById("status").value
  });

  form.reset();
  search.value = "";
  showPoints();
});

showPoints();
