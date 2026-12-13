const tabs = document.querySelectorAll(".tab");
const sections = document.querySelectorAll("main section");
const status = document.getElementById("status");
const account = document.getElementById("account");
const message = document.getElementById("message");
const search = document.getElementById("search");
const addTab = document.querySelector('.tab[data-tab="add"]');
const form = document.getElementById("form");
const formTitle = document.getElementById("formTitle");
const cancel = document.getElementById("cancel");
const submitButton = form.querySelector('button[type="submit"]');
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

let items = read("cache-items") || [];
let done = read("done") || {};
let platforms = read("platforms") || [];
let synced = read("synced") || [];
let alerts = read("alerts") || [];
let currentUser = null;
let loading = true;
let stale = false;
let lastLoad = 0;
let editingId = null;
let lastTab = "home";
let pushOn = read("push") === true;
let lastPushBody = "";
let settings = read("settings") || { steps: [48, 24, 6] };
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

async function api(method, path, body) {
  const options = { method: method, headers: {} };
  if (body) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const response = await fetch("/api" + path, options);
  if (response.status === 204) return null;

  let data = null;
  try {
    data = await response.json();
  } catch (e) {}

  if (!response.ok) {
    const error = new Error((data && data.error) || "Request failed");
    error.status = response.status;
    throw error;
  }
  return data;
}

function describe(error) {
  if (error.status === 401) return "Your session ended. Sign in again.";
  if (error.status === 403) return "You can only change your own items.";
  if (error.status) return error.message;
  return "Could not reach the server. Try again.";
}

function ensureOnline() {
  if (navigator.onLine) return true;
  notify("You are offline. Connect to the internet to make changes.", true);
  return false;
}

async function loadItems() {
  lastLoad = Date.now();
  try {
    const before = new Set(items.map(item => item.id));
    const hadCache = items.length > 0;
    items = await api("GET", "/items");
    write("cache-items", items);
    if (hadCache) {
      items.filter(item => !before.has(item.id) && !canChange(item))
        .slice(0, 5)
        .forEach(item => addAlert("new-" + item.id, "New " + item.type + ": " + item.title + " (" + item.subject + ")"));
    }
    stale = false;
  } catch (e) {
    stale = true;
  }
  loading = false;
  updateStatus();
  render();
  checkDeadlines();
}

async function loadAccount() {
  try {
    const response = await fetch("/.auth/me");
    const data = await response.json();
    const principal = data.clientPrincipal;
    currentUser = principal ? principal.userDetails : null;
  } catch (e) {
    return;
  }
  showAccount();
  addTab.hidden = !currentUser;
  renderAlerts();
  autoSync();
  if (!currentUser && !document.getElementById("add").hidden) show(lastTab);
  render();
}

function showAccount() {
  account.replaceChildren();
  if (!currentUser) {
    const link = addText(account, "a", "Sign in to add content");
    link.href = "/.auth/login/github?post_login_redirect_uri=/";
    return;
  }
  addText(account, "span", "Signed in as " + currentUser + " · ");
  const out = addText(account, "a", "Sign out");
  out.href = "/.auth/logout?post_logout_redirect_uri=/";
}

function canChange(item) {
  return Boolean(currentUser && item.ownerName && item.ownerName.toLowerCase() === currentUser.toLowerCase());
}

function addPlatform(data) {
  const id = platforms.reduce((max, item) => Math.max(max, item.id), 0) + 1;
  platforms.push({ id: id, ...data });
  write("platforms", platforms);
}

function deletePlatform(id) {
  platforms = platforms.filter(item => item.id !== id);
  synced = synced.filter(item => item.platformId !== id);
  write("platforms", platforms);
  write("synced", synced);
}

async function syncPlatform(entry, button, quiet) {
  if (!currentUser) return quiet ? null : notify("Sign in first to sync.", true);
  if (!navigator.onLine) return quiet ? null : ensureOnline();
  if (!secureLink(entry.calendar)) return quiet ? null : notify("Add your calendar link first (https).", true);

  if (button) button.disabled = true;
  try {
    const result = await api("POST", "/sync", { url: entry.calendar });
    const fresh = result.items.map(item => ({ ...item, platform: entry.name, platformId: entry.id }));
    const known = new Set(synced.filter(item => item.platformId === entry.id).map(item => item.id));
    const added = entry.lastSync ? fresh.filter(item => !known.has(item.id)).length : 0;
    synced = synced.filter(item => item.platformId !== entry.id).concat(fresh);
    entry.lastSync = new Date().toISOString();
    entry.count = fresh.length;
    write("synced", synced);
    write("platforms", platforms);
    render();
    if (added) {
      fresh.filter(item => !known.has(item.id)).slice(0, 5)
        .forEach(item => addAlert("new-" + item.id, "New from " + entry.name + ": " + item.title));
    }
    checkDeadlines();
    if (quiet && !added) return;
    notify(added ? added + " new item" + (added > 1 ? "s" : "") + " from " + entry.name : "Synced " + fresh.length + " items");
  } catch (error) {
    if (!quiet) notify(describe(error), true);
  } finally {
    if (button) button.disabled = false;
  }
}

