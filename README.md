# Excalibur Skin Creator

A browser-based Minecraft skin creator in the style of the Excalibur resource pack.
Users pick parts, choose a palette for each, and download a finished 64×64 skin.

All art lives in folders. Adding a part or palette means dropping in a PNG — no code changes.

## Adding art

### Parts — `assets/<group>/<category>/<name>.png`

- A **64×64 PNG in the standard skin layout**, transparent everywhere except the part.
- Drawn in **greyscale using up to 8 tones**. Each tone is swapped for the matching
  palette colour. The tones (darkest → lightest) are set in `config.json`:

  | Tone | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
  |------|---|---|---|---|---|---|---|---|
  | Grey | 87 | 111 | 135 | 159 | 183 | 207 | 231 | 255 |

  Greys that are slightly off snap to the nearest tone. `assets/palettes/base.png` holds
  these 8 greys in order, as a reference to pick from when drawing.
- **`#ff0000` (pure red) always becomes white**, whatever palette is picked.
  More overrides like this can be added under `"fixedColors"` in `config.json`.
- **Shadower blues** (`assets/palettes/shadower.png`, 8 colours, darkest to lightest) map 1:1
  onto the character's current skin tone, in any part. Use them where a part needs skin, like
  hair shading the forehead: shadower colour 3 becomes skin colour 3, whatever the hair's palette.
- Any other **coloured** (non-grey) pixel is kept as-is, so you can bake in fixed details.
- **Slim arms:** draw classic (4px) arms only. On the Slim model the arms are slimmed
  automatically: each 4-wide face loses the column on the arm's outer side, the way
  Maffhew slimmed Steve. To override that for one part, add `<name>_slim.png` next to it.
- The file name becomes the display name: `long_braid.png` → "Long Braid".
- Files or folders starting with `_` are ignored (handy for work-in-progress).

### Palettes — `assets/palettes/<group>/<category>/<name>.png`

