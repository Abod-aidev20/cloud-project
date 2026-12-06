const sample = [
  { type: "lesson", subject: "Math", title: "Fractions", text: "A fraction shows a part of a whole. Read the examples, then try the exercises.", due: "", done: false },
  { type: "lesson", subject: "Science", title: "The Water Cycle", text: "Water evaporates, forms clouds, and falls again as rain.", due: "", done: false },
  { type: "lesson", subject: "English", title: "Simple Present", text: "We use the simple present for habits and facts. Example: She reads every day.", due: "", done: false },
  { type: "assignment", subject: "Math", title: "Fractions worksheet", text: "Solve exercises 1 to 10 in your notebook.", due: "2026-12-10", done: false },
  { type: "assignment", subject: "Science", title: "Water cycle drawing", text: "Draw and label the water cycle.", due: "2026-12-12", done: false }
];

const tabs = document.querySelectorAll(".tab");
const sections = document.querySelectorAll("main section");
const status = document.getElementById("status");
const form = document.getElementById("form");
const type = document.getElementById("type");
const dueBox = document.getElementById("dueBox");

let items = load();

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem("items"));
    if (saved) return saved;
  } catch (e) {}
  return sample.map(item => ({ ...item }));
}

function save() {
  try {
    localStorage.setItem("items", JSON.stringify(items));
  } catch (e) {}
}

function addText(parent, tag, text) {
  const element = document.createElement(tag);
  element.textContent = text;
  parent.appendChild(element);
  return element;
}

function show(name) {
  tabs.forEach(tab => tab.classList.toggle("active", tab.dataset.tab === name));
  sections.forEach(section => section.hidden = section.id !== name);
}

function render() {
  const lessons = document.getElementById("lessons");
  const assignments = document.getElementById("assignments");
  lessons.replaceChildren();
  assignments.replaceChildren();

  items.forEach(item => {
    const card = document.createElement("article");
    addText(card, "small", item.subject);
    addText(card, "h2", item.title);
    addText(card, "p", item.text);

    if (item.type === "assignment") {
      if (item.due) addText(card, "small", "Due: " + item.due);
      const label = document.createElement("label");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = item.done;
      box.addEventListener("change", () => {
        item.done = box.checked;
        save();
        render();
      });
      label.append(box, "Done");
      card.appendChild(label);
      card.classList.toggle("done", item.done);
      assignments.appendChild(card);
    } else {
      lessons.appendChild(card);
    }
  });

  [lessons, assignments].forEach(section => {
    if (!section.children.length) addText(section, "p", "Nothing here yet.").className = "empty";
  });
}

function updateStatus() {
  status.textContent = navigator.onLine ? "Online" : "Offline: showing saved content";
  status.classList.toggle("offline", !navigator.onLine);
}

tabs.forEach(tab => tab.addEventListener("click", () => show(tab.dataset.tab)));

type.addEventListener("change", () => {
  dueBox.hidden = type.value !== "assignment";
});

form.addEventListener("submit", event => {
  event.preventDefault();

  const item = {
    type: type.value,
    subject: document.getElementById("subject").value.trim(),
    title: document.getElementById("title").value.trim(),
    text: document.getElementById("text").value.trim(),
    due: document.getElementById("due").value,
    done: false
  };

  items.push(item);
  save();
  form.reset();
  dueBox.hidden = true;
  render();
  show(item.type === "assignment" ? "assignments" : "lessons");
});

window.addEventListener("online", updateStatus);
window.addEventListener("offline", updateStatus);

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

updateStatus();
render();
