const MODULE_ID = "moinens-technical-break";
const OVERLAY_ID = "mtb-overlay";
const BANNER_ID = "mtb-gm-banner";
const BLOCKED_EVENTS = ["keydown", "keyup", "keypress", "wheel", "contextmenu", "pointerdown", "mousedown", "click", "dblclick", "dragstart", "drop", "paste"];

let locked = false;

const isActive = () => game.settings.get(MODULE_ID, "active");
const isBlockedUser = () => !game.user?.isGM;

function swallow(event) {
  // Allow F5 / Ctrl+R so the player can still reload the page.
  if (event.type.startsWith("key") && (event.key === "F5" || ((event.ctrlKey || event.metaKey) && event.key?.toLowerCase() === "r"))) return;
  if (event.target?.closest?.(`#${OVERLAY_ID} [data-mtb-allow]`)) return;
  event.stopImmediatePropagation();
  event.preventDefault();
}

function esc(s) {
  const d = document.createElement("div");
  d.textContent = s;
  return d.innerHTML;
}

function renderOverlayContent(el) {
  const title = game.settings.get(MODULE_ID, "title") || game.i18n.localize("MTB.DefaultTitle");
  const message = game.settings.get(MODULE_ID, "message") || game.i18n.localize("MTB.DefaultMessage");
  el.innerHTML = `
    <div class="mtb-card" role="alertdialog" aria-labelledby="mtb-title">
      <div class="mtb-icon"><i class="fa-solid fa-screwdriver-wrench"></i></div>
      <h1 id="mtb-title">${esc(title)}</h1>
      <p>${esc(message).replace(/\n/g, "<br>")}</p>
      <button type="button" data-mtb-allow class="mtb-reload"><i class="fa-solid fa-rotate"></i> ${game.i18n.localize("MTB.Reload")}</button>
    </div>`;
  el.querySelector(".mtb-reload").addEventListener("click", () => window.location.reload());
}

function closeWindows() {
  for (const app of foundry.applications.instances.values()) {
    if (app.rendered && app.hasFrame) app.close({ animate: false }).catch(() => {});
  }
}

function lock() {
  if (!locked) {
    locked = true;
    for (const type of BLOCKED_EVENTS) window.addEventListener(type, swallow, { capture: true });
  }
  document.body.classList.add("mtb-locked");
  let el = document.getElementById(OVERLAY_ID);
  if (!el) {
    el = document.createElement("div");
    el.id = OVERLAY_ID;
    document.body.appendChild(el);
  }
  renderOverlayContent(el);
  // Close anything already open (e.g. the character picker Foundry opens for new players).
  closeWindows();
}

function unlock() {
  if (!locked) return;
  locked = false;
  for (const type of BLOCKED_EVENTS) window.removeEventListener(type, swallow, { capture: true });
  // Reload to get a clean UI/canvas state (windows were force-closed while locked).
  window.location.reload();
}

function syncGMBanner() {
  if (!game.user?.isGM) return;
  const existing = document.getElementById(BANNER_ID);
  if (!isActive()) return existing?.remove();
  if (existing) return;
  const b = document.createElement("div");
  b.id = BANNER_ID;
  b.innerHTML = `<i class="fa-solid fa-screwdriver-wrench"></i> <span>${game.i18n.localize("MTB.GMBanner")}</span>
    <button type="button"><i class="fa-solid fa-power-off"></i> ${game.i18n.localize("MTB.TurnOff")}</button>`;
  b.querySelector("button").addEventListener("click", () => game.settings.set(MODULE_ID, "active", false));
  document.body.appendChild(b);
}

const TOGGLE_ID = "mtb-players-toggle";

// GM toggle: a small icon tile docked to the outside right edge of the players panel
// (#players-active), level with its bottom. Being a child of the panel it moves with it
// (collapsed, expanded, any player count) without taking any space from the core layout
// (the latency/FPS row stays exactly as core lays it out).
// The Players app replaces its content on every render, so this re-inserts idempotently.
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
    btn.addEventListener("click", () => game.settings.set(MODULE_ID, "active", !isActive()));
  }
  const host = players.querySelector("#players-active") ?? players; // fallback if the template changes
  if (host.lastElementChild !== btn) host.append(btn);
  const on = isActive();
  players.classList.toggle("mtb-break-on", on);
  btn.setAttribute("aria-pressed", String(on));
  btn.setAttribute("aria-label", game.i18n.localize("MTB.ToggleLabel"));
  btn.dataset.tooltipText = game.i18n.localize(on ? "MTB.ToggleOffTooltip" : "MTB.ToggleOnTooltip");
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

function refreshOverlayText() {
  const el = document.getElementById(OVERLAY_ID);
  if (el) renderOverlayContent(el);
}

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
  game.settings.register(MODULE_ID, "title", {
    name: "MTB.Settings.Title.Name",
    hint: "MTB.Settings.Title.Hint",
    scope: "world",
    config: true,
    type: new StringField({ initial: "" }),
    onChange: refreshOverlayText
  });
  game.settings.register(MODULE_ID, "message", {
    name: "MTB.Settings.Message.Name",
    hint: "MTB.Settings.Message.Hint",
    scope: "world",
    config: true,
    type: new StringField({ initial: "" }),
    onChange: refreshOverlayText
  });

  game.modules.get(MODULE_ID).api = {
    enable: () => game.settings.set(MODULE_ID, "active", true),
    disable: () => game.settings.set(MODULE_ID, "active", false),
    toggle: () => game.settings.set(MODULE_ID, "active", !isActive()),
    isActive
  };
});

// game.user and world settings exist at "setup" — lock before the canvas and UI are built,
// so the player never sees the world.
Hooks.once("setup", () => {
  if (isBlockedUser() && isActive()) lock();
});

Hooks.once("ready", () => {
  if (isBlockedUser() && isActive()) lock(); // re-close windows opened between setup and ready
  syncGMBanner();
  syncPlayersButton();
});

Hooks.on("renderPlayers", () => syncPlayersButton());

// Any window that tries to render while locked is closed straight away.
Hooks.on("renderApplicationV2", app => { if (locked && app.hasFrame) app.close({ animate: false }).catch(() => {}); });
Hooks.on("renderApplication", app => { if (locked) app.close?.(); });
