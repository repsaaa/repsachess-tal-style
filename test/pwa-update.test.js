import test from "node:test";
import assert from "node:assert/strict";
import { inspectPwaUpdate } from "../src/pwaUpdates.js";

test("PWA update check invokes the service worker once and reports a found update", async () => {
  let updates = 0;
  let listener;
  const registration = {
    installing: null,
    waiting: null,
    addEventListener(_name, callback) { listener = callback; },
    removeEventListener() { listener = null; },
    async update() { updates += 1; listener?.(); }
  };
  const container = { async getRegistration(scope) { assert.equal(scope, "/repsachess/"); return registration; } };
  const result = await inspectPwaUpdate(container, "/repsachess/", null, 0);
  assert.equal(updates, 1);
  assert.equal(result.status, "update-found");
  assert.equal(result.registration, registration);
});

test("PWA update check handles an up-to-date or unregistered app without failing", async () => {
  const upToDate = await inspectPwaUpdate({ async getRegistration() {
    return { installing: null, waiting: null, async update() {} };
  } }, "/", null, 0);
  assert.equal(upToDate.status, "up-to-date");
  assert.equal((await inspectPwaUpdate({ async getRegistration() { return null; } }, "/", null, 0)).status, "unregistered");
  assert.equal((await inspectPwaUpdate(null, "/", null, 0)).status, "unsupported");
  assert.equal((await inspectPwaUpdate({ async getRegistration() { throw new Error("offline"); } }, "/", null, 0)).status, "unavailable");
});
