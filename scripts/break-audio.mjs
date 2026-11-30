/**
 * Local, client-only playback of the break audio. Uses plain HTMLAudioElements, so it is
 * completely independent of Foundry's own AudioContexts (which are silenced during a break)
 * and of whatever the GM plays for himself.
 *
 * States: "idle" (nothing to play), "loading", "playing", "blocked" (the browser refused to
 * start audio without a user gesture; call resume() from a click to start it).
 */
import { MODULE_ID } from "./shared.mjs";

/** Elements created here; the break's media guard leaves them unmuted. */
export const OWN_MEDIA = new WeakSet();

export class BreakPlayer {
  constructor({ onChange, onFail } = {}) {
    this.onChange = onChange ?? (() => {});
    /** Called once when every track failed to load and playback gave up. */
    this.onFail = onFail ?? (() => {});
  }

  /** @type {HTMLAudioElement[]} */
  #els = [];
  #spec = null;
  #order = [];
  #index = 0;
  #errors = 0;
  #volume = 1;
  #token = 0;

  state = "idle";
  muted = false;
  /** Name of the track currently heard (sequence) or null. */
  current = null;

  get key() { return this.#spec?.key ?? null; }

  /**
   * Start (or keep) playing a resolved spec. Same spec = only the volume is updated.
   * @param {object|null} spec    see resolveAudio()
   * @param {number} volume       final element volume 0..1
   */
  play(spec, volume) {
    this.#volume = volume;
    if (!spec) return this.stop();
    if (spec.key === this.key && this.state !== "idle") return this.setVolume(volume);
    this.stop({ silent: true });
    this.#spec = spec;
    this.#errors = 0;
    const token = ++this.#token;
    if (spec.kind === "simultaneous") {
      this.current = null;
      for (const t of spec.tracks) {
        const el = this.#makeElement(t.path, token);
        el.loop = true;
        this.#els.push(el);
      }
      this.#setState("loading");
      for (const el of this.#els) this.#start(el, token);
    } else {
      this.#order = this.#makeOrder();
      this.#index = 0;
      const el = this.#makeElement(null, token);
      el.loop = spec.tracks.length === 1;
      el.addEventListener("ended", () => { if (token === this.#token) this.#advance(token); });
      this.#els.push(el);
      this.#setState("loading");
      this.#loadCurrent(token);
    }
  }

  /** Retry playback inside a user gesture (the click-to-enable prompt). */
  resume() {
    if (this.state !== "blocked") return;
    const token = this.#token;
    this.#setState("loading");
    for (const el of this.#els) this.#start(el, token);
  }

  setVolume(volume) {
    this.#volume = volume;
    for (const el of this.#els) el.volume = Math.clamp(volume, 0, 1);
  }

  setMuted(muted) {
    this.muted = !!muted;
    for (const el of this.#els) el.muted = this.muted;
    this.onChange(this);
  }

  stop({ silent = false } = {}) {
    this.#token++;
    for (const el of this.#els) {
      try { el.pause(); el.removeAttribute("src"); el.load(); } catch { /* ignore */ }
    }
    this.#els = [];
    this.#spec = null;
    this.current = null;
    if (silent) this.state = "idle";
    else this.#setState("idle");
  }

  /* -------------------------------------------- */

  #makeElement(src, token) {
    const el = new Audio();
    OWN_MEDIA.add(el);
    el.preload = "auto";
    el.volume = Math.clamp(this.#volume, 0, 1);
    el.muted = this.muted;
    el.addEventListener("playing", () => {
      if (token !== this.#token) return;
      this.#errors = 0;
      this.#setState("playing");
    });
    el.addEventListener("error", () => {
      if (token !== this.#token || !el.getAttribute("src")) return;
      this.#onTrackError(el, token);
    });
    if (src) el.src = src;
    return el;
  }

  #start(el, token) {
    let p;
    try { p = el.play(); } catch (err) { return this.#onPlayRejected(err, token); }
    p?.catch?.(err => this.#onPlayRejected(err, token));
  }

  #onPlayRejected(err, token) {
    if (token !== this.#token) return;
    if (err?.name === "NotAllowedError") this.#setState("blocked");
    // AbortError (src replaced mid-load) and NotSupportedError are handled by the error event.
  }

  #onTrackError(el, token) {
    const spec = this.#spec;
    if (!spec) return;
    this.#errors++;
    console.warn(`${MODULE_ID} | break audio could not load ${el.currentSrc || el.src}`);
    if (spec.kind === "simultaneous") {
      el.pause();
      if (this.#errors >= this.#els.length) this.#giveUp();
      return;
    }
    // A whole cycle of failures: give up quietly instead of looping on broken files.
    if (this.#errors >= spec.tracks.length) return this.#giveUp();
    this.#advance(token);
  }

  #giveUp() {
    this.stop();
    try { this.onFail(this); } catch (err) { console.error(err); }
  }

  #makeOrder() {
    const idx = this.#spec.tracks.map((_, i) => i);
    if (this.#spec.shuffle) {
      for (let i = idx.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [idx[i], idx[j]] = [idx[j], idx[i]];
      }
    }
    return idx;
  }

  #advance(token) {
    if (token !== this.#token || !this.#spec) return;
    this.#index++;
    if (this.#index >= this.#order.length) {
      this.#order = this.#makeOrder();
      this.#index = 0;
    }
    this.#loadCurrent(token);
  }

  #loadCurrent(token) {
    const el = this.#els[0];
    const t = this.#spec.tracks[this.#order[this.#index]];
    if (!el || !t) return;
    this.current = t.name;
    el.src = t.path;
    // Keep the "blocked" state sticky until the user clicks: do not spam play() attempts.
    if (this.state !== "blocked") this.#start(el, token);
    this.onChange(this);
  }

  #setState(state) {
    if (this.state === state) return;
    this.state = state;
    this.onChange(this);
  }
}
