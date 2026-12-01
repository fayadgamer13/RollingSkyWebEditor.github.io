// --- Global State & Storage Keys ---
const STORAGE_KEY_LEVEL = 'rs_saved_level_data';
const STORAGE_KEY_AUTOLOAD = 'rs_autoload_enabled';
const STORAGE_KEY_CELL_BG = 'rs_cell_bg_color';
const STORAGE_KEY_GRID_BG = 'rs_grid_bg_color';
const STORAGE_KEY_THEME_MODE = 'rs_theme_mode';
const STORAGE_KEY_THEME_TABS = 'rs_theme_tabs_enabled';

// Defaults
const DEFAULT_CELL_BG = '#17171c';
const DEFAULT_GRID_BG = '#2a2a35';
const DEFAULT_ROWS = 1200;
const DEFAULT_AUTOLOAD = true;
const DEFAULT_THEME_MODE = 'auto'; // 'dark' | 'light' | 'auto'

let cellBgColor = localStorage.getItem(STORAGE_KEY_CELL_BG) || DEFAULT_CELL_BG;
let gridBgColor = localStorage.getItem(STORAGE_KEY_GRID_BG) || DEFAULT_GRID_BG;
let currentThemeMode = localStorage.getItem(STORAGE_KEY_THEME_MODE) || DEFAULT_THEME_MODE;

let autoLoadEnabled = localStorage.getItem(STORAGE_KEY_AUTOLOAD) !== 'false';
let isPickerActive = false; // State for tile picker (eyedropper) mode

const NATIVE_TILE_SIZE = 64;  
const DISPLAY_TILE_SIZE = 32; 
const TOTAL_TILES = 2917;      
const GRID_COLS = 5;          

// Theme tiles live in the same Tileset.png, after the orange filler rows.
// Theme tile #1 is sheet row 94, col 0 (0-based index 3008); #296 is the last real one.
const THEME_START_INDEX = 3008;
const THEME_TILE_COUNT = 296;
let activeThemeTileId = 1;
let activePaletteTab = 'level'; // 'level' | 'theme'
const themeTileRegistry = new Map();
let GRID_ROWS = DEFAULT_ROWS;
const undoStack = [];
const redoStack = [];
const MAX_HISTORY = 50; 
let currentStroke = null;         

let activeTileId = 0;
let isMouseDown = false;
let mouseButton = 0;
const tileRegistry = new Map();
let levelData = Array.from({ length: GRID_ROWS }, () => Array(GRID_COLS).fill(-1));
let themeData = Array.from({ length: GRID_ROWS }, () => [-1]); // theme grid: 1 column, same rows as the level

// Theme.txt has one line per theme change. A line holds these values, in order:
//   y, themeID, transitionTime, tallID, messyGrounds, pyramids, palmTrees, slashers, floodStuff,
//   grainEffect, altPalmTrees, retroEffects, greenMonitor, monitorEffect          (14 values, the usual line)
//   customAJRTheme, customAJRThemeThemeID, customAJRThemeFireworksAmount          (3 optional extras, 17 in total)
// New entries use the usual 14-value line; the 3 extras are only written for lines that had them when imported.
const THEME_FILE_TEMPLATE = ['0', '1', '1', '0', 'False', 'False', 'False', 'False', 'False', 'False', 'False', 'False', 'False', 'False'];
const THEME_FIELDS_MAX = 17;
const THEME_FIELD_Y = 0;
const THEME_FIELD_ID = 1;
let themeEntries = {}; // row -> that row's full Theme.txt line (keeps imported settings like transitionTime)
let lastLevelTileId = 1;
let suppressSave = false;

// --- Tile Class ---
class Tile {
  constructor(index, sheetColumns, totalWidth, sourceTileSize = 64, displayTileSize = 32) {
    this.id = index + 1;
    this.name = `Tile #${this.id}`;
    this.sheetColumns = sheetColumns;
    this.col = index % sheetColumns;
    this.row = Math.floor(index / sheetColumns);
  }

  // Percentages, so the tile fills its element at ANY size (32px desktop, 40/44/48px mobile, ...)
  applyStyle(element) {
    const cols = this.sheetColumns;
    const rows = Tile.sheetRows;
    element.style.backgroundImage = "url('Tileset.png')";
    element.style.backgroundRepeat = "no-repeat";
    element.style.backgroundSize = `${cols * 100}% ${rows * 100}%`;
    element.style.backgroundPosition =
      `${cols > 1 ? (this.col / (cols - 1)) * 100 : 0}% ${rows > 1 ? (this.row / (rows - 1)) * 100 : 0}%`;
    element.style.imageRendering = "pixelated";
  }
}
Tile.sheetRows = 1; // set once the tileset image has loaded

// --- Theme Management ---
function updateAppTheme(mode) {
  currentThemeMode = mode;
  localStorage.setItem(STORAGE_KEY_THEME_MODE, mode);

  if (mode === 'auto') {
    const isSystemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.setAttribute('data-theme', isSystemDark ? 'dark' : 'light');
  } else {
    document.documentElement.setAttribute('data-theme', mode);
  }
}

// System theme listener for Auto mode
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
  if (currentThemeMode === 'auto') {
    document.documentElement.setAttribute('data-theme', e.matches ? 'dark' : 'light');
  }
});

