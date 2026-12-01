import { MODULE_ID, AUDIO_DEFAULT, getSetting, readAudioConfig, resolveAudio, effectiveVolume } from "./shared.mjs";
import { BreakPlayer, OWN_MEDIA } from "./break-audio.mjs";
import { BreakOptionsApp } from "./options-app.mjs";

const OVERLAY_ID = "mtb-overlay";
const BANNER_ID = "mtb-gm-banner";
const TOGGLE_ID = "mtb-players-toggle";

// Everything a player could use to interact. pointerup/auxclick/mouseup matter too: Foundry
// (AudioHelper, VideoHelper) unlocks its audio on the first contextmenu/auxclick/pointerdown/
// pointerup/keydown that reaches `document`, so none of them may get there during a break.
const BLOCKED_EVENTS = ["keydown", "keyup", "keypress", "wheel", "contextmenu", "pointerdown", "pointerup",
  "mousedown", "mouseup", "click", "auxclick", "dblclick", "dragstart", "drop", "paste"];

let locked = false;

const isActive = () => getSetting("active");
// moinens-obs-director: its recording "Kamera" client is a spectator. When that module pauses the recording for the break it asks not to be
// locked (no frozen canvas, no reload at the end: the recording resumes on its own). With that module off, or set to record the break
// screen, the Kamera is locked like any player. isCamera(user, "break") answers that.
const isRecordingCamera = () => { const m = game.modules.get("moinens-obs-director"); try { return !!(m?.active && m.api?.isCamera?.(game.user, "break")); } catch { return false; } };
const isBlockedUser = () => !game.user?.isGM && !isRecordingCamera();
const loc = key => game.i18n.localize(key);

function esc(s) {
  const d = document.createElement("div");
  d.textContent = s ?? "";
  return d.innerHTML;
}

/* -------------------------------------------- */
/*  Input lock                                  */
/* -------------------------------------------- */

function overlayFocusables() {
  return [...document.querySelectorAll(`#${OVERLAY_ID} button:not([disabled])`)];
}

function swallow(event) {
  // Allow F5 / Ctrl+R so the player can still reload the page.
  if (event.type.startsWith("key") && (event.key === "F5" || ((event.ctrlKey || event.metaKey) && event.key?.toLowerCase() === "r"))) return;
  if (event.target?.closest?.(`#${OVERLAY_ID} [data-mtb-allow]`)) return;
  // Tab from anywhere outside the overlay moves focus into it (everything else is hidden).
  if (event.type === "keydown" && event.key === "Tab") {
    const items = overlayFocusables();
    (event.shiftKey ? items.at(-1) : items[0])?.focus();
  }
  event.stopImmediatePropagation();
  event.preventDefault();
}

/** Events allowed through to overlay buttons stop at the overlay, so `document` never sees them. */
function fenceOverlay(el) {
  for (const type of BLOCKED_EVENTS) el.addEventListener(type, e => e.stopPropagation());
}

/* -------------------------------------------- */
/*  Silence: no Foundry audio while locked      */
/* -------------------------------------------- */

let silenceInstalled = false;

function muteMedia(root) {
  if (!root || root.nodeType !== 1) return;
  const mute = el => { if (!OWN_MEDIA.has(el)) el.muted = true; };
  if (root.matches("video, audio")) mute(root);
  root.querySelectorAll("video, audio").forEach(mute);
}

/** Install the guards once; they only act while `locked` (unlocking reloads the page anyway). */
function installSilence() {
  if (silenceInstalled) return;
  silenceInstalled = true;

  // Web Audio. Foundry creates its music/environment/interface contexts on the first gesture and
  // other modules create their own: any context created during a break starts suspended, and no
  // code may resume one. Nothing is written to the user's volume settings.
  const NativeAudioContext = window.AudioContext;
  if (NativeAudioContext) {
    const nativeResume = NativeAudioContext.prototype.resume;
    NativeAudioContext.prototype.resume = function(...args) {
      return locked ? Promise.resolve() : nativeResume.apply(this, args);
    };
    // A Proxy keeps `instanceof AudioContext` true for contexts created before the break.
    window.AudioContext = new Proxy(NativeAudioContext, {
      construct(target, args, newTarget) {
        const ctx = Reflect.construct(target, args, newTarget);
        if (locked) ctx.suspend?.().catch(() => {});
        return ctx;
      }
    });
  }

  // Media elements: video tiles/backgrounds, A/V camera feeds, media in chat or journals.
  const nativePlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function(...args) {
    if (locked && !OWN_MEDIA.has(this)) this.muted = true;
    return nativePlay.apply(this, args);
  };
  new MutationObserver(records => {
    if (!locked) return;
    for (const r of records) for (const n of r.addedNodes) muteMedia(n);
  }).observe(document.documentElement, { childList: true, subtree: true });
}