async function autoSync() {
  if (!currentUser || !navigator.onLine) return;
  for (const entry of platforms) {
    const age = Date.now() - new Date(entry.lastSync || 0).getTime();
    if (secureLink(entry.calendar) && age > 15 * 60 * 1000) await syncPlatform(entry, null, true);
  }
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
  timer = setTimeout(() => message.textContent = "", 3500);
}

function saveAlerts() {
  alerts = alerts.slice(0, 50);
  write("alerts", alerts);
  renderAlerts();
}

function addAlert(id, content) {
  if (alerts.some(entry => entry.id === id)) return;
  alerts.unshift({ id: id, text: content, time: new Date().toISOString(), read: false });
  saveAlerts();
  systemNotice(content);
}

// Phone-friendly notification: goes through the service worker (new Notification() fails on Android).
async function systemNotice(content) {
  try {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    const options = { body: content, icon: "icon-192.png", badge: "icon-192.png" };
    const registration = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration() : null;
    if (registration) registration.showNotification("Learning Continuity", options);
    else new Notification("Learning Continuity", options);
  } catch (e) {}
}

function renderAlerts() {
  const unread = alerts.filter(entry => !entry.read).length;
  const badge = document.getElementById("badge");
  badge.textContent = unread > 9 ? "9+" : String(unread);
  badge.hidden = !unread;

  const list = document.getElementById("alertList");
  list.replaceChildren();
  alerts.forEach(entry => {
    const card = document.createElement("article");
    card.classList.toggle("unread", !entry.read);
    addText(card, "p", entry.text);
    addText(card, "small", new Date(entry.time).toLocaleString());
    list.appendChild(card);
  });
  if (!alerts.length) addText(list, "p", "No notifications yet.").className = "empty";

  document.querySelectorAll("#steps input").forEach(box => {
    box.checked = settings.steps.includes(Number(box.value));
  });
  const canPush = Boolean(currentUser) && "PushManager" in window && "serviceWorker" in navigator;
  document.getElementById("pushToggle").hidden = !canPush;
  document.getElementById("pushNote").hidden = !canPush;
  document.getElementById("pushToggle").textContent = pushOn ? "Turn off background alerts" : "Enable background alerts";
  document.getElementById("enableAlerts").hidden =
    !("Notification" in window) || Notification.permission !== "default";
}

function keyBytes(text) {
  const padded = (text + "=".repeat((4 - text.length % 4) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(padded), char => char.charCodeAt(0));
}

async function pushSync(force) {
  if (!pushOn || !currentUser || !navigator.onLine) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription) return;
    const deadlines = items.concat(synced)
      .filter(item => item.type === "assignment" && item.due && !done[item.id])
      .map(item => ({ id: item.id, title: item.title, due: item.due }));
    const body = { subscription: subscription.toJSON(), deadlines: deadlines, steps: settings.steps, tz: new Date().getTimezoneOffset() };
    const text = JSON.stringify(body);
    if (!force && text === lastPushBody) return;
    await api("POST", "/push/subscribe", body);
    lastPushBody = text;
  } catch (e) {}
}

async function togglePush() {
  const button = document.getElementById("pushToggle");
  button.disabled = true;
  try {
    const registration = await navigator.serviceWorker.ready;
    if (pushOn) {
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        await api("POST", "/push/unsubscribe", { endpoint: subscription.endpoint });
        await subscription.unsubscribe();
      }
      pushOn = false;
      write("push", false);
      notify("Background alerts are off");
    } else {
      if (!ensureOnline()) return;
      const permission = await Notification.requestPermission();
      if (permission !== "granted") return notify("Allow notifications to turn this on.", true);
      const { key } = await api("GET", "/push/key");
      const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
      pushOn = true;
      write("push", true);
      lastPushBody = "";
      await api("POST", "/push/subscribe", {
        subscription: subscription.toJSON(),
        deadlines: [], steps: settings.steps, tz: new Date().getTimezoneOffset()
      });
      await pushSync(true);
      notify("Background alerts are on");
    }
  } catch (error) {
    notify(error.status ? describe(error) : "Could not change background alerts on this device.", true);
  } finally {
    button.disabled = false;
    renderAlerts();
  }
}

