/// <reference types="@mapeditor/tiled-api" />

// Adds four Map menu entries (Spring / Summer / Fall / Winter) that swap every
// seasonal Stardew tilesheet in the active map to the chosen season. A tileset
// is seasonal when its image file name starts with "spring_", "summer_",
// "fall_" or "winter_". Only the tileset's image path changes, so tile data,
// tile properties and animations are untouched; picking the original season
// again restores the map exactly.
//
// Tilesets are skipped (with a console warning) when:
//   - the tileset is external (.tsx), since editing it would affect every map
//     that uses it
//   - the target season's image file does not exist
//   - the target image's dimensions differ from the current image's

// Seasons in menu order, also used to build the file name pattern.
var SEASONS = ["spring", "summer", "fall", "winter"];

// Matches a seasonal prefix on the file name part of a path. Group 1 is the
// directory portion (including trailing slash), group 2 the season, group 3
// the rest of the file name.
var SEASON_PATTERN = new RegExp("^(.*[\\\\/])?(" + SEASONS.join("|") + ")_([^\\\\/]+)$", "i");

// Capitalize a season name for menu labels and messages.
function titleCase(s) {
    return s.charAt(0).toUpperCase() + s.slice(1);
}

// Embedded tilesets have no file of their own; external ones have a .tsx path.
function isExternal(tileset) {
    return !!tileset.fileName;
}

// Return the on-disk path for an image, trying the path as-is and then with
// ".png" appended. Returns null when neither exists.
function resolveImagePath(path) {
    if (File.exists(path)) return path;
    if (File.exists(path + ".png")) return path + ".png";
    return null;
}

// Swap all seasonal tilesets in the active map to the given season.
function swapSeason(season) {
    var map = tiled.activeAsset;
    if (!map || !map.isTileMap) {
        tiled.alert("Open a map first.");
        return;
    }

    // Tallies for the summary line.
    var swapped = 0, unchanged = 0, skipped = 0;
    var prefix = "Season Swap: ";

    // Plan first, apply second, so every check happens before any change.
    var plan = [];
    var tilesets = map.tilesets;
    for (var i = 0; i < tilesets.length; i++) {
        var ts = tilesets[i];
        var path = ts.imageFileName;
        // Image collection tilesets have no single image; ignore them.
        if (!path) continue;

        var m = SEASON_PATTERN.exec(path);
        // Not a seasonal sheet; ignore silently.
        if (!m) continue;

        // Already on the requested season.
        if (m[2].toLowerCase() === season) {
            unchanged++;
            continue;
        }

        // External tilesets are left alone to avoid modifying shared files.
        if (isExternal(ts)) {
            tiled.warn(prefix + "skipped external tileset \"" + ts.name + "\" (" + ts.fileName + ")");
            skipped++;
            continue;
        }

        var newPath = (m[1] || "") + season + "_" + m[3];

        // Target sheet must exist on disk. Stardew maps often omit the
        // extension (Qt's loader probes for it), so fall back to ".png".
        var diskPath = resolveImagePath(newPath);
        if (!diskPath) {
            tiled.warn(prefix + "skipped \"" + ts.name + "\", file not found: " + newPath);
            skipped++;
            continue;
        }

        // Load the target image off-map to compare dimensions before switching.
        var img = new Image(diskPath);
        if (img.width !== ts.imageWidth || img.height !== ts.imageHeight) {
            tiled.warn(prefix + "skipped \"" + ts.name + "\", size mismatch: current "
                + ts.imageWidth + "x" + ts.imageHeight + ", " + season + " "
                + img.width + "x" + img.height + " (" + newPath + ")");
            skipped++;
            continue;
        }

        plan.push({ tileset: ts, path: newPath });
    }

    // Apply all planned swaps.
    for (var j = 0; j < plan.length; j++) {
        plan[j].tileset.imageFileName = plan[j].path;
    }
    swapped = plan.length;

    // Changing a tileset image doesn't redraw the minimap. Toggling a layer's
    // visibility off and back on emits a layer change that does.
    if (swapped > 0 && map.layerCount > 0) {
        var layer = map.layerAt(0);
        var visible = layer.visible;
        layer.visible = !visible;
        layer.visible = visible;
    }

    tiled.log(prefix + titleCase(season) + ": " + swapped + " swapped, "
        + unchanged + " already " + season + ", " + skipped + " skipped.");
}

// Register one action per season and collect their menu entries.
var menuItems = [{ separator: true }];
SEASONS.forEach(function(season) {
    var id = "SeasonSwap" + titleCase(season);
    var action = tiled.registerAction(id, function() { swapSeason(season); });
    action.text = "Switch Season: " + titleCase(season);
    // Per-season menu icon bundled next to the script (e.g. icon-spring.png).
    action.icon = "ext:icon-" + season + ".png";
    action.iconVisibleInMenu = true;
    menuItems.push({ action: id });
});

tiled.extendMenu("Map", menuItems);