/** Silence whatever is already running (a player locked live, mid-session). */
function silenceNow() {
  const audio = game.audio;
  if (audio) {
    for (const name of ["music", "environment", "interface"]) audio[name]?.suspend?.().catch(() => {});
    try { audio.globalMute = true; } catch { /* in-memory flag only */ }
  }
  muteMedia(document.documentElement);
  try {
    for (const mesh of canvas?.primary?.videoMeshes ?? []) {
      const v = mesh.sourceElement;
      if (v) { v.muted = true; v.pause(); }
    }
  } catch { /* canvas not drawn */ }
}

/* -------------------------------------------- */
/*  Canvas: nothing drawn or rendered           */
/* -------------------------------------------- */

let noCanvasInstalled = false;
let canvasFrozen = false;

/**
 * Locked from page load (setup hook, before the canvas exists): make this session behave as
 * Foundry's own "no canvas" mode, in memory only (the client setting is never written).
 * No scene is loaded, so scene changes, pings, ambient sounds and video textures cannot happen.
 */
function installNoCanvas() {
  if (noCanvasInstalled) return;
  noCanvasInstalled = true;
  const settings = game.settings;
  const originalGet = settings.get;
  settings.get = function(namespace, key, options) {
    if (locked && namespace === "core" && key === "noCanvas" && !options?.document) return true;
    return originalGet.call(this, namespace, key, options);
  };
}

/**
 * Locked live (canvas already drawn): clear it to a blank scene, refuse further draws
 * (scene activation, pull-to-scene) and stop the render loop to free the GPU.
 */
function freezeCanvas() {
  if (canvasFrozen || !canvas?.initialized) return;
  canvasFrozen = true;
  const protoDraw = Object.getPrototypeOf(canvas).draw;
  canvas.draw = function(scene) {
    return locked ? Promise.resolve(this) : protoDraw.call(this, scene);
  };
  protoDraw.call(canvas, null)
    .catch(err => console.warn(`${MODULE_ID} | could not clear the canvas`, err))
    .finally(() => { if (locked) canvas.app?.ticker?.stop(); });
}

/* -------------------------------------------- */
/*  Break audio (locked players only)           */
/* -------------------------------------------- */

const player = new BreakPlayer({ onChange: () => updateAudioUI() });

function syncBreakAudio() {
  if (!locked) return player.stop();
  const cfg = readAudioConfig();
  player.play(resolveAudio(cfg), effectiveVolume(cfg.volume));
}
const syncBreakAudioSoon = foundry.utils.debounce(syncBreakAudio, 200);

function updateAudioUI() {
  const box = document.querySelector(`#${OVERLAY_ID} .mtb-audio`);
  if (!box) return;
  const hadFocus = box.contains(document.activeElement);
  const state = player.state;

  if (state === "blocked") {
    box.hidden = false;
    box.dataset.state = "blocked";
    box.innerHTML = `<button type="button" data-mtb-allow class="mtb-audio-start">
        <i class="fa-solid fa-volume-high" inert></i><span>${loc("MTB.Audio.Enable")}</span>
      </button>`;
    box.querySelector("button").addEventListener("click", () => player.resume());
  }
  else if (state === "playing") {
    const muted = player.muted;
    box.hidden = false;
    box.dataset.state = muted ? "muted" : "playing";
    const track = player.current ? `<span class="mtb-now-sep" aria-hidden="true">·</span><span class="mtb-now-track">${esc(player.current)}</span>` : "";
    box.innerHTML = `<span class="mtb-eq" aria-hidden="true"><i></i><i></i><i></i></span>
      <span class="mtb-now" aria-live="polite"><span class="mtb-now-label">${loc("MTB.Audio.NowPlaying")}</span>${track}</span>
      <button type="button" data-mtb-allow class="mtb-audio-mute" aria-pressed="${muted}"
        aria-label="${esc(loc(muted ? "MTB.Audio.Unmute" : "MTB.Audio.Mute"))}">
        <i class="fa-solid ${muted ? "fa-volume-xmark" : "fa-volume-high"}" inert></i>
      </button>`;
    box.querySelector("button").addEventListener("click", () => player.setMuted(!player.muted));
  }
  else {
    // "loading" keeps the current content to avoid flicker between tracks; "idle" clears it.
    if (state === "idle") {
      box.hidden = true;
      box.innerHTML = "";
      delete box.dataset.state;
    }
    return;
  }
  if (hadFocus) box.querySelector("button")?.focus();
}

/* -------------------------------------------- */
/*  Overlay                                     */
/* -------------------------------------------- */