// Reminders at 48, 24 and 6 hours before an unfinished assignment closes (end of the due day).
function checkDeadlines() {
  const now = Date.now();
  items.concat(synced).forEach(item => {
    if (item.type !== "assignment" || !item.due || done[item.id]) return;
    const end = new Date(item.due + "T23:59:00").getTime();
    const hours = (end - now) / 3600000;
    const steps = settings.steps.slice().sort((a, b) => a - b);
    const step = steps.find(value => hours <= value);
    if (isNaN(hours) || hours <= 0 || !step) return;
    addAlert("due-" + item.id + "-" + step, "Due in under " + step + " hours: " + item.title + " (" + item.subject + ")");
  });
  pushSync(false);
}

function show(name) {
  if (name !== "add" && name !== "platforms") lastTab = name;
  tabs.forEach(tab => tab.classList.toggle("active", tab.dataset.tab === name));
  sections.forEach(section => section.hidden = section.id !== name);
  search.hidden = name === "add" || name === "platforms" || name === "home";
}

function updateDue() {
  dueBox.hidden = type.value !== "assignment";
  due.required = !dueBox.hidden;
}

function fillPlatformSelect(selected) {
  platform.replaceChildren(new Option("None", ""));
  platforms.forEach(entry => platform.appendChild(new Option(entry.name, entry.name)));
  if (selected && !platforms.some(entry => entry.name === selected)) {
    platform.appendChild(new Option(selected, selected));
  }
  platform.value = selected || "";
}

function startEdit(item) {
  editingId = item.id;
  formTitle.textContent = "Edit content";
  cancel.hidden = false;
  type.value = item.type;
  type.disabled = true;
  fillPlatformSelect(item.platform);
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
  type.disabled = false;
  form.reset();
  updateDue();
}

async function removeItem(item) {
  if (!confirm("Delete \"" + item.title + "\"?")) return;
  if (!ensureOnline()) return;
  try {
    await api("DELETE", "/items/" + item.type + "/" + item.id);
    items = items.filter(entry => entry.id !== item.id);
    write("cache-items", items);
    render();
    notify("Deleted");
  } catch (error) {
    notify(describe(error), true);
  }
}

function makeCard(item) {
  const card = document.createElement("article");
  const finished = Boolean(done[item.id]);
  card.classList.toggle("done", finished);
  addText(card, "small", item.platform ? item.platform + " · " + item.subject : item.subject);
  addText(card, "h2", item.title);
  addText(card, "p", item.text);
  if (item.type === "assignment" && item.due) {
    const hours = (new Date(item.due + "T23:59:00").getTime() - Date.now()) / 3600000;
    const chip = addText(card, "small", "Due: " + item.due);
    chip.className = "due" + (hours < 0 ? " late" : hours <= 48 ? " soon" : "");
  }

  const actions = document.createElement("div");
  actions.className = "actions";

  if (item.type === "assignment") {
    const label = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = finished;
    box.addEventListener("change", () => {
      if (box.checked) done[item.id] = true;
      else delete done[item.id];
      write("done", done);
      pushSync(false);
      render();
    });
    label.append(box, "Done");
    actions.appendChild(label);
  }

  if (canChange(item)) {
    const edit = addText(actions, "button", "Edit");
    edit.addEventListener("click", () => startEdit(item));

    const remove = addText(actions, "button", "Delete");
    remove.className = "danger";
    remove.addEventListener("click", () => removeItem(item));
  }

  if (actions.children.length) card.appendChild(actions);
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

  addText(card, "p", entry.lastSync
    ? "Synced " + entry.count + " items · " + new Date(entry.lastSync).toLocaleString()
    : "Not synced yet").className = "note";

  const calendar = document.createElement("input");
  calendar.type = "url";
  calendar.placeholder = "Paste your calendar export link (https://)";
  calendar.value = entry.calendar || "";
  calendar.setAttribute("aria-label", "Calendar export link");
  calendar.addEventListener("change", () => {
    entry.calendar = calendar.value.trim();
    write("platforms", platforms);
  });
  card.appendChild(calendar);
  addText(card, "p", "The link works like a password. It stays on this device.").className = "note";

  const actions = document.createElement("div");
  actions.className = "actions";
  const syncButton = addText(actions, "button", "Sync now");
  syncButton.addEventListener("click", () => {
    entry.calendar = calendar.value.trim();
    write("platforms", platforms);
    syncPlatform(entry, syncButton);
  });
  const remove = addText(actions, "button", "Delete");
  remove.className = "danger";
  remove.addEventListener("click", () => {
    if (!confirm("Remove \"" + entry.name + "\"? Its synced items are removed from this device.")) return;
    deletePlatform(entry.id);
    render();
    notify("Platform removed");
  });
  card.appendChild(actions);
  return card;
}

