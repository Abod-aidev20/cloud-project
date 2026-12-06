const sample = [
  { id: 1, type: "lesson", subject: "Math", title: "Fractions", text: "A fraction shows a part of a whole. Read the examples, then try the exercises.", due: "", done: false, platformId: null },
  { id: 2, type: "lesson", subject: "Science", title: "The Water Cycle", text: "Water evaporates, forms clouds, and falls again as rain.", due: "", done: false, platformId: null },
  { id: 3, type: "lesson", subject: "English", title: "Simple Present", text: "We use the simple present for habits and facts. Example: She reads every day.", due: "", done: false, platformId: null },
  { id: 4, type: "assignment", subject: "Math", title: "Fractions worksheet", text: "Solve exercises 1 to 10 in your notebook.", due: "2026-12-10", done: false, platformId: null },
  { id: 5, type: "assignment", subject: "Science", title: "Water cycle drawing", text: "Draw and label the water cycle.", due: "2026-12-12", done: false, platformId: null }
];

const tabs = document.querySelectorAll(".tab");
const sections = document.querySelectorAll("main section");
const status = document.getElementById("status");
const message = document.getElementById("message");
const search = document.getElementById("search");
const form = document.getElementById("form");
const formTitle = document.getElementById("formTitle");
const cancel = document.getElementById("cancel");
const type = document.getElementById("type");
const platform = document.getElementById("platform");
const subject = document.getElementById("subject");
const title = document.getElementById("title");
const text = document.getElementById("text");
const dueBox = document.getElementById("dueBox");
const due = document.getElementById("due");
const platformForm = document.getElementById("platformForm");
const platformName = document.getElementById("platformName");
const platformType = document.getElementById("platformType");
const platformLink = document.getElementById("platformLink");

let items = load();
let platforms = read("platforms") || [];
let editingId = null;
let lastTab = "lessons";
let timer;

