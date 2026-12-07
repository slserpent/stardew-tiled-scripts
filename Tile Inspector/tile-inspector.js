/// <reference types="@mapeditor/tiled-api" />

var IMAGE_SCALE = 2;
// Session key for the checkbox state. Stored in Tiled's per-project session
// file rather than next to the script, since writing files into the
// extensions directory triggers a script reload (which closes the dialog).
var SESSION_KEY_HIDE_EMPTY = "tileInspector.hideEmptyLayers";

var inspectorDialog = null;
var dialogClosedByUser = false;
var lastRenderKey = null;
// Accept a string "true" too, in case the session round-trips booleans as text.
var savedHide = tiled.session.get(SESSION_KEY_HIDE_EMPTY, false);
var hideEmptyLayers = savedHide === true || savedHide === "true";  // persisted via session

function openDialog() {
    if (inspectorDialog) return;

    inspectorDialog = new Dialog("Tile Inspector");
    inspectorDialog.newRowMode = Dialog.ManualRows;
    inspectorDialog.minimumWidth = 260;
    inspectorDialog.rejected.connect(function() {
        inspectorDialog = null;
        dialogClosedByUser = true;
    });
    inspectorDialog.show();
}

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

function tileImageScaled(tile) {
    var cropped = tile.image.copy(tile.imageRect);
    return cropped.scaled(
        cropped.width * IMAGE_SCALE,
        cropped.height * IMAGE_SCALE,
        Image.KeepAspectRatio,
        Image.FastTransformation
    );
}

function buildRenderKey(map, x, y) {
    var parts = [x, y];
    var layers = [];
    collectTileLayers(map.layers, layers);
    for (var i = 0; i < layers.length; i++) {
        var layer = layers[i];
        var inBounds = x >= 0 && y >= 0 && x < map.width && y < map.height;
        var tile = inBounds ? layer.tileAt(x, y) : null;
        parts.push(layer.name + ":" + (tile ? (tile.tileset ? tile.tileset.name : "?") + "#" + tile.id : "-"));
    }
    return parts.join("|");
}

function rebuildDialog(map, x, y) {
    if (!inspectorDialog) return;

    var key = buildRenderKey(map, x, y);
    if (key === lastRenderKey) return;
    lastRenderKey = key;

    var d = inspectorDialog;
    d.clear();

    // Hide Empty Layers toggle. Rebuilding here would destroy the checkbox inside
    // its own signal handler, so just invalidate the cache; next hover redraws.
    var hideCb = d.addCheckBox("Hide Empty Layers", hideEmptyLayers);
    hideCb.toggled.connect(function(checked) {
        hideEmptyLayers = checked;
        lastRenderKey = null;
        tiled.session.set(SESSION_KEY_HIDE_EMPTY, checked);
    });
    d.addNewRow();

    d.addHeading("Position " + x + ", " + y, true);
    d.addNewRow();

    var layers = [];
    collectTileLayers(map.layers, layers);
    layers.reverse();

    if (layers.length === 0) {
        d.addLabel("(no tile layers in this map)");
        d.addNewRow();
        return;
    }

    var inBounds = x >= 0 && y >= 0 && x < map.width && y < map.height;
    var shownCount = 0;  // layers actually rendered, for the all-hidden fallback

    for (var i = 0; i < layers.length; i++) {
        var layer = layers[i];
        var tile = inBounds ? layer.tileAt(x, y) : null;

        // Skip tileless layers entirely when hiding is on.
        if (!tile && hideEmptyLayers) continue;
        shownCount++;

        d.addSeparator(layer.name);

        if (!tile) {
            d.addLabel(inBounds ? "(empty)" : "(out of bounds)");
            d.addNewRow();
            continue;
        }

        try {
            d.addImage("", tileImageScaled(tile));
        } catch (e) {
            d.addLabel("(image unavailable)");
        }
        d.addNewRow();

        d.addLabel("Tileset: " + (tile.tileset ? tile.tileset.name : "?"));
        d.addNewRow();
        d.addLabel("ID: " + tile.id);
        d.addNewRow();
    }

    // Every layer was hidden; say so rather than leaving the dialog blank.
    if (shownCount === 0) {
        d.addLabel("(no tiles at this position)");
        d.addNewRow();
    }
}

tiled.registerTool("TileHoverInspector", {
    name: "Tile Inspector",
    icon: "ext:tile-inspector.png",
    targetLayerType: Layer.TileLayerType,

    activated: function() {
        dialogClosedByUser = false;
        lastRenderKey = null;
        openDialog();
    },

    tilePositionChanged: function() {
        if (!this.map) return;
        if (!inspectorDialog && !dialogClosedByUser) openDialog();
        var p = this.tilePosition;
        rebuildDialog(this.map, p.x, p.y);
    },
});
