const { app } = require("@azure/functions");

app.http("me", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "me",
  handler: async () => ({ jsonBody: { ok: true } })
});
