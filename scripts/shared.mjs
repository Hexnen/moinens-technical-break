export const MODULE_ID = "moinens-technical-break";

/** Default value of the "audio" world setting. `volume` is the slider position 0..1 (perceptual). */
export const AUDIO_DEFAULT = Object.freeze({ mode: "none", playlist: "", sound: "", volume: 0.5 });

/* Single settings-read point (cleanup C6; S9 `settings.get` of dev-shared/sync-primitives.md
 * replaces these two). Both go through game.settings.get at call time, so the in-memory
 * noCanvas override in module.mjs still applies. */

/** Plain read (throws before registration, like game.settings.get). */
export function getSetting(key, namespace = MODULE_ID) {
  return game.settings.get(namespace, key);
}

/** Tolerant read: an exception (e.g. not registered yet) gives `fallback`. */
export function readSetting(key, fallback, namespace = MODULE_ID) {
  try { return game.settings.get(namespace, key); } catch { return fallback; }
}

/** Read the break-audio setting, tolerating missing or malformed stored values. */
export function readAudioConfig() {
  const raw = readSetting("audio", null);
  const cfg = { ...AUDIO_DEFAULT, ...(raw && typeof raw === "object" ? raw : {}) };
  if (!["none", "sound", "playlist"].includes(cfg.mode)) cfg.mode = "none";
  cfg.volume = Number.isFinite(Number(cfg.volume)) ? Math.clamp(Number(cfg.volume), 0, 1) : AUDIO_DEFAULT.volume;
  return cfg;
}

/** Encode / decode the single <select> value used by the options dialog. */
export function configToSource(cfg) {
  if (cfg.mode === "sound" && cfg.playlist && cfg.sound) return `sound:${cfg.playlist}:${cfg.sound}`;
  if (cfg.mode === "playlist" && cfg.playlist) return `playlist:${cfg.playlist}`;
  return "none";
}

export function sourceToConfig(source) {
  const [mode, playlist = "", sound = ""] = String(source || "none").split(":");
  if (mode === "sound" && playlist && sound) return { mode, playlist, sound };
  if (mode === "playlist" && playlist) return { mode, playlist, sound: "" };
  return { mode: "none", playlist: "", sound: "" };
}

function sortedSounds(playlist) {
  const sounds = playlist.sounds.contents.filter(s => s.path);
  try { return sounds.sort(playlist._sortSounds.bind(playlist)); }
  catch { return sounds.sort((a, b) => (a.sort - b.sort) || a.name.localeCompare(b.name)); }
}

/**
 * Resolve a config into what should actually play.
 * @returns {{key: string, kind: "sequence"|"simultaneous", shuffle: boolean,
 *            tracks: {path: string, name: string}[]} | null}  null = silence
 */
export function resolveAudio(cfg) {
  if (!cfg || cfg.mode === "none") return null;
  const playlist = game.playlists?.get(cfg.playlist);
  if (!playlist) return null;
  const track = s => ({ path: s.path, name: s.name || s.path.split("/").pop() });

  if (cfg.mode === "sound") {
    const sound = playlist.sounds.get(cfg.sound);
    if (!sound?.path) return null;
    const tracks = [track(sound)];
    return { key: JSON.stringify(["s", sound.path]), kind: "sequence", shuffle: false, tracks };
  }

  const tracks = sortedSounds(playlist).map(track);
  if (!tracks.length) return null;
  const { SHUFFLE, SIMULTANEOUS } = CONST.PLAYLIST_MODES;
  const kind = playlist.mode === SIMULTANEOUS ? "simultaneous" : "sequence";
  const shuffle = playlist.mode === SHUFFLE;
  return { key: JSON.stringify(["p", kind, shuffle, tracks.map(t => t.path)]), kind, shuffle, tracks };
}

/** Slider position (0..1) -> playback volume, scaled by this client's own music volume (read only). */
export function effectiveVolume(sliderValue) {
  const global = Number(readSetting("globalPlaylistVolume", 1, "core")) ?? 1; // 1 while not registered yet
  const curve = foundry.audio?.AudioHelper?.inputToVolume?.(sliderValue) ?? Math.pow(sliderValue, 1.5);
  return Math.clamp(curve * (Number.isFinite(global) ? global : 1), 0, 1);
}
