# Highlight Tile Properties Stardew Valley Tiled Script

Version: 1.0 (2026-12-07)
Author: Snake
Written with: Claude Opus 5.5
Repo: https://github.com/slserpent/stardew-tiled-scripts
Website: SnakeByteStudios.com

## Overview

Adds menu commands that select every tile on the map with a given tile
property, such as `Diggable`, `Passable`, or `Water`. Gameplay properties are
invisible in the map view, so this gives a quick way to see where tiles can be
dug, walked on, or built on, and to spot tiles placed in the wrong spot.

- One command per property, grouped by the layer the game reads it from (Back
  or Buildings).
- Some properties also have commands for specific values (e.g.
  `NoSpawn=Grass`), for properties whose effect depends on the value.
- Properties set on the tileset or inherited from a tile's class are included.
- Each highlight replaces the current selection as a single undoable step.
- The property list is easy to edit at the top of the script.

## Usage

1. Open a map.
2. Choose "Map > Highlight: <Property> (<Layer>)". Matching tiles are selected
   on the map, and the Console reports how many were found.
3. Choose "Map > Clear Highlight" to clear the selection, or use "Edit > Undo".

### Included Properties

- Back: `BeachSpawn`, `Buildable`, `Diggable`, `NoSpawn`, `Passable`, and 
  `Water`
- Buildings: `Passable` and `NPCPassable`

See the Stardew Valley Wiki (https://stardewvalleywiki.com/Modding:Maps#Known_tile_properties) 
for what each property does.

### Customizing Properties

Edit the `HIGHLIGHT_PROPERTIES` list at the top of
`highlight-tile-properties.js`. Each entry names a property and the layer to
search, with an optional value to match:

```js
{ property: "Diggable", layer: "Back" },
{ property: "NoSpawn",  layer: "Back", value: "Grass" },
```

Tiled reloads the script when you save it, and the Map menu updates to match.

## Caveats

- **Only exact layer names are searched.** The game reads tile properties only
  from the plain Back, Buildings, Paths, Front, and AlwaysFront layers, so 
  numbered variants like `Back2` or `Back-1` are skipped. This is by design as 
  tile properties are not read from numbered layer variants.
- **Values must match exactly.** Value-specific commands compare text exactly,
  including capitalization, so `T` doesn't match `true`. (TODO: Could make 
  values be regexes if more flexibility is needed here.)
- **Highlighting replaces your selection.** Any tiles you had selected are
  deselected. Use "Edit > Undo" to get the previous selection back.

## Installation

Requirements: Tiled 1.12 or newer.

1. Copy the `Highlight Tile Properties` folder into your Tiled extensions
   directory:

   | OS      | Extensions directory                              |
   | ------- | ------------------------------------------------- |
   | Windows | `C:/Users/<USER>/AppData/Local/Tiled/extensions/` |
   | macOS   | `~/Library/Preferences/Tiled/extensions/`         |
   | Linux   | `~/.config/tiled/extensions/`                     |

   You can also open this folder from Tiled using "Edit > Preferences > Plugins".

2. Tiled loads new extensions automatically, so no restart is needed. The
   highlight commands appear at the bottom of the Map menu.