// --- Event Listeners & Mobile Toolbar ---
document.addEventListener('DOMContentLoaded', () => {
  const undoBtn = document.getElementById('mobile-undo-btn');
  const redoBtn = document.getElementById('mobile-redo-btn');
  const removeBtn = document.getElementById('mobile-remove-btn');
  const settingsBtn = document.getElementById('settings-btn');
  const settingsModal = document.getElementById('settings-modal');
  const closeBtn = document.getElementById('close-settings-btn');
  const applyBtn = document.getElementById('apply-settings-btn');
  const rowsInput = document.getElementById('grid-rows-input');
  const clearBtn = document.getElementById('mobile-clear-btn');
  const clearModal = document.getElementById('clear-modal');
  const cancelClearBtn = document.getElementById('cancel-clear-btn');
  const confirmClearBtn = document.getElementById('confirm-clear-btn');
  const autoLoadToggle = document.getElementById('auto-load-toggle');
  const themeToggle = document.getElementById('theme-grid-toggle');
  const themeModeSelect = document.getElementById('theme-mode-select');
  const searchInput = document.getElementById('tile-search-input');
  const searchBtn = document.getElementById('tile-search-btn');
  const pickerBtn = document.getElementById('mobile-picker-btn');

  // Palette tab elements
  const paletteTabs = document.getElementById('palette-tabs');
  const tabLevelBtn = document.getElementById('tab-level-tiles');
  const tabThemeBtn = document.getElementById('tab-theme-tiles');

  function setPaletteTab(tab) {
    activePaletteTab = tab;
    renderFavorites();
    const levelPalette = document.getElementById('palette-container');
    const themePalette = document.getElementById('theme-palette-container');
    if (levelPalette) levelPalette.style.display = tab === 'level' ? '' : 'none';
    if (themePalette) themePalette.style.display = tab === 'theme' ? '' : 'none';
    if (tabLevelBtn) tabLevelBtn.classList.toggle('active', tab === 'level');
    if (tabThemeBtn) tabThemeBtn.classList.toggle('active', tab === 'theme');

    // Refresh the "Selected Tile" box for the tab we just switched to
    if (tab === 'theme') {
      const el = document.querySelectorAll('.theme-palette-tile')[activeThemeTileId - 1];
      if (el) selectThemeTile(activeThemeTileId, el);
    } else if (activeTileId > 0) {
      const el = document.querySelectorAll('.palette-tile')[activeTileId - 1];
      if (el) selectTile(activeTileId, el);
    }

    if (searchInput) {
      if (tab === 'theme') {
        searchInput.placeholder = `Search Theme ID (1-${THEME_TILE_COUNT})...`;
        searchInput.max = THEME_TILE_COUNT;
      } else {
        searchInput.placeholder = 'Search Tile ID (1-2840)...';
        searchInput.max = 2840;
      }
    }
  }

  function setThemeTabsEnabled(enabled) {
    if (paletteTabs) paletteTabs.style.display = enabled ? 'flex' : 'none';
    const themePanelEl = document.getElementById('theme-panel');
    if (themePanelEl) themePanelEl.classList.toggle('hidden', !enabled);
    if (!enabled) setPaletteTab('level');
    if (themeToggle) themeToggle.checked = enabled;
    localStorage.setItem(STORAGE_KEY_THEME_TABS, enabled);
  }

  window.setPaletteTab = setPaletteTab;
  window.setThemeTabsEnabled = setThemeTabsEnabled;

  if (tabLevelBtn) tabLevelBtn.addEventListener('click', () => setPaletteTab('level'));
  if (tabThemeBtn) tabThemeBtn.addEventListener('click', () => setPaletteTab('theme'));
  if (themeToggle) themeToggle.addEventListener('change', () => setThemeTabsEnabled(themeToggle.checked));
  setThemeTabsEnabled(localStorage.getItem(STORAGE_KEY_THEME_TABS) === 'true');

  // Reset Modal elements
  const resetDefaultOpenBtn = document.getElementById('reset-default-open-btn');
  const resetModal = document.getElementById('reset-defaults-modal');
  const cancelResetBtn = document.getElementById('cancel-reset-btn');
  const confirmResetBtn = document.getElementById('confirm-reset-btn');

  // Color Input Elements
  const cellBgInput = document.getElementById('cell-bg-color-input');
  const gridBgInput = document.getElementById('grid-bg-color-input');

  // Apply Theme on Initial Load
  updateAppTheme(currentThemeMode);
  if (themeModeSelect) themeModeSelect.value = currentThemeMode;

  // Real-time Theme Mode Selector
  if (themeModeSelect) {
    themeModeSelect.addEventListener('change', (e) => {
      updateAppTheme(e.target.value);
    });
  }

  // Load saved colors or fall back to defaults
  const savedCellBg = localStorage.getItem(STORAGE_KEY_CELL_BG) || DEFAULT_CELL_BG;
  const savedGridBg = localStorage.getItem(STORAGE_KEY_GRID_BG) || DEFAULT_GRID_BG;

  applyColor('--grid-cell-bg', savedCellBg, cellBgInput);
  applyColor('--track-grid-bg', savedGridBg, gridBgInput);

  if (cellBgInput) {
    cellBgInput.addEventListener('input', (e) => {
      const color = e.target.value;
      document.documentElement.style.setProperty('--grid-cell-bg', color);
      localStorage.setItem(STORAGE_KEY_CELL_BG, color);
    });
  }

  if (gridBgInput) {
    gridBgInput.addEventListener('input', (e) => {
      const color = e.target.value;
      document.documentElement.style.setProperty('--track-grid-bg', color);
      localStorage.setItem(STORAGE_KEY_GRID_BG, color);
    });
  }

  function applyColor(cssVar, colorValue, inputElement) {
    document.documentElement.style.setProperty(cssVar, colorValue);
    if (inputElement) inputElement.value = colorValue;
  }

  // Tile Picker Toggle Button
  if (pickerBtn) {
    pickerBtn.addEventListener('click', () => {
      isPickerActive = !isPickerActive;
      if (isPickerActive) {
        pickerBtn.classList.add('active');
      } else {
        pickerBtn.classList.remove('active');
      }
    });
  }

  // Settings Modal Controls
  if (settingsBtn && settingsModal) {
    settingsBtn.addEventListener('click', () => {
      if (rowsInput) rowsInput.value = GRID_ROWS;
      if (autoLoadToggle) autoLoadToggle.checked = autoLoadEnabled;
      if (themeModeSelect) themeModeSelect.value = currentThemeMode;
      settingsModal.style.display = 'flex';
    });

    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        settingsModal.style.display = 'none';
      });
    }

    if (applyBtn && rowsInput) {
      applyBtn.addEventListener('click', () => {
        let newRows = parseInt(rowsInput.value, 10);
        if (isNaN(newRows) || newRows < 10) newRows = 10;
        if (newRows > 5000) newRows = 5000;

        if (autoLoadToggle) {
          autoLoadEnabled = autoLoadToggle.checked;
          localStorage.setItem(STORAGE_KEY_AUTOLOAD, autoLoadEnabled);
          if (autoLoadEnabled) {
            saveLevelToStorage();
          }
        }

        resizeGrid(newRows);
        settingsModal.style.display = 'none';
      });
    }
  }

  // --- Reset Default Settings Selector Modal Logic ---
  if (resetDefaultOpenBtn && resetModal) {
    resetDefaultOpenBtn.addEventListener('click', () => {
      resetModal.style.display = 'flex';
    });
  }

  if (cancelResetBtn && resetModal) {
    cancelResetBtn.addEventListener('click', () => {
      resetModal.style.display = 'none';
    });
  }

  if (confirmResetBtn && resetModal) {
    confirmResetBtn.addEventListener('click', () => {
      const resetThemeMode = document.getElementById('reset-opt-theme-mode')?.checked;
      const resetCellColor = document.getElementById('reset-opt-cell-color')?.checked;
      const resetGridColor = document.getElementById('reset-opt-grid-color')?.checked;
      const resetRows = document.getElementById('reset-opt-rows')?.checked;
      const resetTheme = document.getElementById('reset-opt-theme')?.checked;
      const resetAutoLoad = document.getElementById('reset-opt-autoload')?.checked;

      if (resetThemeMode) {
        updateAppTheme(DEFAULT_THEME_MODE);
        if (themeModeSelect) themeModeSelect.value = DEFAULT_THEME_MODE;
      }

      if (resetCellColor) {
        applyColor('--grid-cell-bg', DEFAULT_CELL_BG, cellBgInput);
        localStorage.setItem(STORAGE_KEY_CELL_BG, DEFAULT_CELL_BG);
      }

      if (resetGridColor) {
        applyColor('--track-grid-bg', DEFAULT_GRID_BG, gridBgInput);
        localStorage.setItem(STORAGE_KEY_GRID_BG, DEFAULT_GRID_BG);
      }

      if (resetRows) {
        if (rowsInput) rowsInput.value = DEFAULT_ROWS;
        resizeGrid(DEFAULT_ROWS);
      }

      if (resetTheme && themeToggle) {
        setThemeTabsEnabled(false);
      }

      if (resetAutoLoad) {
        autoLoadEnabled = DEFAULT_AUTOLOAD;
        if (autoLoadToggle) autoLoadToggle.checked = DEFAULT_AUTOLOAD;
        localStorage.setItem(STORAGE_KEY_AUTOLOAD, DEFAULT_AUTOLOAD);
      }

      resetModal.style.display = 'none';
    });
  }

  // Clear Modal
  if (clearBtn && clearModal) {
    clearBtn.addEventListener('click', () => {
      clearModal.style.display = 'flex';
    });
  }

  if (cancelClearBtn && clearModal) {
    cancelClearBtn.addEventListener('click', () => {
      clearModal.style.display = 'none';
    });
  }

  if (confirmClearBtn && clearModal) {
    confirmClearBtn.addEventListener('click', () => {
      clearGrid();
      clearModal.style.display = 'none';
    });
  }

  // Undo / Redo Actions
  if (undoBtn) undoBtn.addEventListener('click', () => undo());
  if (redoBtn) redoBtn.addEventListener('click', () => redo());

  // Eraser Toggle Action
  if (removeBtn) {
    removeBtn.addEventListener('click', () => {
      if (activeTileId === -1) {
        selectTile(1, document.querySelector('.palette-tile'));
        removeBtn.classList.remove('active');
      } else {
        activeTileId = -1;
        document.querySelectorAll('.palette-tile').forEach(el => el.classList.remove('selected'));
        removeBtn.classList.add('active');

        const idTextEl = document.getElementById('active-tile-id-text');
        if (idTextEl) idTextEl.innerText = 'ID: Eraser';

        const previewEl = document.getElementById('active-tile-preview');
        if (previewEl) previewEl.style.backgroundImage = 'none';
      }
    });
  }

  // Import File Listener
  const importBtn = document.getElementById('import-btn');
  const fileInput = document.getElementById('import-file-input');

  if (importBtn && fileInput) {
    importBtn.addEventListener('click', () => fileInput.click());

    fileInput.multiple = true; // pick Level1.txt and Theme1.txt together
    fileInput.addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      if (files.length === 0) return;

      let pending = files.length;
      files.forEach((file) => {
        const reader = new FileReader();
        reader.onload = (evt) => {
          importLevelText(evt.target.result);
          if (--pending === 0) fileInput.value = '';
        };
        reader.readAsText(file);
      });
    });
  }

  // Search Functionality
  function searchAndSelectTile() {
    if (!searchInput) return;
    const tileId = parseInt(searchInput.value, 10);

    if (activePaletteTab === 'theme') {
      if (isNaN(tileId) || tileId < 1 || tileId > THEME_TILE_COUNT) {
        alert(`Please enter a valid Theme ID between 1 and ${THEME_TILE_COUNT}.`);
        return;
      }
      const themeEls = document.querySelectorAll('.theme-palette-tile');
      const themeEl = themeEls[tileId - 1];
      if (themeEl) {
        selectThemeTile(tileId, themeEl);
        themeEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        themeEl.classList.add('search-highlight');
        setTimeout(() => themeEl.classList.remove('search-highlight'), 1500);
      }
      return;
    }

    if (isNaN(tileId) || tileId < 1 || tileId > TOTAL_TILES) {
      alert(`Please enter a valid Tile ID between 1 and ${TOTAL_TILES}.`);
      return;
    }

    const tileObj = tileRegistry.get(tileId);
    if (!tileObj) return;

    const paletteTiles = document.querySelectorAll('.palette-tile');
    const targetElement = paletteTiles[tileId - 1];

    if (targetElement) {
      selectTile(tileId, targetElement);
      targetElement.scrollIntoView({ behavior: 'smooth', block: 'center' });

      targetElement.classList.add('search-highlight');
      setTimeout(() => {
        targetElement.classList.remove('search-highlight');
      }, 1500);
    }
  }

  if (searchBtn) searchBtn.addEventListener('click', searchAndSelectTile);

  if (searchInput) {
    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        searchAndSelectTile();
      }
    });
  }
});

