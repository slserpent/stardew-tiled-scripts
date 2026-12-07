/// <reference types="@mapeditor/tiled-api" />

// Exports a "production" copy of a Stardew dev map, leaving the open dev map
// (and its undo history) untouched. The copy keeps only layers whose names are
// standard Stardew layers (Back, Buildings, Front, AlwaysFront with optional
// offsets like "Back-1" / "Back2", plus "Paths") and drops tilesets no longer
// used once the reference layers are gone. Tiled's own TMX writer recalculates
// every tileset firstgid and layer GID on write, so no manual remapping needed.
//
// Group layers are flattened first, since Stardew doesn't support them. A
// standard-named group of object layers is merged into one object layer with
// the group's name. A non-standard group has its standard-named descendants
// moved to the top level and the rest discarded. Layer offsets are baked in.
//
// Run via File > Export As > "Stardew Production TMX"; Ctrl+E repeats it. The
// production file is built in the dev map's folder and then copied verbatim
// to the chosen destination, so tileset image paths always stay relative to
// the dev folder (matching the dev map) wherever the export goes.

// Layer names Stardew loads; anything else is treated as a reference layer.
var STANDARD_LAYER_PATTERN = /^(?:(?:Back|Buildings|Front|AlwaysFront)(?:-?\d+)?|Paths)$/;

// Tilesets to always strip by name, even if something still uses them. Export
// fails with an error if a listed tileset is still in use after layer removal.
var ALWAYS_REMOVE_TILESETS = [];

// Prefix for console messages.
var LOG_PREFIX = "Stardew Export: ";

// Add a layer's own offset to an accumulated {x, y} pixel offset.
function addOffset(base, layer) {
    return { x: base.x + layer.offset.x, y: base.y + layer.offset.y };
}

// Copy properties from src into dest. Later sources win; warn when a plain
// value gets overridden by a different one.
function mergeProperties(dest, src, targetName, sourceName) {
    for (var key in src) {
        var oldValue = dest[key];
        var newValue = src[key];
        if (dest.hasOwnProperty(key) && typeof oldValue !== "object"
                && typeof newValue !== "object" && oldValue !== newValue) {
            tiled.warn(LOG_PREFIX + "property \"" + key + "\" from \"" + sourceName
                + "\" overrides a different value while merging into \"" + targetName + "\".");
        }
        dest[key] = newValue;
    }
}

// Tally a group's descendants: object layers, objects in them, and the names
// of any other leaf layers (tile/image layers), which block merging.
function scanGroup(group, info) {
    for (var i = 0; i < group.layerCount; i++) {
        var child = group.layerAt(i);
        if (child.isGroupLayer) {
            scanGroup(child, info);
        } else if (child.isObjectLayer) {
            info.objectCount += child.objectCount;
        } else {
            info.otherLayers.push(child.name);
        }
    }
    return info;
}

// Move every object out of the object layers inside group (recursively) into
// target, shifting each by its accumulated layer offsets. Child layer
// properties are merged into props, bottom to top, inner before outer.
function gatherObjects(group, offset, target, props) {
    for (var i = 0; i < group.layerCount; i++) {
        var child = group.layerAt(i);
        var childOffset = addOffset(offset, child);
        if (child.isGroupLayer) {
            gatherObjects(child, childOffset, target, props);
        } else {
            // Always take the current first object: earlier references can't
            // be trusted once the layer has changed (iterating a snapshot of
            // child.objects skipped every other object).
            while (child.objectCount > 0) {
                var countBefore = child.objectCount;
                var obj = child.objectAt(0);
                child.removeObject(obj);
                // Guard against an infinite loop if removal ever fails.
                if (child.objectCount >= countBefore) {
                    throw new Error("failed to move an object out of layer \"" + child.name + "\".");
                }
                obj.x += childOffset.x;
                obj.y += childOffset.y;
                target.addObject(obj);
            }
        }
        mergeProperties(props, child.properties(), target.name, child.name);
    }
}

