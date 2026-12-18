import { MODULE_ID, getSetting, readAudioConfig, configToSource, sourceToConfig, resolveAudio, effectiveVolume } from "./shared.mjs";
import { BreakPlayer } from "./break-audio.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/** GM-only options for the technical break: screen text and break audio. */
export class BreakOptionsApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "mtb-options",
    tag: "form",
    classes: ["mtb-options"],
    window: {
      title: "MTB.Options.Title",
      icon: "fa-solid fa-screwdriver-wrench",
      contentClasses: ["standard-form"]
    },
    position: { width: 520, height: "auto" },
    form: { handler: BreakOptionsApp.#onSubmit, submitOnChange: false, closeOnSubmit: true },
    actions: { preview: BreakOptionsApp.#onPreview }
  };

  static PARTS = {
    form: { template: `modules/${MODULE_ID}/templates/options.hbs` },
    footer: { template: "templates/generic/form-footer.hbs" }
  };

  /** Open the single instance (or bring it to front). */
  static open() {
    if (!game.user?.isGM) return;
    const existing = foundry.applications.instances.get("mtb-options");
    if (existing?.rendered) {
      // Re-rendering would reset the form and drop unsaved edits: just restore and raise the window.
      if (existing.minimized) existing.maximize().then(() => existing.bringToFront());
      else existing.bringToFront();
      return existing;
    }
    if (existing) return existing.render({ force: true });
    return new BreakOptionsApp().render({ force: true });
  }

  /**
   * Stored values of the edited settings when the form was rendered. Save writes only the fields the
   * user changed since then, so a second GM's change to another field is not overwritten with this
   * form's stale copy.
   */
  #baseline = null;

  #preview = new BreakPlayer({
    onChange: () => this.#syncPreviewButton(),
    // Moved/renamed/missing files only show up when loaded: tell the GM instead of failing silently.
    onFail: () => ui.notifications.warn("MTB.Options.PreviewFailed", { localize: true })
  });

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    this.#baseline = BreakOptionsApp.#readStored();
    const cfg = readAudioConfig();
    let source = configToSource(cfg);
    const missing = source !== "none" && !resolveAudio(cfg);
    if (missing) {
      // the form shows "None" for a choice that cannot play now (an empty or deleted playlist): that is the
      // unchanged state, so Save keeps the stored choice unless the GM picks something else
      source = "none";
      this.#baseline.audio = { ...this.#baseline.audio, ...sourceToConfig(source) };
    }

    const collator = new Intl.Collator(game.i18n.lang);
    const untitled = game.i18n.localize("MTB.Options.Untitled");
    const playlists = (game.playlists?.contents ?? [])
      .map(p => {
        const sounds = p.sounds.contents.filter(s => s.path);
        try { sounds.sort(p._sortSounds.bind(p)); } catch { /* keep stored order */ }
        const value = `playlist:${p.id}`;
        return {
          name: p.name || untitled,
          wholeLabel: game.i18n.format("MTB.Options.WholePlaylist", { count: sounds.length }),
          value,
          selected: value === source,
          sounds: sounds.map(s => {
            const v = `sound:${p.id}:${s.id}`;
            return { name: s.name || untitled, value: v, selected: v === source };
          })
        };
      })
      .filter(p => p.sounds.length)
      .sort((a, b) => collator.compare(a.name, b.name));

    return Object.assign(context, {
      title: getSetting("title"),
      message: getSetting("message"),
      defaultTitle: game.i18n.localize("MTB.DefaultTitle"),
      defaultMessage: game.i18n.localize("MTB.DefaultMessage"),
      noneSelected: source === "none",
      playlists,
      noPlaylists: !playlists.length,
      missing,
      volume: Math.round(cfg.volume * 100),
      active: !!getSetting("active")
    });
  }

  async _preparePartContext(partId, context, options) {
    context = await super._preparePartContext(partId, context, options);
    if (partId === "footer") {
      context.buttons = [{ type: "submit", icon: "fa-solid fa-floppy-disk", label: "MTB.Options.Save" }];
    }
    return context;
  }

  /**
   * The settings menu creates a fresh instance on every click, bypassing open(). Two instances share
   * the id "mtb-options", so the new element would replace the old one in the DOM and orphan it,
   * leaving its preview audio playing with no stop button. Close the old instance first.
   */
  async _preFirstRender(context, options) {
    await super._preFirstRender(context, options);
    const existing = foundry.applications.instances.get(this.id);
    if (existing && existing !== this) await existing.close({ animate: false }).catch(() => {});
  }

  _onRender(context, options) {
    super._onRender(context, options);
    const form = this.element;
    form.querySelector("select[name=source]")?.addEventListener("change", () => {
      this.#syncPreviewButton();
      if (this.#preview.state !== "idle") this.#startPreview();
    });
    const vol = form.querySelector("[name=volume]");
    for (const type of ["input", "change"]) {
      // The event may come from the picker's inner range/number input while dragging.
      vol?.addEventListener(type, event => {
        const n = Number(event.target?.value);
        const v = Number.isFinite(n) ? Math.clamp(n / 100, 0, 1) : this.#formVolume();
        this.#preview.setVolume(effectiveVolume(v));
      });
    }
    this.#syncPreviewButton();
  }

  _onClose(options) {
    this.#preview.stop();
    super._onClose(options);
  }

  /* -------------------------------------------- */

  #formVolume() {
    const el = this.element?.querySelector("[name=volume]");
    const n = Number(el?.value);
    return Number.isFinite(n) ? Math.clamp(n / 100, 0, 1) : 0.5;
  }

  #formSource() {
    return this.element?.querySelector("select[name=source]")?.value ?? "none";
  }

  #startPreview() {
    const spec = resolveAudio({ ...sourceToConfig(this.#formSource()), volume: this.#formVolume() });
    if (!spec) return this.#preview.stop();
    this.#preview.play(spec, effectiveVolume(this.#formVolume()));
  }

  #syncPreviewButton() {
    const btn = this.element?.querySelector("[data-action=preview]");
    if (!btn) return;
    const playing = this.#preview.state !== "idle";
    btn.disabled = !playing && this.#formSource() === "none";
    btn.setAttribute("aria-pressed", String(playing));
    btn.querySelector("i").className = playing ? "fa-solid fa-stop" : "fa-solid fa-play";
    btn.querySelector("span").textContent = game.i18n.localize(playing ? "MTB.Options.PreviewStop" : "MTB.Options.Preview");
  }

  static #onPreview() {
    if (this.#preview.state !== "idle") this.#preview.stop();
    else this.#startPreview();
  }

  /** Raw stored values of the settings this form edits. */
  static #readStored() {
    const get = key => { try { return foundry.utils.deepClone(getSetting(key)); } catch { return undefined; } };
    return { title: get("title"), message: get("message"), audio: get("audio") };
  }

  static async #onSubmit(event, form, formData) {
    const data = formData.object;
    const writes = planWrites(this.#baseline ?? BreakOptionsApp.#readStored(), {
      title: String(data.title ?? "").trim(),
      message: String(data.message ?? "").replace(/\s+$/, ""),
      audio: {
        ...sourceToConfig(data.source),
        volume: Number.isFinite(Number(data.volume)) ? Math.clamp(Number(data.volume) / 100, 0, 1) : 0.5
      }
    }, readAudioConfig(), (a, b) => (foundry.utils.equals ?? foundry.utils.objectsEqual)({ v: a }, { v: b }));
    await Promise.all(Object.entries(writes).map(([key, value]) => game.settings.set(MODULE_ID, key, value)));
  }
}