// --- Asset Loader & Engine Init ---
const spriteImg = new Image();
spriteImg.src = 'Tileset.png';
spriteImg.onload = () => {
  const sheetWidth = spriteImg.naturalWidth;
  Tile.sheetRows = Math.floor(spriteImg.naturalHeight / NATIVE_TILE_SIZE);
  const sheetColumns = Math.floor(sheetWidth / NATIVE_TILE_SIZE);

  for (let i = 1; i <= TOTAL_TILES; i++) {
    tileRegistry.set(i, new Tile(i - 1, sheetColumns, sheetWidth, NATIVE_TILE_SIZE, DISPLAY_TILE_SIZE));
  }

  for (let n = 1; n <= THEME_TILE_COUNT; n++) {
    themeTileRegistry.set(n, new Tile(THEME_START_INDEX + n - 1, sheetColumns, sheetWidth, NATIVE_TILE_SIZE, DISPLAY_TILE_SIZE));
  }

  const hasRestoredData = loadLevelFromStorage();

  initPalette();
  initThemePalette();
  markFavoriteTiles();
  renderFavorites();
  initTrackGrid();

  if (hasRestoredData) {
    restoreGridTiles();
  }

  const firstPaletteTile = document.querySelector('.palette-tile');
  selectTile(1, firstPaletteTile);

  requestAnimationFrame(() => {
    scrollToBottom();
  });
};

function scrollToBottom() {
  const viewport = document.getElementById('editor-viewport');
  if (viewport) {
    viewport.scrollTop = viewport.scrollHeight;
  }
}

function initPalette() {
  const paletteContainer = document.getElementById('palette-container');
  if (!paletteContainer) return;
  paletteContainer.innerHTML = '';

  for (let i = 0; i < TOTAL_TILES; i++) {
    const paletteTile = document.createElement('div');
    const tileObj = tileRegistry.get(i + 1);
    const tileId = tileObj ? tileObj.id : i + 1;

    paletteTile.className = `palette-tile ${tileId === activeTileId ? 'selected' : ''}`;
    
    if (tileObj) tileObj.applyStyle(paletteTile);
    paletteTile.title = tileObj ? tileObj.name : `Tile #${tileId}`;

    paletteTile.addEventListener('click', () => selectTile(tileId, paletteTile));
    paletteContainer.appendChild(paletteTile);
  }
}

function initThemePalette() {
  const container = document.getElementById('theme-palette-container');
  if (!container) return;
  container.innerHTML = '';

  for (let n = 1; n <= THEME_TILE_COUNT; n++) {
    const el = document.createElement('div');
    const tileObj = themeTileRegistry.get(n);

    el.className = `theme-palette-tile ${n === activeThemeTileId ? 'selected' : ''}`;
    if (tileObj) tileObj.applyStyle(el);
    el.title = `Theme #${n}`;

    el.addEventListener('click', () => selectThemeTile(n, el));
    container.appendChild(el);
  }
}

function selectThemeTile(themeId, tileElement) {
  queueMicrotask(() => renderFavorites());
  activeThemeTileId = themeId;

  // Picking a theme tile turns the eraser / picker off
  if (activeTileId === -1) activeTileId = lastLevelTileId;
  const removeBtn = document.getElementById('mobile-remove-btn');
  if (removeBtn) removeBtn.classList.remove('active');
  const pickerBtn = document.getElementById('mobile-picker-btn');
  if (pickerBtn) pickerBtn.classList.remove('active');
  isPickerActive = false;

  document.querySelectorAll('.theme-palette-tile').forEach(el => el.classList.remove('selected'));
  if (tileElement) tileElement.classList.add('selected');

  const tileObj = themeTileRegistry.get(themeId);
  const previewEl = document.getElementById('active-tile-preview');
  if (previewEl && tileObj) tileObj.applyStyle(previewEl);

  const idTextEl = document.getElementById('active-tile-id-text');
  if (idTextEl) idTextEl.innerText = `Theme ID: ${themeId}`;
}

function selectTile(tileId, tileElement) {
  queueMicrotask(() => renderFavorites());
  activeTileId = tileId;
  if (tileId > 0) lastLevelTileId = tileId;

  const removeBtn = document.getElementById('mobile-remove-btn');
  if (removeBtn) removeBtn.classList.remove('active');

  const pickerBtn = document.getElementById('mobile-picker-btn');
  if (pickerBtn) pickerBtn.classList.remove('active');
  isPickerActive = false;

  document.querySelectorAll('.palette-tile').forEach(el => el.classList.remove('selected'));
  if (tileElement) {
    tileElement.classList.add('selected');
  }

  const activeTileObj = tileRegistry.get(activeTileId);
  const previewEl = document.getElementById('active-tile-preview');
  if (previewEl && activeTileObj) {
    activeTileObj.applyStyle(previewEl);
  }

  const idTextEl = document.getElementById('active-tile-id-text');
  if (idTextEl) {
    idTextEl.innerText = `ID: ${activeTileId}`;
  }
}

