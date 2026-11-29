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

function buildGeoBufferData(data, rows, cols) {
  const unmapped = new Set();
  const counts = new Map();   // geoID -> count currently inside the window
  const peak = new Map();     // geoID -> max count seen in any window
  const typeOf = new Map();   // geoID -> type

  const geoAt = (r, c) => {
    const itemId = data[r] ? data[r][c] : -1;
    if (!(itemId > 0)) return null;
    const entry = GEOBUFFER_MAP[itemId];
    if (!entry) { unmapped.add(itemId); return null; }
    typeOf.set(entry.id, entry.type);
    return entry.id;
  };

  for (let r = 0; r < rows; r++) {
    // row entering the window
    for (let c = 0; c < cols; c++) {
      const g = geoAt(r, c);
      if (g === null) continue;
      const n = (counts.get(g) || 0) + 1;
      counts.set(g, n);
      if (n > (peak.get(g) || 0)) peak.set(g, n);
    }
    // row leaving the window
    const old = r - GEO_WINDOW_ROWS;
    if (old >= 0) {
      for (let c = 0; c < cols; c++) {
        const itemId = data[old] ? data[old][c] : -1;
        const entry = itemId > 0 ? GEOBUFFER_MAP[itemId] : null;
        if (entry) counts.set(entry.id, counts.get(entry.id) - 1);
      }
    }
  }

  const lines = [...peak.keys()]
    .sort((a, b) => a - b)
    .map(g => `${g},${typeOf.get(g)},${peak.get(g) + GEO_Z_MARGIN}`);

  return { text: lines.join('\n') + (lines.length ? '\n' : ''), unmapped: [...unmapped].sort((a, b) => a - b) };
}
