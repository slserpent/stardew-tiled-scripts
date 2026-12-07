#!/usr/bin/env python3
"""Build a tile-neighbor frequency database from a corpus of Stardew TMX maps.

Reads a newline-delimited list of .tmx file paths, walks every valid tile
layer, and counts which tiles appear in each of the 8 neighbor slots around
every placed tile. Emits JSON DBs consumed by the suggest-tiles Tiled tool.
"""

import argparse
import json
import os
import re
import sys
import xml.etree.ElementTree as ET
from collections import defaultdict

# GID flip/rotate bits (see docs/global_tile_ids.md). Bit 29 is the hex-120
# rotation flag; on orthogonal maps it carries no meaning but Tiled still
# writes it, so we must clear it before resolving the tile.
FLIP_H   = 0x80000000
FLIP_V   = 0x40000000
FLIP_D   = 0x20000000
HEX_120  = 0x10000000
FLIP_ANY = FLIP_H | FLIP_V | FLIP_D
GID_MASK = ~(FLIP_H | FLIP_V | FLIP_D | HEX_120) & 0xFFFFFFFF

# Layer name -> canonical bucket. Any suffix (digits, optional leading dash)
# after these prefixes merges into the base layer per Stardew modding rules.
VALID_LAYERS = ("Back", "Buildings", "Front", "AlwaysFront")
LAYER_RE = re.compile(r"^(Back|Buildings|Front|AlwaysFront)(-?\d+)?$")

# 8-neighbor offsets keyed by the short direction strings used by the UI.
DIRS = {
    "nw": (-1, -1), "n":  (0, -1), "ne": (1, -1),
    "w":  (-1,  0),                "e":  (1,  0),
    "sw": (-1,  1), "s":  (0,  1), "se": (1,  1),
}


def canonical_layer(name):
    # Return the canonical bucket name for a layer, or None if not valid.
    m = LAYER_RE.match(name or "")
    return m.group(1) if m else None


def parse_tilesets(map_elem):
    # Build a sorted list of (firstgid, image_source) for GID resolution.
    tilesets = []
    for ts in map_elem.findall("tileset"):
        # External tileset references (<tileset firstgid="1" source="foo.tsx"/>)
        # would need TSX file loading; Stardew maps embed tilesets inline, so
        # we warn and skip if we ever see an external ref.
        if ts.get("source"):
            return None, f"external tileset reference not supported: {ts.get('source')}"
        firstgid = int(ts.get("firstgid", "0"))
        tw = ts.get("tilewidth")
        th = ts.get("tileheight")
        if tw != "16" or th != "16":
            return None, f"non-16px tileset (tw={tw}, th={th}) in tileset firstgid={firstgid}"
        image = ts.find("image")
        if image is None or not image.get("source"):
            return None, f"tileset firstgid={firstgid} has no <image source=...>"
        tilesets.append((firstgid, image.get("source")))
    # Ensure sorted ascending by firstgid for the resolver.
    tilesets.sort(key=lambda t: t[0])
    return tilesets, None


def resolve_gid(gid, tilesets):
    # Given a masked GID, find the tileset with the largest firstgid <= gid
    # and return (image_source, local_tile_id). Linear scan since tileset
    # counts per map are small (typically <10).
    match = None
    for firstgid, image in tilesets:
        if firstgid <= gid:
            match = (firstgid, image)
        else:
            break
    if match is None:
        return None, None
    return match[1], gid - match[0]


def parse_csv_layer(data_text, width, height):
    # Parse CSV tile-data text into a flat list of raw GIDs (with flip bits).
    # Filters empty tokens (Tiled always leaves a trailing comma per row).
    raw = [t.strip() for t in data_text.split(",")]
    gids = [int(t) for t in raw if t]
    expected = width * height
    if len(gids) != expected:
        return None
    return gids


