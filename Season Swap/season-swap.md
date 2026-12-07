# Season Swap Stardew Valley Tiled Script

Version: 1.0 (2026-12-07)
Author: Snake
Written with: Claude Opus 5.5
Repo: https://github.com/slserpent/stardew-tiled-scripts
Website: SnakeByteStudios.com

## Overview

Adds menu commands that switch every seasonal tilesheet in the open map to
Spring, Summer, Fall, or Winter, so you can one-click preview how an outdoor 
map looks across the seasons without editing tilesets by hand.

- A tilesheet counts as seasonal when its image file name starts with
  `spring_`, `summer_`, `fall_`, or `winter_` (e.g. `spring_outdoorsTileSheet`).
- Only the tilesheet image is swapped. Tiles, tile properties, and animations
  stay as they are, and switching back to the original season restores the map
  exactly.
- Before changing anything, each sheet is checked: the target season's image
  must exist and be the same size as the current one. Sheets that fail a check
  are skipped with a warning in the Console.
- A one-line summary in the Console reports how many sheets were swapped,
  already on that season, or skipped.

## Usage

1. Open a map that uses seasonal tilesheets.
2. Choose "Map > Switch Season: Spring / Summer / Fall / Winter".
3. Check the Console ("View > Views and Toolbars > Console") for the summary
   and any skipped sheets.

## Caveats

- **Switch back before saving.** The swapped image paths are saved into the
  map. Stardew Valley maps normally reference the `spring_` sheets, and the
  game swaps seasons itself, so switch back to Spring before you save.
- **Switching seasons doesn't create a history checkpoint.** So, you'll have to 
  undo season switches by using the menu options again.
- **External tilesets (.tsx) are skipped.** Changing one would affect every map
  that uses it. Only tilesets embedded in the map are swapped.
- **Seasonal images must sit side by side.** The target season's sheet is
  looked for in the same folder as the current one, using the same name with
  the season prefix changed.

## Installation

Requirements: Tiled 1.12 or newer.

1. Copy the `Season Swap` folder into your Tiled extensions directory:

   | OS      | Extensions directory                              |
   | ------- | ------------------------------------------------- |
   | Windows | `C:/Users/<USER>/AppData/Local/Tiled/extensions/` |
   | macOS   | `~/Library/Preferences/Tiled/extensions/`         |
   | Linux   | `~/.config/tiled/extensions/`                     |

   You can also open this folder from Tiled using "Edit > Preferences > Plugins".

2. Tiled loads new extensions automatically, so no restart is needed. The
   season commands appear at the bottom of the Map menu.