function initTrackGrid() {
  initGrid('level');
  initGrid('theme');
}

function initGrid(grid) {
  const isTheme = grid === 'theme';
  const gridEl = document.getElementById(isTheme ? 'theme-grid' : 'track-grid');
  const labelsEl = document.getElementById(isTheme ? 'theme-row-labels' : 'grid-row-labels');

  if (!gridEl) return;
  gridEl.innerHTML = '';
  if (labelsEl) labelsEl.innerHTML = '';

  const rowCount = GRID_ROWS;
  const colCount = isTheme ? 1 : GRID_COLS;

  for (let r = rowCount - 1; r >= 0; r--) {
    if (labelsEl) {
      const rowLabel = document.createElement('div');
      rowLabel.className = 'grid-row-label';
      rowLabel.innerText = r + 1;
      labelsEl.appendChild(rowLabel);
    }

    for (let c = 0; c < colCount; c++) {
      const cell = document.createElement('div');
      cell.className = 'grid-cell';
      cell.dataset.grid = grid;
      cell.dataset.row = r;
      cell.dataset.col = c;

      cell.addEventListener('mousedown', (e) => {
        if (document.body.classList.contains('pan-mode')) return;
        e.preventDefault();
        isMouseDown = true;
        mouseButton = e.button;
        applyTileToCell(r, c, grid);
      });

      cell.addEventListener('mouseenter', () => {
        if (isMouseDown) {
          applyTileToCell(r, c, grid);
        }
      });

      gridEl.appendChild(cell);
    }
  }

  // Touch listeners only need to be attached once per grid element
  if (!gridEl.dataset.touchBound) {
    gridEl.dataset.touchBound = '1';
    let isTouching = false;

    gridEl.addEventListener('touchstart', (e) => {
      if (document.body.classList.contains('pan-mode')) return; // let the browser scroll
      isTouching = true;
      handleTouchPaint(e);
    }, { passive: false });

    gridEl.addEventListener('touchmove', (e) => {
      if (document.body.classList.contains('pan-mode')) return;
      if (isTouching) {
        e.preventDefault();
        handleTouchPaint(e);
      }
    }, { passive: false });

    window.addEventListener('touchend', () => {
      isTouching = false;
    });
  }
}

function handleTouchPaint(e) {
  const touch = e.touches[0];
  const target = document.elementFromPoint(touch.clientX, touch.clientY);

  if (target && target.classList.contains('grid-cell')) {
    const r = parseInt(target.dataset.row, 10);
    const c = parseInt(target.dataset.col, 10);
    const grid = target.dataset.grid || 'level';
    if (!isNaN(r) && !isNaN(c)) {
      applyTileToCell(r, c, grid);
    }
  }
}

function getGridData(grid) {
  return grid === 'theme' ? themeData : levelData;
}

function newGridData(cols = GRID_COLS) {
  return Array.from({ length: GRID_ROWS }, () => Array(cols).fill(-1));
}

function applyTileToCell(r, c, grid = 'level') {
  const data = getGridData(grid);
  const sampledTileId = data[r][c];

  if (isPickerActive) {
    if (sampledTileId > 0) {
      if (grid === 'theme') {
        if (window.setPaletteTab) window.setPaletteTab('theme');
        selectThemeTile(sampledTileId, document.querySelectorAll('.theme-palette-tile')[sampledTileId - 1]);
      } else {
        if (window.setPaletteTab) window.setPaletteTab('level');
        selectTile(sampledTileId, document.querySelectorAll('.palette-tile')[sampledTileId - 1]);
      }
    } else {
      activeTileId = -1;
      document.querySelectorAll('.palette-tile, .theme-palette-tile').forEach(el => el.classList.remove('selected'));

      const idTextEl = document.getElementById('active-tile-id-text');
      if (idTextEl) idTextEl.innerText = 'ID: Eraser';

      const previewEl = document.getElementById('active-tile-preview');
      if (previewEl) previewEl.style.backgroundImage = 'none';
    }

    isPickerActive = false;
    const pickerBtn = document.getElementById('mobile-picker-btn');
    if (pickerBtn) pickerBtn.classList.remove('active');
    return;
  }

  // activeTileId === -1 is the shared eraser state
  const brushId = (grid === 'theme' && activeTileId !== -1) ? activeThemeTileId : activeTileId;
  const targetTileId = (mouseButton === 0) ? brushId : -1;
  const previousTileId = data[r][c];

  if (previousTileId !== targetTileId) {
    recordTileChange(r, c, previousTileId, targetTileId, grid);
    applyTileToCellRaw(r, c, targetTileId, grid);
  }
}

function applyTileToCellRaw(r, c, tileId, grid = 'level') {
  const data = getGridData(grid);
  data[r][c] = tileId;
  const cell = document.querySelector(`.grid-cell[data-grid="${grid}"][data-row="${r}"][data-col="${c}"]`);
  if (cell) {
    if (tileId <= 0) {
      cell.style.backgroundImage = 'none';
    } else {
      const registry = grid === 'theme' ? themeTileRegistry : tileRegistry;
      const tileObj = registry.get(tileId);
      if (tileObj) tileObj.applyStyle(cell);
    }
  }
  if (!suppressSave) saveLevelToStorage();
}

function restoreGridTiles() {
  suppressSave = true;
  try {
    ['level', 'theme'].forEach((grid) => {
      const data = getGridData(grid);
      for (let r = 0; r < GRID_ROWS; r++) {
        for (let c = 0; c < GRID_COLS; c++) {
          if (data[r] && data[r][c] > 0) {
            applyTileToCellRaw(r, c, data[r][c], grid);
          }
        }
      }
    });
  } finally {
    suppressSave = false;
  }
  saveLevelToStorage();
}

// --- History & Strokes ---
function recordTileChange(r, c, oldTileId, newTileId, grid = 'level') {
  if (oldTileId === newTileId) return;

  if (!currentStroke) {
    currentStroke = [];
  }

  const exists = currentStroke.some(change => change.r === r && change.c === c && change.grid === grid);
  if (!exists) {
    currentStroke.push({ r, c, oldTileId, newTileId, grid });
  }
}

function commitStroke() {
  if (currentStroke && currentStroke.length > 0) {
    undoStack.push(currentStroke);
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    redoStack.length = 0; 
  }
  currentStroke = null;
}

function undo() {
  if (undoStack.length === 0) return;
  
  const lastStroke = undoStack.pop();
  const redoStroke = [];

  lastStroke.forEach(change => {
    redoStroke.push(change);
    applyTileToCellRaw(change.r, change.c, change.oldTileId, change.grid || 'level');
  });

  redoStack.push(redoStroke);
}

function redo() {
  if (redoStack.length === 0) return;
  
  const nextStroke = redoStack.pop();
  const undoStroke = [];

  nextStroke.forEach(change => {
    undoStroke.push(change);
    applyTileToCellRaw(change.r, change.c, change.newTileId, change.grid || 'level');
  });

  undoStack.push(undoStroke);
}

window.addEventListener('mouseup', () => {
  isMouseDown = false;
  commitStroke();
});

window.addEventListener('touchend', () => {
  commitStroke();
});

