# Moinen's Technical Break

Foundry VTT v13/v14 module. When the technical break is on, non-GM users see only a full-screen
"technical break" splash and cannot interact with anything. GMs are never locked and get a banner
with a "Turn off" button.

- Settings: *Technical break active*, *Screen title*, *Message* (world scope, applies live).
- Macro API: `game.modules.get("moinens-technical-break").api.enable() / disable() / toggle()`.
- GM wrench tile docked to the right edge of the players panel (bottom-left) toggles the break.
- Turning the break off reloads the players' pages.

Install via manifest URL:
`https://github.com/Hexnen/moinens-technical-break/releases/latest/download/module.json`

Note: the lock is client-side; it stops normal players, not someone using browser devtools.