// Merge a standard-named group's object layers into a new standalone object
// layer with the group's name. offset includes the group's own offset.
// Returns null (with a warning) if the group holds non-object layers or no
// objects at all.
function collapseGroup(group, offset) {
    var info = scanGroup(group, { objectCount: 0, otherLayers: [] });

    // Tile/image layers can't be merged; drop the whole group.
    if (info.otherLayers.length) {
        tiled.warn(LOG_PREFIX + "group \"" + group.name
            + "\" mixes object layers with other layers (" + info.otherLayers.join(", ")
            + "); dropped the whole group.");
        return null;
    }
    // Nothing to merge.
    if (info.objectCount === 0) {
        tiled.warn(LOG_PREFIX + "group \"" + group.name + "\" has no objects; dropped it.");
        return null;
    }

    var merged = new ObjectGroup(group.name);
    var props = {};
    gatherObjects(group, offset, merged, props);
    // The group's own properties take priority over its children's.
    mergeProperties(props, group.properties(), group.name, group.name);
    merged.setProperties(props);
    return merged;
}

// Detach the standard-named descendants of a non-standard group and return
// them (bottom to top) with accumulated offsets applied. Standard-named
// subgroups are collapsed; non-standard subgroups are searched recursively.
function liftLayers(group, offset) {
    var out = [];
    // Walk top-down by index, fetching each child fresh, so removals only
    // shift indexes already visited.
    for (var i = group.layerCount - 1; i >= 0; i--) {
        var child = group.layerAt(i);
        var childOffset = addOffset(offset, child);
        var found = [];
        if (STANDARD_LAYER_PATTERN.test(child.name)) {
            if (child.isGroupLayer) {
                // Standard-named subgroup: merge its object layers.
                var merged = collapseGroup(child, childOffset);
                if (merged) found.push(merged);
            } else {
                // Removal turns the reference into a standalone copy.
                group.removeLayerAt(i);
                child.offset = Qt.point(childOffset.x, childOffset.y);
                found.push(child);
            }
        } else if (child.isGroupLayer) {
            found = liftLayers(child, childOffset);
        }
        // Prepend, since lower children are visited later.
        out = found.concat(out);
    }
    return out;
}

// Replace every top-level group with the layers it resolves to, in place.
// Returns a summary line per group.
function flattenGroups(map) {
    var notes = [];
    // Walk backwards so insertions don't shift indexes still to be visited.
    for (var i = map.layerCount - 1; i >= 0; i--) {
        var group = map.layerAt(i);
        if (!group.isGroupLayer) continue;

        // Resolve the group into standalone layers while it's still attached.
        var name = group.name;
        var offset = { x: group.offset.x, y: group.offset.y };
        var kept = [];
        if (STANDARD_LAYER_PATTERN.test(name)) {
            var merged = collapseGroup(group, offset);
            if (merged) kept.push(merged);
        } else {
            kept = liftLayers(group, offset);
        }

        // Swap the group for the resolved layers, keeping their order.
        map.removeLayerAt(i);
        for (var k = 0; k < kept.length; k++) map.insertLayerAt(i + k, kept[k]);

        // Describe the result for the console summary.
        var keptNames = kept.map(function(layer) { return layer.name; });
        notes.push("\"" + name + "\" -> "
            + (keptNames.length ? keptNames.join(", ") : "(nothing kept)"));
    }
    // Restore top-to-bottom file order for the summary.
    return notes.reverse();
}

// Remove non-standard top-level layers from the map. Runs after
// flattenGroups, so no groups remain. Returns the removed layer names.
function stripLayers(map) {
    var removed = [];
    // Walk backwards so removals don't shift indexes still to be visited.
    for (var i = map.layerCount - 1; i >= 0; i--) {
        var layer = map.layerAt(i);
        if (STANDARD_LAYER_PATTERN.test(layer.name)) continue;
        removed.push(layer.name);
        map.removeLayerAt(i);
    }
    // Restore top-to-bottom file order for the summary.
    return removed.reverse();
}

// Remove unused and always-remove tilesets. Returns removed tileset names, or
// throws if a tileset on the always-remove list is still in use.
function stripTilesets(map) {
    var used = map.usedTilesets();
    // Copy the list since removal modifies map.tilesets.
    var tilesets = map.tilesets.slice();
    var removed = [];

    for (var i = 0; i < tilesets.length; i++) {
        var ts = tilesets[i];
        var inUse = used.indexOf(ts) !== -1;
        var forced = ALWAYS_REMOVE_TILESETS.indexOf(ts.name) !== -1;

        // Keep tilesets that are used and not on the always-remove list.
        if (inUse && !forced) continue;

        // A forced removal of a used tileset would orphan tiles; refuse.
        if (inUse && forced) {
            throw new Error("tileset \"" + ts.name
                + "\" is on the always-remove list but is still used by a standard layer.");
        }

        if (!map.removeTileset(ts)) {
            throw new Error("failed to remove tileset \"" + ts.name + "\".");
        }
        removed.push(ts.name);
    }
    return removed;
}