window.addEventListener('keydown', (e) => {
  const isCmdOrCtrl = e.ctrlKey || e.metaKey;

  if (isCmdOrCtrl && !e.shiftKey && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    undo();
  } else if (
    (isCmdOrCtrl && e.key.toLowerCase() === 'y') ||
    (isCmdOrCtrl && e.shiftKey && e.key.toLowerCase() === 'z')
  ) {
    e.preventDefault();
    redo();
  }
});

const viewport = document.getElementById('editor-viewport');
if (viewport) {
  viewport.addEventListener('contextmenu', e => e.preventDefault());
}

// --- Import / Export / Storage ---
function buildTiledText(data, layerType) {
  const width = GRID_COLS;
  const height = GRID_ROWS;
  const tileWidth = 40;
  const tileHeight = 40;
  const orientation = "orthogonal";
  const tilesetPath = "../../../../../Tiled/tileMap01.png";

  let output = `[header]\n`;
  output += `width=${width}\n`;
  output += `height=${height}\n`;
  output += `tilewidth=${tileWidth}\n`;
  output += `tileheight=${tileHeight}\n`;
  output += `orientation=${orientation}\n\n`;

  output += `[tilesets]\n`;
  output += `tileset=${tilesetPath},${tileWidth},${tileHeight},0,0\n\n`;

  output += `[layer]\n`;
  output += `type=${layerType}\n`;
  output += `data=\n`;

  for (let r = height - 1; r >= 0; r--) {
    let row = [];
    for (let c = 0; c < width; c++) {
      let cellValue = data[r] ? data[r][c] : -1;
      let tileId = (cellValue !== undefined && cellValue !== -1) ? cellValue : 0;
      row.push(tileId);
    }
    output += row.join(",") + ",\n";
  }
  return output;
}

// One line per theme change: the row (y, 0-based) and the theme tile ID, plus the other settings
function buildThemeText() {
  const lines = [];
  for (let r = 0; r < GRID_ROWS; r++) {
    const id = themeData[r] ? themeData[r][0] : -1;
    if (!(id > 0)) continue;

    const fields = (themeEntries[r] || THEME_FILE_TEMPLATE).slice();
    fields[THEME_FIELD_Y] = String(r);
    fields[THEME_FIELD_ID] = String(id);
    lines.push(fields.join(','));
  }
  return lines.join('\n') + (lines.length ? '\n' : '');
}

function importThemeText(fileText) {
  const lines = fileText.split(/\r?\n/).map(l => l.trim()).filter(l => l !== '');
  const entries = [];

  lines.forEach((line) => {
    const f = line.split(',').map(v => v.trim());
    while (f.length > 0 && f[f.length - 1] === '') f.pop(); // ignore a trailing comma
    const y = parseInt(f[THEME_FIELD_Y], 10);
    const id = parseInt(f[THEME_FIELD_ID], 10);
    if (isNaN(y) || isNaN(id) || y < 0) return;
    // keep the line as it was (14 or 17 values); only pad it up to the usual 14 if it is shorter
    const fields = f.slice(0, THEME_FIELDS_MAX);
    while (fields.length < THEME_FILE_TEMPLATE.length) fields.push(THEME_FILE_TEMPLATE[fields.length]);
    entries.push({ y, id, fields });
  });

  if (entries.length === 0) {
    alert("Invalid Theme.txt format.");
    return;
  }

  saveRecoverySnapshot('before import');
  themeData = newGridData(1);
  themeEntries = {};
  if (window.setThemeTabsEnabled) window.setThemeTabsEnabled(true);
  initGrid('theme');

  let skipped = 0;
  suppressSave = true;
  try {
    entries.forEach(({ y, id, fields }) => {
      if (y >= GRID_ROWS || id < 1 || id > THEME_TILE_COUNT) { skipped++; return; }
      themeEntries[y] = fields;
      applyTileToCellRaw(y, 0, id, 'theme');
    });
  } finally {
    suppressSave = false;
  }
  saveLevelToStorage();

  undoStack.length = 0;
  redoStack.length = 0;
  currentStroke = null;

  alert("Theme loaded successfully!" + (skipped ? ` (${skipped} entr${skipped === 1 ? 'y was' : 'ies were'} skipped: outside the level or unknown theme ID.)` : ''));
}

function downloadBlob(filename, blob) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;

  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function downloadTextFile(filename, text) {
  downloadBlob(filename, new Blob([text], { type: "text/plain;charset=utf-8" }));
}

// --- Export dialog: pick files, rename them, download as one zip ---
function cleanFileName(raw, fallback) {
  const clean = (raw || '').replace(/[\\/:*?"<>|]/g, '').trim();
  return clean || fallback;
}

function txtFileName(raw, fallback) {
  let name = cleanFileName(raw, fallback);
  if (!/\.[A-Za-z0-9]+$/.test(name)) name += '.txt';
  return name;
}

function zipFileName(raw) {
  return cleanFileName(raw, 'Level1').replace(/\.zip$/i, '') + '.zip';
}

function openExportDialog() {
  const themeToggle = document.getElementById('theme-grid-toggle');
  const themeCheck = document.getElementById('export-theme-check');
  if (themeCheck) themeCheck.checked = !!(themeToggle && themeToggle.checked);

  const settingsModal = document.getElementById('settings-modal');
  if (settingsModal) settingsModal.style.display = 'none';

  const modal = document.getElementById('export-modal');
  if (modal) modal.style.display = 'flex';

  const mapInput = document.getElementById('geo-map-input');
  if (mapInput) mapInput.value = localStorage.getItem(GEO_MAP_STORAGE_KEY) || '';
  const geoOpts = getGeoOptions();
  const autoChk = document.getElementById('geo-auto-check');
  const autoType = document.getElementById('geo-auto-type');
  if (autoChk) autoChk.checked = geoOpts.autoGenerate;
  if (autoType) autoType.value = geoOpts.autoType;
  refreshGeoMapStatus();
}

function refreshGeoMapStatus() {
  const status = document.getElementById('geo-map-status');
  if (!status) return;
  const geo = buildGeoBufferData(levelData, GRID_ROWS, GRID_COLS);
  window.__geoUnmapped = geo.unmapped;

  const parts = [];
  if (geo.auto.length > 0) {
    parts.push(`${geo.auto.length} tile ID(s) were auto-generated (geoBuffer ID = tile ID).`);
  }
  if (geo.unmapped.length > 0) {
    const shown = geo.unmapped.slice(0, 40).join(', ');
    parts.push(`${geo.unmapped.length} tile ID(s) in this level have no mapping and will be left out: ${shown}${geo.unmapped.length > 40 ? ', ...' : ''}`);
  }
  if (parts.length === 0) parts.push('Every tile in this level has a geoBuffer mapping.');
  status.textContent = parts.join(' ');
}

// kept so the existing onclick="exportLevelText()" in index.html still works
function exportLevelText() {
  openExportDialog();
}

function runExport() {
  try {
    let unmapped = [];
    const defs = [
      { check: 'export-level-check', input: 'export-level-name', fallback: 'Level1.txt',
        build: () => buildTiledText(levelData, "Level 1") },
      { check: 'export-geo-check', input: 'export-geo-name', fallback: 'geoBuffer1.txt',
        build: () => {
          const geo = buildGeoBufferData(levelData, GRID_ROWS, GRID_COLS);
          unmapped = geo.unmapped;
          return geo.text;
        } },
      { check: 'export-theme-check', input: 'export-theme-name', fallback: 'Theme1.txt',
        build: () => buildThemeText() }
    ];

    const files = [];
    for (const d of defs) {
      const checkEl = document.getElementById(d.check);
      if (!checkEl || !checkEl.checked) continue;

      const name = txtFileName(document.getElementById(d.input).value, d.fallback);
      if (files.some(f => f.name.toLowerCase() === name.toLowerCase())) {
        alert(`Two files are named "${name}". Please give each file a different name.`);
        return;
      }
      files.push({ name, text: d.build() });
    }

    if (files.length === 0) {
      alert("Select at least one file to export.");
      return;
    }

    const zipName = zipFileName(document.getElementById('export-zip-name').value);
    downloadBlob(zipName, makeZip(files));

    const modal = document.getElementById('export-modal');
    if (modal) modal.style.display = 'none';

    if (unmapped.length > 0) {
      const shown = unmapped.slice(0, 30).join(', ');
      alert(`geoBuffer skipped ${unmapped.length} tile ID(s) with no geoBuffer mapping in geobuffer.js:\n${shown}${unmapped.length > 30 ? ', ...' : ''}`);
    }
  } catch (err) {
    console.error("Export failed:", err);
    alert("Export failed. See the console for details.");
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const modal = document.getElementById('export-modal');
  const confirmBtn = document.getElementById('confirm-export-btn');
  const cancelBtn = document.getElementById('cancel-export-btn');
  if (confirmBtn) confirmBtn.addEventListener('click', runExport);

  const mapInput = document.getElementById('geo-map-input');
  if (mapInput) {
    mapInput.addEventListener('input', () => {
      localStorage.setItem(GEO_MAP_STORAGE_KEY, mapInput.value);
      refreshGeoMapStatus();
    });
  }
  const addUnmappedBtn = document.getElementById('geo-map-add-btn');
  if (addUnmappedBtn && mapInput) {
    addUnmappedBtn.addEventListener('click', () => {
      const missing = window.__geoUnmapped || [];
      if (missing.length === 0) return;
      const lines = missing.map(id => `${id},,`).join('\n');
      mapInput.value = (mapInput.value.trim() ? mapInput.value.trim() + '\n' : '') + lines;
      localStorage.setItem(GEO_MAP_STORAGE_KEY, mapInput.value);
      mapInput.focus();
    });
  }
  if (cancelBtn && modal) cancelBtn.addEventListener('click', () => { modal.style.display = 'none'; });
  if (modal) {
    modal.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); runExport(); }
    });
  }
});

