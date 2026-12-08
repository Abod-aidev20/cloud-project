const { app } = require("@azure/functions");
const { CosmosClient } = require("@azure/cosmos");
const crypto = require("crypto");

const types = ["lesson", "assignment"];
let container;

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
      context.error(error);
      return fail(500, "Server error");
    }
  };
}

function getUser(request) {
  const header = request.headers.get("x-ms-client-principal");
  if (!header) return null;
  try {
    return JSON.parse(Buffer.from(header, "base64").toString("utf8"));
  } catch (e) {
    return null;
  }
}

function isTeacher(request) {
  const user = getUser(request);
  if (!user || typeof user.userDetails !== "string") return false;
  const teachers = (process.env.TEACHERS || "")
    .toLowerCase()
    .split(",")
    .map(name => name.trim())
    .filter(Boolean);
  return teachers.includes(user.userDetails.toLowerCase());
}

function deny(request) {
  if (!getUser(request)) return fail(401, "Sign in first");
  if (!isTeacher(request)) return fail(403, "Only authorized teachers can change content");
  return null;
}

function clean(value) {
  return typeof value === "string" ? value.trim() : "";
}

function readItem(body) {
  if (!body || typeof body !== "object") return { error: "Body must be a JSON object" };

  const item = {
    type: body.type,
    subject: clean(body.subject),
    title: clean(body.title),
    text: clean(body.text),
    due: clean(body.due),
    platform: clean(body.platform)
  };

  if (!types.includes(item.type)) return { error: "type must be lesson or assignment" };
  if (!item.subject || item.subject.length > 50) return { error: "subject is required (max 50 characters)" };
  if (!item.title || item.title.length > 120) return { error: "title is required (max 120 characters)" };
  if (!item.text || item.text.length > 2000) return { error: "text is required (max 2000 characters)" };
  if (item.platform.length > 60) return { error: "platform is too long (max 60 characters)" };

  if (item.type === "assignment") {
    const valid = /^\d{4}-\d{2}-\d{2}$/.test(item.due) && !Number.isNaN(Date.parse(item.due));
    if (!valid) return { error: "due must be a date like 2026-12-31 for assignments" };
  } else {
    item.due = "";
  }

  return { item: item };
}

function publicItem(doc) {
  return {
    id: doc.id,
    type: doc.type,
    subject: doc.subject,
    title: doc.title,
    text: doc.text,
    due: doc.due,
    platform: doc.platform,
    createdAt: doc.createdAt
  };
}

app.http("listItems", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "items",
  handler: guard(async request => {
    const type = request.query.get("type");
    if (type && !types.includes(type)) return fail(400, "type must be lesson or assignment");

    const spec = type
      ? { query: "SELECT * FROM c WHERE c.type = @type", parameters: [{ name: "@type", value: type }] }
      : { query: "SELECT * FROM c" };
    const options = type ? { partitionKey: type } : {};

    const { resources } = await getContainer().items.query(spec, options).fetchAll();
    resources.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    return { jsonBody: resources.map(publicItem) };
  })
});

app.http("createItem", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "items",
  handler: guard(async request => {
    const denied = deny(request);
    if (denied) return denied;

    const body = await request.json().catch(() => null);
    const { item, error } = readItem(body);
    if (error) return fail(400, error);

    const doc = { id: crypto.randomUUID(), ...item, createdAt: new Date().toISOString() };
    await getContainer().items.create(doc);
    return { status: 201, jsonBody: publicItem(doc) };
  })
});

app.http("updateItem", {
  methods: ["PUT"],
  authLevel: "anonymous",
  route: "items/{type}/{id}",
  handler: guard(async request => {
    const denied = deny(request);
    if (denied) return denied;

    const { type, id } = request.params;
    if (!types.includes(type)) return fail(400, "type must be lesson or assignment");

    const body = await request.json().catch(() => null);
    const { item, error } = readItem(body);
    if (error) return fail(400, error);
    if (item.type !== type) return fail(400, "type cannot be changed");

    const { resource } = await getContainer().item(id, type).read();
    if (!resource) return fail(404, "Item not found");

    const doc = { ...resource, ...item, updatedAt: new Date().toISOString() };
    await getContainer().item(id, type).replace(doc);
    return { jsonBody: publicItem(doc) };
  })
});

app.http("deleteItem", {
  methods: ["DELETE"],
  authLevel: "anonymous",
  route: "items/{type}/{id}",
  handler: guard(async request => {
    const denied = deny(request);
    if (denied) return denied;

    const { type, id } = request.params;
    if (!types.includes(type)) return fail(400, "type must be lesson or assignment");

    try {
      await getContainer().item(id, type).delete();
    } catch (error) {
      if (error.code === 404) return fail(404, "Item not found");
      throw error;
    }
    return { status: 204 };
  })
});

app.http("me", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "me",
  handler: guard(async request => {
    const user = getUser(request);
    return { jsonBody: { user: user ? user.userDetails : null, teacher: isTeacher(request) } };
  })
});