// Normalize a path for comparison: forward slashes, no redundant parts, and
// case-insensitive since Windows paths are.
function normalizePath(path) {
    return FileInfo.cleanPath(FileInfo.fromNativeSeparators(path)).toLowerCase();
}

// Write the production version of the map to fileName. Returns an error
// message, or "" on success.
function exportProduction(map, fileName) {
    var tmx = tiled.mapFormat("tmx");
    if (!tmx) return "Built-in TMX format not available.";

    // The dev map's location anchors tileset paths. Tiled may pass a clone of
    // the map when export options are enabled, so fall back to the active map.
    var devFile = map.fileName
        || (tiled.activeAsset && tiled.activeAsset.isTileMap ? tiled.activeAsset.fileName : "");
    if (!devFile) return "Save the dev map once first so the export has a folder to build in.";

    // Never let the export overwrite the dev map itself.
    if (normalizePath(devFile) === normalizePath(fileName)) {
        return "Export destination is the dev map itself; choose a different file name.";
    }

    // Both temp files live in the dev folder so tileset image paths are
    // written relative to it, exactly as in the dev map.
    var devDir = FileInfo.path(devFile);
    var devBase = FileInfo.completeBaseName(devFile);
    var tempFile = FileInfo.joinPaths(devDir, devBase + ".exporttmp.tmx");
    var prodTempFile = FileInfo.joinPaths(devDir, devBase + ".exportprod.tmx");

    try {
        // Write the live map (including unsaved edits) and read it back as a
        // detached copy that isn't open in the editor.
        var error = tmx.write(map, tempFile);
        if (error) return "Writing temporary copy failed: " + error;
        var copy = tmx.read(tempFile);

        // Strip the copy down to what Stardew needs.
        var flattenedGroups = flattenGroups(copy);
        var removedLayers = stripLayers(copy);
        var removedTilesets = stripTilesets(copy);

        // Final write; Tiled recalculates firstgid and layer GIDs here.
        error = tmx.write(copy, prodTempFile);
        if (error) return "Writing production map failed: " + error;

        // Copy verbatim to the destination. File.copy skips the copy when the
        // target is newer, so remove any existing target first.
        if (File.exists(fileName)) File.remove(fileName);
        File.copy(prodTempFile, fileName);

        // Summary for the console.
        tiled.log(LOG_PREFIX + "wrote " + fileName);
        tiled.log(LOG_PREFIX + "flattened " + flattenedGroups.length + " group(s)"
            + (flattenedGroups.length ? ": " + flattenedGroups.join("; ") : ""));
        tiled.log(LOG_PREFIX + "removed " + removedLayers.length + " layer(s)"
            + (removedLayers.length ? ": " + removedLayers.join(", ") : ""));
        tiled.log(LOG_PREFIX + "removed " + removedTilesets.length + " tileset(s)"
            + (removedTilesets.length ? ": " + removedTilesets.join(", ") : ""));
        // Reminder when the output lives somewhere other than the dev folder.
        if (normalizePath(FileInfo.path(fileName)) !== normalizePath(devDir)) {
            tiled.log(LOG_PREFIX + "tileset image paths are relative to the dev folder ("
                + devDir + "); the destination needs the same layout.");
        }
        return "";
    } catch (e) {
        return "Export failed: " + e.message;
    } finally {
        // Always clean up both temporary files.
        if (File.exists(tempFile)) File.remove(tempFile);
        if (File.exists(prodTempFile)) File.remove(prodTempFile);
    }
}

// Custom export format, available under File > Export As.
tiled.registerMapFormat("stardew-prod", {
    name: "Stardew Production TMX",
    extension: "tmx",

    // Delegate to the export routine.
    write: function(map, fileName) {
        return exportProduction(map, fileName);
    }
});