function importLevelText(fileText) {
  try {
    if (!fileText.includes('data=') && !fileText.includes('[header]')) {
      importThemeText(fileText);
      return;
    }

    const lines = fileText.split(/\r?\n/);
    let isDataSection = false;
    let layerType = '';
    let rawRows = [];

    for (let line of lines) {
      const trimmed = line.trim();

      if (!isDataSection && trimmed.startsWith('type=')) {
        layerType = trimmed.slice(5);
        continue;
      }

      if (trimmed === 'data=') {
        isDataSection = true;
        continue;
      }

      if (isDataSection) {
        if (trimmed.startsWith('[')) break;
        if (!trimmed) continue;

        const rowValues = trimmed.replace(/,$/, '').split(',').map(v => parseInt(v.trim(), 10));

        if (rowValues.length > 0 && !isNaN(rowValues[0])) {
          rawRows.push(rowValues);
        }
      }
    }

    if (rawRows.length === 0) {
      alert("Invalid or empty level file format.");
      return;
    }

    saveRecoverySnapshot('before import');
    const grid = 'level';

    const importedHeight = rawRows.length;
    if (importedHeight !== GRID_ROWS) {
      resizeGrid(importedHeight);
    }

    suppressSave = true;
    try {
      for (let r = 0; r < Math.min(importedHeight, GRID_ROWS); r++) {
        const targetRow = importedHeight - 1 - r;
        const rowData = rawRows[r];

        for (let c = 0; c < Math.min(rowData.length, GRID_COLS); c++) {
          let tileVal = rowData[c];
          let finalTileId = (tileVal === 0 || isNaN(tileVal)) ? -1 : tileVal;
          if (grid === 'theme' && finalTileId > THEME_TILE_COUNT) finalTileId = -1;

          applyTileToCellRaw(targetRow, c, finalTileId, grid);
        }
      }
    } finally {
      suppressSave = false;
    }
    saveLevelToStorage();

    undoStack.length = 0;
    redoStack.length = 0;
    currentStroke = null;

    alert(grid === 'theme' ? "Theme loaded successfully!" : "Level loaded successfully!");

  } catch (err) {
    console.error("Failed to import level:", err);
    alert("Error parsing level file.");
  }
}

function resizeGrid(newRowCount) {
  GRID_ROWS = newRowCount;

  const resizeData = (old, cols) => {
    const next = newGridData(cols);
    for (let r = 0; r < Math.min(old.length, GRID_ROWS); r++) {
      for (let c = 0; c < cols; c++) {
        if (old[r] && old[r][c] !== undefined) {
          next[r][c] = old[r][c];
        }
      }
    }
    return next;
  };

  levelData = resizeData(levelData, GRID_COLS);
  themeData = resizeData(themeData, 1);
  Object.keys(themeEntries).forEach((k) => {
    if (parseInt(k, 10) >= GRID_ROWS) delete themeEntries[k];
  });

  initTrackGrid();
  restoreGridTiles();
  scrollToBottom();
}

function clearGrid() {
  saveRecoverySnapshot('before clear');
  levelData = newGridData();
  themeData = newGridData(1);
  themeEntries = {};
  initTrackGrid(); // rebuilds both grids blank
  undoStack.length = 0;
  redoStack.length = 0;
  currentStroke = null;
  localStorage.removeItem(STORAGE_KEY_LEVEL);
}

function saveLevelToStorage() {
  if (!autoLoadEnabled) return;
  try {
    const payload = {
      rows: GRID_ROWS,
      cols: GRID_COLS,
      data: levelData,
      theme: themeData,
      themeEntries: themeEntries
    };
    localStorage.setItem(STORAGE_KEY_LEVEL, JSON.stringify(payload));
  } catch (err) {
    console.warn("Failed to save level to localStorage:", err);
  }
}

function loadLevelFromStorage() {
  if (!autoLoadEnabled) return false;
  try {
    const rawData = localStorage.getItem(STORAGE_KEY_LEVEL);
    if (!rawData) return false;

    const parsed = JSON.parse(rawData);
    if (!parsed || !Array.isArray(parsed.data)) return false;

    GRID_ROWS = parsed.rows || GRID_ROWS;
    levelData = parsed.data;
    const themeOk = Array.isArray(parsed.theme) && parsed.theme.length === GRID_ROWS &&
      parsed.theme.every(row => Array.isArray(row) && row.length === 1);
    themeData = themeOk ? parsed.theme : newGridData(1);
    themeEntries = (themeOk && parsed.themeEntries && typeof parsed.themeEntries === 'object') ? parsed.themeEntries : {};
    return true;
  } catch (err) {
    console.warn("Failed to restore level from localStorage:", err);
    return false;
  }
}


// Pan / Draw toggle for touch screens: Pan lets one finger scroll the level, Draw paints
document.addEventListener('DOMContentLoaded', () => {
  const panBtn = document.getElementById('mobile-pan-btn');
  if (panBtn) {
    panBtn.addEventListener('click', () => {
      const on = document.body.classList.toggle('pan-mode');
      panBtn.classList.toggle('active', on);
    });
  }

  // Jump to a row (long levels are tiring to scroll by hand)
  const gotoBtn = document.getElementById('mobile-goto-btn');
  if (gotoBtn) {
    gotoBtn.addEventListener('click', () => {
      const answer = prompt(`Go to row (1 - ${GRID_ROWS}). Leave empty for the end of the level:`, '');
      if (answer === null) return;
      goToRow(answer.trim() === '' ? GRID_ROWS : parseInt(answer, 10));
    });
  }

  // Bigger tile palette on demand; it folds back down after you pick a tile
  const sidebar = document.getElementById('sidebar');
  const expandBtn = document.getElementById('mobile-expand-btn');
  const setExpanded = (on) => {
    if (!sidebar) return;
    sidebar.classList.toggle('expanded', on);
    if (expandBtn) {
      expandBtn.classList.toggle('active', on);
      const icon = expandBtn.querySelector('.emoji-icon');
      if (icon) icon.textContent = on ? '⬇' : '⬆';
    }
  };
  if (expandBtn) expandBtn.addEventListener('click', () => setExpanded(!sidebar.classList.contains('expanded')));
  ['palette-container', 'theme-palette-container'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('click', (e) => {
      if (e.target.closest('.palette-tile, .theme-palette-tile')) setExpanded(false);
    });
  });
});

