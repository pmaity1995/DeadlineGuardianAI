process.env.NODE_ENV = "production";
process.env.FUNCTION_TARGET = process.env.FUNCTION_TARGET || "api";

const { onRequest } = require("firebase-functions/v2/https");
const { app } = require("./lib/server.cjs");

exports.api = onRequest(
  {
    region: "asia-southeast1",
    timeoutSeconds: 300,
    memory: "512MiB",
    cors: true
  },
  app
);