function timeLeft(due) {
  const hours = (new Date(due + "T23:59:00").getTime() - Date.now()) / 3600000;
  if (isNaN(hours)) return "";
  if (hours < 0) return "overdue";
  if (hours < 1) return "less than 1 hour left";
  if (hours < 24) return Math.floor(hours) + " h left";
  const days = Math.floor(hours / 24);
  return days + (days === 1 ? " day left" : " days left");
}

function makeSummaryBox(parent, number, label) {
  const box = document.createElement("div");
  addText(box, "strong", String(number));
  addText(box, "span", label);
  parent.appendChild(box);
}

function renderHome() {
  const home = document.getElementById("home");
  home.replaceChildren();
  const all = items.concat(synced);
  const open = all.filter(item => item.type === "assignment" && !done[item.id])
    .sort((a, b) => String(a.due).localeCompare(String(b.due)));
  const soon = open.filter(item => item.due && timeLeft(item.due) !== "overdue" &&
    new Date(item.due + "T23:59:00").getTime() - Date.now() <= 48 * 3600000);
  const late = open.filter(item => item.due && timeLeft(item.due) === "overdue");
  const lessons = all.filter(item => item.type === "lesson");

  const stats = document.createElement("div");
  stats.className = "stats";
  makeSummaryBox(stats, open.length, "Not marked done");
  makeSummaryBox(stats, soon.length, "Due in 48 h");
  makeSummaryBox(stats, late.length, "Overdue");
  makeSummaryBox(stats, lessons.length, "Lessons");
  home.appendChild(stats);

  const linked = platforms.filter(entry => secureLink(entry.calendar));
  const syncCard = document.createElement("article");
  const last = linked.map(entry => entry.lastSync).filter(Boolean).sort().pop();
  addText(syncCard, "h2", "Sync");
  addText(syncCard, "p", !platforms.length ? "Link your learning platform to bring your deadlines here."
    : !linked.length ? "Add your calendar link in Platforms."
    : last ? "Last synced " + new Date(last).toLocaleString() : "Not synced yet").className = "note";
  const syncActions = document.createElement("div");
  syncActions.className = "actions";
  const syncAll = addText(syncActions, "button", linked.length ? "Sync now" : "Open Platforms");
  syncAll.addEventListener("click", async () => {
    if (!linked.length) return show("platforms");
    syncAll.disabled = true;
    for (const entry of linked) await syncPlatform(entry, null, false);
    syncAll.disabled = false;
  });
  syncCard.appendChild(syncActions);
  home.appendChild(syncCard);

  addText(home, "h3", "Assignments to finish");
  if (!open.length) addText(home, "p", "Nothing waiting. Well done.").className = "empty";
  open.slice(0, 5).forEach(item => {
    const row = document.createElement("article");
    addText(row, "small", item.platform ? item.platform + " · " + item.subject : item.subject);
    addText(row, "h2", item.title);
    const left = item.due ? timeLeft(item.due) : "no date";
    const chip = addText(row, "small", item.due ? "Due " + item.due + " · " + left : "No due date");
    const hours = item.due ? (new Date(item.due + "T23:59:00").getTime() - Date.now()) / 3600000 : 999;
    chip.className = "due" + (hours < 0 ? " late" : hours <= 48 ? " soon" : "");
    home.appendChild(row);
  });

  addText(home, "h3", "Latest lessons");
  if (!lessons.length) addText(home, "p", "No lessons yet.").className = "empty";
  lessons.slice(0, 3).forEach(item => {
    const row = document.createElement("article");
    addText(row, "small", item.subject);
    addText(row, "h2", item.title);
    home.appendChild(row);
  });
}