function goToRow(row) {
  if (isNaN(row)) return;
  row = Math.max(1, Math.min(GRID_ROWS, row));
  const cell = document.querySelector(`.grid-cell[data-grid="level"][data-row="${row - 1}"][data-col="0"]`);
  if (cell) cell.scrollIntoView({ block: 'center', inline: 'nearest' });
}


// =====================================================================
// geoBuffer auto-generate option
// =====================================================================
document.addEventListener('DOMContentLoaded', () => {
  const chk = document.getElementById('geo-auto-check');
  const typ = document.getElementById('geo-auto-type');
  if (chk) chk.addEventListener('change', () => {
    localStorage.setItem(GEO_AUTO_KEY, chk.checked ? '1' : '0');
    refreshGeoMapStatus();
  });
  if (typ) typ.addEventListener('input', () => {
    if (typ.value !== '') localStorage.setItem(GEO_AUTO_TYPE_KEY, typ.value);
    refreshGeoMapStatus();
  });
});

// =====================================================================
// Favorite tiles: right-click (or long-press on touch) a palette tile
// =====================================================================
const FAVORITES_KEY = 'rs_favorites';
const MAX_FAVORITES = 24;
let favorites = { level: [], theme: [] };

(function loadFavorites() {
  try {
    const raw = JSON.parse(localStorage.getItem(FAVORITES_KEY));
    if (raw && Array.isArray(raw.level) && Array.isArray(raw.theme)) {
      favorites = { level: raw.level.map(Number).filter(n => n > 0), theme: raw.theme.map(Number).filter(n => n > 0) };
    }
  } catch (e) {}
})();

function saveFavorites() {
  try { localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites)); } catch (e) {}
}

function isFavorite(kind, id) {
  return favorites[kind].includes(id);
}

function paletteTileEl(kind, id) {
  const sel = kind === 'theme' ? '.theme-palette-tile' : '.palette-tile';
  return document.querySelectorAll(sel)[id - 1] || null;
}

function markFavoriteTiles() {
  ['level', 'theme'].forEach((kind) => {
    favorites[kind].forEach((id) => {
      const el = paletteTileEl(kind, id);
      if (el) el.classList.add('is-favorite');
    });
  });
}

function toggleFavorite(kind, id) {
  const list = favorites[kind];
  const i = list.indexOf(id);
  if (i >= 0) {
    list.splice(i, 1);
  } else {
    if (list.length >= MAX_FAVORITES) list.shift(); // keep the newest 24
    list.push(id);
  }
  saveFavorites();

  const el = paletteTileEl(kind, id);
  if (el) el.classList.toggle('is-favorite', list.includes(id));
  renderFavorites();
}

function renderFavorites() {
  const bar = document.getElementById('favorites-bar');
  if (!bar) return;

  const kind = activePaletteTab === 'theme' ? 'theme' : 'level';
  const list = favorites[kind];
  bar.innerHTML = '';

  if (list.length === 0) {
    bar.style.display = 'none';
    return;
  }
  bar.style.display = 'flex';

  const star = document.createElement('span');
  star.className = 'favorites-star';
  star.textContent = '★';
  bar.appendChild(star);

  const registry = kind === 'theme' ? themeTileRegistry : tileRegistry;
  const currentId = kind === 'theme' ? activeThemeTileId : activeTileId;

  list.forEach((id) => {
    const el = document.createElement('div');
    el.className = 'favorite-tile' + (id === currentId ? ' selected' : '');
    el.dataset.kind = kind;
    el.dataset.id = id;
    el.title = (kind === 'theme' ? 'Theme #' : 'Tile #') + id;
    const tileObj = registry.get(id);
    if (tileObj) tileObj.applyStyle(el);
    bar.appendChild(el);
  });
}

function selectFavorite(kind, id) {
  const el = paletteTileEl(kind, id);
  if (kind === 'theme') selectThemeTile(id, el);
  else selectTile(id, el);
}

function hideTileMenu() {
  const menu = document.getElementById('tile-menu');
  if (menu) menu.style.display = 'none';
}

function showTileMenu(x, y, kind, id) {
  let menu = document.getElementById('tile-menu');
  if (!menu) {
    menu = document.createElement('div');
    menu.id = 'tile-menu';
    menu.addEventListener('click', (e) => e.stopPropagation());
    document.body.appendChild(menu);
  }
  menu.innerHTML = '';

  const title = document.createElement('div');
  title.className = 'menu-title';
  title.textContent = (kind === 'theme' ? 'Theme tile #' : 'Tile #') + id;
  menu.appendChild(title);

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = isFavorite(kind, id) ? '☆ Remove from favorites' : '★ Add to favorites';
  btn.addEventListener('click', () => {
    toggleFavorite(kind, id);
    hideTileMenu();
  });
  menu.appendChild(btn);

  menu.style.display = 'block';
  const w = menu.offsetWidth, h = menu.offsetHeight;
  menu.style.left = Math.max(4, Math.min(x, window.innerWidth - w - 4)) + 'px';
  menu.style.top = Math.max(4, Math.min(y, window.innerHeight - h - 4)) + 'px';
}

// right-click on desktop, 0.5 s press on touch screens
function attachTileMenu(container, resolve) {
  let timer = null;
  let longPressed = false;

  container.addEventListener('contextmenu', (e) => {
    const hit = resolve(e.target);
    if (!hit) return;
    e.preventDefault();
    showTileMenu(e.clientX, e.clientY, hit.kind, hit.id);
  });

  container.addEventListener('touchstart', (e) => {
    clearTimeout(timer);
    if (e.touches.length !== 1) return;
    const hit = resolve(e.target);
    if (!hit) return;
    const t = e.touches[0];
    timer = setTimeout(() => {
      longPressed = true;
      showTileMenu(t.clientX, t.clientY, hit.kind, hit.id);
    }, 500);
  }, { passive: true });

  container.addEventListener('touchmove', () => clearTimeout(timer), { passive: true });
  container.addEventListener('touchend', () => {
    clearTimeout(timer);
    setTimeout(() => { longPressed = false; }, 400);
  });

  // the click that follows a long press must not also select the tile
  container.addEventListener('click', (e) => {
    if (longPressed) {
      longPressed = false;
      e.stopPropagation();
      e.preventDefault();
    }
  }, true);
}

document.addEventListener('DOMContentLoaded', () => {
  [['palette-container', 'level', '.palette-tile'], ['theme-palette-container', 'theme', '.theme-palette-tile']].forEach(([id, kind, sel]) => {
    const c = document.getElementById(id);
    if (!c) return;
    attachTileMenu(c, (target) => {
      const el = target.closest(sel);
      if (!el) return null;
      return { kind, id: Array.prototype.indexOf.call(c.children, el) + 1 };
    });
  });

  const bar = document.getElementById('favorites-bar');
  if (bar) {
    attachTileMenu(bar, (target) => {
      const el = target.closest('.favorite-tile');
      return el ? { kind: el.dataset.kind, id: parseInt(el.dataset.id, 10) } : null;
    });
    bar.addEventListener('click', (e) => {
      const el = e.target.closest('.favorite-tile');
      if (el) selectFavorite(el.dataset.kind, parseInt(el.dataset.id, 10));
    });
  }

  document.addEventListener('click', hideTileMenu);
  document.addEventListener('scroll', hideTileMenu, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideTileMenu(); });
});

