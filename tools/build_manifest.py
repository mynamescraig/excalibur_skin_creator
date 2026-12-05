"""Scan skin_parts/ and palettes/ and write manifest.json.

The site reads manifest.json to find out which parts and palettes exist,
because a static host (GitHub Pages) can't list folders for the browser.

Run locally before testing:   python tools/build_manifest.py
GitHub Actions runs it automatically on every push (see .github/workflows/pages.yml).

Naming rules:
  <parts>/<group>/<category>/<name>.png       classic (4px) arms
  <parts>/<group>/<category>/<name>_slim.png  optional slim (3px) arm variant
  <palettes>/<group>/<category>/<name>.png    8-pixel palette for that category
where <parts> and <palettes> are set under "paths" in config.json.
Files or folders starting with "_" or "." are ignored.

Placeholder cleanup: any placeholder_*.png in a folder that also holds real art
is deleted automatically, so placeholders disappear as real images arrive.
Pass --keep-placeholders to skip this.
"""

import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "manifest.json"

# Where the art lives is set in config.json under "paths" (these are the defaults).
_cfg = json.loads((ROOT / "config.json").read_text(encoding="utf-8"))
_paths = _cfg.get("paths", {})
PARTS_DIR = ROOT / _paths.get("parts", "skin_parts")
PALETTES_DIR = ROOT / _paths.get("palettes", "palettes")
# Folders inside the parts folder that aren't skin parts (e.g. UI images).
IGNORED = set(_paths.get("ignore", []))
SLIM_SUFFIX = "_slim"


def pretty(stem: str) -> str:
    return stem.replace("_", " ").replace("-", " ").strip().title()


def visible(name: str) -> bool:
    return not (name.startswith("_") or name.startswith(".") or name in IGNORED)


def category_dirs(base: Path):
    """Every folder under base (any depth) that holds PNGs or has no subfolders."""
    if not base.is_dir():
        return
    for dirpath, dirnames, filenames in os.walk(base):
        dirnames[:] = sorted(d for d in dirnames if visible(d))
        path = Path(dirpath)
        if path == base:
            continue
        has_png = any(f.lower().endswith(".png") and visible(f) for f in filenames)
        if has_png or not dirnames:
            yield path.relative_to(base).as_posix(), path


def pngs(folder: Path):
    return sorted(
        f for f in folder.iterdir()
        if f.is_file() and f.suffix.lower() == ".png" and visible(f.name)
    )


def stamp(*paths: str) -> int:
    """Last-modified time of the newest file, used as ?v= so browsers refetch edited art."""
    return max(int((ROOT / p).stat().st_mtime) for p in paths)


def rel(p: Path) -> str:
    return p.relative_to(ROOT).as_posix()


# Extra layers that belong to a category's parts, e.g. hair highlights:
#   "categories": [{"key": "body/hair", "layers": {"highlights": {...}, "temples": {...}}}]
# reads <parts>/body/hair/highlights/<part>.png and attaches it to that hair part as
# part["layers"]["highlights"]. Those subfolders are not categories of their own.
LAYERS = {c["key"]: list((c.get("layers") or {}).keys()) for c in _cfg.get("categories", [])}
LAYER_DIRS = {f"{k}/{sub}" for k, subs in LAYERS.items() for sub in subs}


def scan_parts():
    cats = {}
    for key, folder in category_dirs(PARTS_DIR):
        if key in LAYER_DIRS:
            continue
        groups = {}
        for f in pngs(folder):
            stem = f.stem
            if stem.lower().endswith(SLIM_SUFFIX):
                base = stem[: -len(SLIM_SUFFIX)]
                groups.setdefault(base, {})["slim"] = rel(f)
            else:
                groups.setdefault(stem, {})["classic"] = rel(f)
        parts = []
        for stem in sorted(groups):
            g = groups[stem]
            classic = g.get("classic") or g.get("slim")
            slim = g.get("slim") or g.get("classic")
            part = {"id": stem, "name": pretty(stem), "classic": classic, "slim": slim,
                    "v": stamp(classic, slim)}
            for layer in LAYERS.get(key, []):
                f = folder / layer / f"{stem}.png"
                if f.is_file():
                    part.setdefault("layers", {})[layer] = {"file": rel(f), "v": stamp(rel(f))}
            parts.append(part)
        cats[key] = parts
    return cats


def scan_palettes():
    cats = {}
    for key, folder in category_dirs(PALETTES_DIR):
        cats[key] = [
            {"id": f.stem, "name": pretty(f.stem), "file": rel(f), "v": stamp(rel(f))}
            for f in pngs(folder)
        ]
    return cats


PLACEHOLDER_PREFIX = "placeholder_"


def clean_placeholders():
    """Delete placeholder_*.png from any folder that also contains real art."""
    removed = []
    for base in (PARTS_DIR, PALETTES_DIR):
        if not base.is_dir():
            continue
        for dirpath, dirnames, filenames in os.walk(base):
            dirnames[:] = [d for d in dirnames if visible(d)]
            pngs_here = [f for f in filenames if f.lower().endswith(".png") and visible(f)]
            placeholders = [f for f in pngs_here if f.lower().startswith(PLACEHOLDER_PREFIX)]
            real = [f for f in pngs_here if not f.lower().startswith(PLACEHOLDER_PREFIX)]
            if real and placeholders:
                for f in placeholders:
                    path = Path(dirpath) / f
                    try:
                        path.unlink()
                        removed.append(rel(path))
                    except OSError as err:
                        print(f"couldn't remove placeholder {rel(path)}: {err}")
    for r in removed:
        print(f"removed placeholder: {r}")
    return removed


def main():
    if "--keep-placeholders" not in sys.argv:
        clean_placeholders()
    parts = scan_parts()
    palettes = scan_palettes()
    manifest = {"parts": parts, "palettes": palettes}
    OUT.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    n_parts = sum(len(v) for v in parts.values())
    n_pal = sum(len(v) for v in palettes.values())
    print(f"manifest.json: {len(parts)} categories, {n_parts} parts, {n_pal} palettes")


if __name__ == "__main__":
    main()
