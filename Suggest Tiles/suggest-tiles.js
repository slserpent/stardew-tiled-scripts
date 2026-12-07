/// <reference types="@mapeditor/tiled-api" />

// Tile suggestion tool. Click a tile in the map to open a dialog showing the
// 8 adjacent tiles (with per-direction toggles) and a strip of suggestion
// tiles sourced from a neighbor-frequency database built offline by
// build_neighbor_db.py. Suggestions are ranked by normalized neighbor
// frequency across the enabled directions.

// Wrapped in an IIFE because classic .js scripts in Tiled share one global
// scope — helper names like rebuildDialog would otherwise collide with
// tile-inspector.js and similar extensions.
(function() {

var IMAGE_SCALE = 2;
var SUGGESTION_COUNT = 20;
var SUGGESTIONS_PER_ROW = 5;
var DB_SUBDIR = "suggest_dbs";
// Session key for the last-selected DB filename. Stored in Tiled's per-project
// session file rather than next to the script, since writing files into the
// extensions directory triggers a script reload (which closes the dialog).
var SESSION_KEY_DB = "suggestTiles.currentDb";

// Direction table: dx, dy, short label, opposite key. Opposite is what we
// query on a neighbor's DB entry (e.g. tile to our north tells us via its
// "s" bucket what should appear at our position).
var DIRS = [
    { key: "nw", dx: -1, dy: -1, label: "NW", opp: "se" },
    { key: "n",  dx:  0, dy: -1, label: "N",  opp: "s"  },
    { key: "ne", dx:  1, dy: -1, label: "NE", opp: "sw" },
    { key: "w",  dx: -1, dy:  0, label: "W",  opp: "e"  },
    { key: "e",  dx:  1, dy:  0, label: "E",  opp: "w"  },
    { key: "sw", dx: -1, dy:  1, label: "SW", opp: "ne" },
    { key: "s",  dx:  0, dy:  1, label: "S",  opp: "n"  },
    { key: "se", dx:  1, dy:  1, label: "SE", opp: "nw" },
];

// Dialog + per-open state kept at module scope so it survives tool activation.
var dlg = null;
var dialogClosedByUser = false;
var enabledDirs = { nw:true, n:true, ne:true, w:true, e:true, sw:true, s:true, se:true };
var dirImageWidgets = {}; // key -> ImageWidget, so toggling can gray them out
var dirCheckboxes = {};   // key -> CheckBox, so the center toggle can flip them
var centerCheckbox = null; // 3x3-grid center: "toggle all" checkbox
var bulkToggling = false;  // suppress per-toggle refresh during "toggle all"
var suggestionSlots = []; // [{img, btn, tile}] — mutated in place on toggle to
                          // avoid rebuilding the dialog from inside a checkbox
                          // signal handler (destroys the checkbox mid-emit).
var activeMap = null;
var activePos = null;    // {x, y} of the tile clicked to seed suggestions
var activeLayer = null;  // tile layer that was current when the seed was clicked
var suggestTool = null;  // reference to our registered Tool, for reactivation
var ignoreNextBrushChange = false; // flag: suppress the brush signal we cause

// Captured at script load — __filename is only defined during the top-level
// evaluation of the file, not inside deferred callbacks like activated().
var scriptFile = (typeof __filename !== "undefined") ? __filename : null;

// DB state.
var dbDir = null;         // absolute path to suggest_dbs/ (read-only; never written to)
var dbFiles = [];         // sorted list of DB filenames (just names, not full paths)
var currentDbName = null; // filename of the currently loaded DB
var currentDb = null;     // parsed JSON: { tilesets: {tsid: image}, tiles: {"ts:id": {dir: [[ts,id,cnt],...]}} }
var imageToTsid = {};     // basename -> integer tsid (derived from currentDb.tilesets)

// Gray placeholder image used for empty slots so the dialog dimensions stay stable.
var placeholderImage = null;
function getPlaceholderImage() {
    if (!placeholderImage) {
        var size = 16 * IMAGE_SCALE;
        placeholderImage = new Image(size, size, Image.Format_ARGB32);
        placeholderImage.fill("#3a3a3a");
    }
    return placeholderImage;
}

// Scale a tile's image to the display size used in the dialog.
function tileImageScaled(tile) {
    var cropped = tile.image.copy(tile.imageRect);
    return cropped.scaled(
        cropped.width * IMAGE_SCALE,
        cropped.height * IMAGE_SCALE,
        Image.KeepAspectRatio,
        Image.FastTransformation
    );
}

// Return the tile at (x,y) on the given tile layer, or null if OOB / not a tile layer.
function tileOnLayer(layer, x, y) {
    if (!layer || !layer.isTileLayer) return null;
    if (x < 0 || y < 0 || x >= layer.width || y >= layer.height) return null;
    return layer.tileAt(x, y);
}

// True if the cell at (x,y) on the given tile layer has any flip/rotation
// applied. Used to flag adjacent tiles we can't faithfully render and to
// exclude them from DB lookups (matches how the DB was built).
function cellIsTransformed(layer, x, y) {
    if (!layer || !layer.isTileLayer) return false;
    if (x < 0 || y < 0 || x >= layer.width || y >= layer.height) return false;
    var c = layer.cellAt(x, y);
    return !!(c && !c.empty &&
        (c.flippedHorizontally || c.flippedVertically || c.flippedAntiDiagonally));
}

// --- DB discovery / load / persistence ---------------------------------

// Resolve the DB directory (once) relative to this script's location.
function getDbDir() {
    if (dbDir) return dbDir;
    // Prefer the actual script location; fall back to the extensions dir so
    // the tool still works if __filename wasn't captured for some reason.
    var base = scriptFile ? FileInfo.path(scriptFile) : tiled.extensionsPath;
    dbDir = FileInfo.joinPaths(base, DB_SUBDIR);
    return dbDir;
}

// List *.json files in the DB dir, sorted by name.
function scanDbFiles() {
    var dir = getDbDir();
    var out = [];
    try {
        var entries = File.directoryEntries(dir, File.Files, File.Name);
        for (var i = 0; i < entries.length; i++) {
            var n = entries[i];
            if (n.length > 5 && n.substring(n.length - 5).toLowerCase() === ".json") {
                out.push(n);
            }
        }
    } catch (e) {
        tiled.warn("Suggest Tiles: could not scan " + dir + ": " + e);
    }
    return out;
}

// Read the persisted "current DB" filename from the session, or null if not set.
function readPersistedSelection() {
    var s = tiled.session.get(SESSION_KEY_DB, "");
    return s ? String(s) : null;
}

// Persist the given DB filename in the session so it re-selects on next tool open.
function writePersistedSelection(name) {
    tiled.session.set(SESSION_KEY_DB, name);
}

// Load and parse the DB by filename. Rebuilds the image->tsid map.
function loadDb(name) {
    var path = FileInfo.joinPaths(getDbDir(), name);
    try {
        var f = new TextFile(path, TextFile.ReadOnly);
        var text = f.readAll();
        f.close();
        currentDb = JSON.parse(text);
        currentDbName = name;
        imageToTsid = {};
        var tsMap = currentDb.tilesets || {};
        // Index each DB image by its raw string first, then also by an
        // extension-stripped alias (without clobbering the raw entry) so
        // lookups match whether the map tileset filename carries ".png" or not.
        for (var k in tsMap) {
            if (!tsMap.hasOwnProperty(k)) continue;
            var tsid = parseInt(k, 10);
            var raw = tsMap[k];
            imageToTsid[raw] = tsid;
            var stripped = FileInfo.baseName(raw);
            if (stripped !== raw && !imageToTsid.hasOwnProperty(stripped)) {
                imageToTsid[stripped] = tsid;
            }
        }
    } catch (e) {
        tiled.warn("Suggest Tiles: failed to load " + path + ": " + e);
        currentDb = null;
        currentDbName = null;
        imageToTsid = {};
    }
}

// Ensure a DB is loaded. Picks the persisted selection if it still exists,
// otherwise the first file alphabetically. Called at each tool activation
// so newly-dropped-in DB files are picked up without restarting Tiled.
function ensureDbLoaded() {
    dbFiles = scanDbFiles();
    if (dbFiles.length === 0) {
        currentDb = null;
        currentDbName = null;
        return;
    }
    var persisted = readPersistedSelection();
    var pick = null;
    if (persisted) {
        for (var i = 0; i < dbFiles.length; i++) {
            if (dbFiles[i] === persisted) { pick = persisted; break; }
        }
    }
    if (!pick) pick = dbFiles[0];
    if (pick !== currentDbName) loadDb(pick);
}

// --- Map <-> DB tileset resolution -------------------------------------

// Return the DB tsid for a given map Tileset, or -1 if not present in the DB.
// Try the map tileset's filename as-is first (matches DBs that keep the
// ".png" extension in their tilesets list); if that misses and the filename
// has an extension, try again with it stripped.
function tilesetToDbTsid(tileset) {
    if (!tileset) return -1;
    var fname = tileset.imageFileName;
    if (!fname) return -1;
    var full = FileInfo.fileName(fname);
    if (imageToTsid.hasOwnProperty(full)) return imageToTsid[full];
    var base = FileInfo.baseName(fname);
    if (base !== full && imageToTsid.hasOwnProperty(base)) return imageToTsid[base];
    return -1;
}

// Build a lookup: DB tsid -> map Tileset, so we can turn a suggestion tuple
// back into a Tile from an actually-loaded tileset. Tilesets whose image
// isn't in the current DB are skipped.
function buildDbTsidToTileset(map) {
    var out = {};
    var sets = map.tilesets;
    for (var i = 0; i < sets.length; i++) {
        var tsid = tilesetToDbTsid(sets[i]);
        if (tsid >= 0) out[tsid] = sets[i];
    }
    return out;
}

// --- Suggestion computation --------------------------------------------

// Compute ranked suggestions for the current seed using the loaded DB.
// Returns an array of up to SUGGESTION_COUNT Tile objects.
function computeSuggestions() {
    if (!currentDb || !activeMap || !activePos || !activeLayer) return [];

    var tsidToTileset = buildDbTsidToTileset(activeMap);

    // Collect the per-neighbor score vectors we'll merge.
    var contributors = 0;
    var enabledCount = 0;
    var scores = {}; // "tsid:tid" -> accumulated normalized score

    for (var i = 0; i < DIRS.length; i++) {
        var d = DIRS[i];
        if (!enabledDirs[d.key]) continue;
        enabledCount++;

        var nx = activePos.x + d.dx;
        var ny = activePos.y + d.dy;
        var nbTile = tileOnLayer(activeLayer, nx, ny);
        if (!nbTile) continue;
        // Skip flipped/rotated neighbors — the DB has no data for them.
        if (cellIsTransformed(activeLayer, nx, ny)) continue;

        var nbTsid = tilesetToDbTsid(nbTile.tileset);
        if (nbTsid < 0) continue;

        var nbKey = nbTsid + ":" + nbTile.id;
        var entry = currentDb.tiles[nbKey];
        if (!entry) continue;

        // Query the opposite direction bucket: what's known to sit in our
        // slot relative to this neighbor.
        var bucket = entry[d.opp];
        if (!bucket || bucket.length === 0) continue;

        // Sum bucket counts once for normalization.
        var sum = 0;
        for (var b = 0; b < bucket.length; b++) sum += bucket[b][2];
        if (sum <= 0) continue;

        contributors++;
        for (var j = 0; j < bucket.length; j++) {
            var ts = bucket[j][0], tid = bucket[j][1], cnt = bucket[j][2];
            var candKey = ts + ":" + tid;
            var contrib = cnt / sum;
            scores[candKey] = (scores[candKey] || 0) + contrib;
        }
    }

    if (contributors === 0) return [];

    // Consensus multiplier: reward candidates that showed up across many
    // enabled neighbors, not just one with a high count.
    var consensus = contributors / Math.max(1, enabledCount);

    // Flatten and sort by score descending.
    var ranked = [];
    for (var key in scores) {
        if (!scores.hasOwnProperty(key)) continue;
        ranked.push({ key: key, score: scores[key] * consensus });
    }
    ranked.sort(function(a, b) { return b.score - a.score; });

    // Resolve top candidates to actual Tile objects, skipping any whose
    // tileset isn't loaded in the current map or whose local id is missing.
    var tiles = [];
    for (var r = 0; r < ranked.length && tiles.length < SUGGESTION_COUNT; r++) {
        var parts = ranked[r].key.split(":");
        var ts = parseInt(parts[0], 10);
        var tid = parseInt(parts[1], 10);
        var tileset = tsidToTileset[ts];
        if (!tileset) continue;
        var t = tileset.findTile(tid);
        if (t) tiles.push(t);
    }
    return tiles;
}

// --- Dialog ------------------------------------------------------------

// Create + show the dialog if not already open.
function ensureDialog() {
    if (dlg) return;
    dlg = new Dialog("Suggest Tiles");
    dlg.newRowMode = Dialog.ManualRows;
    // Tight layout: narrow buttons matching tile width, no padding on labels/images.
    // No max-width on buttons so they stretch to fill their grid column and
    // stay aligned under the tile images above them.
    dlg.styleSheet =
        "QPushButton { width: 26px; padding: 1px 0; margin: 0; } " +
        "QLabel { padding: 0; margin: 0; } " +
        "QCheckBox { padding: 0; margin: 0; }";
    // X-close destroys the underlying QDialog; drop the stale reference.
    dlg.rejected.connect(function() {
        dlg = null;
        dirImageWidgets = {};
        dirCheckboxes = {};
        centerCheckbox = null;
        dialogClosedByUser = true;
    });
    dlg.show();
}

// Toggle a direction on/off and gray out its image widget accordingly.
// Refreshes suggestions in place (no full rebuild — see suggestionSlots).
function toggleDir(key, checked) {
    enabledDirs[key] = checked;
    var w = dirImageWidgets[key];
    if (w) w.enabled = checked;
    // The "toggle all" path drives many toggled signals in one shot; let it
    // refresh once at the end instead of once per direction.
    if (bulkToggling) return;
    if (activeMap && activePos) refreshSuggestions();
}

// Center-checkbox handler. If any direction is currently enabled, disable
// them all; otherwise enable them all. Fires one refresh at the end.
function toggleAllDirs() {
    var anyOn = false;
    for (var i = 0; i < DIRS.length; i++) {
        if (enabledDirs[DIRS[i].key]) { anyOn = true; break; }
    }
    var target = !anyOn;
    bulkToggling = true;
    try {
        for (var j = 0; j < DIRS.length; j++) {
            var k = DIRS[j].key;
            var cb = dirCheckboxes[k];
            if (cb) cb.checked = target; // fires toggled -> updates enabledDirs + image widget
            else {
                enabledDirs[k] = target;
                var w = dirImageWidgets[k];
                if (w) w.enabled = target;
            }
        }
    } finally {
        bulkToggling = false;
    }
    if (centerCheckbox) centerCheckbox.checked = target;
    if (activeMap && activePos) refreshSuggestions();
}

// Rebuild the entire dialog. Renders the same shape whether or not a seed is
// picked (placeholder tiles fill empty slots) so the dialog size stays stable.
function rebuildDialog() {
    if (!dlg) return;
    dlg.clear();
    dirImageWidgets = {};
    dirCheckboxes = {};
    centerCheckbox = null;
    suggestionSlots = [];

    // DB selector at the very top so the user can see which DB is driving
    // the suggestions and switch on the fly.
    addDbSelector();
    dlg.addNewRow();

    var hasSeed = !!(activeMap && activePos);
    var title = hasSeed
        ? "Adjacent tiles for " + activePos.x + ", " + activePos.y
        : "Click a tile in the map";
    dlg.addHeading(title, true);
    dlg.addNewRow();

    addAdjacentSection(hasSeed ? activePos.x : null, hasSeed ? activePos.y : null, hasSeed);
    dlg.addSeparator("Suggestions");
    addSuggestionsSection(hasSeed);
}

// Add the DB dropdown. Shows a warning label instead if no DBs are found.
function addDbSelector() {
    if (dbFiles.length === 0) {
        dlg.addLabel("No DBs in " + getDbDir());
        return;
    }
    var idx = 0;
    for (var i = 0; i < dbFiles.length; i++) {
        if (dbFiles[i] === currentDbName) { idx = i; break; }
    }
    var cb = dlg.addComboBox("Database:", dbFiles, idx);
    cb.currentIndexChanged.connect(function(newIdx) {
        var name = dbFiles[newIdx];
        if (name === currentDbName) return;
        loadDb(name);
        writePersistedSelection(name);
        rebuildDialog();
    });
}

// Emit the 3x3 adjacent-tile grid alongside a 3x3 checkbox grid, one row of
// the 3x3 at a time. Layout per row (ManualRows): 3 images + spacer + 3 checkboxes.
// When hasSeed is false, all cells render a gray placeholder image.
function addAdjacentSection(cx, cy, hasSeed) {
    for (var row = 0; row < 3; row++) {
        // Three image cells for this row (center row shows the clicked tile in the middle).
        for (var col = 0; col < 3; col++) {
            var dx = col - 1, dy = row - 1;
            var tx = cx + dx, ty = cy + dy;
            var tile = hasSeed ? tileOnLayer(activeLayer, tx, ty) : null;
            var iw;
            try {
                if (tile) {
                    iw = dlg.addImage("", tileImageScaled(tile));
                    var transformed = cellIsTransformed(activeLayer, tx, ty);
                    var tip = (tile.tileset ? tile.tileset.name : "?") + " #" + tile.id;
                    if (transformed) {
                        // We don't render flip/rotation on the preview image; flag it visually.
                        iw.styleSheet = "border: 1px solid red";
                        tip += " (mirrored/rotated — not shown)";
                    }
                    iw.toolTip = tip;
                } else {
                    iw = dlg.addImage("", getPlaceholderImage());
                }
            } catch (e) {
                iw = null;
                dlg.addLabel("(err)");
            }
            // Store the widget for the 8 directional slots so toggles can gray them.
            if (iw && !(dx === 0 && dy === 0)) {
                var key = dirKeyFor(dx, dy);
                dirImageWidgets[key] = iw;
                iw.enabled = enabledDirs[key];
            }
        }

        // Small spacer between the image grid and the checkbox grid.
        dlg.addLabel(" ");

        // Three checkbox cells for this row. The center cell hosts a
        // "toggle all" checkbox: if any direction is enabled it clears them
        // all; if all are already cleared it re-enables them.
        for (var col2 = 0; col2 < 3; col2++) {
            var dx2 = col2 - 1, dy2 = row - 1;
            if (dx2 === 0 && dy2 === 0) {
                addCenterToggleCheckbox();
                continue;
            }
            addDirCheckbox(dx2, dy2);
        }
        dlg.addNewRow();
    }
}

// Map an offset back to the direction key.
function dirKeyFor(dx, dy) {
    for (var i = 0; i < DIRS.length; i++) {
        if (DIRS[i].dx === dx && DIRS[i].dy === dy) return DIRS[i].key;
    }
    return null;
}

// Add a single labeled checkbox that toggles a direction slot.
function addDirCheckbox(dx, dy) {
    var key = dirKeyFor(dx, dy);
    var label = "";
    for (var i = 0; i < DIRS.length; i++) if (DIRS[i].key === key) label = DIRS[i].label;
    var cb = dlg.addCheckBox(label, enabledDirs[key]);
    dirCheckboxes[key] = cb;
    cb.toggled.connect(function(checked) { toggleDir(key, checked); });
}

// Center-cell "toggle all" checkbox. Its own checked state mirrors whether
// every direction is currently enabled; the click handler bulk-flips the 8.
function addCenterToggleCheckbox() {
    var allOn = true;
    for (var i = 0; i < DIRS.length; i++) {
        if (!enabledDirs[DIRS[i].key]) { allOn = false; break; }
    }
    centerCheckbox = dlg.addCheckBox("", allOn);
    centerCheckbox.toolTip = "Toggle all directions";
    centerCheckbox.clicked.connect(function() { toggleAllDirs(); });
}

// Emit the suggestion tiles as rows of images, each row followed by a row of
// Pick buttons. When hasSeed is false, all slots render as placeholder tiles
// with disabled buttons so the layout occupies the same space.
function addSuggestionsSection(hasSeed) {
    // Build empty slots first; refreshSuggestions() fills them. Same path is
    // used on checkbox toggle to avoid rebuilding the dialog mid-signal.
    var rows = Math.ceil(SUGGESTION_COUNT / SUGGESTIONS_PER_ROW);
    for (var r = 0; r < rows; r++) {
        var start = r * SUGGESTIONS_PER_ROW;
        var end = Math.min(start + SUGGESTIONS_PER_ROW, SUGGESTION_COUNT);

        // Row of placeholder images; kept in rowImgs so the button-row loop
        // can pair each button with its image in suggestionSlots.
        var rowImgs = [];
        for (var j = start; j < end; j++) {
            var iw = null;
            try {
                iw = dlg.addImage("", getPlaceholderImage());
            } catch (e) {
                dlg.addLabel("(err)");
            }
            rowImgs.push(iw);
        }
        dlg.addNewRow();

        // Row of pick buttons. Handler dispatches through the slot so we can
        // swap slot.tile in place without ever disconnecting/reconnecting.
        for (var k = start; k < end; k++) {
            var btn = dlg.addButton("-");
            btn.enabled = false;
            var slotIdx = suggestionSlots.length;
            (function(idx) {
                btn.clicked.connect(function() {
                    var s = suggestionSlots[idx];
                    if (s && s.tile) pickTile(s.tile);
                });
            })(slotIdx);
            suggestionSlots.push({ img: rowImgs[k - start], btn: btn, tile: null });
        }
        dlg.addNewRow();
    }

    if (hasSeed) refreshSuggestions();
}

// Recompute suggestions and mutate the existing slot widgets in place. Safe
// to call from inside a checkbox toggled handler (no layout churn, no
// widget destruction).
function refreshSuggestions() {
    if (suggestionSlots.length === 0) return;

    var hasSeed = !!(activeMap && activePos);
    var tiles = hasSeed ? computeSuggestions() : [];
    // Center tile drives the "current tile" highlight border.
    var centerTile = hasSeed ? tileOnLayer(activeLayer, activePos.x, activePos.y) : null;

    for (var i = 0; i < suggestionSlots.length; i++) {
        var slot = suggestionSlots[i];
        var t = tiles[i] || null;
        slot.tile = t;
        try {
            if (t) {
                slot.img.image = tileImageScaled(t);
                var tip = (t.tileset ? t.tileset.name : "?") + " #" + t.id;
                if (centerTile && t.tileset === centerTile.tileset && t.id === centerTile.id) {
                    slot.img.styleSheet = "border: 1px solid red";
                    tip += " (current tile)";
                } else {
                    slot.img.styleSheet = "";
                }
                slot.img.toolTip = tip;
                slot.btn.text = String(t.id);
                slot.btn.toolTip = "Set brush to tile " + t.id;
                slot.btn.enabled = true;
            } else {
                slot.img.image = getPlaceholderImage();
                slot.img.styleSheet = "";
                slot.img.toolTip = "";
                slot.btn.text = "-";
                slot.btn.toolTip = "";
                slot.btn.enabled = false;
            }
        } catch (e) {
            // Widget may have been destroyed underneath us (dialog reopened).
        }
    }
}

// Set the tile as Tiled's current brush so the user can paint with it.
// Flags the brush-change signal we're about to trigger as ours so the
// currentBrushChanged handler doesn't misinterpret it as a user clear.
function pickTile(tile) {
    try {
        var stamp = new TileMap();
        stamp.setSize(1, 1);
        stamp.setTileSize(tile.tileset.tileWidth, tile.tileset.tileHeight);
        var layer = new TileLayer();
        layer.width = 1;
        layer.height = 1;
        var edit = layer.edit();
        edit.setTile(0, 0, tile);
        edit.apply();
        stamp.addLayer(layer);
        ignoreNextBrushChange = true;
        tiled.mapEditor.currentBrush = stamp;
    } catch (e) {
        tiled.warn("Suggest Tiles: could not set brush - " + e);
    }
}

// Tool registration. Left-click a tile to seed; right-click to reset.
suggestTool = tiled.registerTool("SuggestTilesMock", {
    name: "Suggest Tiles",
	icon: "ext:suggest-tiles.png",
    targetLayerType: Layer.TileLayerType,

    activated: function() {
        dialogClosedByUser = false;
        // Rescan the DB dir every activation so newly-added DBs appear.
        ensureDbLoaded();
        ensureDialog();
        rebuildDialog();
    },

    mousePressed: function(button, x, y) {
        if (!this.map) return;
        if (button === 2) { // right-click resets
            activePos = null;
            activeLayer = null;
            if (!dlg) { dialogClosedByUser = false; ensureDialog(); }
            rebuildDialog();
            return;
        }
        if (button !== 1) return;
        var tx = Math.floor(x / this.map.tileWidth);
        var ty = Math.floor(y / this.map.tileHeight);
        activeMap = this.map;
        activePos = { x: tx, y: ty };
        // Capture the current layer so the adjacent grid only reads from it;
        // targetLayerType guarantees this is a tile layer.
        activeLayer = this.map.currentLayer;
        if (!dlg) { dialogClosedByUser = false; ensureDialog(); }
        rebuildDialog();
    },
});

// When the current brush is cleared externally (e.g. user right-clicks in the
// Stamp Brush after painting a picked suggestion), pop back to our tool so the
// dialog stays useful without requiring the user to click the toolbar.
tiled.mapEditor.currentBrushChanged.connect(function() {
    if (ignoreNextBrushChange) { ignoreNextBrushChange = false; return; }
    if (!activePos) return;
    // Look up the tool by shortName so we get the C++ AbstractTool*; the JS
    // object returned by registerTool isn't directly assignable to selectedTool.
    var tool = tiled.mapEditor.tool("SuggestTilesMock");
    if (!tool) return;
    if (tiled.mapEditor.selectedTool !== tool) {
        tiled.mapEditor.selectedTool = tool;
    }
    // Brush was cleared externally (right-click on Stamp) — return to the
    // placeholder state so the user can seed a new suggestion set.
    activePos = null;
    activeLayer = null;
    rebuildDialog();
});

})(); // end IIFE