// =====================================================================
// Recovered levels: snapshots kept in the browser so a closed tab never loses work
// =====================================================================
const RECOVERY_KEY = 'rs_recovery';
const MAX_RECOVERY = 10;
const SESSION_ID = 's' + Date.now();

function encodeGrid(data) {
  return data.map(row => row.join(',')).join(';');
}

function decodeGrid(text, rows, cols) {
  if (typeof text !== 'string') return null;
  const parts = text.split(';');
  if (parts.length !== rows) return null;
  const out = parts.map(p => p.split(',').map(Number));
  if (out.some(r => r.length !== cols || r.some(n => Number.isNaN(n)))) return null;
  return out;
}

function readRecovery() {
  try {
    const list = JSON.parse(localStorage.getItem(RECOVERY_KEY));
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

function writeRecovery(list) {
  while (list.length > 0) {
    try {
      localStorage.setItem(RECOVERY_KEY, JSON.stringify(list));
      return true;
    } catch (e) {
      list.shift(); // storage full: drop the oldest and try again
    }
  }
  try { localStorage.removeItem(RECOVERY_KEY); } catch (e) {}
  return false;
}

// reason 'session' = the running session (one entry, updated in place, written when the tab closes);
// anything else ('before clear', 'before import', ...) is a separate safety copy
function saveRecoverySnapshot(reason) {
  try {
    const level = encodeGrid(levelData);
    const theme = encodeGrid(themeData);
    const tiles = levelData.reduce((n, row) => n + row.filter(v => v > 0).length, 0);
    const themeTiles = themeData.reduce((n, row) => n + (row[0] > 0 ? 1 : 0), 0);
    if (tiles === 0 && themeTiles === 0) return;

    const sig = GRID_ROWS + '|' + level + '|' + theme + '|' + JSON.stringify(themeEntries);
    const snap = {
      id: Date.now() + Math.random(),
      session: reason === 'session' ? SESSION_ID : null,
      time: Date.now(),
      reason,
      rows: GRID_ROWS,
      tiles,
      themeTiles,
      level,
      theme,
      themeEntries,
      sig
    };

    const list = readRecovery();
    if (reason === 'session') {
      const idx = list.findIndex(e => e.session === SESSION_ID);
      if (idx >= 0) {
        if (list[idx].sig === sig) return;
        snap.id = list[idx].id;
        list.splice(idx, 1);
      } else if (list.length > 0 && list[list.length - 1].sig === sig) {
        return; // nothing new since the last saved session
      }
      list.push(snap);
    } else {
      const last = list[list.length - 1];
      if (last && last.sig === sig) {
        // the same level is already saved; freeze it so later edits don't overwrite it
        if (last.session === SESSION_ID) {
          last.session = null;
          last.reason = reason;
          writeRecovery(list);
        }
        return;
      }
      list.push(snap);
    }

    while (list.length > MAX_RECOVERY) list.shift();
    writeRecovery(list);
  } catch (err) {
    console.warn('Could not save a recovery snapshot:', err);
  }
}

window.addEventListener('pagehide', () => saveRecoverySnapshot('session'));
window.addEventListener('beforeunload', () => saveRecoverySnapshot('session'));
document.addEventListener('visibilitychange', () => { if (document.hidden) saveRecoverySnapshot('session'); });
setInterval(() => saveRecoverySnapshot('session'), 30000);

const RECOVERY_LABELS = {
  session: 'Saved session',
  'before clear': 'Before Clear Grid',
  'before import': 'Before an import',
  'before restore': 'Before a restore'
};

function renderRecoveryList() {
  const box = document.getElementById('recovery-list');
  if (!box) return;
  box.innerHTML = '';

  const list = readRecovery().slice().reverse();
  if (list.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'recovery-empty';
    empty.textContent = 'Nothing saved yet. Levels you work on appear here automatically.';
    box.appendChild(empty);
    return;
  }

  list.forEach((entry) => {
    const row = document.createElement('div');
    row.className = 'recovery-item';

    const info = document.createElement('div');
    info.className = 'recovery-info';
    const title = document.createElement('div');
    title.className = 'recovery-title';
    title.textContent = new Date(entry.time).toLocaleString();
    const meta = document.createElement('div');
    meta.className = 'recovery-meta';
    const label = entry.session === SESSION_ID ? 'This session' : (RECOVERY_LABELS[entry.reason] || 'Saved');
    meta.textContent = `${entry.rows} rows · ${entry.tiles} tiles` +
      (entry.themeTiles ? ` · ${entry.themeTiles} theme changes` : '') + ` · ${label}`;
    info.appendChild(title);
    info.appendChild(meta);

    const restoreBtn = document.createElement('button');
    restoreBtn.className = 'mobile-btn';
    restoreBtn.type = 'button';
    restoreBtn.textContent = 'Restore';
    restoreBtn.addEventListener('click', () => restoreRecovery(entry.id));

    const delBtn = document.createElement('button');
    delBtn.className = 'mobile-btn danger';
    delBtn.type = 'button';
    delBtn.textContent = '✕';
    delBtn.title = 'Delete';
    delBtn.addEventListener('click', () => {
      writeRecovery(readRecovery().filter(e => e.id !== entry.id));
      renderRecoveryList();
    });

    row.appendChild(info);
    row.appendChild(restoreBtn);
    row.appendChild(delBtn);
    box.appendChild(row);
  });
}

function restoreRecovery(id) {
  const entry = readRecovery().find(e => e.id === id);
  if (!entry) return;

  const level = decodeGrid(entry.level, entry.rows, GRID_COLS);
  const theme = decodeGrid(entry.theme, entry.rows, 1);
  if (!level || !theme) {
    alert('This saved level is damaged and cannot be restored.');
    return;
  }
  if (!confirm('Restore this level? Your current level is saved here first.')) return;

  saveRecoverySnapshot('before restore');

  GRID_ROWS = entry.rows;
  levelData = level;
  themeData = theme;
  themeEntries = entry.themeEntries || {};

  initTrackGrid();
  restoreGridTiles();
  if (entry.themeTiles > 0 && window.setThemeTabsEnabled) window.setThemeTabsEnabled(true);

  undoStack.length = 0;
  redoStack.length = 0;
  currentStroke = null;

  const rowsInput = document.getElementById('grid-rows-input');
  if (rowsInput) rowsInput.value = GRID_ROWS;
  scrollToBottom();

  const modal = document.getElementById('recovery-modal');
  if (modal) modal.style.display = 'none';
}

document.addEventListener('DOMContentLoaded', () => {
  const modal = document.getElementById('recovery-modal');
  const openBtn = document.getElementById('recovery-btn');
  const closeBtn = document.getElementById('recovery-close-btn');
  const clearBtn = document.getElementById('recovery-clear-btn');

  if (openBtn && modal) openBtn.addEventListener('click', () => {
    const settings = document.getElementById('settings-modal');
    if (settings) settings.style.display = 'none';
    renderRecoveryList();
    modal.style.display = 'flex';
  });
  if (closeBtn && modal) closeBtn.addEventListener('click', () => { modal.style.display = 'none'; });
  if (clearBtn) clearBtn.addEventListener('click', () => {
    if (!confirm('Delete all recovered levels?')) return;
    writeRecovery([]);
    renderRecoveryList();
  });
});