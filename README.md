# Moinen's Technical Break

[![Foundry VTT v13-v14](https://img.shields.io/badge/Foundry_VTT-v13--v14-f06a2f)](https://foundryvtt.com)
[![Latest release](https://img.shields.io/github/v/release/Hexnen/moinens-technical-break?label=release)](https://github.com/Hexnen/moinens-technical-break/releases/latest)

A "we'll be right back" switch for the GM. While the break is on, every player sees only a full-screen notice, hears
only the music you picked, and cannot touch the world. You keep working as usual; when you turn the break off, the
players' pages reload and they are back in the game.

![The player's break screen](docs/images/player-screen.webp)
<sub>What a locked player sees: your title and message on a dark screen, nothing of the world behind it.</sub>

## Features

| | |
|---|---|
| **One-click lock** | A wrench tile beside the players list turns the break on and off |
| **Your text** | Title and message of the break screen; empty fields show the default text |
| **Break music** | Silence, one track or a whole playlist from the world, looping, at a volume you choose |
| **Total silence** | Playlists, ambient sounds, dice and chat sounds, video tiles and A/V feeds are muted on locked clients |
| **No canvas** | Locked players get no map, no pings, no shown journals or images, no dialogs, no Dice So Nice rolls |
| **Live changes** | Edits to the text or music reach locked players as soon as you save |
| **GMs are never locked** | A banner reminds you the break is on and has **Options** and **Turn off** buttons |

## The GM side

![The GM banner and the break options](docs/images/gm-options.webp)
<sub>Left: the banner a GM sees while the break is on. Right: **Technical break options**.</sub>

- **Left click** the wrench tile: start or end the break.
- **Right click** the tile (or the keyboard's context-menu key): **Technical break options**. The same window is under
  **Configure Settings → Moinen's Technical Break → Break options**.
- **Music**: Silence, a single track or **Whole playlist** (a playlist keeps its own order, shuffle and simultaneous
  modes). **Preview** plays it for you only.
- **Volume (%)** is multiplied by each player's own music volume.

## What a locked player gets

- Only the break screen. If the browser blocks autoplay, the screen shows **Click to turn on the break music**; the
  player can mute the music locally.
- Nothing is written to the player's client settings: Foundry's sounds are silenced in memory only.
- A player who joins during the break is locked from the first moment (the world never loads on their screen).
- Turning the break off reloads the players' pages.

The lock is client-side. It stops normal players, not someone who opens the browser's developer tools.

## Installation

In Foundry: **Add-on Modules → Install Module**, paste this manifest URL and click **Install**:

```
https://github.com/Hexnen/moinens-technical-break/releases/latest/download/module.json
```

**Requirements**

- Foundry VTT v13 or v14.
- No other modules.

## Getting started

1. Enable **Moinen's Technical Break** in your world.
2. Right-click the wrench tile next to the players list and set a title, a message and the music. **Save**.
3. Left-click the wrench tile. Players are locked out at once.
4. Press **Turn off** in the banner (or click the tile again) to bring everyone back.

## For module developers

Macros and other modules can drive the break through `game.modules.get("moinens-technical-break").api`:
`enable()`, `disable()`, `toggle()`, `openOptions()` and `isActive()`.

Interface languages: English and Polish.

## Credits

Made by Moinen. Bugs and ideas: [issues](https://github.com/Hexnen/moinens-technical-break/issues).