- An image with **8 pixels**, darkest → lightest, read left to right
  (top to bottom if it's taller than one row). Transparent pixels are skipped.
- Palettes in a category's folder are offered first for that category's parts.
  The rest are shown under "More palettes".
- The first palette alphabetically is the default for that category.

Every colour row also offers **Base** (`assets/palettes/base.png`, set under `"basePalette"` in
`config.json`), which leaves the part in its drawn greys.

### Shared palette sets — `assets/palettes/<set>/<name>.png`

Some palettes are used by several categories. Skin tones live in `assets/palettes/skin/`
and are used by every category in `config.json` that has `"palettes": "skin"`
(head, torso, arms, legs, ears). Clothing colours live in `assets/palettes/clothing/` and
are shared by Headwear, Tops, Outerwear, Gloves, Bottoms and Footwear (`"palettes": "clothing"`),
so a new colour added there is offered on every garment. Accessories keep their own set.

Sets marked `"linked": true` under `paletteSets` share **one** choice: picking a skin
tone on any skin part applies it to all of them, so ears and head always match.
Set `"linked": false` to let each category choose separately.

### Categories — `config.json`

- The order of `categories` is the **layer order** (first = bottom).
- `"required": true` means the category always has something picked (head, torso, arms, legs).
- `"multi": true` allows several picks (e.g. accessories).
- `"palettes": "<set>"` uses a shared palette folder instead of the category's own.
- `"follows": "skin"` starts the category on a "Match skin tone" colour that tracks the chosen
  skin tone until a specific palette is picked (on for the mouth).
- `"position": {"min": -1, "max": 2}` adds a Position slider that moves the part up
  (negative) or down (positive) that many pixels inside the face (on for eyes).
- Top-level `"music"`: optional background music, off until the player turns it on.
  Put audio files (`.mp3` or `.ogg`; a few MB each) in `assets/music/` and list them:
  ```json
  "music": {
    "volume": 0.35,
    "tracks": [
      {"file": "assets/music/tavern.mp3", "title": "Tavern Evening", "artist": "Some Composer",
       "link": "https://example.com/where-you-got-it", "license": "Royalty-free"}
    ]
  }
  ```
  With no tracks the ♪ Music button stays hidden. Several tracks play in turn, starting
  at a random one. The credit (title, artist, link, licence) shows while music plays.
- `"layers": {"highlights": {"label": "Highlights", "start": "lightest"}, ...}` on a category
  gives its parts optional extra colour layers. Put `<category>/<layer>/<part name>.png` next
  to the parts (e.g. `assets/body/hair/highlights/steves.png`); a part without that file simply
  doesn't offer the layer. Each layer gets a tick, its own colour and shade, and is drawn just
  over the part. `"start"` picks the first colour: `"lightest"` or `"greyest"`.
- Top-level `"menu"`: sections of the left-hand list and the categories in each, in order,
  e.g. `{"label": "Head", "items": ["body/eyes", "body/hair"]}`. Only the menu changes:
  folders and layer order stay as they are. Categories not listed go at the end.
- Top-level `"fallbacks"`: drawn when a category is empty, at that category's layer. Either
  `{"part": "<id>", "palette": "<id>"}` (one of the category's own parts) or `{"file": "..."}`.
  Bottoms "None" shows the Underwear part in Linen; Underwear is also pickable in any colour.
- `"randomExclude": ["<part id>"]` keeps parts out of the regular Randomise (Underwear).
- `"shadowUnder": "body/eyes"` draws the part's shadower pixels beneath that category while
  the rest stays in place (eyebrows: brow on top of the eyes, its skin shadow underneath).
- `"heterochromia": true` adds a tick box for a different colour on each eye. The split is
  down the middle of the face: the viewer's left half is one eye, the right half the other.
- `"sclera": true` adds a "Colour sclera" tick. Ticked, it adds a Sclera colour section; the eye
  whites (`#ff0000`, set under `"sclera"` at the top of `config.json`) take that palette's average colour.
- `"mirror": true` adds a Mirror tick that flips the part left/right around the character (on for hair).
- `"onTopTick": true` adds a "Show on top" tick per part: ticked, the part renders above everything,
  including outer-layer parts such as beards that would otherwise cover it (on for accessories).
- `"followsPosition": "body/eyes"` makes the part move up/down with that category (eyebrows follow the
  eyes; each brow follows its own eye). A tick on both panels turns this off.
- `"sideSplit": true` adds a "Move each brow separately" tick that splits Position into right/left.
- `"sidePart": true` adds a "Different … on each side" tick: the main grid picks the right side and a
  second grid picks the left (on for eyebrows).
- Skin-tone parts get an "Individual skin tone" tick to stop following the shared tone. `"limbSides": "arms"`
  / `"legs"` adds "Different tone for each side" (right and left limbs coloured separately).
- `"shade": true` adds a Shade slider that moves the part lighter or darker along its
  palette (on for eyes, eyebrows, facial hair and accessories). It stops while the part still
  shows two tones, so a part never flattens into a single colour.
- `"paths"` sets where parts and palettes live, and which folders inside the parts
  folder to skip (`palettes` and `program` are skipped; `program` is for images the site itself uses).
- `"focus": "head" | "torso" | "legs" | "feet" | "full"` sets where the camera moves and how
  the part thumbnails are cropped. Built-in categories already have sensible defaults.
- New folders under `assets/` show up automatically, layered on top, until you
  add them to `config.json`.

## Running locally

```
cd C:\Users\craig\Documents\GitHub\excalibur_skin_creator
py tools/serve.py
```

Then open http://localhost:8000. It rebuilds the manifest on start and tells the browser not
to cache anything, so you always see the latest files. Restart it (or run
`py tools/build_manifest.py`) after adding or renaming art.
Opening `index.html` directly (file://) won't work, because browsers block reading the images that way.

## Deploying (GitHub Pages)

1. In the repo on GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Push to `main`. The workflow in `.github/workflows/pages.yml` rebuilds
   `manifest.json` and deploys the site.

## Placeholders

Everything named `placeholder_*` is throwaway test art. Running `tools/build_manifest.py`
deletes the placeholders from any folder that has real art in it, so they clear out as you
add images. Use `python tools/build_manifest.py --keep-placeholders` to skip that.

## Files

| Path | What it is |
|------|------------|
| `index.html`, `css/style.css` | Page and styling (uses `Excalifont-Normal.otf`) |
| `js/app.js` | UI: categories, part picker, palettes, preview, download |
| `js/animate.js` | 3D preview idle + "checking itself out" reactions when a part is picked |
| `js/pixelfx.js` | Pixelated effects: dithered backdrop lighting, thumbnail and gem shading sprites |
| `js/compose.js` | Pixel logic: tone → palette mapping, layering, thumbnails |
| `config.json` | Layer order, labels, required/multi flags, tone values |
| `tools/build_manifest.py` | Scans the art folders and writes `manifest.json` |
| `tools/serve.py` | Local test server with caching turned off |
| `tools/stamp_version.py` | Used on deploy: adds `?v=` to CSS/JS links so visitors never get a stale mix |
| `vendor/skinview3d.bundle.js` | 3D preview library (MIT, see `vendor/skinview3d.LICENSE`) |
