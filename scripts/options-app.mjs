import { MODULE_ID, readAudioConfig, configToSource, sourceToConfig, resolveAudio, effectiveVolume } from "./shared.mjs";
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

  #preview = new BreakPlayer({
    onChange: () => this.#syncPreviewButton(),
    // Moved/renamed/missing files only show up when loaded: tell the GM instead of failing silently.
    onFail: () => ui.notifications.warn("MTB.Options.PreviewFailed", { localize: true })
  });

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const cfg = readAudioConfig();
    let source = configToSource(cfg);
    const missing = source !== "none" && !resolveAudio(cfg);
    if (missing) source = "none";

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
      title: game.settings.get(MODULE_ID, "title"),
      message: game.settings.get(MODULE_ID, "message"),
      defaultTitle: game.i18n.localize("MTB.DefaultTitle"),
      defaultMessage: game.i18n.localize("MTB.DefaultMessage"),
      noneSelected: source === "none",
      playlists,
      noPlaylists: !playlists.length,
      missing,
      volume: Math.round(cfg.volume * 100),
      active: !!game.settings.get(MODULE_ID, "active")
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

  static async #onSubmit(event, form, formData) {
    const data = formData.object;
    const changes = [];
    const setIfChanged = (key, value) => {
      const current = game.settings.get(MODULE_ID, key);
      if (!foundry.utils.objectsEqual({ v: current }, { v: value })) changes.push(game.settings.set(MODULE_ID, key, value));
    };
    setIfChanged("title", String(data.title ?? "").trim());
    setIfChanged("message", String(data.message ?? "").replace(/\s+$/, ""));
    const volume = Number.isFinite(Number(data.volume)) ? Math.clamp(Number(data.volume) / 100, 0, 1) : 0.5;
    setIfChanged("audio", { ...sourceToConfig(data.source), volume });
    await Promise.all(changes);
  }
}
