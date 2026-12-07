# Tile Inspector Tiled Script

Version: 1.0 (2026-12-07)
Author: Snake
Written with: Claude Opus 5.5
Repo: https://github.com/slserpent/stardew-tiled-scripts
Website: SnakeByteStudios.com

## Overview

A Tiled map tool that shows the tile under your cursor on every tile layer at
once. Stardew Valley maps build each tile from several stacked layers (Back,
Buildings, Buildings1, Front, and so on), and Tile Inspector lets you see the
whole stack without clicking through layers one by one. Especially useful for 
figuring out which layer contains a tile in question.

- Lists layers in the same top-to-bottom order as the Layers panel, including
  layers inside groups.
- Shows a 2x preview of each tile along with its tileset name and tile ID.
- Marks layers with nothing at the cursor as *(empty)*, or *(out of bounds)*
  when the cursor is outside the map.
- **Hide Empty Layers** checkbox leaves out layers with no tile at the cursor.
  Your choice is remembered per project using Tiled's saved sessions.

## Usage

1. Select **Tile Inspector** from the Tools toolbar.
2. Hover over the map. The Tile Inspector dialog opens and updates as you move
   from tile to tile.
3. Check **Hide Empty Layers** to show only the layers that have a tile at the
   cursor.

Closing the dialog keeps it closed until you select the tool again.

## Caveats

- **Only works while the tool is selected.** Tiled doesn't let scripts follow
  the cursor while another tool is active, so the dialog stops updating when
  you switch tools.
- **Hide Empty Layers applies on the next tile.** After toggling the checkbox,
  move the cursor to a different tile to see the change.
- **Vertical spacing.** When the dialog shows fewer rows than before, the
  window keeps its height and spreads the rows apart. Scripts can't control
  this. Resize the window, or close it and reselect the tool, to tighten it up.
- **Flips and rotations aren't shown.** The preview always shows the tile in its
  original orientation.

## Installation

Requirements: Tiled 1.12 or newer.

1. Copy the `Tile Inspector` folder into your Tiled extensions directory:

   | OS      | Extensions directory                              |
   | ------- | ------------------------------------------------- |
   | Windows | `C:/Users/<USER>/AppData/Local/Tiled/extensions/` |
   | macOS   | `~/Library/Preferences/Tiled/extensions/`         |
   | Linux   | `~/.config/tiled/extensions/`                     |

   You can also open this folder from Tiled using "Edit > Preferences > Plugins".

2. Tiled loads new extensions automatically, so no restart is needed. The tool
   icon appears in the Tools toolbar.