function read(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch (e) {
    return null;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {}
}

function load() {
  const saved = read("items");
  if (!saved) return sample.map(item => ({ ...item }));
  saved.forEach((item, index) => {
    if (!item.id) item.id = index + 1;
  });
  return saved;
}

function save() {
  write("items", items);
}

function addItem(data) {
  const id = items.reduce((max, item) => Math.max(max, item.id), 0) + 1;
  items.push({ id: id, ...data, done: false });
  save();
}

function updateItem(id, data) {
  Object.assign(items.find(item => item.id === id), data);
  save();
}

function deleteItem(id) {
  items = items.filter(item => item.id !== id);
  save();
}

function addPlatform(data) {
  const id = platforms.reduce((max, item) => Math.max(max, item.id), 0) + 1;
  platforms.push({ id: id, ...data });
  write("platforms", platforms);
}

function deletePlatform(id) {
  platforms = platforms.filter(item => item.id !== id);
  items.forEach(item => {
    if (item.platformId === id) item.platformId = null;
  });
  write("platforms", platforms);
  save();
}

function platformOf(item) {
  return platforms.find(entry => entry.id === item.platformId);
}

function secureLink(value) {
  try {
    return new URL(value).protocol === "https:";
  } catch (e) {
    return false;
  }
}

function addText(parent, tag, content) {
  const element = document.createElement(tag);
  element.textContent = content;
  parent.appendChild(element);
  return element;
}

function notify(content, failed) {
  message.textContent = content;
  message.classList.toggle("error", Boolean(failed));
  clearTimeout(timer);
  timer = setTimeout(() => message.textContent = "", 2500);
}

function show(name) {
  if (name !== "add" && name !== "platforms") lastTab = name;
  tabs.forEach(tab => tab.classList.toggle("active", tab.dataset.tab === name));
  sections.forEach(section => section.hidden = section.id !== name);
  search.hidden = name === "add" || name === "platforms";
}

function updateDue() {
  dueBox.hidden = type.value !== "assignment";
  due.required = !dueBox.hidden;
}

function startEdit(item) {
  editingId = item.id;
  formTitle.textContent = "Edit content";
  cancel.hidden = false;
  type.value = item.type;
  platform.value = item.platformId || "";
  subject.value = item.subject;
  title.value = item.title;
  text.value = item.text;
  due.value = item.due;
  updateDue();
  show("add");
}

function stopEdit() {
  editingId = null;
  formTitle.textContent = "Add content";
  cancel.hidden = true;
  form.reset();
  updateDue();
}

function makeCard(item) {
  const card = document.createElement("article");
  card.classList.toggle("done", item.done);
  const source = platformOf(item);
  addText(card, "small", source ? source.name + " · " + item.subject : item.subject);
  addText(card, "h2", item.title);
  addText(card, "p", item.text);
  if (item.type === "assignment" && item.due) addText(card, "small", "Due: " + item.due);

  const actions = document.createElement("div");
  actions.className = "actions";

  if (item.type === "assignment") {
    const label = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = item.done;
    box.addEventListener("change", () => {
      updateItem(item.id, { done: box.checked });
      render();
    });
    label.append(box, "Done");
    actions.appendChild(label);
  }

  const edit = addText(actions, "button", "Edit");
  edit.addEventListener("click", () => startEdit(item));

  const remove = addText(actions, "button", "Delete");
  remove.className = "danger";
  remove.addEventListener("click", () => {
    if (!confirm("Delete \"" + item.title + "\"?")) return;
    deleteItem(item.id);
    render();
    notify("Deleted");
  });

  card.appendChild(actions);
  return card;
}

function makePlatformCard(entry) {
  const card = document.createElement("article");
  addText(card, "small", entry.type);
  addText(card, "h2", entry.name);

  const link = addText(card, "a", "Open platform");
  link.href = entry.link;
  link.target = "_blank";
  link.rel = "noopener noreferrer";

  addText(card, "p", "Not synced yet").className = "note";

  const actions = document.createElement("div");
  actions.className = "actions";
  const remove = addText(actions, "button", "Delete");
  remove.className = "danger";
  remove.addEventListener("click", () => {
    if (!confirm("Remove \"" + entry.name + "\"? Your content stays.")) return;
    deletePlatform(entry.id);
    render();
    notify("Platform removed");
  });
  card.appendChild(actions);
  return card;
}

function render() {
  const query = search.value.trim().toLowerCase();
  const lists = {
    lesson: document.getElementById("lessons"),
    assignment: document.getElementById("assignments")
  };
  lists.lesson.replaceChildren();
  lists.assignment.replaceChildren();

  items.slice().reverse().forEach(item => {
    const words = (item.subject + " " + item.title + " " + item.text).toLowerCase();
    if (words.includes(query)) lists[item.type].appendChild(makeCard(item));
  });

  Object.values(lists).forEach(list => {
    if (!list.children.length) addText(list, "p", query ? "No results." : "Nothing here yet.").className = "empty";
  });

  const platformList = document.getElementById("platformList");
  platformList.replaceChildren();
  platforms.forEach(entry => platformList.appendChild(makePlatformCard(entry)));
  if (!platforms.length) addText(platformList, "p", "No platforms linked yet.").className = "empty";

  const selected = platform.value;
  platform.replaceChildren(new Option("None", ""));
  platforms.forEach(entry => platform.appendChild(new Option(entry.name, entry.id)));
  platform.value = selected;
}

function updateStatus() {
  status.textContent = navigator.onLine ? "Online" : "Offline: showing saved content";
  status.classList.toggle("offline", !navigator.onLine);
}

tabs.forEach(tab => tab.addEventListener("click", () => {
  if (tab.dataset.tab === "add" && editingId !== null) stopEdit();
  show(tab.dataset.tab);
}));

type.addEventListener("change", updateDue);
search.addEventListener("input", render);

cancel.addEventListener("click", () => {
  stopEdit();
  show(lastTab);
});

form.addEventListener("submit", event => {
  event.preventDefault();

  const data = {
    type: type.value,
    subject: subject.value.trim(),
    title: title.value.trim(),
    text: text.value.trim(),
    due: type.value === "assignment" ? due.value : "",
    platformId: platform.value ? Number(platform.value) : null
  };

  if (editingId !== null) {
    updateItem(editingId, data);
    notify("Changes saved");
  } else {
    addItem(data);
    notify("Saved");
  }

  stopEdit();
  search.value = "";
  render();
  show(data.type === "assignment" ? "assignments" : "lessons");
});

platformForm.addEventListener("submit", event => {
  event.preventDefault();

  const link = platformLink.value.trim();
  if (!secureLink(link)) {
    notify("Use a secure link that starts with https://", true);
    return;
  }

  addPlatform({ name: platformName.value.trim(), type: platformType.value, link: link });
  platformForm.reset();
  render();
  notify("Platform added");
});

window.addEventListener("online", updateStatus);
window.addEventListener("offline", updateStatus);

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

updateStatus();
render();