def process_map(path, image_to_tsid, dbs, mode, stats):
    # Parse one map file and update the neighbor-count DBs in place.
    try:
        tree = ET.parse(path)
    except ET.ParseError as e:
        print(f"warn: {path}: XML parse error: {e}", file=sys.stderr)
        stats["files_failed"] += 1
        return
    root = tree.getroot()
    if root.tag != "map":
        print(f"warn: {path}: root element is <{root.tag}>, expected <map>", file=sys.stderr)
        stats["files_failed"] += 1
        return

    tilesets, err = parse_tilesets(root)
    if err:
        print(f"warn: {path}: {err}", file=sys.stderr)
        stats["files_failed"] += 1
        return

    # Assign compact per-corpus tileset IDs on first sighting of each image.
    for _, image in tilesets:
        if image not in image_to_tsid:
            image_to_tsid[image] = len(image_to_tsid)

    file_flipped = 0

    # Walk each direct <layer> child of <map>. Group layers not handled (not
    # used by vanilla Stardew maps); could be added if the corpus needs it.
    for layer in root.findall("layer"):
        name = layer.get("name", "")
        bucket = canonical_layer(name)
        if bucket is None:
            continue

        try:
            width = int(layer.get("width"))
            height = int(layer.get("height"))
        except (TypeError, ValueError):
            print(f"warn: {path}: layer '{name}' missing width/height", file=sys.stderr)
            continue

        data = layer.find("data")
        if data is None:
            print(f"warn: {path}: layer '{name}' has no <data> element", file=sys.stderr)
            continue

        encoding = data.get("encoding")
        compression = data.get("compression")
        if encoding != "csv":
            print(f"warn: {path}: layer '{name}' encoding={encoding!r} (only csv supported), skipping", file=sys.stderr)
            continue
        if compression:
            print(f"warn: {path}: layer '{name}' compression={compression!r}, skipping", file=sys.stderr)
            continue

        gids = parse_csv_layer(data.text or "", width, height)
        if gids is None:
            print(f"warn: {path}: layer '{name}' data size mismatch, skipping", file=sys.stderr)
            continue

        # Resolve every cell up front into a 2D grid of (tsid, localId) or None
        # for empty/flipped/unresolvable. This makes the neighbor loop trivial.
        grid = [[None] * width for _ in range(height)]
        for i, raw in enumerate(gids):
            if raw == 0:
                continue
            if raw & FLIP_ANY:
                file_flipped += 1
                continue  # treat flipped cell as empty for both source & neighbor
            gid = raw & GID_MASK
            image, local = resolve_gid(gid, tilesets)
            if image is None:
                print(f"warn: {path}: layer '{name}' unresolvable gid {gid}", file=sys.stderr)
                continue
            grid[i // width][i % width] = (image_to_tsid[image], local)

        # Pick which DBs receive counts for this layer.
        target_dbs = []
        if mode in ("all", "both"):
            target_dbs.append(dbs["all"])
        if mode in ("per-layer", "both"):
            target_dbs.append(dbs[bucket])

        # Count neighbors. Out-of-bounds directions are silently skipped so
        # edge tiles don't inflate any "empty" bucket.
        for y in range(height):
            for x in range(width):
                src = grid[y][x]
                if src is None:
                    continue
                src_key = (src[0], src[1])
                for dname, (dx, dy) in DIRS.items():
                    nx, ny = x + dx, y + dy
                    if nx < 0 or ny < 0 or nx >= width or ny >= height:
                        continue
                    nb = grid[ny][nx]
                    if nb is None:
                        continue
                    for db in target_dbs:
                        db[src_key][dname][(nb[0], nb[1])] += 1
                        stats["counts_recorded"] += 1

    if file_flipped:
        print(f"warn: {path}: {file_flipped} flipped/rotated tiles skipped", file=sys.stderr)
        stats["flipped_total"] += file_flipped
    stats["files_processed"] += 1


def make_db():
    # Nested defaultdict: tile_key -> direction -> neighbor_key -> count.
    return defaultdict(lambda: defaultdict(lambda: defaultdict(int)))


def serialize_db(db, image_to_tsid, min_count):
    # Convert the internal defaultdict structure to the on-disk JSON schema.
    tsid_to_image = {tsid: image for image, tsid in image_to_tsid.items()}
    tilesets_out = {str(tsid): tsid_to_image[tsid] for tsid in sorted(tsid_to_image)}

    tiles_out = {}
    for (src_ts, src_id), dirs in db.items():
        key = f"{src_ts}:{src_id}"
        dir_out = {}
        for dname, neighbors in dirs.items():
            # Apply tail trim, sort descending by count, emit tuple form.
            tuples = [
                [ts, tid, cnt]
                for (ts, tid), cnt in neighbors.items()
                if cnt >= min_count
            ]
            if not tuples:
                continue
            tuples.sort(key=lambda t: -t[2])
            dir_out[dname] = tuples
        if dir_out:
            tiles_out[key] = dir_out

    return {"tilesets": tilesets_out, "tiles": tiles_out}


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("filelist", help="path to newline-delimited list of .tmx files")
    ap.add_argument("--output-dir", default="out", help="directory to write JSON DBs into")
    ap.add_argument("--mode", choices=["all", "per-layer", "both"], default="both",
                    help="all=one merged DB, per-layer=one per bucket, both=emit both")
    ap.add_argument("--min-count", type=int, default=3,
                    help="drop neighbor entries with count below this threshold")
    args = ap.parse_args()

    # Load the file list, ignoring blank lines and shell-style comments.
    with open(args.filelist, "r", encoding="utf-8") as f:
        paths = [ln.strip() for ln in f if ln.strip() and not ln.strip().startswith("#")]

    # DB structure: one bucket per output DB we might emit.
    dbs = {name: make_db() for name in ("all",) + VALID_LAYERS}
    image_to_tsid = {}
    stats = defaultdict(int)

    for i, path in enumerate(paths, 1):
        if not os.path.isfile(path):
            print(f"warn: {path}: file not found, skipping", file=sys.stderr)
            stats["files_failed"] += 1
            continue
        print(f"[{i}/{len(paths)}] {path}", file=sys.stderr)
        process_map(path, image_to_tsid, dbs, args.mode, stats)

    os.makedirs(args.output_dir, exist_ok=True)

    # Derive the output base name from the input filelist so multiple corpora
    # can share an output directory without clobbering each other.
    base = os.path.splitext(os.path.basename(args.filelist))[0]

    # Emit whichever DB variants the mode requested.
    if args.mode in ("all", "both"):
        out_path = os.path.join(args.output_dir, f"{base}.json")
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(serialize_db(dbs["all"], image_to_tsid, args.min_count), f)
        print(f"wrote {out_path}", file=sys.stderr)

    if args.mode in ("per-layer", "both"):
        per_dir = os.path.join(args.output_dir, "per-layer")
        os.makedirs(per_dir, exist_ok=True)
        for bucket in VALID_LAYERS:
            if not dbs[bucket]:
                continue
            out_path = os.path.join(per_dir, f"{base}-{bucket}.json")
            with open(out_path, "w", encoding="utf-8") as f:
                json.dump(serialize_db(dbs[bucket], image_to_tsid, args.min_count), f)
            print(f"wrote {out_path}", file=sys.stderr)

    # Unique source tiles across every DB bucket (a tile only counts once even
    # if it appears in multiple layer buckets).
    unique_tiles = set()
    for db in dbs.values():
        unique_tiles.update(db.keys())

    print(
        f"done: {stats['files_processed']} processed, {stats['files_failed']} failed, "
        f"{stats['counts_recorded']} neighbor counts recorded, "
        f"{stats['flipped_total']} flipped tiles skipped, "
        f"{len(image_to_tsid)} unique tilesets, "
        f"{len(unique_tiles)} unique tiles",
        file=sys.stderr,
    )


if __name__ == "__main__":
    main()
