# Rolling Sky Web Editor

A browser-based level editor for **Rolling Sky**. Paint levels on the 5-wide track grid, pick from the full tileset palette, and export everything the game needs (`Level.txt`, `Theme.txt` and `geoBuffer.txt`) as a single zip. It runs entirely in the browser, works on desktop and mobile, and can be installed as an app.

> **Status:** actively developed. See [Known limitations](#known-limitations) for the parts that are still unfinished.

---

## Features

- **Track grid editor:** 5 columns, 10 to 5,000 rows (default 1,200), numbered from row 1 at the bottom.
- **Full tile palette:** all 2,917 level tiles from the tileset, plus a **search by ID** box.
- **Theme tiles:** a second palette tab with the 296 theme tiles, and a second **theme grid** next to the level grid.
- **Editing tools:** paint, drag to paint, eraser, tile picker (eyedropper), clear grid.
- **Undo / redo:** up to 50 strokes, across both grids.
- **Import and export:**
  - Export `Level1.txt`, `Theme1.txt` and `geoBuffer1.txt` in one zip.
  - Choose which files to include, rename each file, and rename the zip.
  - Import one or more `.txt` files at once.
- **Autosave:** your work is saved in the browser and restored on refresh (can be turned off).
- **Appearance:** Auto (follows the system), Dark or Light theme, with custom empty-cell and grid-line colours.
- **Mobile friendly:** touch painting, a compact toolbar, and an install-as-app prompt. The installed app asks for landscape.

---

## Getting started

There is no build step. It's plain HTML, CSS and JavaScript.

```bash
git clone https://github.com/fayadgamer13/RollingSkyWebEditor.github.io.git
cd RollingSkyWebEditor.github.io

# any static server works
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

You can also open `index.html` directly, but serve it over HTTP(S) if you want to test the install-as-app feature (browsers only offer installation on secure origins; `localhost` counts).

### Deploying

Because it is a static site, it deploys as-is to GitHub Pages or any static host. Asset and manifest paths are relative, so it works from a sub-folder as well as from a domain root.

---

## How to use

### Painting

| Action | Desktop | Mobile |
|---|---|---|
| Paint a tile | Left-click or drag | Tap or drag |
| Erase a tile | Right-click or drag, or turn on **Eraser** | **Eraser** button |
| Pick a tile from the grid | **Picker**, then click a cell | **Picker**, then tap a cell |
| Undo / redo | `Ctrl/Cmd + Z` / `Ctrl/Cmd + Y` (or `Ctrl/Cmd + Shift + Z`) | **Undo** / **Redo** buttons |

Select a tile in the palette on the left (bottom on mobile). The **Selected Tile** box shows its ID. Use the search box to jump to a tile by ID.

### Theme tiles

1. Open **Settings** and tick **Enable Theme.txt**.
2. Two tabs appear above the palette: **Level Tiles** and **Theme Tiles**.
3. A second grid appears beside the level grid. Choose a theme tile and paint on it just like the level grid.

The eraser, picker, undo/redo, autosave and export all work on both grids.

### Exporting

1. Open **Settings**, then **Export Level (.zip)**.
2. Set the zip name and tick the files you want:

| File | Contents |
|---|---|
| `Level1.txt` | The level grid |
| `Theme1.txt` | The theme grid (ticked automatically when Theme.txt is enabled) |
| `geoBuffer1.txt` | The geoBuffer list for the level (see below) |

3. Rename any file, then click **Download .zip**.

### Importing

**Settings**, then **Import Level.txt**. You can select several files at once. A file whose layer type starts with `Theme` is loaded into the theme grid; anything else goes into the level grid.

---

## File formats

### Level.txt / Theme.txt

Tiled-style text layers, 5 tiles wide. The top row of the file is the **last** row of the level, and `0` means an empty cell.

```
[header]
width=5
height=1200
tilewidth=40
tileheight=40
orientation=orthogonal

[tilesets]
tileset=../../../../../Tiled/tileMap01.png,40,40,0,0

[layer]
type=Level 1
data=
0,0,0,0,0,
21,21,1,21,21,
...
```

Theme tiles are written as their theme ID (1 to 296).

### geoBuffer.txt

One line per object used in the level: `x,y,z`

| Field | Meaning |
|---|---|
| `x` | geoBuffer ID (how the object is registered in the game) |
| `y` | geoBuffer type (obstacle, tile, special, and so on) |
| `z` | maximum number of that object that must load at once (per screen) |

Item IDs in `Level.txt` are not the same as geoBuffer IDs (for example the riser is item `21` and geoBuffer `17`), so the editor needs a mapping table. `z` is calculated as the **largest number of the same geoBuffer inside any window of consecutive rows**, plus a small margin. It is not a percentage of total uses.

The mapping and the two tuning values live in [`geobuffer.js`](geobuffer.js):

```js
const GEOBUFFER_MAP = {
  21: { id: 17, type: 4 },   // itemId: { geoBuffer ID, type }
};
const GEO_WINDOW_ROWS = 20;  // rows that count as "one screen"
const GEO_Z_MARGIN = 1;      // headroom added to the peak
```

Tiles without an entry are skipped, and the editor lists them after export.

---

## Settings

| Setting | Notes |
|---|---|
| Level length | 10 to 5,000 rows. Shrinking the level removes rows beyond the new length. |
| Empty cell / grid line colour | Colours of the empty cells and the grid lines. |
| App theme | Auto (default), Dark or Light. |
| Enable Theme.txt | Shows the theme tab and theme grid. |
| Auto-load previous level | Saves to and restores from browser storage. |
| Reset default settings | Choose exactly which settings to reset. |

---

## Install as an app

On a phone, the editor offers to install itself. Chrome shows its install dialog; on iOS use **Share, then Add to Home Screen**. The installed app asks you to hold the device in landscape.

This needs `site.webmanifest` and its icons (`web-app-manifest-192x192.png` and `web-app-manifest-512x512.png`) in the same folder as `index.html`.

---

## Project structure

```
index.html            Page layout, dialogs
editor.css            Styles (dark and light themes)
editor.js             Editor logic: grids, palette, tools, undo, import/export
geobuffer.js          geoBuffer mapping and z calculation
zip.js                Small zip writer (no dependencies)
pwa.js                Install prompt and landscape handling
site.webmanifest      App manifest
Tileset.png           Tile sheet (2048 x 8000, 64px tiles shown at 32px)
icons/                Toolbar icons (recoloured automatically per theme)
```

### Tileset layout

`Tileset.png` is 32 tiles wide. Level tiles are IDs 1 to 2917 in reading order. The theme tiles start at row 94 (theme tile #1 is sheet index 3008) and run to theme tile #296.

---

## Known limitations

- **geoBuffer mapping is incomplete.** Only the riser is mapped so far. Unmapped tiles are left out of `geoBuffer1.txt`.
- **geoBuffer `z` tuning is a best guess.** The window size (`GEO_WINDOW_ROWS`) and margin need to be matched to the game's real behaviour.
- **Theme1.txt format is assumed.** It copies the Level layout (`type=Theme 1`). Adjust `buildTiledText` in `editor.js` if the game expects something different.
- **App Theme and Theme.txt are still marked "in development"** in the settings dialog.

---

## Contributing

Issues and pull requests are welcome. The code is plain JavaScript with no dependencies, so most changes only touch `editor.js`, `editor.css` and `index.html`. If you can help fill in the geoBuffer mapping table, that is the most useful contribution right now.

---

## Credits

- **Tileset** by **Sci-Tech487**
- Original tilesets by **sqdl** and **Hugo**.
- geoBuffer format notes by **DeclanHugo** and Sci-Tech487.

Rolling Sky is owned by its respective creators. This is an unofficial fan-made tool and is not affiliated with or endorsed by them.