/**
 * Which settings a Save writes (pure; exported for tests). A field is written only when the form's
 * value differs from the value stored when the form was rendered (`baseline`), never by comparison
 * with the current value: otherwise a field this GM never touched would overwrite a newer value
 * another GM saved meanwhile. The audio setting is one object holding two independent controls
 * (source, volume): a changed control is laid over the FRESH stored audio, keeping the other one.
 * @param {{title, message, audio}} baseline  raw stored values at render time
 * @param {{title, message, audio}} form      normalized form values
 * @param {object} freshAudio                 readAudioConfig() now
 * @param {(a, b) => boolean} equal
 * @returns {Record<string, *>}  settings key -> value to write
 */
export function planWrites(baseline, form, freshAudio, equal) {
  const out = {};
  for (const key of ["title", "message"]) {
    if (!equal(baseline[key], form[key])) out[key] = form[key];
  }
  const base = baseline.audio && typeof baseline.audio === "object" ? baseline.audio : {};
  const sourceKeys = ["mode", "playlist", "sound"];
  const sourceChanged = sourceKeys.some(k => !equal(base[k], form.audio[k]));
  const volumeChanged = !equal(base.volume, form.audio.volume);
  // Same rule as before for anything else in the stored object (unknown keys): a rewrite drops them.
  const extraKeys = Object.keys(base).some(k => !sourceKeys.includes(k) && k !== "volume");
  if (sourceChanged || volumeChanged || extraKeys) {
    const next = {
      mode: (sourceChanged ? form.audio : freshAudio).mode,
      playlist: (sourceChanged ? form.audio : freshAudio).playlist,
      sound: (sourceChanged ? form.audio : freshAudio).sound,
      volume: (volumeChanged ? form.audio : freshAudio).volume
    };
    out.audio = next;
  }
  return out;
}
