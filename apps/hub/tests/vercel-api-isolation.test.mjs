import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import unavailable from "../api/backend-unavailable.js";

const { rewrites } = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
const official = "mishwar-captain.vercel.app";
const worker = "https://mishwar-api.abduuallah3.workers.dev";

test("captain API production target is host-gated and unmatched hosts fail before the SPA fallback", () => {
  const routes = rewrites.filter(({ source }) => source.startsWith("/api/"));
  assert.equal(routes.length, 3);
  const [production, staging, fallback] = routes;
  assert.equal(production.source, "/api/:path*");
  assert.equal(production.destination, worker + "/api/:path*");
  assert.equal(production.has.length, 1);
  assert.equal(production.has[0].type, "host");
  const host = new RegExp(production.has[0].value, "i");
  assert.equal(host.test(official), true);
  for (const other of ["mishwar-captain-staging.vercel.app", "mishwar-captain-git-feature.vercel.app", official + ".example.com", "mishwar-captainXvercelXapp", "localhost"]) {
    assert.equal(host.test(other), false, other);
  }
  assert.equal(staging.destination,"https://mishwar-api-staging.abduuallah3.workers.dev/api/:path*");
  const stageHost = new RegExp(staging.has[0].value,"i");
  assert.equal(staging.has[0].type,"host");
  assert.equal(stageHost.test("mishwar-captain-staging.vercel.app"),true);
  assert.equal(stageHost.test(official),false);
  assert.equal(stageHost.test("mishwar-captain-staging.vercel.app.example.test"),false);
  assert.deepEqual(fallback, { source: production.source, destination: "/api/backend-unavailable" });
  assert.equal(rewrites.filter(r => r.destination.startsWith(worker)).length, 1);
  assert.ok(rewrites.indexOf(fallback) < rewrites.findIndex(r => r.destination === "/index.html"));
});

test("unconfigured captain API gives non-cacheable 503 JSON, including on a write request", () => {
  for (const method of ["GET", "POST", "HEAD"]) {
    const headers = new Map();
    let payload;
    const res = { setHeader: (name, value) => headers.set(name, value), end: body => { payload = body; } };
    unavailable({ method }, res);
    assert.equal(res.statusCode, 503);
    assert.equal(headers.get("Cache-Control"), "no-store");
    assert.match(headers.get("Content-Type"), /^application\/json/);
    if (method === "HEAD") assert.equal(payload, undefined);
    else assert.equal(JSON.parse(payload).code, "CAPTAIN_BACKEND_UNAVAILABLE");
  }
});
