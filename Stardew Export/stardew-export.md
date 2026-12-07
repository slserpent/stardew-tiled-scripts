# Stardew Valley Export Tiled Script

Version: 1.0 (2026-12-07)
Author: Snake
Written with: Claude Opus 5.5
Repo: https://github.com/slserpent/stardew-tiled-scripts
Website: SnakeByteStudios.com

## Overview

Adds a "Stardew Production TMX" export format that saves a clean, game-ready
copy of your map. This keeps tracing layers, reference layers, and layer groups 
in your working (dev) map, and exports a version with only what Stardew Valley 
loads. The open map, including its undo history, is never changed, and unsaved 
edits are included in the export.

- Keeps only the standard Stardew layers: Back, Buildings, Front, AlwaysFront,
  their numbered variants (e.g. `Back2`, `Front-1`), and Paths. All other
  layers are removed.
- Flattens layer groups, which Stardew doesn't support:
  - A group named like a standard layer (e.g. a `Buildings` group of object
    layers) is merged into a single object layer with that name. Properties
    from the group and its layers are combined, with a warning if two values
    conflict.
  - Any other group is dissolved. Standard-named layers inside it move to the
    top level, and everything else is dropped.
  - Group offsets are applied to the layers and objects inside them, so
    nothing shifts position.
- Removes tilesets that are no longer used once the extra layers are gone.
- Tileset image paths are written exactly as they are in the dev map, relative
  to the dev map's folder, no matter where you export to. This lets you export
  directly to your mod's assets without tileset paths being rewritten.
- Prints a summary to the Console listing flattened groups, removed layers,
  and removed tilesets.

## Usage

1. Save your dev map at least once.
2. Choose "File > Export As", set the file type to "Stardew Production TMX",
   and pick a file name.
3. Check the Console ("View > Views and Toolbars > Console") for the summary
   and any warnings.

After the first export, "File > Export" (Ctrl+E) repeats it to the same file.

## Caveats

- **The dev map must be saved first.** The export is built in the dev map's
  folder, so the map needs a location on disk.
- **Mixed groups are dropped.** A standard-named group that contains tile or
  image layers alongside object layers can't be merged, so the whole group is
  dropped with a warning. A standard-named group with no objects is also
  dropped.

## Installation

Requirements: Tiled 1.12 or newer.

1. Copy the `Stardew Export` folder into your Tiled extensions directory:

   | OS      | Extensions directory                              |
   | ------- | ------------------------------------------------- |
   | Windows | `C:/Users/<USER>/AppData/Local/Tiled/extensions/` |
   | macOS   | `~/Library/Preferences/Tiled/extensions/`         |
   | Linux   | `~/.config/tiled/extensions/`                     |

   You can also open this folder from Tiled using "Edit > Preferences > Plugins".

2. Tiled loads new extensions automatically, so no restart is needed. The
   "Stardew Production TMX" format appears in the "File > Export As" file type
   list.
