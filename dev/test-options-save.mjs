// bughunt 7 (no Foundry): while the chosen playlist is empty the options window shows "None". Saving only the title then
// must not write that "None" over the stored choice (the playlist plays again once it has sounds).
import assert from "node:assert/strict";

const audio = { mode: "playlist", playlist: "p1", sound: "", volume: 0.5 };
const stored = { title: "Break", message: "", audio, active: false };
const writes = {};
Math.clamp ??= (v, a, b) => Math.min(b, Math.max(a, v));
globalThis.CONST = { PLAYLIST_MODES: { SHUFFLE: 1, SIMULTANEOUS: 2 } };
globalThis.foundry = {
  applications: { api: { ApplicationV2: class { async _prepareContext() { return {}; } }, HandlebarsApplicationMixin: (C) => C }, instances: new Map() },
  utils: { deepClone: (v) => structuredClone(v), equals: (a, b) => JSON.stringify(a) === JSON.stringify(b), objectsEqual: () => { throw new Error("deprecated in v14"); } }
};
const playlist = { id: "p1", name: "Break music", mode: 0, sounds: { contents: [], get: () => undefined } };
globalThis.game = {
  user: { isGM: true },
  i18n: { lang: "en", localize: (k) => k, format: (k) => k },
  playlists: { contents: [playlist], get: (id) => (id === "p1" ? playlist : undefined) },
  settings: { get: (m, k) => stored[k], set: async (m, k, v) => { writes[k] = v; stored[k] = v; } }
};
const { BreakOptionsApp } = await import("../scripts/options-app.mjs");
const app = new BreakOptionsApp();
const save = (data) => BreakOptionsApp.DEFAULT_OPTIONS.form.handler.call(app, null, null, { object: data });

const ctx = await app._prepareContext({});
assert.equal(ctx.missing, true);
await save({ title: "Coffee", message: "", source: "none", volume: 50 });
assert.equal(writes.title, "Coffee");
assert.ok(!("audio" in writes), `the stored audio choice is kept (written: ${JSON.stringify(writes.audio)})`);

// a volume change alone keeps the choice too
await app._prepareContext({});
await save({ title: "Coffee", message: "", source: "none", volume: 80 });
assert.deepEqual(writes.audio, { mode: "playlist", playlist: "p1", sound: "", volume: 0.8 });

// a choice the GM really changes is written
playlist.sounds.contents.push({ id: "s", path: "a.ogg", name: "a", sort: 0 });
await app._prepareContext({});
await save({ title: "Coffee", message: "", source: "none", volume: 80 });
assert.equal(writes.audio.mode, "none");
console.log("test-options-save: OK");
