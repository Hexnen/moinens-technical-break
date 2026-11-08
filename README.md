# Moinen's Technical Break

Foundry VTT v13/v14 module. When the technical break is on, non-GM users see only a full-screen
"technical break" splash, hear nothing and cannot interact with anything. GMs are never locked and
get a banner with "Options" and "Turn off" buttons.

- GM wrench tile docked to the right edge of the players panel: left click toggles the break,
  right click (or the keyboard context-menu key) opens the break options.
- Break options (also under Configure Settings → Break options): screen title, message, break
  music (silence, one track or a whole playlist from the world's playlists), volume, preview.
  Changes apply live to locked players.
- Turning the break off reloads the players' pages.
- Macro API: `game.modules.get("moinens-technical-break").api.enable() / disable() / toggle() / openOptions() / isActive()`.

What a locked player gets:

- No Foundry audio: playlists, ambient sounds, interface sounds (dice, chat), video tiles, A/V
  feeds and media in chat are silenced in memory only; no client volume setting is written.
- Only the chosen break music, played locally and looping (a playlist follows its own order,
  shuffled if the playlist is in shuffle mode, all tracks at once in simultaneous mode), at the
  GM's volume multiplied by the player's own music volume. If the browser blocks autoplay, the
  splash shows a "click to turn on the break music" button. The player can mute it locally.
- No canvas: a page locked from load runs in Foundry's no-canvas mode (in memory); a player locked
  mid-session gets a blank, stopped canvas. Scene changes, pings, shown journals/images, dialogs,
  Dice So Nice animations and other windows never reach the screen.

Install via manifest URL:
`https://github.com/Hexnen/moinens-technical-break/releases/latest/download/module.json`

Note: the lock is client-side; it stops normal players, not someone using browser devtools.
