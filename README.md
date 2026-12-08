# Stardew Valley Tiled Scripts

Script extensions for the [Tiled](https://www.mapeditor.org/) map editor that 
make Stardew Valley map creation easier. Each script is standalone; see its 
individual readme for features, usage, and installation.

## Tile Inspector

A map tool that shows the tile under your cursor on every tile layer at once,
with a preview, tileset name, and tile ID for each. Handy for figuring out
which layer contains a tile in question.

![Tile Inspector](screenshots/tile-inspector.png)

[Tile Inspector readme](Tile%20Inspector/tile-inspector.md)

## Suggest Tiles

A map tool that suggests which tiles fit at a location, based on how tiles are
placed next to each other in existing Stardew Valley maps. Most useful for
matching up cliffs and edges spread across multiple tilesheets. Includes a
Python script for building suggestion databases from your own set of maps.

![Suggest Tiles](screenshots/suggest-tiles.png)

[Suggest Tiles readme](Suggest%20Tiles/suggest-tiles.md)

## Highlight Tile Properties

Menu commands that select every tile with a given tile property, such as
`Diggable`, `Passable`, or `Water`, so you can see where gameplay properties
are applied. The property list is easy to customize.

![Highlight Tile Properties](screenshots/highlight-tile-properties.png)

[Highlight Tile Properties readme](Highlight%20Tile%20Properties/highlight-tile-properties.md)

## Season Swap

Menu commands that switch every seasonal tilesheet in the open map to Spring, 
Summer, Fall, or Winter, for a one-click preview of how an outdoor map
looks across the seasons.

![Season Swap](screenshots/season-swap.png)

[Season Swap readme](Season%20Swap/season-swap.md)

## Stardew Export

An export format that saves a clean, game-ready copy of your map. Keep tracing
layers, reference layers, and layer groups in your working map, and export a
version with only the layers and tilesets Stardew Valley can load.

![Stardew Export](screenshots/stardew-export.png)

[Stardew Export readme](Stardew%20Export/stardew-export.md)