function render() {
  renderHome();
  const query = search.value.trim().toLowerCase();
  const lists = {
    lesson: document.getElementById("lessons"),
    assignment: document.getElementById("assignments")
  };
  lists.lesson.replaceChildren();
  lists.assignment.replaceChildren();

  const visible = items.concat(synced).filter(item => {
    const words = (item.subject + " " + item.title + " " + item.text + " " + (item.platform || "")).toLowerCase();
    return words.includes(query);
  });

  visible.filter(item => item.type === "lesson")
    .forEach(item => lists.lesson.appendChild(makeCard(item)));

  visible.filter(item => item.type === "assignment")
    .sort((a, b) => String(a.due).localeCompare(String(b.due)))
    .forEach(item => lists.assignment.appendChild(makeCard(item)));

  const emptyText = query ? "No results." : loading ? "Loading..." : "Nothing here yet.";
  Object.values(lists).forEach(list => {
    if (!list.children.length) addText(list, "p", emptyText).className = "empty";
  });

  const platformList = document.getElementById("platformList");
  platformList.replaceChildren();
  platforms.forEach(entry => platformList.appendChild(makePlatformCard(entry)));
  if (!platforms.length) addText(platformList, "p", "No platforms linked yet.").className = "empty";

  fillPlatformSelect(platform.value);
}

function updateStatus() {
  const offline = !navigator.onLine || stale;
  if (!navigator.onLine) status.textContent = "Offline: showing saved content";
  else if (stale) status.textContent = "Server unreachable: showing saved content";
  else status.textContent = "Online";
  status.classList.toggle("offline", offline);
}

tabs.forEach(tab => tab.addEventListener("click", () => {
  if (tab.dataset.tab === "add") {
    if (!currentUser) return;
    if (editingId !== null) stopEdit();
  }
  show(tab.dataset.tab);
}));

type.addEventListener("change", updateDue);
search.addEventListener("input", render);

cancel.addEventListener("click", () => {
  stopEdit();
  show(lastTab);
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (!currentUser || !ensureOnline()) return;

  const data = {
    type: type.value,
    subject: subject.value.trim(),
    title: title.value.trim(),
    text: text.value.trim(),
    due: type.value === "assignment" ? due.value : "",
    platform: platform.value
  };

  submitButton.disabled = true;
  try {
    if (editingId !== null) {
      const saved = await api("PUT", "/items/" + data.type + "/" + editingId, data);
      items = items.map(item => item.id === editingId ? saved : item);
      notify("Changes saved");
    } else {
      const saved = await api("POST", "/items", data);
      items.unshift(saved);
      notify("Saved");
    }
    write("cache-items", items);
    stopEdit();
    search.value = "";
    render();
    show(data.type === "assignment" ? "assignments" : "lessons");
  } catch (error) {
    notify(describe(error), true);
  } finally {
    submitButton.disabled = false;
  }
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

window.addEventListener("online", () => {
  updateStatus();
  loadItems();
  loadAccount();
});
window.addEventListener("offline", updateStatus);

document.getElementById("bell").addEventListener("click", () => {
  const panel = document.getElementById("alerts");
  panel.hidden = !panel.hidden;
  document.getElementById("bell").setAttribute("aria-expanded", String(!panel.hidden));
  renderAlerts();
});
document.getElementById("markRead").addEventListener("click", () => {
  alerts.forEach(entry => entry.read = true);
  saveAlerts();
});
document.getElementById("clearAlerts").addEventListener("click", () => {
  alerts = [];
  saveAlerts();
});
document.querySelectorAll("#steps input").forEach(box => box.addEventListener("change", () => {
  settings.steps = Array.from(document.querySelectorAll("#steps input:checked")).map(item => Number(item.value));
  write("settings", settings);
  checkDeadlines();
}));
document.getElementById("pushToggle").addEventListener("click", togglePush);
document.getElementById("enableAlerts").addEventListener("click", async () => {
  try {
    await Notification.requestPermission();
  } catch (e) {}
  renderAlerts();
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && navigator.onLine && Date.now() - lastLoad > 30000) loadItems();
  if (!document.hidden) autoSync();
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

try {
  localStorage.removeItem("items");
} catch (e) {}

updateStatus();
render();
loadItems();
loadAccount();
setInterval(autoSync, 15 * 60 * 1000);
setInterval(checkDeadlines, 10 * 60 * 1000);
renderAlerts();
