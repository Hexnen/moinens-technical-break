export const MODULE_ID = "moinens-technical-break";

/** Default value of the "audio" world setting. `volume` is the slider position 0..1 (perceptual). */
export const AUDIO_DEFAULT = Object.freeze({ mode: "none", playlist: "", sound: "", volume: 0.5 });

/** Read the break-audio setting, tolerating missing or malformed stored values. */
export function readAudioConfig() {
  let raw;
  try { raw = game.settings.get(MODULE_ID, "audio"); } catch { raw = null; }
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
  let global = 1;
  try { global = Number(game.settings.get("core", "globalPlaylistVolume")) ?? 1; } catch { /* not registered yet */ }
  const curve = foundry.audio?.AudioHelper?.inputToVolume?.(sliderValue) ?? Math.pow(sliderValue, 1.5);
  return Math.clamp(curve * (Number.isFinite(global) ? global : 1), 0, 1);
}