function renderOverlayContent(el) {
  // Re-rendering (the ready hook, a title/message edit) replaces the focused node: keep focus in the overlay.
  const hadFocus = el.contains(document.activeElement);
  const title = getSetting("title") || loc("MTB.DefaultTitle");
  const message = getSetting("message") || loc("MTB.DefaultMessage");
  el.innerHTML = `
    <div class="mtb-card" role="alertdialog" aria-modal="true" aria-labelledby="mtb-title" aria-describedby="mtb-message" tabindex="-1">
      <div class="mtb-icon" aria-hidden="true"><i class="fa-solid fa-screwdriver-wrench"></i></div>
      <h1 id="mtb-title">${esc(title)}</h1>
      <p id="mtb-message">${esc(message).replace(/\n/g, "<br>")}</p>
      <div class="mtb-audio" hidden></div>
      <button type="button" data-mtb-allow class="mtb-reload"><i class="fa-solid fa-rotate" inert></i> ${loc("MTB.Reload")}</button>
    </div>`;
  el.querySelector(".mtb-reload").addEventListener("click", () => window.location.reload());
  if (hadFocus) el.querySelector(".mtb-card")?.focus({ preventScroll: true });
  updateAudioUI();
}

function refreshOverlayText() {
  const el = document.getElementById(OVERLAY_ID);
  if (el) renderOverlayContent(el);
}

function closeWindows() {
  for (const app of foundry.applications.instances.values()) {
    if (app.rendered && app.hasFrame) app.close({ animate: false }).catch(() => {});
  }
}

function lock() {
  const first = !locked;
  if (first) {
    locked = true;
    // passive:false: wheel listeners on window default to passive in Chromium, which ignores
    // preventDefault and logs an intervention warning on every scroll.
    for (const type of BLOCKED_EVENTS) window.addEventListener(type, swallow, { capture: true, passive: false });
    installSilence();
    if (!game.ready) installNoCanvas(); // before the canvas is initialized
  }
  silenceNow();
  freezeCanvas();
  document.body.classList.add("mtb-locked");
  let el = document.getElementById(OVERLAY_ID);
  const created = !el;
  if (created) {
    el = document.createElement("div");
    el.id = OVERLAY_ID;
    fenceOverlay(el);
    document.body.appendChild(el);
  }
  renderOverlayContent(el);
  if (created) el.querySelector(".mtb-card")?.focus({ preventScroll: true });
  // Close anything already open (e.g. the character picker Foundry opens for new players).
  closeWindows();
  syncBreakAudio();
}

function unlock() {
  if (!locked) return;
  locked = false;
  for (const type of BLOCKED_EVENTS) window.removeEventListener(type, swallow, { capture: true });
  player.stop();
  // Reload to get a clean UI/canvas/audio state (windows were closed, audio and canvas frozen).
  window.location.reload();
}

/* -------------------------------------------- */
/*  GM controls                                 */
/* -------------------------------------------- */

function syncGMBanner() {
  if (!game.user?.isGM) return;
  const existing = document.getElementById(BANNER_ID);
  if (!isActive()) return existing?.remove();
  if (existing) return;
  const b = document.createElement("div");
  b.id = BANNER_ID;
  b.setAttribute("role", "status");
  b.innerHTML = `<i class="fa-solid fa-screwdriver-wrench" inert></i> <span>${loc("MTB.GMBanner")}</span>
    <button type="button" class="mtb-banner-options"><i class="fa-solid fa-sliders" inert></i> ${loc("MTB.Options.Open")}</button>
    <button type="button" class="mtb-banner-off"><i class="fa-solid fa-power-off" inert></i> ${loc("MTB.TurnOff")}</button>`;
  b.querySelector(".mtb-banner-options").addEventListener("click", () => BreakOptionsApp.open());
  b.querySelector(".mtb-banner-off").addEventListener("click", () => game.settings.set(MODULE_ID, "active", false));
  document.body.appendChild(b);
}

