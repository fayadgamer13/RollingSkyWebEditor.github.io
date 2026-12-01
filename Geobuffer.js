// --- geoBuffer export ---------------------------------------------------
// geoBuffer[levelID].txt has one line per object used in the level: "x,y,z"
//   x = geoBuffer ID  (what the object is registered as in the game)
//   y = geoBuffer type (obstacle, tile, special, ...; fixed per geoBuffer ID)
//   z = max number of that object that must be loadable at once (per screen)
//
// Item IDs (the numbers written to Level.txt) are NOT the same as geoBuffer IDs
// (e.g. Item 21 = riser, geoBuffer 17 = riser), so every Item ID needs an entry:
//   itemId: { id: <geoBuffer ID>, type: <geoBuffer type> }
const GEOBUFFER_MAP = {
  // 1:  { id: ?, type: ? },   // static tile -> geoBuffer ID not confirmed yet
  21: { id: 17, type: 4 },     // riser (item 21 -> geoBuffer 17; type 4 from geoBuffer2.txt)
};

// "Screen" size in rows. z is the largest number of the same geoBuffer found in
// any window of this many consecutive rows (NOT a % of total uses).
const GEO_WINDOW_ROWS = 20;
// Headroom added on top of that peak (a bit above the minimum is recommended).
const GEO_Z_MARGIN = 1;

const GEO_MAP_STORAGE_KEY = 'rs_geo_map';

// Text format, one tile per line:  itemID,geoBufferID,type   (e.g. 21,17,4)
// Lines that are incomplete (like "35,,") are ignored until you fill them in.
function parseGeoMapText(text) {
  const map = {};
  String(text || '').split(/\r?\n/).forEach((line) => {
    const m = line.trim().match(/^(\d+)\s*[,\s]\s*(\d+)\s*[,\s]\s*(\d+)$/);
    if (m) map[parseInt(m[1], 10)] = { id: parseInt(m[2], 10), type: parseInt(m[3], 10) };
  });
  return map;
}

function getGeoMap() {
  let user = {};
  try { user = parseGeoMapText(localStorage.getItem(GEO_MAP_STORAGE_KEY)); } catch (e) {}
  return Object.assign({}, GEOBUFFER_MAP, user); // your pasted lines override the built-in ones
}

const GEO_AUTO_KEY = 'rs_geo_auto';
const GEO_AUTO_TYPE_KEY = 'rs_geo_auto_type';

function getGeoOptions() {
  let autoType = NaN;
  try { autoType = parseInt(localStorage.getItem(GEO_AUTO_TYPE_KEY), 10); } catch (e) {}
  return {
    autoGenerate: (() => { try { return localStorage.getItem(GEO_AUTO_KEY) === '1'; } catch (e) { return false; } })(),
    autoType: Number.isNaN(autoType) ? 4 : autoType
  };
}

// opts.autoGenerate: tiles with no mapping still get a line. This is a GUESS: the tile ID is used as
// the geoBuffer ID and opts.autoType as the type, so check the result against your game files.
function buildGeoBufferData(data, rows, cols, opts) {
  opts = opts || getGeoOptions();
  const map = getGeoMap();
  const unmapped = new Set();
  const auto = new Set();
  const counts = new Map();   // geoID -> count currently inside the window
  const peak = new Map();     // geoID -> max count seen in any window
  const typeOf = new Map();   // geoID -> type

  const resolve = (itemId) => {
    if (!(itemId > 0)) return null;
    if (map[itemId]) return map[itemId];
    if (opts.autoGenerate) {
      auto.add(itemId);
      return { id: itemId, type: opts.autoType };
    }
    unmapped.add(itemId);
    return null;
  };

  for (let r = 0; r < rows; r++) {
    // row entering the window
    for (let c = 0; c < cols; c++) {
      const entry = resolve(data[r] ? data[r][c] : -1);
      if (!entry) continue;
      typeOf.set(entry.id, entry.type);
      const n = (counts.get(entry.id) || 0) + 1;
      counts.set(entry.id, n);
      if (n > (peak.get(entry.id) || 0)) peak.set(entry.id, n);
    }
    // row leaving the window
    const old = r - GEO_WINDOW_ROWS;
    if (old >= 0) {
      for (let c = 0; c < cols; c++) {
        const entry = resolve(data[old] ? data[old][c] : -1);
        if (entry) counts.set(entry.id, counts.get(entry.id) - 1);
      }
    }
  }

  const lines = [...peak.keys()]
    .sort((a, b) => a - b)
    .map(id => `${id},${typeOf.get(id)},${peak.get(id) + GEO_Z_MARGIN}`);

  return {
    text: lines.join('\n') + (lines.length ? '\n' : ''),
    unmapped: [...unmapped].sort((a, b) => a - b),
    auto: [...auto].sort((a, b) => a - b)
  };
}