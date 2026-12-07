# Suggest Tiles Stardew Valley Tiled Script

Version: 1.0 (2026-12-07)
Author: Snake
Written with: Claude Opus 5.5
Repo: https://github.com/slserpent/stardew-tiled-scripts
Website: SnakeByteStudios.com

## Overview

A Tiled map tool that suggests which tiles fit at a location, based on how 
adjacent tiles are placed next to each other in existing Stardew Valley maps. 
Click a tile and get a ranked list of tiles that commonly appear there, ready 
to paint with. This is most useful for cliffs and edges, which are spread out 
across multiple tilesheets and can be especially difficult to match up. Great 
for starting out with Stardew Valley mapping but gets less useful once you 
learn the tilesheets.

- Suggestions come from a database built from a set of maps you choose (e.g.
  all vanilla maps). A Python script for building it is included.
- Shows the 8 tiles surrounding the clicked spot, each with a checkbox to
  include or ignore that direction. A center checkbox toggles all eight at
  once.
- Ranks up to 20 suggestions by how often each tile appears next to the
  surrounding tiles, favoring tiles that agree with several neighbors at once.
- Click a suggestion's button to make that tile your current brush.
- Switch between databases from a dropdown in the dialog. Your choice is
  remembered per project using Tiled's saved sessions.

## Usage

1. Select the tile layer you want to work on.
2. Select **Suggest Tiles** from the Tools toolbar. The Suggest Tiles dialog
   opens.
3. Left-click a tile on the map. The dialog shows its surrounding tiles and the
   suggestions for that location. The current tile is outlined in red when it 
   appears among the suggestions.
4. Uncheck any tile directions you want to ignore (i.e. any tile that isn't 
   relevant). Suggestions update immediately.
5. Click the button under a suggestion to make it your brush, then click on 
   the map to paint it with the Stamp Brush.
6. Right-click with the Stamp Brush to clear the brush. Suggest Tiles is
   reselected automatically, ready for the next location.

Right-click on the map with Suggest Tiles to clear the current location.

### Included Databases

- all_maps_and_patterns.json - Based on all vanilla Stardew maps plus a 
  reference map with all possible terrain tile neighbor combinations. 
  `--mode all --min-count 1`
- tile_patterns_only.json - Based only on a reference map with all possible 
  terrain tile neighbor combinations. A much smaller database.
  `--mode all --min-count 1`

## Building a Database

Suggestions need at least one database file. The included
`build_neighbor_db.py` reads a list of maps and records, for every tile, which
tiles appear in each of the 8 directions around it and how often.

Requirements: Python 3.6 or newer (no extra packages).

1. Create a text file listing the maps to learn from, one full path per line.
   Blank lines and lines starting with `#` are ignored.

2. Run the script on the list:

```
python build_neighbor_db.py maps.txt --mode all --min-count 2
```

   This writes `out/maps.json`, named after your list file, plus one
   database per layer in `out/per-layer/` (e.g. `maps-Back.json`). Progress
   and any skipped maps are printed as it runs.

3. Copy the `.json` files you want into the `suggest_dbs` folder inside the
   installed `Suggest Tiles` folder. Rename them if you like, since the file
   name is what appears in the dropdown.

Options:

| Option              | Default | Description                                                                        |
| ------------------- | ------- | ---------------------------------------------------------------------------------- |
| `--output-dir DIR`  | `out`   | Folder to write the database files into.                                           |
| `--mode MODE`       | `both`  | `all` for one combined database, `per-layer` for one per layer, or `both`.         |
| `--min-count N`     | `3`     | Drops neighbor pairs seen fewer than N times. Lower values give more suggestions but larger, noisier files. |


Map requirements for the database builder:

- Tile layer data must use CSV format without compression. All Stardew maps 
  should already use this format.
- Tilesets must be embedded in the map, not external `.tsx` files, and use
  16x16 tiles. Maps that don't qualify are skipped with a warning.
- Only Back, Buildings, Front, and AlwaysFront layers (and their numbered
  variants) are read. Layers inside groups are not read.
- Flipped or rotated tiles are ignored.

## Caveats

- **Tilesets are matched by image file name.** Suggestions only appear for
  tilesets whose image name (e.g. `spring_outdoorsTileSheet`) also appears in
  the database. Tilesets with other images get no suggestions.
- **Only the current layer is used.** The surrounding tiles are read from the
  layer that was selected when you clicked, so make sure it's the one you're
  working on.
- **Flipped and rotated neighbors are ignored.** They're outlined in red in the
  dialog and left out of the suggestions, because the database doesn't record
  them. The preview shows them in their original orientation. Vanilla Stardew 
  maps don't use rotation or flips but they are possible for SMAPI loaded maps.
- **Database files can be large.** A database built from all vanilla maps with
  `--min-count 1` is around 8 MB and may take a moment to load when you switch
  to it. Also, might be a bit crashy when switching databases.

## Installation

Requirements: Tiled 1.12 or newer.

1. Copy the `Suggest Tiles` folder into your Tiled extensions directory:

   | OS      | Extensions directory                              |
   | ------- | ------------------------------------------------- |
   | Windows | `C:/Users/<USER>/AppData/Local/Tiled/extensions/` |
   | macOS   | `~/Library/Preferences/Tiled/extensions/`         |
   | Linux   | `~/.config/tiled/extensions/`                     |

   You can also open this folder from Tiled using "Edit > Preferences > Plugins".

   Only `suggest-tiles.js`, `suggest-tiles.png`, and a `suggest_dbs` folder
   are needed in the installed copy. The database builder can be run from
   anywhere.

2. Create a `suggest_dbs` folder inside the installed `Suggest Tiles` folder
   and add at least one database (see "Building a Database" above).

3. Tiled loads new extensions automatically, so no restart is needed. The tool
   icon appears in the Tools toolbar.
