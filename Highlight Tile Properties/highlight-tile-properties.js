/// <reference types="@mapeditor/tiled-api" />

// Each entry pairs a tile property with the standard layer the game reads it from.
// Only unsuffixed vanilla layers (Back, Buildings, Front, AlwaysFront) count for
// tile properties; offset layers like "Back-1" or "Back2" are render-only.
// Menu items are grouped by layer (in order of first appearance here).
// Optional "value" restricts matches to tiles whose property equals it
// (compared as strings, e.g. value: "T").
var HIGHLIGHT_PROPERTIES = [
    { property: "BeachSpawn",  layer: "Back" },
    // Buildable: "T"/"true" = buildable; "F" = not buildable (even if Diggable);
    // any other value or absent = buildable only if the tile is also Diggable
    { property: "Buildable",   layer: "Back" },
    { property: "Buildable",   layer: "Back", value: "T" },
    { property: "Buildable",   layer: "Back", value: "F" },
    { property: "Diggable",    layer: "Back" },
    // NoSpawn: "Grass"/"Tree" = block only that spawn type; "false" = no block;
    // any other value ("All", "T", "true", even "F") = block all spawns
    { property: "NoSpawn",     layer: "Back" },
    { property: "NoSpawn",     layer: "Back", value: "All" },
    { property: "NoSpawn",     layer: "Back", value: "Grass" },
    { property: "NoSpawn",     layer: "Back", value: "Tree" },
    { property: "NoSpawn",     layer: "Back", value: "false" },
    //{ property: "NPCBarrier",  layer: "Back" },
    // Passable on Back BLOCKS movement if present, regardless of value
    { property: "Passable",    layer: "Back" },
    // Water: any value = water; "I" = water that isn't drawn
    { property: "Water",       layer: "Back" },
    //{ property: "Water",       layer: "Back", value: "I" },
    //{ property: "WaterSource", layer: "Back" },
	// Passable on Buildings ALLOWS movement if present, regardless of value (but does not override Passable on Back)
    { property: "Passable",    layer: "Buildings" },
    { property: "NPCPassable", layer: "Buildings" },
	{ property: "SnakeGrassSpawnSpread", layer: "Back" },
];

// Recursively gather all tile layers, descending into group layers
function collectTileLayers(layers, out) {
    for (var i = 0; i < layers.length; i++) {
        var l = layers[i];
        if (l.isGroupLayer) {
            collectTileLayers(l.layers, out);
        } else if (l.isTileLayer) {
            out.push(l);
        }
    }
}

// True if the tile has the property (including inherited values) and, when
// a value is given, the property's value matches it
function tileMatches(tile, propName, value) {
    if (!tile) return false;
    var actual = tile.resolvedProperty(propName);
    if (actual === undefined) return false;
    return value === undefined || String(actual) === String(value);
}

// Build the "Property" or "Property=Value" part of labels
function propertyLabel(propName, value) {
    return value === undefined ? propName : propName + "=" + value;
}

// Select every tile on the named layer(s) that has the given property (and value)
function highlightMatching(propName, value, layerName) {
    var map = tiled.activeAsset;
    if (!map || !map.isTileMap) {
        tiled.alert("No active tile map.");
        return;
    }

    // Keep only tile layers whose name exactly matches the standard layer
    var layers = [];
    collectTileLayers(map.layers, layers);
    layers = layers.filter(function(l) { return l.name === layerName; });

    // Scan each layer's occupied area for matching tiles
    var matches = [];
    for (var i = 0; i < layers.length; i++) {
        var layer = layers[i];
        var b = layer.region().boundingRect;
        for (var y = b.y; y < b.y + b.height; y++) {
            for (var x = b.x; x < b.x + b.width; x++) {
                var tile = layer.tileAt(x, y);
                if (tileMatches(tile, propName, value)) {
                    matches.push(Qt.rect(x, y, 1, 1));
                }
            }
        }
    }

    // Replace the current selection with the matches as one undoable step
    var propText = propertyLabel(propName, value);
    map.macro("Highlight " + propText + " (" + layerName + ")", function() {
        map.selectedArea.set(Qt.rect(0, 0, 0, 0));
        for (var i = 0; i < matches.length; i++) {
            map.selectedArea.add(matches[i]);
        }
    });

    tiled.log("Highlighted " + matches.length + " tile(s) with property '" + propText +
              "' on layer '" + layerName + "'.");
}

// Clear the selection on the active map
function clearHighlight() {
    var map = tiled.activeAsset;
    if (!map || !map.isTileMap) return;
    map.macro("Clear Highlight", function() {
        map.selectedArea.set(Qt.rect(0, 0, 0, 0));
    });
}

// Group entries by layer, preserving the order layers first appear in
var layerOrder = [];
var entriesByLayer = {};
HIGHLIGHT_PROPERTIES.forEach(function(entry) {
    if (!entriesByLayer[entry.layer]) {
        entriesByLayer[entry.layer] = [];
        layerOrder.push(entry.layer);
    }
    entriesByLayer[entry.layer].push(entry);
});

// Register one action per entry, with a separator before each layer group
var menuItems = [];
layerOrder.forEach(function(layerName) {
    menuItems.push({ separator: true });
    entriesByLayer[layerName].forEach(function(entry) {
        var propName = entry.property;
        var value = entry.value;
        var propText = propertyLabel(propName, value);
        // Include the value in the ID so entries differing only by value stay unique
        var actionId = "HighlightProperty_" + propText + "_" + layerName;
        tiled.registerAction(actionId, function() {
            highlightMatching(propName, value, layerName);
        }).text = "Highlight: " + propText + " (" + layerName + ")";
        menuItems.push({ action: actionId });
    });
});

// Clear action goes last, in its own group
tiled.registerAction("HighlightProperty_Clear", function() {
    clearHighlight();
}).text = "Clear Highlight";
menuItems.push({ separator: true });
menuItems.push({ action: "HighlightProperty_Clear" });

tiled.extendMenu("Map", menuItems);
