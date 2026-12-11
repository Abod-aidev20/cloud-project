const { app } = require("@azure/functions");
const https = require("https");
const dns = require("dns");
const net = require("net");
const crypto = require("crypto");

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_ITEMS = 300;

function isPrivate(address) {
  if (net.isIPv4(address)) {
    const [a, b] = address.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || a >= 224;
  }
  const v6 = address.toLowerCase();
  if (v6.startsWith("::ffff:")) return isPrivate(v6.slice(7));
  return v6 === "::" || v6 === "::1" || v6.startsWith("fc") || v6.startsWith("fd") ||
    v6.startsWith("fe8") || v6.startsWith("fe9") || v6.startsWith("fea") || v6.startsWith("feb");
}

// Checks the address that is really used for the connection (stops DNS tricks).
function safeLookup(hostname, options, callback) {
  dns.lookup(hostname, { all: true }, (error, addresses) => {
    if (error) return callback(error);
    if (!addresses.length || addresses.some(entry => isPrivate(entry.address))) {
      return callback(new Error("blocked"));
    }
    if (options && options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
}

function checkUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch (e) {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  if (url.port && url.port !== "443") return null;
  if (net.isIP(url.hostname.replace(/^\[|\]$/g, ""))) return null;
  if (!url.hostname.includes(".")) return null;
  return url;
}

function download(url) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, { lookup: safeLookup, timeout: 10000, headers: { Accept: "text/calendar" } }, response => {
      if (response.statusCode !== 200) {
        response.resume();
        return reject(new Error("status " + response.statusCode));
      }
      const parts = [];
      let size = 0;
      response.on("data", chunk => {
        size += chunk.length;
        if (size > MAX_BYTES) {
          request.destroy(new Error("too big"));
          return;
        }
        parts.push(chunk);
      });
      response.on("end", () => resolve(Buffer.concat(parts).toString("utf8")));
      response.on("error", reject);
    });
    request.on("timeout", () => request.destroy(new Error("timeout")));
    request.on("error", reject);
  });
}

function unescapeText(value) {
  return value.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1").trim();
}

function toDate(value) {
  const match = /^(\d{4})(\d{2})(\d{2})/.exec(value || "");
  return match ? match[1] + "-" + match[2] + "-" + match[3] : "";
}

function parseCalendar(raw) {
  const lines = raw.replace(/\r\n?/g, "\n").replace(/\n[ \t]/g, "").split("\n");
  const events = [];
  let current = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") current = {};
    else if (line === "END:VEVENT") {
      if (current) events.push(current);
      current = null;
    } else if (current) {
      const index = line.indexOf(":");
      if (index > 0) {
        const name = line.slice(0, index).split(";")[0].toUpperCase();
        if (!(name in current)) current[name] = line.slice(index + 1);
      }
    }
  }

  const items = [];
  for (const event of events) {
    const due = toDate(event.DTSTART);
    if (!event.SUMMARY || !due) continue;
    const uid = event.UID || event.SUMMARY + due;
    items.push({
      id: "sync-" + crypto.createHash("sha1").update(uid).digest("hex").slice(0, 16),
      type: "assignment",
      subject: unescapeText(event.CATEGORIES || "Moodle").slice(0, 50),
      title: unescapeText(event.SUMMARY).slice(0, 120),
      text: (unescapeText(event.DESCRIPTION || "") || "Imported from your calendar.").slice(0, 500),
      due: due,
      synced: true
    });
    if (items.length >= MAX_ITEMS) break;
  }
  return items;
}

app.http("syncCalendar", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "sync",
  handler: async (request, context) => {
    try {
      if (!request.headers.get("x-ms-client-principal")) {
        return { status: 401, jsonBody: { error: "Sign in first" } };
      }
      const body = await request.json().catch(() => null);
      const url = checkUrl(body && body.url);
      if (!url) return { status: 400, jsonBody: { error: "Use an https calendar link" } };

      let raw;
      try {
        raw = await download(url);
      } catch (error) {
        context.warn("sync download failed: " + error.message);
        return { status: 502, jsonBody: { error: "Could not read the calendar. Check the link." } };
      }
      if (!raw.includes("BEGIN:VCALENDAR")) {
        return { status: 422, jsonBody: { error: "That link is not a calendar" } };
      }
      // Nothing is stored on the server: the result goes straight back to the student.
      return { jsonBody: { items: parseCalendar(raw) } };
    } catch (error) {
      context.error("sync failed");
      return { status: 500, jsonBody: { error: "Server error" } };
    }
  }
});

module.exports = { parseCalendar, checkUrl, isPrivate };