// GM toggle: a small icon tile docked to the outside right edge of the players panel
// (#players-active), level with its bottom. Being a child of the panel it moves with it
// (collapsed, expanded, any player count) without taking any space from the core layout
// (the latency/FPS row stays exactly as core lays it out).
// The Players app replaces its content on every render, so this re-inserts idempotently.
// Left click toggles the break; right click (or the keyboard context-menu key) opens the options.
function syncPlayersButton() {
  if (!game.user?.isGM) return;
  const players = document.getElementById("players");
  if (!players) return;
  let btn = document.getElementById(TOGGLE_ID);
  if (!btn) {
    btn = document.createElement("button");
    btn.type = "button";
    btn.id = TOGGLE_ID;
    btn.className = "icon fa-solid fa-screwdriver-wrench";
    // Set the value this button promises (the opposite of what it shows), not the opposite of a fresh
    // read: if another GM already flipped the break, a "toggle" would silently undo their change.
    btn.addEventListener("click", () => game.settings.set(MODULE_ID, "active", btn.getAttribute("aria-pressed") !== "true"));
    btn.addEventListener("contextmenu", event => {
      event.preventDefault();
      event.stopPropagation();
      game.tooltip?.deactivate?.();
      BreakOptionsApp.open();
    });
  }
  const host = players.querySelector("#players-active") ?? players; // fallback if the template changes
  if (host.lastElementChild !== btn) host.append(btn);
  const on = isActive();
  players.classList.toggle("mtb-break-on", on);
  btn.setAttribute("aria-pressed", String(on));
  btn.setAttribute("aria-label", loc("MTB.ToggleLabel"));
  btn.setAttribute("aria-description", loc("MTB.ToggleOptionsHint"));
  delete btn.dataset.tooltipText;
  btn.dataset.tooltipHtml = `${esc(loc(on ? "MTB.ToggleOffTooltip" : "MTB.ToggleOnTooltip"))}`
    + `<br><span class="mtb-tooltip-hint">${esc(loc("MTB.ToggleOptionsHint"))}</span>`;
  btn.dataset.tooltipDirection = "RIGHT";
}

function sync() {
  if (isBlockedUser()) {
    if (isActive()) lock();
    else unlock();
  } else {
    syncGMBanner();
    syncPlayersButton();
  }
}

/* -------------------------------------------- */
/*  Hooks                                       */
/* -------------------------------------------- */

Hooks.once("init", () => {
  const { BooleanField, StringField } = foundry.data.fields;
  game.settings.register(MODULE_ID, "active", {
    name: "MTB.Settings.Active.Name",
    hint: "MTB.Settings.Active.Hint",
    scope: "world",
    config: true,
    type: new BooleanField({ initial: false }),
    onChange: () => sync()
  });
  game.settings.registerMenu(MODULE_ID, "options", {
    name: "MTB.Settings.Options.Name",
    label: "MTB.Settings.Options.Label",
    hint: "MTB.Settings.Options.Hint",
    icon: "fa-solid fa-sliders",
    type: BreakOptionsApp,
    restricted: true
  });
  // Edited in the options dialog (existing values are kept: same keys as before).
  game.settings.register(MODULE_ID, "title", {
    scope: "world",
    config: false,
    type: new StringField({ initial: "" }),
    onChange: refreshOverlayText
  });
  game.settings.register(MODULE_ID, "message", {
    scope: "world",
    config: false,
    type: new StringField({ initial: "" }),
    onChange: refreshOverlayText
  });
  game.settings.register(MODULE_ID, "audio", {
    scope: "world",
    config: false,
    type: Object,
    default: { ...AUDIO_DEFAULT },
    onChange: () => syncBreakAudio()
  });

  game.modules.get(MODULE_ID).api = {
    enable: () => game.settings.set(MODULE_ID, "active", true),
    disable: () => game.settings.set(MODULE_ID, "active", false),
    // toggle(true|false) sets that value; toggle() flips the value read now (callers that showed a
    // state to a user should pass the value they promised).
    toggle: on => game.settings.set(MODULE_ID, "active", typeof on === "boolean" ? on : !isActive()),
    openOptions: () => BreakOptionsApp.open(),
    isActive
  };
});

// game.user, world settings and world documents exist at "setup" — lock before playlists,
// A/V, the canvas and the UI are initialized, so the player never sees or hears the world.
Hooks.once("setup", () => {
  if (isBlockedUser() && isActive()) lock();
});

Hooks.once("ready", () => {
  if (isBlockedUser() && isActive()) lock(); // re-close windows opened between setup and ready
  syncGMBanner();
  syncPlayersButton();
});

Hooks.on("renderPlayers", () => syncPlayersButton());

// Any window that tries to render while locked is closed straight away
// (journals/images shown to players, dialogs sent by modules, sheets, the character picker...).
Hooks.on("renderApplicationV2", app => { if (locked && app.hasFrame) app.close({ animate: false }).catch(() => {}); });
Hooks.on("renderApplication", app => { if (locked) app.close?.(); });

// Dice So Nice: no 3D roll animation (and none of its sounds or GPU work) for a locked player.
Hooks.on("diceSoNiceMessagePreProcess", (messageId, info) => { if (locked && info) info.willTrigger3DRoll = false; });

// The chosen break playlist/track may be edited, re-ordered or deleted during the break.
for (const hook of ["createPlaylistSound", "updatePlaylistSound", "deletePlaylistSound", "updatePlaylist", "deletePlaylist", "createPlaylist"]) {
  Hooks.on(hook, () => { if (locked) syncBreakAudioSoon(); });
}
