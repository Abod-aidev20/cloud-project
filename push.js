const { app } = require("@azure/functions");
const { CosmosClient } = require("@azure/cosmos");
const webpush = require("web-push");
const crypto = require("crypto");

const ALLOWED_STEPS = [48, 24, 6];
const MAX_DEADLINES = 100;
let container;
let configured = false;

function getContainer() {
  if (!container) {
    container = new CosmosClient(process.env.COSMOS_CONNECTION_STRING)
      .database("learningdb")
      .container("items");
  }
  return container;
}

function fail(status, error) {
  return { status: status, jsonBody: { error: error } };
}

function guard(handler) {
  return async (request, context) => {
    try {
      return await handler(request, context);
    } catch (error) {
      context.error("push handler failed: " + (error && error.message));
      return fail(500, "Server error");
    }
  };
}

function getUser(request) {
  const header = request.headers.get("x-ms-client-principal");
  if (!header) return null;
  try {
    const user = JSON.parse(Buffer.from(header, "base64").toString("utf8"));
    if (!user || typeof user.userId !== "string" || !user.userId) return null;
    return user;
  } catch (e) {
    return null;
  }
}

function configure() {
  if (configured) return true;
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return false;
  webpush.setVapidDetails(VAPID_SUBJECT || "https://lively-bush-0cc7c2210.5.azurestaticapps.net", VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  configured = true;
  return true;
}

function endpointId(endpoint) {
  return "push-" + crypto.createHash("sha256").update(endpoint).digest("hex").slice(0, 32);
}

function readSubscription(value) {
  if (!value || typeof value !== "object") return null;
  const { endpoint, keys } = value;
  if (typeof endpoint !== "string" || endpoint.length > 600) return null;
  try {
    if (new URL(endpoint).protocol !== "https:") return null;
  } catch (e) {
    return null;
  }
  if (!keys || typeof keys.p256dh !== "string" || typeof keys.auth !== "string") return null;
  if (keys.p256dh.length > 200 || keys.auth.length > 100) return null;
  return { endpoint: endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

// Only an id, a short title and a due date are kept for each open assignment.
function readDeadlines(list) {
  if (!Array.isArray(list)) return [];
  const result = [];
  for (const entry of list) {
    if (result.length >= MAX_DEADLINES) break;
    if (!entry || typeof entry.id !== "string" || typeof entry.title !== "string" || typeof entry.due !== "string") continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.due) || Number.isNaN(Date.parse(entry.due))) continue;
    const id = entry.id.slice(0, 80);
    const title = entry.title.trim().slice(0, 120);
    if (id && title) result.push({ id: id, title: title, due: entry.due });
  }
  return result;
}

function readSteps(list) {
  if (!Array.isArray(list)) return ALLOWED_STEPS.slice();
  return ALLOWED_STEPS.filter(step => list.includes(step));
}

function readOffset(value) {
  const number = Number(value);
  return Number.isFinite(number) && Math.abs(number) <= 840 ? Math.round(number) : 0;
}

// Which reminders are due right now for one saved subscription.
function dueNotices(doc, now) {
  const steps = (doc.steps || []).slice().sort((a, b) => a - b);
  const sent = doc.sent || {};
  const notices = [];
  for (const item of doc.deadlines || []) {
    // End of the due day in the student's own time zone.
    const end = Date.parse(item.due + "T23:59:00Z") + (doc.tz || 0) * 60000;
    const hours = (end - now) / 3600000;
    if (!(hours > 0)) continue;
    const step = steps.find(value => hours <= value);
    if (!step) continue;
    const key = item.id + "-" + step;
    if (sent[key]) continue;
    notices.push({ key: key, step: step, title: item.title, due: item.due });
  }
  return notices;
}

function sameSecret(given, expected) {
  const a = crypto.createHash("sha256").update(String(given)).digest();
  const b = crypto.createHash("sha256").update(String(expected)).digest();
  return crypto.timingSafeEqual(a, b);
}

app.http("pushKey", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "push/key",
  handler: guard(async () => {
    if (!process.env.VAPID_PUBLIC_KEY) return fail(503, "Background alerts are not set up");
    return { jsonBody: { key: process.env.VAPID_PUBLIC_KEY } };
  })
});

app.http("pushSubscribe", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "push/subscribe",
  handler: guard(async request => {
    const user = getUser(request);
    if (!user) return fail(401, "Sign in first");

    const body = await request.json().catch(() => null);
    const subscription = readSubscription(body && body.subscription);
    if (!subscription) return fail(400, "Invalid subscription");

    const id = endpointId(subscription.endpoint);
    const { resource: old } = await getContainer().item(id, "push").read();
    if (old && old.owner !== user.userId) return fail(403, "This device belongs to another account");

    const doc = {
      id: id,
      type: "push",
      owner: user.userId,
      subscription: subscription,
      deadlines: readDeadlines(body.deadlines),
      steps: readSteps(body.steps),
      tz: readOffset(body.tz),
      sent: (old && old.sent) || {},
      updatedAt: new Date().toISOString()
    };
    await getContainer().items.upsert(doc);
    return { jsonBody: { ok: true, deadlines: doc.deadlines.length } };
  })
});

app.http("pushUnsubscribe", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "push/unsubscribe",
  handler: guard(async request => {
    const user = getUser(request);
    if (!user) return fail(401, "Sign in first");

    const body = await request.json().catch(() => null);
    const endpoint = body && body.endpoint;
    if (typeof endpoint !== "string" || !endpoint) return fail(400, "endpoint is required");

    const id = endpointId(endpoint);
    const { resource } = await getContainer().item(id, "push").read();
    if (!resource) return { status: 204 };
    if (resource.owner !== user.userId) return fail(403, "This device belongs to another account");
    await getContainer().item(id, "push").delete();
    return { status: 204 };
  })
});

// Called by a scheduled GitHub Actions job. Protected by a shared secret.
app.http("pushRun", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "push/run",
  handler: guard(async (request, context) => {
    const secret = process.env.CRON_SECRET;
    if (!secret || !sameSecret(request.headers.get("x-cron-secret") || "", secret)) {
      return fail(401, "Not allowed");
    }
    if (!configure()) return fail(503, "Background alerts are not set up");

    const { resources } = await getContainer().items
      .query("SELECT * FROM c WHERE c.type = 'push'", { partitionKey: "push" })
      .fetchAll();

    let sent = 0;
    const now = Date.now();
    for (const doc of resources) {
      let changed = false;
      for (const notice of dueNotices(doc, now)) {
        try {
          await webpush.sendNotification(doc.subscription, JSON.stringify({
            title: "Due in under " + notice.step + " hours",
            body: notice.title + " (due " + notice.due + ")",
            tag: notice.key
          }), { TTL: 3600 });
          doc.sent = { ...doc.sent, [notice.key]: now };
          sent++;
          changed = true;
        } catch (error) {
          if (error.statusCode === 404 || error.statusCode === 410) {
            await getContainer().item(doc.id, "push").delete();
            changed = false;
            break;
          }
          context.warn("push failed with status " + error.statusCode);
        }
      }
      if (changed) {
        doc.updatedAt = new Date().toISOString();
        await getContainer().items.upsert(doc);
      }
    }
    return { jsonBody: { subscriptions: resources.length, sent: sent } };
  })
});

module.exports = { dueNotices, readDeadlines, readSteps, readSubscription, endpointId, readOffset };
