/**
 * Ni hao LOLC — Client-Side Mobile App Screenshot Testing & Image Editor
 * Architecture: Vanilla JS + HTML5 Canvas API + IndexedDB and LocalStorage
 */

const state = {
  screenshots: [], // { id, name, format, size, width, height, img, edits, history, redoStack }
  activeId: null,
  tool: 'select', // select, pan, crop, rect, circle, arrow, highlight, mask, marker, text
  color: '#ef4444',
  maskColor: '#111827',
  strokeWidth: 4,
  isDrawing: false,
  startX: 0,
  startY: 0,
  currentShape: null,
  selectedAnnotationIndex: null,
  editingAnnotationIndex: null,
  annotationDragMode: null,
  annotationDragStart: null,
  annotationDragInitial: null,
  annotationHistoryRecorded: false,
  cropRect: null, // { x, y, w, h } in natural image coordinates
  cropDragMode: null, // 'move', 'nw', 'ne', 'sw', 'se', 'create'
  cropDragOffset: { x: 0, y: 0 },
  pendingTextCoords: null,
  bugs: [],
  deleteUndoStack: [],
  deleteRedoStack: [],
  compareMode: 'sidebyside', // sidebyside, slider, overlay, diff
  compareImgA: null,
  compareImgB: null,
  compareImgC: null,
  compareImgD: null,
  compareUrlA: null,
  compareUrlB: null,
  compareUrlC: null,
  compareUrlD: null,
  compareSelectionA: null,
  compareSelectionB: null,
  compareSelectionC: null,
  compareSelectionD: null,
  compareNameA: null,
  compareNameB: null,
  compareNameC: null,
  compareNameD: null,
  compareBlobA: null,
  compareBlobB: null,
  compareBlobC: null,
  compareBlobD: null,
  comparePasteSlot: 'A',
  compareZoom: 100,
  compareAnnotations: [],
  compareAnnotationUndoStack: [],
  compareAnnotationRedoStack: [],
  compareAnnotationEditActive: false,
  compareAnnotationSpace: 'result',
  compareAnnotationSelectedIndex: null,
  compareAnnotationSizeBase: null,
  compareAnnotationEnabled: false,
  compareAnnotationDraft: null,
  compareAnnotationDrag: null,
};

const COMPARE_SLOTS = ['A', 'B', 'C', 'D'];

let zoomAnimation = null;
let activeVideoUrl = null;
let activeVideoName = '';
let exportDirectoryHandle = null;
let compareWorkspaceSaveTimer = null;
let compareRenderFrame = null;
let compareLayoutObserver = null;
let compareAnnotationResizeFrame = null;
const MAX_SCREEN_CANVAS_DIMENSION = 4096;
const MAX_SCREEN_CANVAS_PIXELS = 8 * 1024 * 1024;
const KHMER_FONT_STACK = '"Noto Sans Khmer", "Khmer OS System", "Khmer UI", "Leelawadee UI", sans-serif';

// DOM Elements
const canvas = document.getElementById('mainCanvas');
const ctx = canvas.getContext('2d', { willReadFrequently: true });

// Initialization
document.addEventListener('DOMContentLoaded', async () => {
  loadPersistedSettings();
  bindSidebarVideoToggle();
  await restorePersistedScreenshots();
  await restorePersistedCompareWorkspace();
  await restoreExportDirectory();
  bindNavigation();
  bindPanelToggle();
  bindExportFolderEvents();
  bindCollapsibleSections();
  bindHelpModal();
  bindUploadEvents();
  bindVideoEvents();
  bindEditorToolbar();
  bindCropEvents();
  updateCropAvailability();
  bindCanvasPointerEvents();
  bindBugForm();
  bindComparisonEvents();
  bindReportEvents();
  bindInspectorTabs();
  bindUndoShortcuts();
  restoreActiveView();
  renderBugTable();
  renderReportPreview();
});

/* ==========================================================================
   1. PERSISTENCE & THEME
   ========================================================================== */
function loadPersistedSettings() {
  const savedTheme = localStorage.getItem('qaLens_theme') || 'dark';
  document.documentElement.setAttribute('data-theme', savedTheme);
  updateThemeUI(savedTheme);

  const savedBugs = localStorage.getItem('qaLens_bugs');
  if (savedBugs) {
    try {
      state.bugs = JSON.parse(savedBugs);
    } catch {
      state.bugs = [];
    }
  }
  updateBugCountBadge();
  suggestNextBugId();
}

function openDocumentDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('qaLensDocuments', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('screenshots', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open document storage.'));
  });
}

function openExportSettingsDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('qaLensExportSettings', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('settings');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open export settings.'));
  });
}

async function restorePersistedCompareWorkspace() {
  let db;
  try {
    db = await openDocumentDatabase();
    const saved = await new Promise((resolve, reject) => {
      const request = db.transaction('screenshots', 'readonly')
        .objectStore('screenshots')
        .get('__compare_workspace__');
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error('Could not read the saved comparison.'));
    });
    if (!saved) return;

    const restoreSlot = async (slot) => {
      const suffix = slot;
      const selected = state.screenshots.find((screenshot) => screenshot.id === saved[`selection${suffix}`]);
      if (selected) {
        state[`compareImg${suffix}`] = selected.img;
        state[`compareName${suffix}`] = selected.name;
        state[`compareSelection${suffix}`] = selected.id;
        state[`compareBlob${suffix}`] = selected.sourceBlob || null;
        return;
      }

      const blob = saved[`imageBlob${suffix}`];
      if (!blob) return;
      const imageUrl = URL.createObjectURL(blob);
      const image = new Image();
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = () => {
          URL.revokeObjectURL(imageUrl);
          reject(new Error(`Could not restore comparison image ${suffix}.`));
        };
        image.src = imageUrl;
      });
      state[`compareImg${suffix}`] = image;
      state[`compareName${suffix}`] = saved[`name${suffix}`] || `Screenshot ${suffix}`;
      state[`compareSelection${suffix}`] = saved[`selection${suffix}`] || null;
      state[`compareBlob${suffix}`] = blob;
      state[`compareUrl${suffix}`] = imageUrl;
    };

    await restoreSlot('A');
    await restoreSlot('B');
    await restoreSlot('C');
    await restoreSlot('D');
    state.compareAnnotations = Array.isArray(saved.annotations) ? saved.annotations : [];
    state.compareAnnotationUndoStack = Array.isArray(saved.annotationUndoStack) ? saved.annotationUndoStack : [];
    state.compareAnnotationRedoStack = Array.isArray(saved.annotationRedoStack) ? saved.annotationRedoStack : [];
    state.compareAnnotationEditActive = false;
    state.compareAnnotationSpace = saved.annotationSpace || 'stage';
    state.compareAnnotationSelectedIndex = null;
    state.comparePasteSlot = COMPARE_SLOTS.includes(saved.pasteSlot) ? saved.pasteSlot : 'A';
    if (['sidebyside', 'grid', 'slider', 'overlay', 'diff', 'smart'].includes(saved.mode)) {
      state.compareMode = saved.mode;
      document.querySelectorAll('[data-mode]').forEach((button) => {
        const selected = (button.dataset.mode === 'side-by-side' ? 'sidebyside' : button.dataset.mode) === saved.mode;
        button.classList.toggle('active', selected);
        button.setAttribute('aria-pressed', String(selected));
      });
    }
  } catch (error) {
    console.error('Could not restore the saved comparison workspace.', error);
    showToast('Could not restore the last comparison.');
  } finally {
    if (db) db.close();
  }
}

function scheduleCompareWorkspaceSave() {
  clearTimeout(compareWorkspaceSaveTimer);
  compareWorkspaceSaveTimer = setTimeout(persistCompareWorkspace, 250);
}

async function persistCompareWorkspace() {
  let db;
  try {
    db = await openDocumentDatabase();
    await new Promise((resolve, reject) => {
      const transaction = db.transaction('screenshots', 'readwrite');
      transaction.objectStore('screenshots').put({
        id: '__compare_workspace__',
        selectionA: state.compareSelectionA,
        selectionB: state.compareSelectionB,
        selectionC: state.compareSelectionC,
        selectionD: state.compareSelectionD,
        imageBlobA: state.compareBlobA,
        imageBlobB: state.compareBlobB,
        imageBlobC: state.compareBlobC,
        imageBlobD: state.compareBlobD,
        nameA: state.compareNameA,
        nameB: state.compareNameB,
        nameC: state.compareNameC,
        nameD: state.compareNameD,
        annotations: state.compareAnnotations,
        annotationUndoStack: state.compareAnnotationUndoStack,
        annotationRedoStack: state.compareAnnotationRedoStack,
        annotationSpace: state.compareAnnotationSpace,
        mode: state.compareMode,
        pasteSlot: state.comparePasteSlot,
      });
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || new Error('Could not save comparison state.'));
      transaction.onabort = () => reject(transaction.error || new Error('Saving comparison state was aborted.'));
    });
  } catch (error) {
    console.error('Could not save the comparison workspace.', error);
    showToast('Could not save comparison changes.');
  } finally {
    if (db) db.close();
  }
}

async function loadExportDirectoryHandle() {
  const db = await openExportSettingsDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction('settings', 'readonly').objectStore('settings').get('pictureFolder');
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error('Could not read the image save folder.'));
    });
  } finally {
    db.close();
  }
}

async function persistExportDirectoryHandle(handle) {
  const db = await openExportSettingsDatabase();
  try {
    await new Promise((resolve, reject) => {
      const transaction = db.transaction('settings', 'readwrite');
      transaction.objectStore('settings').put(handle, 'pictureFolder');
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || new Error('Could not save the image folder setting.'));
      transaction.onabort = () => reject(transaction.error || new Error('Saving the image folder setting was aborted.'));
    });
  } finally {
    db.close();
  }
}

async function restoreExportDirectory() {
  try {
    exportDirectoryHandle = await loadExportDirectoryHandle();
    if (!exportDirectoryHandle) return;
    const permission = await exportDirectoryHandle.queryPermission({ mode: 'readwrite' });
    updateExportFolderButton(permission === 'granted' ? exportDirectoryHandle.name : 'Reconnect Folder');
  } catch (error) {
    console.error('Could not restore the image save folder.', error);
    showToast('Could not restore the image save folder. Choose it again.');
  }
}

async function restorePersistedScreenshots() {
  let db;
  try {
    db = await openDocumentDatabase();
    const records = await new Promise((resolve, reject) => {
      const request = db.transaction('screenshots', 'readonly').objectStore('screenshots').getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Could not read saved documents.'));
    });

    const savedWorkspace = records.find((record) => record.id === '__workspace__');
    const savedScreenshots = records
      .filter((record) => record.id !== '__workspace__' && record.id !== '__compare_workspace__')
      .sort((a, b) => a.order - b.order);
    let migratedLegacyImages = false;
    for (const record of savedScreenshots) {
      const img = new Image();
      try {
        const imageBlob = record.imageBlob || (record.imageData
          ? await fetch(record.imageData).then((response) => response.blob())
          : null);
        const imageUrl = imageBlob ? URL.createObjectURL(imageBlob) : null;
        await new Promise((resolve, reject) => {
          img.onload = resolve;
          img.onerror = () => {
            if (imageUrl) URL.revokeObjectURL(imageUrl);
            reject(new Error(`Could not load saved screenshot "${record.name}".`));
          };
          img.src = imageUrl || record.imageData;
        });
        state.screenshots.push({
          id: record.id,
          name: record.name,
          format: record.format,
          size: record.size,
          width: record.width,
          height: record.height,
          img,
          sourceBlob: imageBlob,
          edits: record.edits,
          history: record.history || [],
          redoStack: record.redoStack || [],
        });
        if (!record.imageBlob && imageBlob) migratedLegacyImages = true;
      } catch (error) {
        console.error('Could not restore a saved QA Lens screenshot.', error);
        showToast(`Could not restore ${record.name}.`);
      }
    }

    if (migratedLegacyImages) scheduleDocumentSave();
    if (state.screenshots.length) {
      state.activeId = state.screenshots.some((screenshot) => screenshot.id === savedWorkspace?.activeId)
        ? savedWorkspace.activeId
        : state.screenshots[0].id;
      refreshScreenshotView();
    }
  } catch (error) {
    console.error('Could not restore saved QA Lens documents.', error);
    showToast('Could not restore saved documents. Check browser storage permissions.');
  } finally {
    if (db) db.close();
  }
}

let documentSaveTimer = null;
let documentSavePending = false;
let documentSaveInProgress = false;

function scheduleDocumentSave() {
  documentSavePending = true;
  clearTimeout(documentSaveTimer);
  documentSaveTimer = setTimeout(savePersistedScreenshots, 300);
}

async function savePersistedScreenshots() {
  if (documentSaveInProgress || !documentSavePending) return;
  documentSaveInProgress = true;
  documentSavePending = false;
  let db;

  try {
    db = await openDocumentDatabase();
    const transaction = db.transaction('screenshots', 'readwrite');
    const store = transaction.objectStore('screenshots');
    store.clear();
    state.screenshots.forEach((screenshot, order) => {
      store.put({
        id: screenshot.id,
        name: screenshot.name,
        format: screenshot.format,
        size: screenshot.size,
        width: screenshot.width,
        height: screenshot.height,
        imageBlob: screenshot.sourceBlob,
        imageData: screenshot.sourceBlob ? undefined : screenshot.img.src,
        edits: screenshot.edits,
        history: screenshot.history,
        redoStack: screenshot.redoStack,
        order,
      });
    });
    store.put({ id: '__workspace__', activeId: state.activeId });
    await new Promise((resolve, reject) => {
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || new Error('Could not save documents.'));
      transaction.onabort = () => reject(transaction.error || new Error('Document save was aborted.'));
    });
  } catch (error) {
    console.error('Could not save QA Lens documents.', error);
    showToast('Could not save documents. Browser storage may be full.');
  } finally {
    if (db) db.close();
    documentSaveInProgress = false;
    if (documentSavePending) savePersistedScreenshots();
  }
}

function showToast(message) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(toast.hideTimer);
  toast.hideTimer = setTimeout(() => toast.classList.remove('visible'), 5000);
}

function saveBugsToStorage() {
  try {
    localStorage.setItem('qaLens_bugs', JSON.stringify(state.bugs));
  } catch (e) {
    console.error('Could not save QA Lens bug reports to browser storage.', e);
    showToast('Could not save bug reports. Browser storage may be full.');
  }
  updateBugCountBadge();
}

document.getElementById('themeToggleBtn').addEventListener('click', () => {
  const current = document.documentElement.getAttribute('data-theme');
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('qaLens_theme', next);
  updateThemeUI(next);
});

function updateThemeUI(theme) {
  document.getElementById('themeIcon').textContent = theme === 'dark' ? '☀️' : '🌙';
}

function bindPanelToggle() {
  const appShell = document.querySelector('.app-shell');
  const toggleButton = document.getElementById('togglePanelsBtn');
  toggleButton.addEventListener('click', () => {
    const panelsHidden = appShell.classList.toggle('panels-hidden');
    appShell.querySelectorAll('.sidebar, .inspector').forEach((panel) => {
      panel.inert = panelsHidden;
      panel.setAttribute('aria-hidden', String(panelsHidden));
    });
    toggleButton.textContent = panelsHidden ? 'Show Panels' : 'Hide Panels';
    toggleButton.title = panelsHidden ? 'Show the side panels' : 'Hide the side panels to expand the workspace';
    toggleButton.setAttribute('aria-expanded', String(!panelsHidden));
  });
}

function bindExportFolderEvents() {
  document.getElementById('chooseExportFolderBtn').addEventListener('click', chooseExportFolder);
}

function updateExportFolderButton(label) {
  const folderLabel = document.getElementById('exportFolderLabel');
  const button = document.getElementById('chooseExportFolderBtn');
  folderLabel.textContent = label || exportDirectoryHandle?.name || 'Save Folder';
  button.title = exportDirectoryHandle
    ? `Image exports save to ${exportDirectoryHandle.name}. Click to choose another folder.`
    : 'Choose D:\\Picture LOLC for image exports.';
}

async function chooseExportFolder() {
  if (typeof window.showDirectoryPicker !== 'function') {
    showToast('Folder selection is not supported in this browser. Use Chrome or Edge to choose D:\\Picture LOLC.');
    return false;
  }

  try {
    const handle = await window.showDirectoryPicker({ id: 'qa-lens-image-exports', mode: 'readwrite' });
    const permission = await handle.requestPermission({ mode: 'readwrite' });
    if (permission !== 'granted') {
      showToast('Folder access was not granted. Choose the save folder to try again.');
      return false;
    }

    exportDirectoryHandle = handle;
    updateExportFolderButton();
    try {
      await persistExportDirectoryHandle(handle);
      showToast(`Images will save to "${handle.name}".`);
    } catch (error) {
      console.error('Could not remember the image save folder.', error);
      showToast(`Folder selected for this session: "${handle.name}".`);
    }
    return true;
  } catch (error) {
    if (error.name !== 'AbortError') {
      console.error('Could not select the image save folder.', error);
      showToast('Could not access the selected folder.');
    }
    return false;
  }
}

async function prepareImageExportDestination() {
  if (!exportDirectoryHandle) {
    return typeof window.showSaveFilePicker === 'function' ? 'file-picker' : 'download';
  }

  let permission = await exportDirectoryHandle.queryPermission({ mode: 'readwrite' });
  if (permission !== 'granted') {
    permission = await exportDirectoryHandle.requestPermission({ mode: 'readwrite' });
  }
  if (permission !== 'granted') {
    updateExportFolderButton('Reconnect Folder');
    return 'download';
  }
  return 'folder';
}

function requestImageSaveHandle(filename) {
  try {
    return window.showSaveFilePicker({
      suggestedName: filename,
      types: [{ description: 'PNG image', accept: { 'image/png': ['.png'] } }],
    }).then(
      (fileHandle) => ({ fileHandle }),
      (error) => ({ error }),
    );
  } catch (error) {
    return Promise.resolve({ error });
  }
}

async function saveImageWithFilePicker(blob, fileHandle) {
  const writable = await fileHandle.createWritable();
  try {
    await writable.write(blob);
    await writable.close();
  } catch (error) {
    await writable.abort();
    throw error;
  }
  showToast(`Saved ${fileHandle.name}.`);
}

async function saveImageToExportFolder(blob, filename, notify = true) {
  const directoryHandle = exportDirectoryHandle;
  if (!directoryHandle) throw new Error('No image save folder is selected.');

  const extensionIndex = filename.lastIndexOf('.');
  const name = extensionIndex > 0 ? filename.slice(0, extensionIndex) : filename;
  const extension = extensionIndex > 0 ? filename.slice(extensionIndex) : '';
  let uniqueFilename = filename;
  let suffix = 2;
  while (true) {
    try {
      await directoryHandle.getFileHandle(uniqueFilename);
      uniqueFilename = `${name} (${suffix++})${extension}`;
    } catch (error) {
      if (error.name !== 'NotFoundError') throw error;
      break;
    }
  }

  const fileHandle = await directoryHandle.getFileHandle(uniqueFilename, { create: true });
  const writable = await fileHandle.createWritable();
  try {
    await writable.write(blob);
    await writable.close();
  } catch (error) {
    await writable.abort();
    throw error;
  }
  if (notify) showToast(`Saved ${uniqueFilename} to "${directoryHandle.name}".`);
}

function bindSidebarVideoToggle() {
  const card = document.querySelector('.sidebar-video-card');
  const video = document.getElementById('sidebarVideo');
  const toggleButton = document.getElementById('toggleSidebarVideoBtn');
  const isCollapsed = localStorage.getItem('qaLens_sidebarVideoCollapsed') === 'true';
  card.classList.toggle('is-collapsed', isCollapsed);
  video.inert = isCollapsed;
  video.setAttribute('aria-hidden', String(isCollapsed));
  toggleButton.textContent = isCollapsed ? 'Show' : 'Hide';
  toggleButton.title = isCollapsed ? 'Show the video' : 'Hide the video';
  toggleButton.setAttribute('aria-expanded', String(!isCollapsed));

  toggleButton.addEventListener('click', () => {
    const isExpanded = toggleButton.getAttribute('aria-expanded') === 'true';
    card.classList.toggle('is-collapsed', isExpanded);
    video.inert = isExpanded;
    video.setAttribute('aria-hidden', String(isExpanded));
    toggleButton.textContent = isExpanded ? 'Show' : 'Hide';
    toggleButton.title = isExpanded ? 'Show the video' : 'Hide the video';
    toggleButton.setAttribute('aria-expanded', String(!isExpanded));
    localStorage.setItem('qaLens_sidebarVideoCollapsed', String(isExpanded));
  });
}

function bindCollapsibleSections() {
  document.querySelectorAll('.section-toggle-btn[aria-controls]').forEach((toggleButton) => {
    const content = document.getElementById(toggleButton.getAttribute('aria-controls'));
    const innerContent = content.querySelector('.collapsible-panel-inner');

    toggleButton.addEventListener('click', () => {
      const isExpanded = toggleButton.getAttribute('aria-expanded') === 'true';
      content.classList.toggle('is-collapsed', isExpanded);
      innerContent.inert = isExpanded;
      innerContent.setAttribute('aria-hidden', String(isExpanded));
      toggleButton.textContent = isExpanded ? 'Show' : 'Hide';
      toggleButton.title = isExpanded ? 'Show this section' : 'Hide this section';
      toggleButton.setAttribute('aria-expanded', String(!isExpanded));
    });
  });
}

function bindHelpModal() {
  const modal = document.getElementById('helpModal');
  const helpButton = document.getElementById('helpBtn');
  const closeHelp = () => {
    modal.hidden = true;
    helpButton.setAttribute('aria-expanded', 'false');
    helpButton.focus();
  };

  helpButton.addEventListener('click', () => {
    modal.hidden = false;
    helpButton.setAttribute('aria-expanded', 'true');
    document.getElementById('closeHelpBtn').focus();
  });
  document.getElementById('closeHelpBtn').addEventListener('click', closeHelp);
  document.getElementById('dismissHelpBtn').addEventListener('click', closeHelp);
  modal.addEventListener('click', (event) => {
    if (event.target === modal) closeHelp();
  });
  modal.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    const buttons = modal.querySelectorAll('button:not([disabled])');
    const firstButton = buttons[0];
    const lastButton = buttons[buttons.length - 1];
    if (event.shiftKey && document.activeElement === firstButton) {
      event.preventDefault();
      lastButton.focus();
    } else if (!event.shiftKey && document.activeElement === lastButton) {
      event.preventDefault();
      firstButton.focus();
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !modal.hidden) closeHelp();
  });
}

/* ==========================================================================
   2. NAVIGATION
   ========================================================================== */
function bindNavigation() {
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      try {
        localStorage.setItem('qaLens_activeView', btn.dataset.view);
      } catch (error) {
        console.error('Could not save the active QA Lens page.', error);
      }
      document.querySelectorAll('.nav-item').forEach((b) => {
        b.classList.remove('active');
        b.removeAttribute('aria-current');
      });
      document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));

      btn.classList.add('active');
      btn.setAttribute('aria-current', 'page');
      const targetId = `view-${btn.dataset.view === 'crop' ? 'editor' : btn.dataset.view}`;
      document.getElementById(targetId)?.classList.add('active');

      if (btn.dataset.view === 'crop') {
        state.tool = 'crop';
        canvas.classList.remove('pan-enabled');
        document.querySelectorAll('.tool-btn[data-tool]').forEach((tool) => tool.classList.toggle('active', tool.dataset.tool === 'crop'));
        document.getElementById('maskColorPanel').hidden = true;
        document.getElementById('cropBar').hidden = false;
        if (getActiveScreenshot()) initDefaultCropZone();
        renderCanvas();
      } else if (btn.dataset.view === 'editor') {
        state.tool = 'select';
        canvas.classList.remove('pan-enabled');
        document.getElementById('cropBar').hidden = true;
        state.cropRect = null;
        document.getElementById('maskColorPanel').hidden = true;
        document.querySelectorAll('.tool-btn[data-tool]').forEach((tool) => tool.classList.toggle('active', tool.dataset.tool === 'select'));
        renderCanvas();
      }

      if (btn.dataset.view === 'compare') syncCompareSelectors();
      if (btn.dataset.view === 'report') {
        renderBugTable();
        renderReportPreview();
      }
    });
  });
}

function restoreActiveView() {
  const savedView = localStorage.getItem('qaLens_activeView');
  const allowedViews = ['editor', 'crop', 'compare', 'report'];
  if (!allowedViews.includes(savedView)) return;
  document.querySelector(`.nav-item[data-view="${savedView}"]`)?.click();
}

function bindInspectorTabs() {
  document.querySelectorAll('.insp-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.insp-tab').forEach((item) => item.classList.toggle('active', item === tab));
      document.querySelectorAll('.insp-panel').forEach((panel) => panel.classList.toggle('active', panel.id === `panel-${tab.dataset.panel}`));
    });
  });
}

/* ==========================================================================
   3. IMAGE UPLOAD & SAMPLE GENERATOR
   ========================================================================== */
function bindUploadEvents() {
  const fileInput = document.getElementById('fileInput');
  const dropZone = document.getElementById('dropzone');

  fileInput.addEventListener('change', (e) => {
    handleFiles(e.target.files);
    fileInput.value = '';
  });

  dropZone.addEventListener('click', () => fileInput.click());
  document.getElementById('stageUploadBtn').addEventListener('click', () => fileInput.click());
  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('dragover');
  });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('dragover');
    handleFiles(e.dataTransfer.files);
  });

  document.addEventListener('paste', (e) => {
    const clipboardItems = e.clipboardData?.items;
    if (!clipboardItems) return;

    if (document.getElementById('view-compare')?.classList.contains('active')) {
      const images = [];
      for (const item of clipboardItems) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) images.push(blob);
        }
      }
      if (images.length) {
        e.preventDefault();
        handlePastedCompareImages(images);
      }
      return;
    }

    let pastedImageCount = 0;
    for (const item of clipboardItems) {
      if (!item.type.startsWith('image/')) continue;
      const blob = item.getAsFile();
      if (!blob) continue;

      pastedImageCount++;
      const extension = blob.type === 'image/jpeg' ? 'jpg'
        : blob.type === 'image/webp' ? 'webp'
        : 'png';
      const name = `Pasted Screenshot ${new Date().toLocaleString().replace(/[/:]/g, '-')}.${extension}`;
      handleImageBlob(blob, name);
    }

    if (pastedImageCount) {
      e.preventDefault();
      showToast(pastedImageCount === 1 ? 'Pasted screenshot added.' : `${pastedImageCount} pasted screenshots added.`);
    }
  });

  document.getElementById('clearAllImagesBtn').addEventListener('click', () => {
    if (!state.screenshots.length) return;
    if (!confirm('Delete all uploaded screenshots? You can undo this with Ctrl+Z.')) return;
    recordDeleteAction({
      type: 'screenshots',
      screenshots: state.screenshots.slice(),
      activeId: state.activeId,
    });
    state.screenshots = [];
    state.activeId = null;
    state.cropRect = null;
    refreshScreenshotView();
  });
}

function bindVideoEvents() {
  const video = document.getElementById('videoPreview');
  const modal = document.getElementById('videoModal');
  const captureButton = document.getElementById('captureVideoFrameBtn');
  const closeButtons = [document.getElementById('closeVideoBtn'), document.getElementById('cancelVideoBtn')];

  video.addEventListener('loadedmetadata', () => {
    const duration = Number.isFinite(video.duration) ? ` (${video.duration.toFixed(1)} seconds)` : '';
    document.getElementById('videoStatus').textContent = `Pause or seek to a frame, then capture it to edit.${duration}`;
  });
  video.addEventListener('loadeddata', () => {
    captureButton.disabled = false;
  });
  video.addEventListener('error', () => {
    captureButton.disabled = true;
    const message = 'This video format or codec is not supported by this browser. Try MP4 (H.264) or WebM.';
    document.getElementById('videoStatus').textContent = message;
    if (!modal.hidden) showToast('Could not play this video. Try MP4 (H.264) or WebM.');
  });

  closeButtons.forEach((button) => button.addEventListener('click', closeVideoPreview));
  modal.addEventListener('click', (event) => {
    if (event.target === modal) closeVideoPreview();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !modal.hidden) closeVideoPreview();
  });
  captureButton.addEventListener('click', captureCurrentVideoFrame);
}

function handleFiles(fileList) {
  const validTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
  const files = Array.from(fileList);
  const videos = [];
  files.forEach((file) => {
    if (validTypes.includes(file.type)) {
      handleImageBlob(file, file.name);
    } else if (file.type.startsWith('video/') || /\.mov$/i.test(file.name)) {
      videos.push(file);
    }
  });
  if (videos.length > 1) showToast('Only the first selected video is opened. Add videos one at a time.');
  if (videos.length) openVideoFile(videos[0]);
}

function openVideoFile(file) {
  closeVideoPreview();
  activeVideoName = file.name;
  document.getElementById('videoFileName').textContent = file.name;
  document.getElementById('videoStatus').textContent = 'Loading video…';
  document.getElementById('captureVideoFrameBtn').disabled = true;
  activeVideoUrl = URL.createObjectURL(file);

  const modal = document.getElementById('videoModal');
  const video = document.getElementById('videoPreview');
  modal.hidden = false;
  video.src = activeVideoUrl;
  video.load();
  document.getElementById('closeVideoBtn').focus();
}

function closeVideoPreview() {
  const video = document.getElementById('videoPreview');
  video.pause();
  video.removeAttribute('src');
  video.load();
  if (activeVideoUrl) URL.revokeObjectURL(activeVideoUrl);
  activeVideoUrl = null;
  activeVideoName = '';
  document.getElementById('videoModal').hidden = true;
  document.getElementById('captureVideoFrameBtn').disabled = true;
}

async function captureCurrentVideoFrame() {
  const video = document.getElementById('videoPreview');
  if (!video.videoWidth || !video.videoHeight || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
    showToast('Wait for a video frame to load before capturing.');
    return;
  }

  const frameCanvas = document.createElement('canvas');
  frameCanvas.width = video.videoWidth;
  frameCanvas.height = video.videoHeight;
  try {
    const frameCtx = frameCanvas.getContext('2d');
    frameCtx.drawImage(video, 0, 0, frameCanvas.width, frameCanvas.height);
    const frameBlob = await canvasToBlob(frameCanvas, 1, 'image/png');
    const filename = makeImageFilename('frame', activeVideoName).replace(/\.png$/, `_${video.currentTime.toFixed(2)}s.png`);
    handleImageBlob(frameBlob, filename);
    closeVideoPreview();
    document.querySelector('.nav-item[data-view="editor"]').click();
    showToast('Video frame captured and added to Editor & Annotate.');
  } catch (error) {
    console.error('Could not capture the video frame.', error);
    showToast('Could not capture this video frame.');
  } finally {
    frameCanvas.width = 0;
    frameCanvas.height = 0;
  }
}

function handleImageBlob(blob, name) {
  const formatType = blob.type === 'image/jpg' ? 'image/jpeg' : blob.type;
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(formatType)) return;

  const imageUrl = URL.createObjectURL(blob);
  const img = new Image();
  img.onload = () => {
    const id = 'scr_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    const item = {
      id,
      name,
      format: formatType.replace('image/', '').replace('jpeg', 'JPG').replace('png', 'PNG').replace('webp', 'WEBP'),
      size: formatBytes(blob.size),
      width: img.naturalWidth,
      height: img.naturalHeight,
      img,
      sourceBlob: blob,
      edits: {
        zoom: 1,
        rotation: 0,
        straighten: 0,
        vertical: 0,
        horizontal: 0,
        brightness: 100,
        contrast: 100,
        sharpness: 0,
        annotations: [],
      },
      history: [],
      redoStack: [],
    };
    state.deleteUndoStack = [];
    state.deleteRedoStack = [];
    state.screenshots.push(item);
    selectScreenshot(id);
    renderThumbnailList();
  };
  img.onerror = () => {
    URL.revokeObjectURL(imageUrl);
    showToast(`Could not load ${name}.`);
  };
  img.src = imageUrl;
}

function formatBytes(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1048576).toFixed(2) + ' MB';
}

function makeImageFilename(prefix, imageName) {
  const baseName = String(imageName || 'screenshot')
    .replace(/\.[^/.]+$/, '')
    .replace(/[\\\/:*?"<>|]/g, '')
    .replace(/[\u0000-\u001f]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 24) || 'screenshot';
  return `${prefix}_${baseName}.png`;
}

function makeExportFilename(filename) {
  const extensionIndex = filename.lastIndexOf('.');
  const name = extensionIndex > 0 ? filename.slice(0, extensionIndex) : filename;
  const extension = extensionIndex > 0 ? filename.slice(extensionIndex) : '';
  return `${name}_${Date.now()}${extension}`;
}

function canvasToBlob(targetCanvas, quality = 1, type = 'image/png') {
  return new Promise((resolve, reject) => {
    targetCanvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not encode the image.'));
    }, type, quality);
  });
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('Could not prepare the screenshot preview.'));
    reader.readAsDataURL(blob);
  });
}

async function downloadCanvas(createCanvas, filename) {
  let targetCanvas;
  try {
    const exportFilename = makeExportFilename(filename);
    const destinationRequest = prepareImageExportDestination();
    const saveHandleRequest = !exportDirectoryHandle && typeof window.showSaveFilePicker === 'function'
      ? requestImageSaveHandle(exportFilename)
      : null;
    let destination = await destinationRequest;
    let saveFileHandle = null;
    if (destination === 'file-picker') {
      const result = await saveHandleRequest;
      if (result.error) {
        if (result.error.name === 'AbortError') {
          showToast('Export cancelled.');
          return;
        }
        console.error('Could not open the image save dialog.', result.error);
        destination = 'download';
      } else {
        saveFileHandle = result.fileHandle;
      }
    }

    targetCanvas = createCanvas();
    const blob = await canvasToBlob(targetCanvas);
    if (destination === 'folder') {
      try {
        await saveImageToExportFolder(blob, exportFilename);
      } catch (error) {
        console.error('Could not save the image to the selected folder.', error);
        downloadBlob(blob, exportFilename);
        showToast(`Downloaded ${exportFilename} to your browser Downloads folder.`);
      }
    } else if (destination === 'file-picker') {
      try {
        await saveImageWithFilePicker(blob, saveFileHandle);
      } catch (error) {
        console.error('Could not save the image with the file picker.', error);
        downloadBlob(blob, exportFilename);
        showToast(`Downloaded ${exportFilename} to your browser Downloads folder.`);
      }
    } else {
      downloadBlob(blob, exportFilename);
      showToast(`Downloaded ${exportFilename} to your browser Downloads folder.`);
    }
  } catch (error) {
    console.error('Could not export screenshot.', error);
    showToast('Could not export the image. Try a smaller screenshot.');
  } finally {
    if (targetCanvas) {
      targetCanvas.width = 0;
      targetCanvas.height = 0;
    }
  }
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.download = filename;
  link.href = url;
  link.hidden = true;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[char]);
}

function getActiveScreenshot() {
  return state.screenshots.find((s) => s.id === state.activeId) || null;
}

function selectScreenshot(id) {
  cancelZoomAnimation();
  hideAlignmentGuides();
  const changedScreenshot = state.activeId !== id;
  state.activeId = id;
  if (changedScreenshot) state.selectedAnnotationIndex = null;
  state.cropRect = null;
  const scr = getActiveScreenshot();
  updateCropAvailability();
  if (!scr) return;
  if (state.tool === 'crop') initDefaultCropZone();

  document.getElementById('emptyStage').hidden = true;
  document.getElementById('canvasWrapper').hidden = false;
  document.getElementById('sidebarMetaCard').hidden = false;

  // Update Metadata Panel
  document.getElementById('metaFormat').textContent = scr.format;
  document.getElementById('metaDimensions').textContent = `${scr.width} × ${scr.height} px`;
  document.getElementById('metaSize').textContent = scr.size;

  // Sync Sliders
  const brightnessSlider = document.getElementById('brightnessSlider');
  brightnessSlider.value = scr.edits.brightness;
  updateRangeProgress(brightnessSlider);
  document.getElementById('brightnessVal').textContent = scr.edits.brightness + '%';
  const contrastSlider = document.getElementById('contrastSlider');
  contrastSlider.value = scr.edits.contrast;
  updateRangeProgress(contrastSlider);
  document.getElementById('contrastVal').textContent = scr.edits.contrast + '%';
  const sharpnessSlider = document.getElementById('sharpnessSlider');
  sharpnessSlider.value = scr.edits.sharpness;
  updateRangeProgress(sharpnessSlider);
  document.getElementById('sharpnessVal').textContent = scr.edits.sharpness + '%';
  ['straighten', 'vertical', 'horizontal'].forEach((prop) => {
    const slider = document.getElementById(`${prop}Slider`);
    const value = Number(scr.edits[prop] || 0);
    slider.value = value;
    updateRangeProgress(slider);
    document.getElementById(`${prop}Val`).textContent = `${value.toFixed(1)}°`;
  });
  document.getElementById('zoomLabel').textContent = Math.round(scr.edits.zoom * 100) + '%';
  document.getElementById('activeImageMeta').innerHTML = `<span class="meta-pill">${escapeHtml(scr.name)} · ${scr.width} × ${scr.height}</span>`;

  renderThumbnailList();
  renderCanvas();
}

function renderThumbnailList() {
  const list = document.getElementById('screenshotList');
  list.innerHTML = '';
  if (!state.screenshots.length) {
    list.innerHTML = '<div class="empty-hint">No screenshots uploaded yet.</div>';
    return;
  }

  state.screenshots.forEach((scr) => {
    const div = document.createElement('div');
    div.className = `thumb-item ${scr.id === state.activeId ? 'active' : ''}`;
    div.innerHTML = `
      <img src="${scr.img.src}" alt="${escapeHtml(scr.name)}" />
      <div class="thumb-info">
        <div class="thumb-name">${escapeHtml(scr.name)}</div>
        <div class="thumb-sub">${scr.width}×${scr.height} • ${scr.format}</div>
      </div>
      <button type="button" class="thumb-delete-btn" aria-label="Delete ${escapeHtml(scr.name)}" title="Delete screenshot">×</button>
    `;
    div.addEventListener('click', (e) => {
      if (!e.target.closest('.thumb-delete-btn')) selectScreenshot(scr.id);
    });
    div.querySelector('.thumb-delete-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      const index = state.screenshots.findIndex((item) => item.id === scr.id);
      if (index < 0) return;
      recordDeleteAction({
        type: 'screenshot',
        screenshot: scr,
        index,
        activeId: state.activeId,
      });
      state.screenshots.splice(index, 1);
      if (state.activeId === scr.id) state.activeId = state.screenshots[Math.min(index, state.screenshots.length - 1)]?.id || null;
      refreshScreenshotView();
    });
    list.appendChild(div);
  });
}

function refreshScreenshotView() {
  renderThumbnailList();
  if (state.activeId && getActiveScreenshot()) {
    selectScreenshot(state.activeId);
  } else {
    state.activeId = null;
    canvas.width = 0;
    canvas.height = 0;
    document.getElementById('emptyStage').hidden = false;
    document.getElementById('canvasWrapper').hidden = true;
    document.getElementById('sidebarMetaCard').hidden = true;
    document.getElementById('activeImageMeta').innerHTML = '<span class="meta-pill">No screenshot loaded</span>';
    updateCropAvailability();
  }
  syncCompareSelectors();
  renderReportPreview();
  scheduleDocumentSave();
}

function updateRangeProgress(slider) {
  const min = Number(slider.min || 0);
  const max = Number(slider.max || 100);
  const value = Number(slider.value);
  const progress = max === min ? 0 : ((value - min) / (max - min)) * 100;
  slider.style.setProperty('--range-progress', `${Math.min(100, Math.max(0, progress))}%`);
}

/* ==========================================================================
   4. CANVAS RENDERING PIPELINE (Filters, Rotation, Annotations, Crop Overlay)
   ========================================================================== */
function renderCanvas(targetCtx = ctx, targetCanvas = canvas, includeOverlays = true, outputScale = 1, skipSharpness = false) {
  const scr = getActiveScreenshot();
  if (!scr) {
    if (targetCanvas === canvas) scheduleDocumentSave();
    return;
  }

  const { zoom, rotation, brightness, contrast, sharpness, annotations } = scr.edits;
  const correction = getImageCorrectionMatrix(scr.edits);
  const isRotated90 = Math.abs(rotation % 180) === 90;
  const baseW = isRotated90 ? scr.height : scr.width;
  const baseH = isRotated90 ? scr.width : scr.height;

  const scale = includeOverlays
    ? getScreenCanvasScale(baseW, baseH, zoom)
    : outputScale;
  targetCanvas.width = Math.max(1, Math.floor(baseW * scale));
  targetCanvas.height = Math.max(1, Math.floor(baseH * scale));
  if (targetCanvas === canvas) {
    canvas.style.width = `${Math.max(1, Math.round(baseW * zoom))}px`;
    canvas.style.height = `${Math.max(1, Math.round(baseH * zoom))}px`;
    updateAlignmentGuideFrame();
  }

  targetCtx.save();
  targetCtx.scale(scale, scale);

  // Apply Brightness & Contrast
  targetCtx.filter = `brightness(${brightness}%) contrast(${contrast}%)`;

  // Apply leveling and axis corrections around the image center.
  targetCtx.translate(baseW / 2, baseH / 2);
  targetCtx.transform(correction.a, correction.b, correction.c, correction.d, 0, 0);
  targetCtx.rotate((rotation * Math.PI) / 180);
  targetCtx.drawImage(scr.img, -scr.width / 2, -scr.height / 2);
  targetCtx.restore();

  // Apply Convolution Sharpness if > 0
  if (sharpness > 0 && !skipSharpness) {
    applySharpnessFilter(targetCtx, targetCanvas.width, targetCanvas.height, sharpness / 100);
  }

  // Draw Annotations
  targetCtx.save();
  targetCtx.scale(scale, scale);
  targetCtx.translate(baseW / 2, baseH / 2);
  targetCtx.transform(correction.a, correction.b, correction.c, correction.d, 0, 0);
  targetCtx.translate(-baseW / 2, -baseH / 2);
  const allShapes = [...annotations];
  if (state.currentShape && includeOverlays) allShapes.push(state.currentShape);

  allShapes.forEach((item) => drawAnnotation(targetCtx, item));
  if (includeOverlays && state.tool === 'select') {
    const selected = annotations[state.selectedAnnotationIndex];
    if (selected) drawSelectionOutline(targetCtx, selected);
  }
  targetCtx.restore();

  // Draw Smart Crop Overlay
  if (includeOverlays && state.tool === 'crop' && state.cropRect) {
    targetCtx.save();
    targetCtx.translate((baseW * scale) / 2, (baseH * scale) / 2);
    targetCtx.transform(correction.a, correction.b, correction.c, correction.d, 0, 0);
    targetCtx.translate((-baseW * scale) / 2, (-baseH * scale) / 2);
    drawCropOverlay(targetCtx, targetCanvas.width, targetCanvas.height, state.cropRect, scale);
    targetCtx.restore();
    document.getElementById('cropDimsLabel').textContent =
      `${Math.round(state.cropRect.w)} × ${Math.round(state.cropRect.h)} px`;
  }
  if (targetCanvas === canvas) scheduleDocumentSave();
}

function getScreenCanvasScale(width, height, zoom) {
  const maxScale = Math.min(
    1,
    MAX_SCREEN_CANVAS_DIMENSION / width,
    MAX_SCREEN_CANVAS_DIMENSION / height,
    Math.sqrt(MAX_SCREEN_CANVAS_PIXELS / (width * height)),
  );
  return Math.min(zoom, maxScale);
}

function getImageCorrectionMatrix(edits) {
  const straighten = (Number(edits.straighten) || 0) * Math.PI / 180;
  const verticalShear = Math.tan((Number(edits.vertical) || 0) * Math.PI / 180);
  const horizontalShear = Math.tan((Number(edits.horizontal) || 0) * Math.PI / 180);
  const cos = Math.cos(straighten);
  const sin = Math.sin(straighten);
  return {
    a: cos - sin * horizontalShear,
    b: sin + cos * horizontalShear,
    c: cos * verticalShear - sin,
    d: sin * verticalShear + cos,
  };
}

function mapCorrectedPoint(x, y, width, height, matrix) {
  const dx = x - width / 2;
  const dy = y - height / 2;
  return {
    x: matrix.a * dx + matrix.c * dy + width / 2,
    y: matrix.b * dx + matrix.d * dy + height / 2,
  };
}

function updateAlignmentGuideFrame() {
  const frame = document.getElementById('alignmentGuideFrame');
  if (!frame) return;
  frame.style.width = `${canvas.clientWidth}px`;
  frame.style.height = `${canvas.clientHeight}px`;
}

function showAlignmentGuides(prop) {
  const scr = getActiveScreenshot();
  if (!scr) return;
  const value = Number(scr.edits[prop] || 0);
  const title = prop === 'straighten' ? 'Straighten'
    : prop === 'vertical' ? 'Vertical'
    : 'Horizontal';
  document.getElementById('alignmentGuideLabel').textContent =
    `${title} ${value.toFixed(1)}° · Align to green guides`;
  document.getElementById('alignmentGuideOverlay').hidden = false;
  document.getElementById('alignmentGuideOverlay').setAttribute('aria-hidden', 'false');
  updateAlignmentGuideFrame();
}

function hideAlignmentGuides() {
  const overlay = document.getElementById('alignmentGuideOverlay');
  if (!overlay) return;
  overlay.hidden = true;
  overlay.setAttribute('aria-hidden', 'true');
}

function applySharpnessFilter(context, w, h, amount) {
  const imgData = context.getImageData(0, 0, w, h);
  const data = imgData.data;
  const copy = new Uint8ClampedArray(data);
  const weight = amount * 0.6;

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const val =
          copy[idx + c] * (1 + 4 * weight) -
          weight *
            (copy[idx - 4 + c] +
              copy[idx + 4 + c] +
              copy[idx - w * 4 + c] +
              copy[idx + w * 4 + c]);
        data[idx + c] = Math.min(255, Math.max(0, val));
      }
    }
  }
  context.putImageData(imgData, 0, 0);
}

function drawAnnotation(c, item) {
  c.save();
  c.strokeStyle = item.color;
  c.fillStyle = item.color;
  c.lineWidth = item.strokeWidth || 3;

  if (item.type === 'rect') {
    c.strokeRect(item.x, item.y, item.w, item.h);
  } else if (item.type === 'highlight') {
    c.fillStyle = hexToRgba(item.color, 0.28);
    c.fillRect(item.x, item.y, item.w, item.h);
    c.strokeRect(item.x, item.y, item.w, item.h);
  } else if (item.type === 'mask') {
    c.fillRect(item.x, item.y, item.w, item.h);
  } else if (item.type === 'circle') {
    const rx = Math.abs(item.w) / 2;
    const ry = Math.abs(item.h) / 2;
    const cx = item.x + item.w / 2;
    const cy = item.y + item.h / 2;
    c.beginPath();
    c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    c.stroke();
  } else if (item.type === 'arrow') {
    const x1 = item.x;
    const y1 = item.y;
    const x2 = item.x + item.w;
    const y2 = item.y + item.h;
    const headLen = 14;
    const angle = Math.atan2(y2 - y1, x2 - x1);

    c.beginPath();
    c.moveTo(x1, y1);
    c.lineTo(x2, y2);
    c.stroke();

    c.beginPath();
    c.moveTo(x2, y2);
    c.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
    c.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
    c.closePath();
    c.fill();
  } else if (item.type === 'marker') {
    const scale = item.scale || 1;
    c.beginPath();
    c.arc(item.x, item.y, 15 * scale, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#ffffff';
    c.lineWidth = 2;
    c.stroke();

    c.fillStyle = '#ffffff';
    c.font = `bold ${14 * scale}px sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(String(item.number), item.x, item.y);
  } else if (item.type === 'text') {
    const scale = item.scale || 1;
    c.font = `bold ${16 * scale}px ${KHMER_FONT_STACK}`;
    const padding = 6;
    const textWidth = c.measureText(item.text).width;
    if (item.background !== false) {
      c.fillStyle = item.color;
      c.fillRect(item.x - padding, item.y - 18 * scale, textWidth + padding * 2, 24 * scale);
      c.fillStyle = '#ffffff';
    } else {
      c.fillStyle = item.color;
    }
    c.fillText(item.text, item.x, item.y);
  }
  c.restore();
}

function getAnnotationBounds(item) {
  if (item.type === 'marker') {
    const radius = 16 * (item.scale || 1);
    return { left: item.x - radius, top: item.y - radius, right: item.x + radius, bottom: item.y + radius };
  }
  if (item.type === 'text') {
    const scale = item.scale || 1;
    const width = Math.max(24, String(item.text || '').length * 9 * scale) + 12;
    return { left: item.x - 6, top: item.y - 20 * scale, right: item.x + width, bottom: item.y + 8 * scale };
  }
  return {
    left: Math.min(item.x, item.x + item.w),
    top: Math.min(item.y, item.y + item.h),
    right: Math.max(item.x, item.x + item.w),
    bottom: Math.max(item.y, item.y + item.h),
  };
}

function hitTestAnnotation(item, x, y) {
  const bounds = getAnnotationBounds(item);
  if (item.type === 'arrow') {
    const x1 = item.x;
    const y1 = item.y;
    const x2 = item.x + item.w;
    const y2 = item.y + item.h;
    const lengthSq = (x2 - x1) ** 2 + (y2 - y1) ** 2;
    const t = lengthSq ? Math.max(0, Math.min(1, ((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / lengthSq)) : 0;
    return Math.hypot(x - (x1 + t * (x2 - x1)), y - (y1 + t * (y2 - y1))) <= 12;
  }
  return x >= bounds.left - 8 && x <= bounds.right + 8 && y >= bounds.top - 8 && y <= bounds.bottom + 8;
}

function drawSelectionOutline(context, item) {
  const bounds = getAnnotationBounds(item);
  context.save();
  context.strokeStyle = '#38bdf8';
  context.lineWidth = 2;
  context.setLineDash([6, 4]);
  context.strokeRect(bounds.left - 3, bounds.top - 3, bounds.right - bounds.left + 6, bounds.bottom - bounds.top + 6);
  context.setLineDash([]);
  context.fillStyle = '#ffffff';
  context.strokeStyle = '#0284c7';
  context.beginPath();
  context.arc(bounds.right, bounds.bottom, 7, 0, Math.PI * 2);
  context.fill();
  context.stroke();
  context.restore();
}

function hexToRgba(hex, alpha) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/* ==========================================================================
   5. EDITING TOOLBAR, UNDO/REDO & FILTERS
   ========================================================================== */
function pushHistory(scr) {
  scr.history.push(JSON.stringify(scr.edits));
  if (scr.history.length > 30) scr.history.shift();
  scr.redoStack = [];
  state.deleteUndoStack = [];
  state.deleteRedoStack = [];
}

function undoImageEdit() {
  const scr = getActiveScreenshot();
  if (!scr || scr.history.length === 0) return false;
  scr.redoStack.push(JSON.stringify(scr.edits));
  scr.edits = JSON.parse(scr.history.pop());
  state.selectedAnnotationIndex = null;
  selectScreenshot(scr.id);
  return true;
}

function redoImageEdit() {
  const scr = getActiveScreenshot();
  if (!scr || scr.redoStack.length === 0) return false;
  scr.history.push(JSON.stringify(scr.edits));
  scr.edits = JSON.parse(scr.redoStack.pop());
  state.selectedAnnotationIndex = null;
  selectScreenshot(scr.id);
  return true;
}

function recordDeleteAction(action) {
  state.deleteUndoStack.push(action);
  if (state.deleteUndoStack.length > 5) state.deleteUndoStack.shift();
  state.deleteRedoStack = [];
}

function undoLastAction() {
  const action = state.deleteUndoStack.pop();
  if (!action) return undoImageEdit();

  if (action.type === 'bug') {
    state.bugs.splice(Math.min(action.index, state.bugs.length), 0, action.bug);
    saveBugsToStorage();
    renderBugTable();
    renderReportPreview();
    suggestNextBugId();
  } else if (action.type === 'bugs') {
    state.bugs = action.bugs.slice();
    saveBugsToStorage();
    renderBugTable();
    renderReportPreview();
    suggestNextBugId();
  } else if (action.type === 'screenshot') {
    state.screenshots.splice(Math.min(action.index, state.screenshots.length), 0, action.screenshot);
    state.activeId = action.activeId || action.screenshot.id;
    refreshScreenshotView();
  } else if (action.type === 'screenshots') {
    state.screenshots = action.screenshots.slice();
    state.activeId = action.activeId;
    refreshScreenshotView();
  }

  state.deleteRedoStack.push(action);
  return true;
}

function getCompareAnnotationSnapshot() {
  return {
    annotations: JSON.parse(JSON.stringify(state.compareAnnotations)),
    selectedIndex: state.compareAnnotationSelectedIndex,
  };
}

function recordCompareAnnotationHistory() {
  state.compareAnnotationUndoStack.push(getCompareAnnotationSnapshot());
  if (state.compareAnnotationUndoStack.length > 20) state.compareAnnotationUndoStack.shift();
  state.compareAnnotationRedoStack = [];
}

function pushCompareAnnotationRedo(snapshot) {
  state.compareAnnotationRedoStack.push(snapshot);
  if (state.compareAnnotationRedoStack.length > 20) state.compareAnnotationRedoStack.shift();
}

function beginCompareAnnotationEdit() {
  if (state.compareAnnotationEditActive
    || !state.compareAnnotations[state.compareAnnotationSelectedIndex]) return;
  recordCompareAnnotationHistory();
  state.compareAnnotationEditActive = true;
}

function resetCompareAnnotationHistory() {
  state.compareAnnotationUndoStack = [];
  state.compareAnnotationRedoStack = [];
  state.compareAnnotationEditActive = false;
}

function restoreCompareAnnotationSnapshot(snapshot) {
  state.compareAnnotations = snapshot.annotations;
  state.compareAnnotationSelectedIndex = Number.isInteger(snapshot.selectedIndex)
    && snapshot.selectedIndex >= 0
    && snapshot.selectedIndex < state.compareAnnotations.length
    ? snapshot.selectedIndex
    : null;
  state.compareAnnotationEditActive = false;
  const selected = state.compareAnnotations[state.compareAnnotationSelectedIndex];
  syncCompareAnnotationControls(selected || null);
  prepareCompareAnnotationSizeState(selected || null, state.compareAnnotationSelectedIndex);
  scheduleCompareWorkspaceSave();
  renderCompareAnnotations();
}

function undoCompareAnnotation() {
  if (!state.compareAnnotationUndoStack.length) {
    if (!state.compareAnnotations.length) return false;
    pushCompareAnnotationRedo(getCompareAnnotationSnapshot());
    state.compareAnnotations.pop();
    state.compareAnnotationSelectedIndex = null;
    state.compareAnnotationEditActive = false;
    syncCompareAnnotationControls(null);
    prepareCompareAnnotationSizeState(null, null);
    scheduleCompareWorkspaceSave();
    renderCompareAnnotations();
    return true;
  }

  pushCompareAnnotationRedo(getCompareAnnotationSnapshot());
  restoreCompareAnnotationSnapshot(state.compareAnnotationUndoStack.pop());
  return true;
}

function redoCompareAnnotation() {
  if (!state.compareAnnotationRedoStack.length) return false;
  state.compareAnnotationUndoStack.push(getCompareAnnotationSnapshot());
  if (state.compareAnnotationUndoStack.length > 20) state.compareAnnotationUndoStack.shift();
  restoreCompareAnnotationSnapshot(state.compareAnnotationRedoStack.pop());
  return true;
}

function redoLastAction() {
  const action = state.deleteRedoStack.pop();
  if (!action) return redoImageEdit();

  if (action.type === 'bug') {
    state.bugs = state.bugs.filter((bug) => bug.uid !== action.bug.uid);
    saveBugsToStorage();
    renderBugTable();
    renderReportPreview();
  } else if (action.type === 'bugs') {
    state.bugs = [];
    saveBugsToStorage();
    renderBugTable();
    renderReportPreview();
  } else if (action.type === 'screenshot') {
    state.screenshots = state.screenshots.filter((item) => item.id !== action.screenshot.id);
    if (state.activeId === action.screenshot.id) state.activeId = state.screenshots[Math.min(action.index, state.screenshots.length - 1)]?.id || null;
    refreshScreenshotView();
  } else if (action.type === 'screenshots') {
    state.screenshots = [];
    state.activeId = null;
    refreshScreenshotView();
  }

  state.deleteUndoStack.push(action);
  if (state.deleteUndoStack.length > 5) state.deleteUndoStack.shift();
  return true;
}

function bindUndoShortcuts() {
  document.addEventListener('keydown', (event) => {
    const target = event.target;
    const textEntryTypes = ['text', 'search', 'email', 'url', 'password', 'number'];
    const isFormControl = /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
    const isRangeInput = target.tagName === 'INPUT' && target.type === 'range';
    if (target.isContentEditable
      || target.tagName === 'TEXTAREA'
      || (target.tagName === 'INPUT' && textEntryTypes.includes(target.type))) return;

    const compareViewIsActive = document.getElementById('view-compare')?.classList.contains('active');
    const key = event.key.toLowerCase();
    if (key === 'v' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && !isFormControl) {
      if (compareViewIsActive) {
        const compareTool = document.getElementById('compareAnnotationTool');
        if (compareTool.value !== 'select') {
          event.preventDefault();
          compareTool.value = 'select';
          compareTool.dispatchEvent(new Event('change', { bubbles: true }));
        }
        return;
      }
      if (document.getElementById('view-editor')?.classList.contains('active')) {
        event.preventDefault();
        activateSelectTool();
        return;
      }
    }

    if (compareViewIsActive && (event.ctrlKey || event.metaKey)) {
      if ((key === 'z' && event.shiftKey) || key === 'y') {
        event.preventDefault();
        redoCompareAnnotation();
        return;
      }
      if (key === 'z') {
        event.preventDefault();
        undoCompareAnnotation();
        return;
      }
    }

    if (compareViewIsActive && state.compareAnnotationEnabled && ['Delete', 'Backspace'].includes(event.key)
      && (!isFormControl || isRangeInput)) {
      if (state.compareAnnotationSelectedIndex !== null) {
        event.preventDefault();
        recordCompareAnnotationHistory();
        state.compareAnnotations.splice(state.compareAnnotationSelectedIndex, 1);
        state.compareAnnotationSelectedIndex = null;
        state.compareAnnotationEditActive = false;
        syncCompareAnnotationControls(null);
        prepareCompareAnnotationSizeState(null, null);
        scheduleCompareWorkspaceSave();
        renderCompareAnnotations();
      }
      return;
    }

    if (event.key === 'Escape' && state.selectedAnnotationIndex !== null) {
      state.selectedAnnotationIndex = null;
      renderCanvas();
      return;
    }

    if ((event.key === 'Delete' || event.key === 'Backspace') && state.tool === 'select'
      && (!isFormControl || isRangeInput)) {
      const scr = getActiveScreenshot();
      if (scr && scr.edits.annotations[state.selectedAnnotationIndex]) {
        event.preventDefault();
        pushHistory(scr);
        scr.edits.annotations.splice(state.selectedAnnotationIndex, 1);
        state.selectedAnnotationIndex = null;
        renderCanvas();
      }
      return;
    }

    if (!(event.ctrlKey || event.metaKey)) return;
    if (key === '+' || key === '=') {
      event.preventDefault();
      adjustZoom(0.15);
    } else if (key === '-' || key === '_') {
      event.preventDefault();
      adjustZoom(-0.15);
    } else if (key === 'z' && event.shiftKey) {
      event.preventDefault();
      redoLastAction();
    } else if (key === 'y') {
      event.preventDefault();
      redoLastAction();
    } else if (key === 'z') {
      event.preventDefault();
      undoLastAction();
    }
  });
}

function bindEditorToolbar() {
  // Tool Buttons
  document.querySelectorAll('.tool-btn[data-tool]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tool-btn[data-tool]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.tool = btn.dataset.tool;
      canvas.classList.toggle('pan-enabled', state.tool === 'pan');

      const maskColorPanel = document.getElementById('maskColorPanel');
      maskColorPanel.hidden = state.tool !== 'mask';
      if (state.tool === 'mask') {
        state.color = state.maskColor;
        document.getElementById('strokeColor').value = state.maskColor;
        document.querySelectorAll('.mask-color-swatch').forEach((swatch) => {
          swatch.setAttribute('aria-pressed', String(swatch.dataset.maskColor === state.maskColor));
        });
      }

      const cropBar = document.getElementById('cropBar');
      cropBar.hidden = state.tool !== 'crop';
      if (state.tool === 'crop') {
        initDefaultCropZone();
      } else {
        state.cropRect = null;
      }
      renderCanvas();
    });
  });

  document.getElementById('strokeColor').addEventListener('input', (e) => {
    state.color = e.target.value;
    if (state.tool === 'mask') state.maskColor = state.color;
    const scr = getActiveScreenshot();
    const selected = scr?.edits.annotations[state.selectedAnnotationIndex];
    if (state.tool === 'select' && selected) {
      selected.color = state.color;
      renderCanvas();
    }
  });
  document.getElementById('strokeColor').addEventListener('pointerdown', () => {
    const scr = getActiveScreenshot();
    if (state.tool === 'select' && scr?.edits.annotations[state.selectedAnnotationIndex]) pushHistory(scr);
  });
  document.querySelectorAll('.mask-color-swatch').forEach((swatch) => {
    swatch.style.backgroundColor = swatch.dataset.maskColor;
    swatch.addEventListener('click', () => {
      state.maskColor = swatch.dataset.maskColor;
      state.color = state.maskColor;
      document.getElementById('strokeColor').value = state.maskColor;
      document.querySelectorAll('.mask-color-swatch').forEach((option) => {
        option.setAttribute('aria-pressed', String(option === swatch));
      });
    });
  });
  document.getElementById('strokeWidth').addEventListener('change', (e) => {
    state.strokeWidth = Number(e.target.value);
    const scr = getActiveScreenshot();
    const selected = scr?.edits.annotations[state.selectedAnnotationIndex];
    if (selected) {
      pushHistory(scr);
      selected.strokeWidth = state.strokeWidth;
      renderCanvas();
    }
  });

  // Zoom
  document.getElementById('zoomInBtn').addEventListener('click', () => adjustZoom(0.15));
  document.getElementById('zoomOutBtn').addEventListener('click', () => adjustZoom(-0.15));
  const canvasStage = document.getElementById('canvasStage');
  canvasStage.addEventListener('wheel', (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.deltaY === 0 || !getActiveScreenshot()) return;
    event.preventDefault();
    const deltaScale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvasStage.clientHeight : 1;
    adjustZoomSmooth(-event.deltaY * deltaScale * 0.0015);
  }, { passive: false });
  document.getElementById('zoomFitBtn').addEventListener('click', () => {
    const scr = getActiveScreenshot();
    if (!scr) return;
    pushHistory(scr);
    const isRotated = Math.abs(scr.edits.rotation % 180) === 90;
    const imageWidth = isRotated ? scr.height : scr.width;
    const imageHeight = isRotated ? scr.width : scr.height;
    const stage = document.getElementById('canvasStage');
    const availableWidth = Math.max(1, stage.clientWidth - 32);
    const availableHeight = Math.max(1, stage.clientHeight - 32);
    scr.edits.zoom = Math.min(3, Math.max(0.05, Math.min(availableWidth / imageWidth, availableHeight / imageHeight)));
    selectScreenshot(scr.id);
  });

  // Rotate
  document.getElementById('rotateLeftBtn').addEventListener('click', () => rotateImage(-90));
  document.getElementById('rotateRightBtn').addEventListener('click', () => rotateImage(90));

  // Sliders
  ['brightness', 'contrast', 'sharpness', 'straighten', 'vertical', 'horizontal'].forEach((prop) => {
    const slider = document.getElementById(`${prop}Slider`);
    const label = document.getElementById(`${prop}Val`);
    updateRangeProgress(slider);
    let historyRecorded = false;
    const recordFilterHistory = () => {
      if (historyRecorded) return;
      const scr = getActiveScreenshot();
      if (scr) pushHistory(scr);
      historyRecorded = true;
    };
    slider.addEventListener('pointerdown', recordFilterHistory);
    slider.addEventListener('keydown', (event) => {
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && (key === 'z' || key === 'y')) return;
      recordFilterHistory();
    });
    if (['straighten', 'vertical', 'horizontal'].includes(prop)) {
      slider.addEventListener('focus', () => showAlignmentGuides(prop));
      slider.addEventListener('keydown', () => showAlignmentGuides(prop));
      slider.addEventListener('blur', hideAlignmentGuides);
      slider.addEventListener('pointerdown', () => showAlignmentGuides(prop));
      slider.addEventListener('pointerup', hideAlignmentGuides);
      slider.addEventListener('pointercancel', hideAlignmentGuides);
    }
    slider.addEventListener('input', (e) => {
      updateRangeProgress(slider);
      const scr = getActiveScreenshot();
      if (!scr) return;
      recordFilterHistory();
      const val = Number(e.target.value);
      scr.edits[prop] = val;
      label.textContent = ['straighten', 'vertical', 'horizontal'].includes(prop)
        ? `${val.toFixed(1)}°`
        : `${val}%`;
      renderCanvas();
      if (['straighten', 'vertical', 'horizontal'].includes(prop)) showAlignmentGuides(prop);
    });
    slider.addEventListener('change', () => { historyRecorded = false; });
  });

  // Undo / Redo / Reset
  document.getElementById('undoBtn').addEventListener('click', undoLastAction);
  document.getElementById('redoBtn').addEventListener('click', redoLastAction);

  document.getElementById('resetImageBtn').addEventListener('click', () => {
    const scr = getActiveScreenshot();
    if (!scr) return;
    pushHistory(scr);
    scr.edits = {
      zoom: 1,
      rotation: 0,
      straighten: 0,
      vertical: 0,
      horizontal: 0,
      brightness: 100,
      contrast: 100,
      sharpness: 0,
      annotations: [],
    };
    state.cropRect = null;
    state.selectedAnnotationIndex = null;
    selectScreenshot(scr.id);
  });

  document.getElementById('resetFiltersBtn').addEventListener('click', () => {
    const scr = getActiveScreenshot();
    if (!scr) return;
    pushHistory(scr);
    scr.edits.brightness = 100;
    scr.edits.contrast = 100;
    scr.edits.sharpness = 0;
    scr.edits.straighten = 0;
    scr.edits.vertical = 0;
    scr.edits.horizontal = 0;
    selectScreenshot(scr.id);
  });

  // Export Annotated Screenshot
  document.getElementById('exportAnnotatedBtn').addEventListener('click', async () => {
    const scr = getActiveScreenshot();
    const compareImages = getCompareSelectedImages();
    const compareIsActive = document.getElementById('view-compare').classList.contains('active');
    if (compareImages.length > 0 && (compareIsActive || !scr)) {
      if (compareImages.length > 1) {
        await exportComparePhotos(compareImages, 'PNG', (item) => createPngExportCanvasFromImage(item.image));
      } else {
        const compareImage = compareImages[0];
        await downloadCanvas(
          () => createPngExportCanvasFromImage(compareImage.image),
          makeImageFilename('PNG_1', compareImage.name),
        );
      }
      return;
    }

    if (!scr) return alert('Please upload or select a screenshot first.');
    await downloadCanvas(() => {
      const exportCanvas = document.createElement('canvas');
      renderCanvas(exportCanvas.getContext('2d'), exportCanvas, false);
      return exportCanvas;
    }, makeImageFilename('annotated', scr.name));
  });

  document.getElementById('export4kBtn').addEventListener('click', async () => {
    const scr = getActiveScreenshot();
    const compareImages = getCompareSelectedImages();
    const compareIsActive = document.getElementById('view-compare').classList.contains('active');
    const shouldExportComparePhotos = compareImages.length > 0 && (compareIsActive || !scr);
    if (shouldExportComparePhotos) {
      if (compareImages.length > 1) {
        await exportComparePhotos(compareImages, '4K', (item) => create4KExportCanvasFromImage(item.image));
      } else {
        const compareImage = compareImages[0];
        await downloadCanvas(
          () => create4KExportCanvasFromImage(compareImage.image),
          makeImageFilename('4K_1', compareImage.name),
        );
      }
      return;
    }

    if (!scr) {
      showToast('Upload or select a screenshot in Editor or Compare first.');
      return;
    }

    await downloadCanvas(
      () => create4KExportCanvas(scr),
      makeImageFilename('4K', scr.name),
    );
  });
}

function create4KExportCanvas(scr) {
  const isRotated90 = Math.abs(scr.edits.rotation % 180) === 90;
  const imageWidth = isRotated90 ? scr.height : scr.width;
  const imageHeight = isRotated90 ? scr.width : scr.height;
  const outputWidth = imageWidth >= imageHeight ? 3840 : 2160;
  const outputHeight = imageWidth >= imageHeight ? 2160 : 3840;
  const scale = Math.min(outputWidth / imageWidth, outputHeight / imageHeight);
  const renderedCanvas = document.createElement('canvas');
  try {
    renderCanvas(renderedCanvas.getContext('2d'), renderedCanvas, false, scale);

    const outputCanvas = document.createElement('canvas');
    outputCanvas.width = outputWidth;
    outputCanvas.height = outputHeight;
    const outputContext = outputCanvas.getContext('2d');
    outputContext.imageSmoothingEnabled = true;
    outputContext.imageSmoothingQuality = 'high';
    outputContext.drawImage(
      renderedCanvas,
      Math.round((outputWidth - renderedCanvas.width) / 2),
      Math.round((outputHeight - renderedCanvas.height) / 2),
    );
    return outputCanvas;
  } finally {
    renderedCanvas.width = 0;
    renderedCanvas.height = 0;
  }
}

function create4KExportCanvasFromImage(image) {
  const imageWidth = image.naturalWidth || image.width;
  const imageHeight = image.naturalHeight || image.height;
  if (!imageWidth || !imageHeight) throw new Error('The selected Compare photo is not ready to export.');

  const outputWidth = imageWidth >= imageHeight ? 3840 : 2160;
  const outputHeight = imageWidth >= imageHeight ? 2160 : 3840;
  const scale = Math.min(outputWidth / imageWidth, outputHeight / imageHeight);
  const width = imageWidth * scale;
  const height = imageHeight * scale;
  const outputCanvas = document.createElement('canvas');
  outputCanvas.width = outputWidth;
  outputCanvas.height = outputHeight;
  const outputContext = outputCanvas.getContext('2d');
  if (!outputContext) throw new Error('Could not create the 4K export canvas.');
  outputContext.imageSmoothingEnabled = true;
  outputContext.imageSmoothingQuality = 'high';
  outputContext.drawImage(image, (outputWidth - width) / 2, (outputHeight - height) / 2, width, height);
  return outputCanvas;
}

function createPngExportCanvasFromImage(image) {
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (!width || !height) throw new Error('The selected Compare photo is not ready to export.');

  const outputCanvas = document.createElement('canvas');
  outputCanvas.width = width;
  outputCanvas.height = height;
  const outputContext = outputCanvas.getContext('2d');
  if (!outputContext) throw new Error('Could not create the PNG export canvas.');
  outputContext.drawImage(image, 0, 0, width, height);
  return outputCanvas;
}

async function exportComparePhotos(images, format, createCanvas) {
  let destination = await prepareImageExportDestination();
  if (destination !== 'folder' && typeof window.showDirectoryPicker === 'function') {
    if (!await chooseExportFolder()) {
      showToast(`${format} export cancelled. Choose a folder to save all Compare photos together.`);
      return;
    }
    destination = 'folder';
  }

  let savedCount = 0;
  for (let index = 0; index < images.length; index++) {
    const item = images[index];
    const photoNumber = index + 1;
    const filename = makeExportFilename(makeImageFilename(`${format}_${photoNumber}`, item.name));
    let exportCanvas;
    try {
      exportCanvas = createCanvas(item);
      const blob = await canvasToBlob(exportCanvas);
      if (destination === 'folder') {
        await saveImageToExportFolder(blob, filename, false);
      } else {
        downloadBlob(blob, filename);
      }
      savedCount++;
    } catch (error) {
      console.error(`Could not save Compare photo ${photoNumber} (slot ${item.slot}) as ${format}.`, error);
      const message = destination === 'folder'
        ? `Saved ${savedCount} of ${images.length} ${format} photos. Could not save photo ${photoNumber} (slot ${item.slot}).`
        : `Started ${savedCount} of ${images.length} ${format} downloads. Could not export photo ${photoNumber} (slot ${item.slot}).`;
      showToast(message);
      return;
    } finally {
      if (exportCanvas) {
        exportCanvas.width = 0;
        exportCanvas.height = 0;
      }
    }
  }

  const photoNumbers = images.map((item, index) => index + 1).join(', ');
  const photoSlots = images.map((item) => item.slot).join(', ');
  const message = destination === 'folder'
    ? `Saved ${savedCount} ${format} photos (${photoNumbers}; slots ${photoSlots}) to "${exportDirectoryHandle.name}".`
    : `Started downloads for ${savedCount} ${format} photos (${photoNumbers}; slots ${photoSlots}). Check your Downloads folder.`;
  showToast(message);
}

function activateSelectTool() {
  state.tool = 'select';
  canvas.classList.remove('pan-enabled');
  document.getElementById('maskColorPanel').hidden = true;
  document.querySelectorAll('.tool-btn[data-tool]').forEach((button) => {
    button.classList.toggle('active', button.dataset.tool === 'select');
  });
  document.getElementById('cropBar').hidden = true;
}

function adjustZoom(delta) {
  cancelZoomAnimation();
  const scr = getActiveScreenshot();
  if (!scr) return;
  scr.edits.zoom = Math.min(3, Math.max(0.05, +(scr.edits.zoom + delta).toFixed(2)));
  document.getElementById('zoomLabel').textContent = Math.round(scr.edits.zoom * 100) + '%';
  renderCanvas();
}

function adjustZoomSmooth(delta) {
  const scr = getActiveScreenshot();
  if (!scr) return;
  if (!zoomAnimation || zoomAnimation.screenshotId !== scr.id) {
    cancelZoomAnimation();
    zoomAnimation = { screenshotId: scr.id, target: scr.edits.zoom, frameId: null };
  }

  const animation = zoomAnimation;
  animation.target = Math.min(3, Math.max(0.05, animation.target + delta));
  if (animation.frameId !== null) return;

  const animate = () => {
    if (zoomAnimation !== animation) return;
    const activeScreenshot = getActiveScreenshot();
    if (!activeScreenshot || activeScreenshot.id !== animation.screenshotId) {
      zoomAnimation = null;
      return;
    }

    const difference = animation.target - activeScreenshot.edits.zoom;
    if (Math.abs(difference) < 0.002) {
      activeScreenshot.edits.zoom = animation.target;
      document.getElementById('zoomLabel').textContent = Math.round(animation.target * 100) + '%';
      zoomAnimation = null;
      renderCanvas();
      return;
    }

    activeScreenshot.edits.zoom = +(activeScreenshot.edits.zoom + difference * 0.3).toFixed(4);
    document.getElementById('zoomLabel').textContent = Math.round(activeScreenshot.edits.zoom * 100) + '%';
    renderCanvas(ctx, canvas, true, 1, true);
    animation.frameId = requestAnimationFrame(animate);
  };

  animation.frameId = requestAnimationFrame(animate);
}

function cancelZoomAnimation() {
  if (!zoomAnimation) return;
  if (zoomAnimation.frameId !== null) cancelAnimationFrame(zoomAnimation.frameId);
  zoomAnimation = null;
}

function rotateImage(deg) {
  const scr = getActiveScreenshot();
  if (!scr) return;
  pushHistory(scr);
  scr.edits.rotation = (scr.edits.rotation + deg + 360) % 360;
  renderCanvas();
}

/* ==========================================================================
   6. SMART CROP ZONE (Presets, Drag, Resize, Download Cropped)
   ========================================================================== */
function initDefaultCropZone() {
  const scr = getActiveScreenshot();
  if (!scr) return;
  const isRotated = Math.abs(scr.edits.rotation % 180) === 90;
  const width = isRotated ? scr.height : scr.width;
  const height = isRotated ? scr.width : scr.height;
  state.cropRect = {
    x: Math.round(width * 0.1),
    y: Math.round(height * 0.1),
    w: Math.round(width * 0.8),
    h: Math.round(height * 0.4),
  };
  setActiveCropPreset('custom');
  updateCropAvailability();
}

function setActiveCropPreset(activePreset) {
  document.querySelectorAll('.preset-btn[data-preset]').forEach((button) => {
    const isActive = button.dataset.preset === activePreset;
    button.classList.toggle('active', isActive);
    button.setAttribute('aria-pressed', String(isActive));
  });
}

function updateCropAvailability() {
  const hasScreenshot = Boolean(getActiveScreenshot());
  document.querySelectorAll('.preset-btn[data-preset]').forEach((button) => {
    button.disabled = !hasScreenshot;
  });
  document.getElementById('openCropInEditorBtn').disabled = !hasScreenshot || !state.cropRect;
  document.getElementById('downloadCropBtn').disabled = !hasScreenshot || !state.cropRect;
  if (!hasScreenshot) document.getElementById('cropDimsLabel').textContent = 'Choose a screenshot';
}

function bindCropEvents() {
  document.querySelectorAll('.preset-btn[data-preset]').forEach((button) => {
    button.addEventListener('click', () => {
    const scr = getActiveScreenshot();
    if (!scr) return;
    const isRot = Math.abs(scr.edits.rotation % 180) === 90;
    const W = isRot ? scr.height : scr.width;
    const H = isRot ? scr.width : scr.height;

    const presets = {
      full: { x: 0, y: 0, w: W, h: H },
      header: { x: 0, y: 0, w: W, h: Math.round(H * 0.12) },
      navbar: { x: 0, y: Math.round(H * 0.9), w: W, h: Math.round(H * 0.1) },
      button: { x: Math.round((W - 280) / 2), y: Math.round(H * 0.75), w: Math.min(280, W), h: 64 },
      input: { x: Math.round((W - 340) / 2), y: Math.round(H * 0.35), w: Math.min(340, W), h: 56 },
      popup: { x: Math.round(W * 0.1), y: Math.round(H * 0.25), w: Math.round(W * 0.8), h: Math.round(H * 0.45) },
      transaction: { x: Math.round(W * 0.05), y: Math.round(H * 0.2), w: Math.round(W * 0.9), h: Math.round(H * 0.35) },
      custom: state.cropRect || { x: Math.round(W * 0.15), y: Math.round(H * 0.15), w: Math.round(W * 0.7), h: Math.round(H * 0.5) },
    };

    setActiveCropPreset(button.dataset.preset);
    state.cropRect = presets[button.dataset.preset];
    updateCropAvailability();
    renderCanvas();
    });
  });

  document.getElementById('downloadCropBtn').addEventListener('click', async () => {
    const scr = getActiveScreenshot();
    if (!scr || !state.cropRect) return;

    await downloadCanvas(createCropCanvas, makeImageFilename('crop', scr.name));
  });

  document.getElementById('openCropInEditorBtn').addEventListener('click', async () => {
    const scr = getActiveScreenshot();
    if (!scr || !state.cropRect) return;

    const cropCanvas = createCropCanvas();
    try {
      const cropBlob = await canvasToBlob(cropCanvas);
      cropCanvas.width = 0;
      cropCanvas.height = 0;
      handleImageBlob(cropBlob, makeImageFilename('crop', scr.name));
      document.querySelector('.nav-item[data-view="editor"]').click();
      showToast('Cropped screenshot added to Editor & Annotate.');
    } catch (error) {
      cropCanvas.width = 0;
      cropCanvas.height = 0;
      console.error('Could not open the crop in Editor & Annotate.', error);
      showToast('Could not open the crop in Editor & Annotate. Try a smaller crop.');
    }
  });

}

function createCropCanvas() {
  const scr = getActiveScreenshot();
  const fullCanvas = document.createElement('canvas');
  const fullCtx = fullCanvas.getContext('2d');
  renderCanvas(fullCtx, fullCanvas, false);

  const { x, y, w, h } = state.cropRect;
  const isRotated90 = Math.abs(scr.edits.rotation % 180) === 90;
  const baseW = isRotated90 ? scr.height : scr.width;
  const baseH = isRotated90 ? scr.width : scr.height;
  const correction = getImageCorrectionMatrix(scr.edits);
  const corners = [
    mapCorrectedPoint(x, y, baseW, baseH, correction),
    mapCorrectedPoint(x + w, y, baseW, baseH, correction),
    mapCorrectedPoint(x + w, y + h, baseW, baseH, correction),
    mapCorrectedPoint(x, y + h, baseW, baseH, correction),
  ];
  const left = Math.max(0, Math.floor(Math.min(...corners.map((point) => point.x))));
  const top = Math.max(0, Math.floor(Math.min(...corners.map((point) => point.y))));
  const right = Math.min(fullCanvas.width, Math.ceil(Math.max(...corners.map((point) => point.x))));
  const bottom = Math.min(fullCanvas.height, Math.ceil(Math.max(...corners.map((point) => point.y))));
  const cropWidth = Math.max(1, right - left);
  const cropHeight = Math.max(1, bottom - top);
  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = cropWidth;
  cropCanvas.height = cropHeight;
  const cropCtx = cropCanvas.getContext('2d');
  cropCtx.drawImage(fullCanvas, left, top, cropWidth, cropHeight, 0, 0, cropCanvas.width, cropCanvas.height);
  fullCanvas.width = 0;
  fullCanvas.height = 0;
  return cropCanvas;
}

function drawCropOverlay(c, canvasW, canvasH, rect, scale) {
  const sx = rect.x * scale;
  const sy = rect.y * scale;
  const sw = rect.w * scale;
  const sh = rect.h * scale;

  c.save();
  // Dim exterior
  c.fillStyle = 'rgba(0, 0, 0, 0.55)';
  c.beginPath();
  c.rect(0, 0, canvasW, canvasH);
  c.rect(sx, sy, sw, sh);
  c.fill('evenodd');

  // Border & Rule of Thirds
  c.strokeStyle = '#38bdf8';
  c.lineWidth = 2;
  c.strokeRect(sx, sy, sw, sh);

  // Resize Handles
  const handles = [
    [sx, sy],
    [sx + sw, sy],
    [sx, sy + sh],
    [sx + sw, sy + sh],
  ];
  c.fillStyle = '#ffffff';
  handles.forEach(([hx, hy]) => {
    c.fillRect(hx - 5, hy - 5, 10, 10);
    c.strokeRect(hx - 5, hy - 5, 10, 10);
  });

  // Dimensions Label
  c.fillStyle = '#0284c7';
  c.fillRect(sx, Math.max(0, sy - 22), 115, 20);
  c.fillStyle = '#fff';
  c.font = 'bold 11px sans-serif';
  c.fillText(`${Math.round(rect.w)} × ${Math.round(rect.h)} px`, sx + 6, Math.max(14, sy - 8));
  c.restore();
}

/* ==========================================================================
   7. CANVAS POINTER INTERACTIONS (Drawing & Crop Drag/Resize)
   ========================================================================== */
function getCanvasCoords(e) {
  const scr = getActiveScreenshot();
  const rect = canvas.getBoundingClientRect();
  const isRotated90 = scr && Math.abs(scr.edits.rotation % 180) === 90;
  const width = scr ? (isRotated90 ? scr.height : scr.width) : canvas.width;
  const height = scr ? (isRotated90 ? scr.width : scr.height) : canvas.height;
  const renderScale = scr ? canvas.width / width : 1;
  const x = ((e.clientX - rect.left) * canvas.width) / rect.width / renderScale;
  const y = ((e.clientY - rect.top) * canvas.height) / rect.height / renderScale;
  if (!scr) return { x, y };

  const matrix = getImageCorrectionMatrix(scr.edits);
  const determinant = matrix.a * matrix.d - matrix.b * matrix.c;
  const dx = x - width / 2;
  const dy = y - height / 2;
  return {
    x: (matrix.d * dx - matrix.c * dy) / determinant + width / 2,
    y: (-matrix.b * dx + matrix.a * dy) / determinant + height / 2,
  };
}

function bindCanvasPointerEvents() {
  const stage = document.getElementById('canvasStage');
  let isPanning = false;
  let lastPanPoint = null;

  canvas.addEventListener('mousedown', (e) => {
    const scr = getActiveScreenshot();
    if (!scr) return;
    const { x, y } = getCanvasCoords(e);

    if (state.tool === 'pan') {
      if (e.button === 0) {
        isPanning = true;
        lastPanPoint = { x: e.clientX, y: e.clientY };
        canvas.classList.add('is-panning');
      }
      return;
    }

    if (state.tool === 'select') {
      state.selectedAnnotationIndex = -1;
      for (let i = scr.edits.annotations.length - 1; i >= 0; i--) {
        if (hitTestAnnotation(scr.edits.annotations[i], x, y)) {
          state.selectedAnnotationIndex = i;
          break;
        }
      }

      const selected = scr.edits.annotations[state.selectedAnnotationIndex];
      if (selected && e.button === 0) {
        const bounds = getAnnotationBounds(selected);
        state.annotationDragMode = Math.hypot(x - bounds.right, y - bounds.bottom) <= 14 ? 'resize' : 'move';
        state.annotationDragStart = { x, y };
        state.annotationDragInitial = { ...selected, bounds };
        state.isDrawing = true;
        state.annotationHistoryRecorded = false;
      } else {
        state.annotationDragMode = null;
        state.annotationDragInitial = null;
      }
      renderCanvas();
      return;
    }

    if (state.tool === 'crop') {
      handleCropMouseDown(x, y);
      return;
    }

    if (state.tool === 'marker') {
      pushHistory(scr);
      const count = scr.edits.annotations.filter((a) => a.type === 'marker').length + 1;
      scr.edits.annotations.push({ type: 'marker', x, y, number: count, color: state.color, strokeWidth: state.strokeWidth });
      state.selectedAnnotationIndex = scr.edits.annotations.length - 1;
      activateSelectTool();
      renderCanvas();
      return;
    }

    if (state.tool === 'text') {
      state.pendingTextCoords = { x, y };
      state.editingAnnotationIndex = null;
      document.getElementById('canvasTextInput').value = '';
      document.getElementById('canvasTextBackground').checked = true;
      document.getElementById('textModal').hidden = false;
      document.getElementById('canvasTextInput').focus();
      return;
    }

    state.isDrawing = true;
    state.startX = x;
    state.startY = y;
    state.currentShape = {
      type: state.tool,
      x,
      y,
      w: 0,
      h: 0,
      color: state.color,
      strokeWidth: state.strokeWidth,
    };
  });

  canvas.addEventListener('mousemove', (e) => {
    const scr = getActiveScreenshot();
    if (!scr) return;
    const { x, y } = getCanvasCoords(e);

    if (state.tool === 'select' && state.isDrawing && state.annotationDragInitial) {
      const selected = scr.edits.annotations[state.selectedAnnotationIndex];
      const initial = state.annotationDragInitial;
      const dx = x - state.annotationDragStart.x;
      const dy = y - state.annotationDragStart.y;
      if (!state.annotationHistoryRecorded && (dx !== 0 || dy !== 0)) {
        pushHistory(scr);
        state.annotationHistoryRecorded = true;
      }

      if (state.annotationDragMode === 'move') {
        selected.x = initial.x + dx;
        selected.y = initial.y + dy;
      } else if (['rect', 'circle', 'highlight', 'mask', 'arrow'].includes(selected.type)) {
        selected.x = initial.bounds.left;
        selected.y = initial.bounds.top;
        selected.w = Math.max(2, initial.bounds.right - initial.bounds.left + dx);
        selected.h = Math.max(2, initial.bounds.bottom - initial.bounds.top + dy);
      } else {
        const width = Math.max(1, initial.bounds.right - initial.bounds.left);
        const height = Math.max(1, initial.bounds.bottom - initial.bounds.top);
        selected.scale = Math.max(0.25, Math.min(5, (initial.scale || 1) * Math.max((width + dx) / width, (height + dy) / height)));
      }
      renderCanvas();
      return;
    }

    if (state.tool === 'crop' && state.isDrawing) {
      handleCropMouseMove(x, y);
      return;
    }

    if (!state.isDrawing || !state.currentShape) return;
    state.currentShape.w = x - state.startX;
    state.currentShape.h = y - state.startY;
    renderCanvas();
  });

  window.addEventListener('mousemove', (e) => {
    if (!isPanning || !lastPanPoint) return;
    stage.scrollLeft -= e.clientX - lastPanPoint.x;
    stage.scrollTop -= e.clientY - lastPanPoint.y;
    lastPanPoint = { x: e.clientX, y: e.clientY };
  });

  window.addEventListener('mouseup', () => {
    if (isPanning) {
      isPanning = false;
      lastPanPoint = null;
      canvas.classList.remove('is-panning');
      return;
    }
    if (!state.isDrawing) return;
    const scr = getActiveScreenshot();

    if (state.tool === 'select') {
      state.isDrawing = false;
      state.annotationDragMode = null;
      state.annotationDragStart = null;
      state.annotationDragInitial = null;
      state.annotationHistoryRecorded = false;
      renderCanvas();
      return;
    }

    if (state.tool === 'crop' && state.cropRect) {
      // Normalize negative width/height
      if (state.cropRect.w < 0) {
        state.cropRect.x += state.cropRect.w;
        state.cropRect.w = Math.abs(state.cropRect.w);
      }
      if (state.cropRect.h < 0) {
        state.cropRect.y += state.cropRect.h;
        state.cropRect.h = Math.abs(state.cropRect.h);
      }
      state.isDrawing = false;
      state.cropDragMode = null;
      renderCanvas();
      return;
    }

    if (scr && state.currentShape && (Math.abs(state.currentShape.w) > 4 || Math.abs(state.currentShape.h) > 4)) {
      pushHistory(scr);
      scr.edits.annotations.push(state.currentShape);
      state.selectedAnnotationIndex = scr.edits.annotations.length - 1;
      activateSelectTool();
    }
    state.isDrawing = false;
    state.currentShape = null;
    renderCanvas();
  });

  // Text Modal Controls
  document.getElementById('cancelTextBtn').addEventListener('click', () => {
    document.getElementById('textModal').hidden = true;
    state.editingAnnotationIndex = null;
  });
  document.getElementById('confirmTextBtn').addEventListener('click', () => {
    const text = document.getElementById('canvasTextInput').value.trim();
    const scr = getActiveScreenshot();
    if (text && scr && state.editingAnnotationIndex !== null) {
      const item = scr.edits.annotations[state.editingAnnotationIndex];
      if (item?.type === 'text') {
        pushHistory(scr);
        item.text = text;
        item.background = document.getElementById('canvasTextBackground').checked;
        state.selectedAnnotationIndex = state.editingAnnotationIndex;
      }
    } else if (text && scr && state.pendingTextCoords) {
      pushHistory(scr);
      scr.edits.annotations.push({
        type: 'text',
        x: state.pendingTextCoords.x,
        y: state.pendingTextCoords.y,
        text,
        color: state.color,
        strokeWidth: state.strokeWidth,
        background: document.getElementById('canvasTextBackground').checked,
      });
      state.selectedAnnotationIndex = scr.edits.annotations.length - 1;
      activateSelectTool();
    }
    state.editingAnnotationIndex = null;
    document.getElementById('textModal').hidden = true;
    renderCanvas();
  });
  document.getElementById('canvasTextInput').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') document.getElementById('confirmTextBtn').click();
    if (event.key === 'Escape') document.getElementById('cancelTextBtn').click();
  });

  canvas.addEventListener('dblclick', (event) => {
    if (state.tool !== 'select') return;
    const scr = getActiveScreenshot();
    if (!scr) return;
    const { x, y } = getCanvasCoords(event);
    for (let i = scr.edits.annotations.length - 1; i >= 0; i--) {
      const item = scr.edits.annotations[i];
      if (item.type === 'text' && hitTestAnnotation(item, x, y)) {
        state.selectedAnnotationIndex = i;
        state.editingAnnotationIndex = i;
        document.getElementById('canvasTextInput').value = item.text;
        document.getElementById('canvasTextBackground').checked = item.background !== false;
        document.getElementById('textModal').hidden = false;
        document.getElementById('canvasTextInput').focus();
        renderCanvas();
        break;
      }
    }
  });
}

function handleCropMouseDown(x, y) {
  state.isDrawing = true;
  const r = state.cropRect;
  const hit = 14;

  if (r) {
    if (Math.hypot(x - r.x, y - r.y) < hit) state.cropDragMode = 'nw';
    else if (Math.hypot(x - (r.x + r.w), y - r.y) < hit) state.cropDragMode = 'ne';
    else if (Math.hypot(x - r.x, y - (r.y + r.h)) < hit) state.cropDragMode = 'sw';
    else if (Math.hypot(x - (r.x + r.w), y - (r.y + r.h)) < hit) state.cropDragMode = 'se';
    else if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
      state.cropDragMode = 'move';
      state.cropDragOffset = { x: x - r.x, y: y - r.y };
    } else {
      state.cropDragMode = 'create';
      state.cropRect = { x, y, w: 0, h: 0 };
    }
  } else {
    state.cropDragMode = 'create';
    state.cropRect = { x, y, w: 0, h: 0 };
  }
  setActiveCropPreset('custom');
  updateCropAvailability();
}

function handleCropMouseMove(x, y) {
  const r = state.cropRect;
  if (!r) return;

  if (state.cropDragMode === 'create') {
    r.w = x - r.x;
    r.h = y - r.y;
  } else if (state.cropDragMode === 'move') {
    r.x = x - state.cropDragOffset.x;
    r.y = y - state.cropDragOffset.y;
  } else if (state.cropDragMode === 'se') {
    r.w = x - r.x;
    r.h = y - r.y;
  } else if (state.cropDragMode === 'nw') {
    r.w += r.x - x;
    r.h += r.y - y;
    r.x = x;
    r.y = y;
  } else if (state.cropDragMode === 'ne') {
    r.w = x - r.x;
    r.h += r.y - y;
    r.y = y;
  } else if (state.cropDragMode === 'sw') {
    r.w += r.x - x;
    r.x = x;
    r.h = y - r.y;
  }
  renderCanvas();
}

/* ==========================================================================
   8. SCREENSHOT COMPARISON (Side-by-Side, Slider, Overlay, Visual Pixel Diff)
   ========================================================================== */
function bindComparisonEvents() {
  const controlsToggle = document.getElementById('toggleCompareControlsBtn');
  const toolsPanel = document.getElementById('compareToolsPanel');
  const sliderContainer = document.getElementById('sliderContainer');
  let sliderPointerId = null;
  if ('ResizeObserver' in window) {
    compareLayoutObserver = new ResizeObserver(scheduleCompareAnnotationResize);
    [
      document.getElementById('compareStage'),
      document.getElementById('modeSideBySide'),
      document.getElementById('modeGrid'),
      document.getElementById('sliderContainer'),
      document.querySelector('.overlay-container'),
      document.getElementById('diffCanvas'),
    ].forEach((element) => {
      if (element) compareLayoutObserver.observe(element);
    });
  }
  toolsPanel.addEventListener('transitionend', (event) => {
    if (event.target === toolsPanel && event.propertyName === 'grid-template-rows') {
      scheduleCompareAnnotationResize();
    }
  });
  const setSliderPositionFromPointer = (event) => {
    const rect = sliderContainer.getBoundingClientRect();
    if (!rect.width) return;
    const percent = Math.max(0, Math.min(100, Math.round(((event.clientX - rect.left) / rect.width) * 100)));
    const splitRange = document.getElementById('splitRange');
    splitRange.value = String(percent);
    splitRange.dispatchEvent(new Event('input', { bubbles: true }));
  };
  sliderContainer.addEventListener('pointerdown', (event) => {
    if (state.compareMode !== 'slider') return;
    sliderPointerId = event.pointerId;
    sliderContainer.setPointerCapture(event.pointerId);
    setSliderPositionFromPointer(event);
  });
  sliderContainer.addEventListener('pointermove', (event) => {
    if (event.pointerId === sliderPointerId) setSliderPositionFromPointer(event);
  });
  const finishSliderPointer = (event) => {
    if (event.pointerId !== sliderPointerId) return;
    if (sliderContainer.hasPointerCapture(event.pointerId)) sliderContainer.releasePointerCapture(event.pointerId);
    sliderPointerId = null;
  };
  sliderContainer.addEventListener('pointerup', finishSliderPointer);
  sliderContainer.addEventListener('pointercancel', finishSliderPointer);
  document.getElementById('compareZoomOutBtn').addEventListener('click', () => setCompareZoom(state.compareZoom - 10));
  document.getElementById('compareZoomInBtn').addEventListener('click', () => setCompareZoom(state.compareZoom + 10));
  document.getElementById('compareZoomFitBtn').addEventListener('click', () => setCompareZoom(100));
  document.getElementById('compareFullscreenBtn').addEventListener('click', toggleCompareFullscreen);
  document.getElementById('compareStage').addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    setCompareZoom(state.compareZoom + (e.deltaY < 0 ? 10 : -10));
  }, { passive: false });
  window.addEventListener('pagehide', () => {
    if (!compareWorkspaceSaveTimer) return;
    clearTimeout(compareWorkspaceSaveTimer);
    compareWorkspaceSaveTimer = null;
    persistCompareWorkspace();
  });
  document.addEventListener('fullscreenchange', () => {
    const button = document.getElementById('compareFullscreenBtn');
    const isFullscreen = document.fullscreenElement?.id === 'view-compare';
    button.innerHTML = isFullscreen ? '<span aria-hidden="true">⛶</span> Exit full screen' : '<span aria-hidden="true">⛶</span> Full screen';
    scheduleCompareRender();
  });
  controlsToggle.addEventListener('click', () => {
    const isExpanded = controlsToggle.getAttribute('aria-expanded') === 'true';
    toolsPanel.classList.toggle('is-collapsed', isExpanded);
    toolsPanel.inert = isExpanded;
    toolsPanel.setAttribute('aria-hidden', String(isExpanded));
    document.querySelector('.compare-header').classList.toggle('is-controls-collapsed', isExpanded);
    controlsToggle.textContent = isExpanded ? 'Show controls' : 'Hide controls';
    controlsToggle.setAttribute('aria-expanded', String(!isExpanded));
  });

  document.querySelectorAll('[data-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-mode]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      document.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      state.compareMode = btn.dataset.mode === 'side-by-side' ? 'sidebyside' : btn.dataset.mode;
      scheduleCompareWorkspaceSave();
      renderComparisonView();
    });
  });

  COMPARE_SLOTS.forEach((slot) => {
    document.getElementById(`compareSelect${slot}`).addEventListener('change', (event) => {
      const selection = event.target.value || null;
      const screenshot = state.screenshots.find((item) => item.id === selection);
      releaseCompareObjectUrl(slot);
      state[`compareSelection${slot}`] = selection;
      state[`compareImg${slot}`] = screenshot?.img || null;
      state[`compareName${slot}`] = screenshot?.name || null;
      state[`compareBlob${slot}`] = screenshot?.sourceBlob || null;
      state.compareAnnotations = [];
      state.compareAnnotationSelectedIndex = null;
      resetCompareAnnotationHistory();
      scheduleCompareWorkspaceSave();
      renderComparisonView();
    });

    document.getElementById(`compareInput${slot}`).addEventListener('change', (event) => {
      const file = event.target.files[0];
      event.target.value = '';
      loadCompareDirect(file, slot);
    });
    document.getElementById(`compareClear${slot}`).addEventListener('click', () => clearCompareSlot(slot));

    const slotElement = document.getElementById(`compareSlot${slot}`);
    slotElement.addEventListener('dragover', (event) => {
      event.preventDefault();
      slotElement.classList.add('is-dragging');
    });
    slotElement.addEventListener('dragleave', () => slotElement.classList.remove('is-dragging'));
    slotElement.addEventListener('drop', (event) => {
      event.preventDefault();
      slotElement.classList.remove('is-dragging');
      const file = Array.from(event.dataTransfer?.files || []).find((item) =>
        ['image/png', 'image/jpeg', 'image/webp'].includes(item.type)
      );
      if (file) loadCompareDirect(file, slot);
      else showToast('Drop a PNG, JPEG, or WEBP screenshot.');
    });
  });

  document.getElementById('splitRange').addEventListener('input', (e) => {
    document.getElementById('splitRangeVal').textContent = `${e.target.value}%`;
    renderComparisonView();
  });

  document.getElementById('overlayOpacity').addEventListener('input', (e) => {
    document.getElementById('overlayOpacityVal').textContent = e.target.value + '%';
    renderComparisonView();
  });

  document.getElementById('diffThreshold').addEventListener('input', (e) => {
    document.getElementById('diffThresholdVal').textContent = e.target.value;
    renderComparisonView();
  });

  document.getElementById('compareSwapBtn').addEventListener('click', swapCompareSlots);
  bindCompareAnnotationEvents();

  window.addEventListener('resize', scheduleCompareRender);
}

function scheduleCompareAnnotationResize() {
  if (compareAnnotationResizeFrame !== null) return;
  compareAnnotationResizeFrame = requestAnimationFrame(() => {
    compareAnnotationResizeFrame = null;
    resizeCompareAnnotationCanvas();
  });
}

function scheduleCompareRender() {
  if (compareRenderFrame !== null) cancelAnimationFrame(compareRenderFrame);
  compareRenderFrame = requestAnimationFrame(() => {
    compareRenderFrame = null;
    renderComparisonView();
  });
}

function bindCompareAnnotationEvents() {
  const annotationCanvas = document.getElementById('compareAnnotationCanvas');
  const toggleButton = document.getElementById('compareAnnotateToggle');
  const toolSelect = document.getElementById('compareAnnotationTool');
  const colorInput = document.getElementById('compareAnnotationColor');
  const widthSelect = document.getElementById('compareAnnotationWidth');
  const sizeRange = document.getElementById('compareAnnotationSize');
  const textSizeRange = document.getElementById('compareTextSize');
  const textColorInput = document.getElementById('compareTextColor');
  const textWeightSelect = document.getElementById('compareTextWeight');
  const textBackgroundInput = document.getElementById('compareTextBackground');

  toggleButton.addEventListener('click', () => {
    state.compareAnnotationEnabled = !state.compareAnnotationEnabled;
    toggleButton.setAttribute('aria-pressed', String(state.compareAnnotationEnabled));
    toggleButton.classList.toggle('active', state.compareAnnotationEnabled);
    annotationCanvas.classList.toggle('is-active', state.compareAnnotationEnabled);
    annotationCanvas.classList.toggle('is-selecting', state.compareAnnotationEnabled && toolSelect.value === 'select');
    document.getElementById('compareAnnotationHint').textContent = state.compareAnnotationEnabled
      ? 'Select / Move handles all marks; drag to move or resize. Double-click text to edit.'
      : 'Annotations stay on the comparison result. Download a PNG to share.';
    toggleButton.textContent = state.compareAnnotationEnabled ? 'Stop annotating' : '✏️ Annotate result';
  });
  toolSelect.addEventListener('change', () => {
    annotationCanvas.classList.toggle('is-selecting', toolSelect.value === 'select');
    document.getElementById('compareAnnotationHint').textContent = toolSelect.value === 'select'
      ? 'Click a mark to select; drag to move or resize. Double-click text to edit.'
      : 'Draw directly over the visible comparison. Choose Select / Move to edit existing marks.';
  });

  annotationCanvas.addEventListener('pointerdown', async (event) => {
    if (!state.compareAnnotationEnabled || getCompareSelectedImages().length < 2) return;
    const point = getCompareAnnotationPoint(event, annotationCanvas);
    const tool = toolSelect.value;
    if (tool === 'select') {
      const hit = findCompareAnnotationHit(point, annotationCanvas);
      state.compareAnnotationSelectedIndex = hit?.index ?? null;
      state.compareAnnotationDrag = hit ? {
        index: hit.index,
        mode: hit.mode,
        pointIndex: hit.pointIndex,
        corner: hit.corner,
        startPoint: point,
        initialPoints: state.compareAnnotations[hit.index].points.map((item) => ({ ...item })),
        historyRecorded: false,
      } : null;
      syncCompareAnnotationControls(hit ? state.compareAnnotations[hit.index] : null);
      prepareCompareAnnotationSizeState(hit ? state.compareAnnotations[hit.index] : null, hit?.index);
      if (state.compareAnnotationDrag) annotationCanvas.setPointerCapture(event.pointerId);
      annotationCanvas.focus({ preventScroll: true });
      renderCompareAnnotations();
      return;
    }

    state.compareAnnotationSelectedIndex = null;
    prepareCompareAnnotationSizeState(null, null);
    annotationCanvas.focus({ preventScroll: true });
    if (tool === 'text') {
      const textStyle = await openCompareTextDialog({
        text: '',
        fontSize: Number(textSizeRange.value),
        textColor: textColorInput.value,
        fontWeight: Number(textWeightSelect.value),
        background: textBackgroundInput.checked,
      });
      if (textStyle) {
        recordCompareAnnotationHistory();
        state.compareAnnotations.push({
          type: 'text',
          color: colorInput.value,
          width: Number(widthSelect.value),
          points: [point],
          ...textStyle,
        });
        state.compareAnnotationSelectedIndex = state.compareAnnotations.length - 1;
        syncCompareAnnotationControls(state.compareAnnotations[state.compareAnnotationSelectedIndex]);
        prepareCompareAnnotationSizeState(state.compareAnnotations[state.compareAnnotationSelectedIndex], state.compareAnnotationSelectedIndex);
        scheduleCompareWorkspaceSave();
        renderCompareAnnotations();
      }
      return;
    }

    state.compareAnnotationDraft = {
      type: tool,
      color: colorInput.value,
      width: Number(widthSelect.value),
      points: [point],
    };
    annotationCanvas.setPointerCapture(event.pointerId);
    renderCompareAnnotations();
  });

  annotationCanvas.addEventListener('pointermove', (event) => {
    if (state.compareAnnotationDrag) {
      const point = getCompareAnnotationPoint(event, annotationCanvas);
      updateCompareAnnotationDrag(point);
      renderCompareAnnotations();
      return;
    }
    const draft = state.compareAnnotationDraft;
    if (!draft) return;
    const point = getCompareAnnotationPoint(event, annotationCanvas);
    if (draft.type === 'pen') draft.points.push(point);
    else draft.points[1] = point;
    renderCompareAnnotations();
  });

  const finishAnnotation = () => {
    if (state.compareAnnotationDrag) {
      state.compareAnnotationEditActive = false;
      state.compareAnnotationDrag = null;
      const selected = state.compareAnnotations[state.compareAnnotationSelectedIndex];
      prepareCompareAnnotationSizeState(selected, state.compareAnnotationSelectedIndex);
      scheduleCompareWorkspaceSave();
      renderCompareAnnotations();
      return;
    }
    const draft = state.compareAnnotationDraft;
    if (!draft) return;
    if (draft.points.length > 1 || draft.type === 'pen') {
      recordCompareAnnotationHistory();
      state.compareAnnotations.push(draft);
      state.compareAnnotationSelectedIndex = state.compareAnnotations.length - 1;
      syncCompareAnnotationControls(draft);
      prepareCompareAnnotationSizeState(draft, state.compareAnnotationSelectedIndex);
    }
    state.compareAnnotationDraft = null;
    scheduleCompareWorkspaceSave();
    renderCompareAnnotations();
  };
  annotationCanvas.addEventListener('pointerup', finishAnnotation);
  annotationCanvas.addEventListener('pointercancel', finishAnnotation);
  annotationCanvas.addEventListener('dblclick', (event) => {
    if (toolSelect.value !== 'select') return;
    const point = getCompareAnnotationPoint(event, annotationCanvas);
    const index = findCompareAnnotationHit(point, annotationCanvas)?.index ?? -1;
    if (index < 0 || state.compareAnnotations[index].type !== 'text') return;
    editCompareAnnotationText(index);
  });

  [colorInput, widthSelect, textSizeRange, textColorInput, textWeightSelect, textBackgroundInput]
    .forEach((control) => {
      control.addEventListener('pointerdown', beginCompareAnnotationEdit);
      control.addEventListener('keydown', beginCompareAnnotationEdit);
      control.addEventListener('input', () => {
        beginCompareAnnotationEdit();
        updateSelectedCompareAnnotation({
          color: colorInput.value,
          width: Number(widthSelect.value),
          fontSize: Number(textSizeRange.value),
          textColor: textColorInput.value,
          fontWeight: Number(textWeightSelect.value),
          background: textBackgroundInput.checked,
        });
      });
      control.addEventListener('change', () => { state.compareAnnotationEditActive = false; });
      control.addEventListener('blur', () => { state.compareAnnotationEditActive = false; });
    });
  textSizeRange.addEventListener('input', () => {
    document.getElementById('compareTextSizeValue').textContent = `${textSizeRange.value}px`;
    const index = state.compareAnnotationSelectedIndex;
    if (state.compareAnnotations[index]?.type === 'text') {
      prepareCompareAnnotationSizeState(state.compareAnnotations[index], index);
    }
  });
  document.getElementById('compareEditTextBtn').addEventListener('click', () => {
    if (state.compareAnnotationSelectedIndex !== null) {
      editCompareAnnotationText(state.compareAnnotationSelectedIndex);
    }
  });
  sizeRange.addEventListener('pointerdown', beginCompareAnnotationEdit);
  sizeRange.addEventListener('keydown', beginCompareAnnotationEdit);
  sizeRange.addEventListener('input', () => {
    beginCompareAnnotationEdit();
    updateSelectedCompareAnnotationSize(Number(sizeRange.value));
  });
  sizeRange.addEventListener('change', () => { state.compareAnnotationEditActive = false; });
  sizeRange.addEventListener('blur', () => { state.compareAnnotationEditActive = false; });
  document.addEventListener('keydown', (event) => {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
      || !['ArrowUp', 'ArrowDown'].includes(event.key)
      || !document.getElementById('view-compare').classList.contains('active')
      || (event.target instanceof Element && event.target.closest('input, select, textarea, [contenteditable="true"]'))) return;
    const annotation = state.compareAnnotations[state.compareAnnotationSelectedIndex];
    if (!annotation || sizeRange.disabled) return;

    const direction = event.key === 'ArrowUp' ? 1 : -1;
    const nextSize = Math.max(50, Math.min(200, Number(sizeRange.value) + direction * 10));
    if (nextSize === Number(sizeRange.value)) return;
    event.preventDefault();
    beginCompareAnnotationEdit();
    sizeRange.value = String(nextSize);
    updateSelectedCompareAnnotationSize(nextSize);
    state.compareAnnotationEditActive = false;
  });

  document.getElementById('compareAnnotationUndo').addEventListener('click', () => {
    undoCompareAnnotation();
  });
  document.getElementById('compareAnnotationRedo').addEventListener('click', () => {
    redoCompareAnnotation();
  });
  document.getElementById('compareAnnotationClear').addEventListener('click', () => {
    if (!state.compareAnnotations.length) return;
    recordCompareAnnotationHistory();
    state.compareAnnotations = [];
    state.compareAnnotationSelectedIndex = null;
    state.compareAnnotationEditActive = false;
    syncCompareAnnotationControls(null);
    prepareCompareAnnotationSizeState(null, null);
    scheduleCompareWorkspaceSave();
    renderCompareAnnotations();
  });
  document.getElementById('compareAnnotationExport').addEventListener('click', exportMarkedComparison);
}

function getCompareAnnotationPoint(event, annotationCanvas) {
  const rect = annotationCanvas.getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
    y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)),
  };
}

function findCompareAnnotationHit(point, annotationCanvas) {
  const ratio = window.devicePixelRatio || 1;
  const width = annotationCanvas.width / ratio;
  const height = annotationCanvas.height / ratio;
  const context = annotationCanvas.getContext('2d');
  const x = point.x * width;
  const y = point.y * height;
  const tolerance = 9;
  const selectedIndex = state.compareAnnotationSelectedIndex;

  for (let index = state.compareAnnotations.length - 1; index >= 0; index--) {
    const annotation = state.compareAnnotations[index];
    const points = annotation.points.map((item) => ({ x: item.x * width, y: item.y * height }));
    if (annotation.type === 'text') {
      const fontSize = Math.max(10, Math.min(56, (annotation.fontSize || 18) * width / 900));
      context.font = `${annotation.fontWeight || 700} ${fontSize}px sans-serif`;
      const textWidth = context.measureText(annotation.text || '').width;
      if (x >= points[0].x - 6 && x <= points[0].x + textWidth + 6
        && y >= points[0].y - fontSize - 7 && y <= points[0].y + 6) return { index, mode: 'move' };
      continue;
    }

    if (annotation.type === 'rect' && points[1]) {
      if (distanceBetween(x, y, points[0].x, points[0].y) <= tolerance) return { index, mode: 'resize-point', pointIndex: 0 };
      if (distanceBetween(x, y, points[1].x, points[1].y) <= tolerance) return { index, mode: 'resize-point', pointIndex: 1 };
      const left = Math.min(points[0].x, points[1].x);
      const right = Math.max(points[0].x, points[1].x);
      const top = Math.min(points[0].y, points[1].y);
      const bottom = Math.max(points[0].y, points[1].y);
      if (x >= left - tolerance && x <= right + tolerance && y >= top - tolerance && y <= bottom + tolerance) {
        return { index, mode: 'move' };
      }
      continue;
    }

    if (annotation.type === 'arrow' && points[1]) {
      if (distanceBetween(x, y, points[0].x, points[0].y) <= tolerance) return { index, mode: 'resize-point', pointIndex: 0 };
      if (distanceBetween(x, y, points[1].x, points[1].y) <= tolerance) return { index, mode: 'resize-point', pointIndex: 1 };
      if (distanceToSegment(x, y, points[0], points[1]) <= tolerance) return { index, mode: 'move' };
      continue;
    }

    if (annotation.type === 'pen' && points.length) {
      if (index === selectedIndex) {
        const bounds = getCompareAnnotationBounds(points);
        const corners = [
          { corner: 'nw', x: bounds.left, y: bounds.top },
          { corner: 'ne', x: bounds.right, y: bounds.top },
          { corner: 'sw', x: bounds.left, y: bounds.bottom },
          { corner: 'se', x: bounds.right, y: bounds.bottom },
        ];
        const cornerHit = corners.find((corner) => distanceBetween(x, y, corner.x, corner.y) <= tolerance);
        if (cornerHit) return { index, mode: 'resize-bounds', corner: cornerHit.corner };
      }
      const nearPath = points.length === 1
        ? distanceBetween(x, y, points[0].x, points[0].y) <= tolerance
        : points.slice(1).some((item, pointIndex) =>
          distanceToSegment(x, y, points[pointIndex], item) <= tolerance
        );
      if (nearPath) return { index, mode: 'move' };
    }
  }
  return null;
}

function distanceBetween(x1, y1, x2, y2) {
  return Math.hypot(x1 - x2, y1 - y2);
}

function distanceToSegment(x, y, start, end) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (!lengthSquared) return distanceBetween(x, y, start.x, start.y);
  const projection = Math.max(0, Math.min(1, ((x - start.x) * dx + (y - start.y) * dy) / lengthSquared));
  return distanceBetween(x, y, start.x + projection * dx, start.y + projection * dy);
}

function getCompareAnnotationBounds(points) {
  return {
    left: Math.min(...points.map((point) => point.x)),
    right: Math.max(...points.map((point) => point.x)),
    top: Math.min(...points.map((point) => point.y)),
    bottom: Math.max(...points.map((point) => point.y)),
  };
}

function updateCompareAnnotationDrag(point) {
  const drag = state.compareAnnotationDrag;
  const annotation = state.compareAnnotations[drag.index];
  if (!annotation) return;
  if (!drag.historyRecorded) {
    recordCompareAnnotationHistory();
    drag.historyRecorded = true;
  }

  if (drag.mode === 'move') {
    const offsetX = point.x - drag.startPoint.x;
    const offsetY = point.y - drag.startPoint.y;
    annotation.points = drag.initialPoints.map((item) => ({
      x: Math.max(0, Math.min(1, item.x + offsetX)),
      y: Math.max(0, Math.min(1, item.y + offsetY)),
    }));
  } else if (drag.mode === 'resize-point') {
    annotation.points[drag.pointIndex] = point;
  } else if (drag.mode === 'resize-bounds') {
    const original = getCompareAnnotationBounds(drag.initialPoints);
    const next = { ...original };
    if (drag.corner.includes('n')) next.top = point.y;
    else next.bottom = point.y;
    if (drag.corner.includes('w')) next.left = point.x;
    else next.right = point.x;
    const width = original.right - original.left || 0.000001;
    const height = original.bottom - original.top || 0.000001;
    const scaleX = (next.right - next.left) / width;
    const scaleY = (next.bottom - next.top) / height;
    annotation.points = drag.initialPoints.map((item) => ({
      x: Math.max(0, Math.min(1, next.left + (item.x - original.left) * scaleX)),
      y: Math.max(0, Math.min(1, next.top + (item.y - original.top) * scaleY)),
    }));
  }
}

function syncCompareAnnotationControls(annotation) {
  document.getElementById('compareEditTextBtn').disabled = annotation?.type !== 'text';
  if (!annotation) return;
  document.getElementById('compareAnnotationColor').value = annotation.color || '#ef4444';
  document.getElementById('compareAnnotationWidth').value = String(annotation.width || 4);
  if (annotation.type !== 'text') return;
  document.getElementById('compareTextSize').value = String(annotation.fontSize || 18);
  document.getElementById('compareTextSizeValue').textContent = `${annotation.fontSize || 18}px`;
  document.getElementById('compareTextColor').value = annotation.textColor || '#ffffff';
  document.getElementById('compareTextWeight').value = String(annotation.fontWeight || 700);
  document.getElementById('compareTextBackground').checked = annotation.background !== false;
}

function openCompareTextDialog(initialValues) {
  const modal = document.getElementById('compareTextModal');
  const textInput = document.getElementById('compareTextModalInput');
  const sizeInput = document.getElementById('compareTextModalSize');
  const sizeOutput = document.getElementById('compareTextModalSizeValue');
  const title = document.getElementById('compareTextModalTitle');
  const saveButton = document.getElementById('saveCompareTextBtn');
  const isEditing = Boolean(initialValues.text);

  textInput.value = initialValues.text || '';
  textInput.setCustomValidity('');
  sizeInput.value = String(initialValues.fontSize || 18);
  sizeOutput.textContent = `${sizeInput.value}px`;
  document.getElementById('compareTextModalColor').value = initialValues.textColor || '#ffffff';
  document.getElementById('compareTextModalWeight').value = String(initialValues.fontWeight || 700);
  document.getElementById('compareTextModalBackground').checked = initialValues.background !== false;
  title.textContent = isEditing ? 'Edit comparison text' : 'Add comparison text';
  saveButton.textContent = isEditing ? 'Save changes' : 'Add text';

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      modal.hidden = true;
      modal.removeEventListener('click', onBackdropClick);
      modal.removeEventListener('keydown', onKeyDown);
      textInput.removeEventListener('input', clearValidation);
      sizeInput.removeEventListener('input', updateSizeOutput);
      document.getElementById('closeCompareTextBtn').removeEventListener('click', cancel);
      document.getElementById('cancelCompareTextBtn').removeEventListener('click', cancel);
      saveButton.removeEventListener('click', save);
      resolve(result);
    };
    const cancel = () => finish(null);
    const save = () => {
      const text = textInput.value.trim();
      if (!text) {
        textInput.setCustomValidity('Enter text for the annotation.');
        textInput.reportValidity();
        return;
      }
      finish({
        text,
        fontSize: Number(sizeInput.value),
        textColor: document.getElementById('compareTextModalColor').value,
        fontWeight: Number(document.getElementById('compareTextModalWeight').value),
        background: document.getElementById('compareTextModalBackground').checked,
      });
    };
    const onBackdropClick = (event) => {
      if (event.target === modal) cancel();
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        cancel();
      } else if (event.key === 'Enter' && event.target === textInput) {
        event.preventDefault();
        save();
      }
    };
    const clearValidation = () => textInput.setCustomValidity('');
    const updateSizeOutput = () => {
      sizeOutput.textContent = `${sizeInput.value}px`;
    };

    modal.addEventListener('click', onBackdropClick);
    modal.addEventListener('keydown', onKeyDown);
    textInput.addEventListener('input', clearValidation);
    sizeInput.addEventListener('input', updateSizeOutput);
    document.getElementById('closeCompareTextBtn').addEventListener('click', cancel);
    document.getElementById('cancelCompareTextBtn').addEventListener('click', cancel);
    saveButton.addEventListener('click', save);
    modal.hidden = false;
    textInput.focus();
  });
}

async function editCompareAnnotationText(index) {
  const annotation = state.compareAnnotations[index];
  if (!annotation || annotation.type !== 'text') return;
  const updates = await openCompareTextDialog(annotation);
  if (!updates) return;
  recordCompareAnnotationHistory();
  Object.assign(annotation, updates);
  state.compareAnnotationSelectedIndex = index;
  syncCompareAnnotationControls(annotation);
  prepareCompareAnnotationSizeState(annotation, index);
  scheduleCompareWorkspaceSave();
  renderCompareAnnotations();
}

function updateSelectedCompareAnnotation(values) {
  const index = state.compareAnnotationSelectedIndex;
  const annotation = state.compareAnnotations[index];
  if (!annotation) return;
  annotation.color = values.color;
  annotation.width = values.width;
  if (annotation.type === 'text') {
    annotation.fontSize = values.fontSize;
    document.getElementById('compareTextSizeValue').textContent = `${values.fontSize}px`;
    annotation.textColor = values.textColor;
    annotation.fontWeight = values.fontWeight;
    annotation.background = values.background;
  }
  scheduleCompareWorkspaceSave();
  renderCompareAnnotations();
}

function prepareCompareAnnotationSizeState(annotation, index) {
  const sizeRange = document.getElementById('compareAnnotationSize');
  const canResize = Boolean(annotation);
  state.compareAnnotationSizeBase = canResize
    ? { index, points: annotation.points.map((point) => ({ ...point })), fontSize: annotation.fontSize || 18 }
    : null;
  sizeRange.value = '100';
  sizeRange.disabled = !canResize;
  document.getElementById('compareAnnotationSizeValue').textContent = '100%';
}

function updateSelectedCompareAnnotationSize(scalePercent) {
  const base = state.compareAnnotationSizeBase;
  const annotation = state.compareAnnotations[base?.index];
  if (!base || !annotation) return;

  if (annotation.type === 'text') {
    annotation.fontSize = Math.max(10, Math.min(56, Math.round(base.fontSize * scalePercent / 100)));
    document.getElementById('compareTextSize').value = String(annotation.fontSize);
    document.getElementById('compareTextSizeValue').textContent = `${annotation.fontSize}px`;
    document.getElementById('compareAnnotationSizeValue').textContent = `${scalePercent}%`;
    scheduleCompareWorkspaceSave();
    renderCompareAnnotations();
    return;
  }

  const bounds = getCompareAnnotationBounds(base.points);
  const centerX = (bounds.left + bounds.right) / 2;
  const centerY = (bounds.top + bounds.bottom) / 2;
  const scale = scalePercent / 100;
  annotation.points = base.points.map((point) => ({
    x: Math.max(0, Math.min(1, centerX + (point.x - centerX) * scale)),
    y: Math.max(0, Math.min(1, centerY + (point.y - centerY) * scale)),
  }));
  document.getElementById('compareAnnotationSizeValue').textContent = `${scalePercent}%`;
  scheduleCompareWorkspaceSave();
  renderCompareAnnotations();
}

function resizeCompareAnnotationCanvas() {
  const stage = document.getElementById('compareStage');
  const annotationCanvas = document.getElementById('compareAnnotationCanvas');
  const ready = getCompareSelectedImages().length >= 2;
  const target = ready ? getCompareAnnotationTarget() : null;
  const stageRect = stage.getBoundingClientRect();
  const targetRect = target?.getBoundingClientRect();
  const width = Math.max(1, targetRect?.width || 1);
  const height = Math.max(1, targetRect?.height || 1);
  let left = 0;
  let top = 0;
  if (targetRect) {
    left = targetRect.left - stageRect.left + stage.scrollLeft - stage.clientLeft;
    top = targetRect.top - stageRect.top + stage.scrollTop - stage.clientTop;
  }

  if (targetRect && state.compareAnnotationSpace === 'stage') {
    const style = getComputedStyle(stage);
    const oldWidth = Math.max(1, stage.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0));
    const oldHeight = Math.max(1, stage.clientHeight - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0));
    const originX = stageRect.left + stage.clientLeft + (parseFloat(style.paddingLeft) || 0);
    const originY = stageRect.top + stage.clientTop + (parseFloat(style.paddingTop) || 0);
    const targetX = targetRect.left - originX + stage.scrollLeft;
    const targetY = targetRect.top - originY + stage.scrollTop;
    state.compareAnnotations.forEach((annotation) => {
      annotation.points = annotation.points.map((point) => ({
        x: (point.x * oldWidth - targetX) / width,
        y: (point.y * oldHeight - targetY) / height,
      }));
    });
    state.compareAnnotationSpace = 'result';
    scheduleCompareWorkspaceSave();
  }

  const ratio = window.devicePixelRatio || 1;

  annotationCanvas.style.left = `${left}px`;
  annotationCanvas.style.top = `${top}px`;
  annotationCanvas.style.width = `${width}px`;
  annotationCanvas.style.height = `${height}px`;
  annotationCanvas.style.transform = 'none';
  annotationCanvas.width = Math.round(width * ratio);
  annotationCanvas.height = Math.round(height * ratio);
  const context = annotationCanvas.getContext('2d');
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  renderCompareAnnotations();
}

function getCompareAnnotationTarget() {
  if (state.compareMode === 'sidebyside') return document.getElementById('modeSideBySide');
  if (state.compareMode === 'grid') return document.getElementById('modeGrid');
  if (state.compareMode === 'slider') return document.getElementById('sliderContainer');
  if (state.compareMode === 'overlay') return document.querySelector('.overlay-container');
  return document.getElementById('diffCanvas');
}

function renderCompareAnnotations() {
  const annotationCanvas = document.getElementById('compareAnnotationCanvas');
  const context = annotationCanvas.getContext('2d');
  const ratio = window.devicePixelRatio || 1;
  const width = annotationCanvas.width / ratio;
  const height = annotationCanvas.height / ratio;
  context.clearRect(0, 0, width, height);

  [...state.compareAnnotations, ...(state.compareAnnotationDraft ? [state.compareAnnotationDraft] : [])]
    .forEach((annotation, index) => drawCompareAnnotation(
      context,
      annotation,
      width,
      height,
      index === state.compareAnnotationSelectedIndex && !state.compareAnnotationDraft,
    ));

  const ready = getCompareSelectedImages().length >= 2;
  if (!ready) state.compareAnnotationEnabled = false;
  if (state.compareAnnotationSelectedIndex === null) {
    state.compareAnnotationSizeBase = null;
    document.getElementById('compareAnnotationSize').disabled = true;
  }
  const toggleButton = document.getElementById('compareAnnotateToggle');
  toggleButton.setAttribute('aria-pressed', String(state.compareAnnotationEnabled));
  toggleButton.classList.toggle('active', state.compareAnnotationEnabled);
  toggleButton.textContent = state.compareAnnotationEnabled ? 'Stop annotating' : '✏️ Annotate result';
  annotationCanvas.classList.toggle('is-active', state.compareAnnotationEnabled);
  annotationCanvas.classList.toggle('is-selecting', state.compareAnnotationEnabled
    && document.getElementById('compareAnnotationTool').value === 'select');
  document.getElementById('compareAnnotateToggle').disabled = !ready;
  document.getElementById('compareAnnotationExport').disabled = !ready;
  document.getElementById('compareAnnotationUndo').disabled =
    state.compareAnnotations.length === 0 && state.compareAnnotationUndoStack.length === 0;
  document.getElementById('compareAnnotationRedo').disabled = state.compareAnnotationRedoStack.length === 0;
  document.getElementById('compareAnnotationClear').disabled = state.compareAnnotations.length === 0;
  annotationCanvas.hidden = !ready;
  if (!ready) {
    document.getElementById('compareAnnotationHint').textContent = 'Load at least two screenshots to annotate the visible result.';
  } else if (!state.compareAnnotationEnabled) {
    document.getElementById('compareAnnotationHint').textContent = 'Draw over the visible comparison, then download a PNG to share.';
  }
}

function drawCompareAnnotation(context, annotation, width, height, selected = false, lineScale = 1) {
  if (!annotation.points.length) return;
  const points = annotation.points.map((point) => ({ x: point.x * width, y: point.y * height }));
  const lineWidth = (annotation.width || 4) * lineScale;
  context.save();
  context.strokeStyle = annotation.color || '#ef4444';
  context.fillStyle = annotation.color || '#ef4444';
  context.lineWidth = lineWidth;
  context.lineCap = 'round';
  context.lineJoin = 'round';

  if (annotation.type === 'text') {
    const fontSize = Math.max(10, Math.min(56, (annotation.fontSize || 18) * width / 900));
    context.font = `${annotation.fontWeight || 700} ${fontSize}px sans-serif`;
    const textWidth = context.measureText(annotation.text).width;
    const textBox = {
      x: points[0].x - 5,
      y: points[0].y - fontSize - 6,
      width: textWidth + 10,
      height: fontSize + 12,
    };
    if (annotation.background !== false) context.fillRect(textBox.x, textBox.y, textBox.width, textBox.height);
    context.fillStyle = annotation.textColor || '#ffffff';
    context.fillText(annotation.text, points[0].x, points[0].y);
    if (selected) {
      context.save();
      context.strokeStyle = '#60a5fa';
      context.lineWidth = 1;
      context.setLineDash([4, 3]);
      context.strokeRect(textBox.x - 3, textBox.y - 3, textBox.width + 6, textBox.height + 6);
      context.restore();
    }
  } else if (annotation.type === 'rect' && points[1]) {
    context.strokeRect(points[0].x, points[0].y, points[1].x - points[0].x, points[1].y - points[0].y);
    if (selected) drawCompareSelection(context, points, 'rect');
  } else {
    context.beginPath();
    context.moveTo(points[0].x, points[0].y);
    if (annotation.type === 'pen') {
      points.slice(1).forEach((point) => context.lineTo(point.x, point.y));
      if (points.length === 1) context.lineTo(points[0].x + 0.1, points[0].y + 0.1);
    } else if (points[1]) {
      const end = points[1];
      context.lineTo(end.x, end.y);
      if (annotation.type === 'arrow') {
        const angle = Math.atan2(end.y - points[0].y, end.x - points[0].x);
        const head = Math.max(10, lineWidth * 3);
        context.moveTo(end.x, end.y);
        context.lineTo(end.x - head * Math.cos(angle - Math.PI / 6), end.y - head * Math.sin(angle - Math.PI / 6));
        context.moveTo(end.x, end.y);
        context.lineTo(end.x - head * Math.cos(angle + Math.PI / 6), end.y - head * Math.sin(angle + Math.PI / 6));
      }
    }
    context.stroke();
    if (selected) drawCompareSelection(context, points, annotation.type);
  }
  context.restore();
}

function drawCompareSelection(context, points, type) {
  const bounds = getCompareAnnotationBounds(points);
  const handles = type === 'pen'
    ? [
      { x: bounds.left, y: bounds.top },
      { x: bounds.right, y: bounds.top },
      { x: bounds.left, y: bounds.bottom },
      { x: bounds.right, y: bounds.bottom },
    ]
    : [points[0], points[1]].filter(Boolean);

  context.save();
  context.strokeStyle = '#60a5fa';
  context.fillStyle = '#ffffff';
  context.lineWidth = 1.5;
  context.setLineDash([4, 3]);
  if (type === 'pen' || type === 'rect') {
    context.strokeRect(
      bounds.left - (type === 'pen' ? 4 : 0),
      bounds.top - (type === 'pen' ? 4 : 0),
      Math.max(type === 'pen' ? 8 : 0, bounds.right - bounds.left + (type === 'pen' ? 8 : 0)),
      Math.max(type === 'pen' ? 8 : 0, bounds.bottom - bounds.top + (type === 'pen' ? 8 : 0)),
    );
  } else {
    context.beginPath();
    context.moveTo(points[0].x, points[0].y);
    context.lineTo(points[1].x, points[1].y);
    context.stroke();
  }
  context.setLineDash([]);
  handles.forEach((point) => {
    context.fillRect(point.x - 4, point.y - 4, 8, 8);
    context.strokeRect(point.x - 4, point.y - 4, 8, 8);
  });
  context.restore();
}

async function exportMarkedComparison() {
  const imgA = state.compareImgA;
  const imgB = state.compareImgB;
  const selectedImages = getCompareSelectedImages();
  if (selectedImages.length < 2) return;

  const annotationCanvas = document.getElementById('compareAnnotationCanvas');
  const stageRect = annotationCanvas.getBoundingClientRect();
  const designWidth = annotationCanvas.clientWidth;
  const designHeight = annotationCanvas.clientHeight;
  const isGrid = state.compareMode === 'grid';
  const portraitCount = selectedImages.filter((item) => {
    const width = item.image.naturalWidth || item.image.width;
    const height = item.image.naturalHeight || item.image.height;
    return height >= width;
  }).length;
  const portraitOutput = isGrid
    ? portraitCount >= selectedImages.length / 2
    : designHeight > designWidth;
  const output = document.createElement('canvas');
  output.width = portraitOutput ? 2160 : 3840;
  output.height = portraitOutput ? 3840 : 2160;
  const context = output.getContext('2d');
  if (!context || !designWidth || !designHeight) {
    showToast('Could not prepare the marked comparison for export.');
    return;
  }

  try {
    if (isGrid) {
      drawMarkedComparisonGrid(context, output, selectedImages, state.compareAnnotations, annotationCanvas);
    } else {
      context.fillStyle = '#090d16';
      context.fillRect(0, 0, output.width, output.height);
      const scale = Math.min(output.width / designWidth, output.height / designHeight);
      const offsetX = (output.width - designWidth * scale) / 2;
      const offsetY = (output.height - designHeight * scale) / 2;
      context.save();
      try {
        context.translate(offsetX, offsetY);
        context.scale(scale, scale);

        const destinationRect = (element) => {
          const rect = element.getBoundingClientRect();
          return {
            x: rect.left - stageRect.left,
            y: rect.top - stageRect.top,
            width: rect.width,
            height: rect.height,
          };
        };
        const drawContained = (image, element, opacity) => {
          const rect = destinationRect(element);
          const imageWidth = image.naturalWidth || image.width;
          const imageHeight = image.naturalHeight || image.height;
          const imageScale = Math.min(rect.width / imageWidth, rect.height / imageHeight);
          const width = imageWidth * imageScale;
          const height = imageHeight * imageScale;
          context.globalAlpha = opacity;
          context.drawImage(image, rect.x + (rect.width - width) / 2, rect.y + (rect.height - height) / 2, width, height);
          context.globalAlpha = 1;
        };

        if (state.compareMode === 'sidebyside') {
          drawContained(imgA, document.getElementById('sideImgA'), 1);
          drawContained(imgB, document.getElementById('sideImgB'), 1);
        } else if (state.compareMode === 'slider') {
          const imageA = document.getElementById('sliderImgA');
          const imageB = document.getElementById('sliderImgB');
          const clip = destinationRect(document.getElementById('sliderClip'));
          drawContained(imgA, imageA, 1);
          context.save();
          context.beginPath();
          context.rect(clip.x, clip.y, clip.width, clip.height);
          context.clip();
          drawContained(imgB, imageB, 1);
          context.restore();
        } else if (state.compareMode === 'overlay') {
          drawContained(imgA, document.getElementById('overlayImgA'), 1);
          drawContained(imgB, document.getElementById('overlayImgB'), Number(document.getElementById('overlayOpacity').value) / 100);
        } else {
          drawContained(document.getElementById('diffCanvas'), document.getElementById('diffCanvas'), 1);
        }

        state.compareAnnotations.forEach((annotation) => {
          drawCompareAnnotation(context, annotation, designWidth, designHeight);
        });
      } finally {
        context.restore();
      }
    }

    const blob = await canvasToBlob(output);
    downloadBlob(blob, `Compare_Annotated_${Date.now()}.png`);
    showToast('Downloaded the marked comparison as a 4K PNG.');
  } catch (error) {
    console.error('Could not export the marked comparison.', error);
    showToast('Could not export the marked comparison.');
  } finally {
    output.width = 0;
    output.height = 0;
  }
}

function drawMarkedComparisonGrid(context, output, selectedImages, annotations, annotationCanvas) {
  const width = output.width;
  const height = output.height;
  const marginX = Math.round(width * 0.052);
  const marginY = Math.max(80, Math.round(height * 0.03));
  const gapX = Math.round(width * 0.022);
  const gapY = Math.max(32, Math.round(height * 0.0125));
  const footerHeight = Math.max(56, Math.round(height * 0.025));
  const headerHeight = Math.max(150, Math.round(height * 0.075));
  const gridTop = marginY + headerHeight;
  const cardWidth = (width - marginX * 2 - gapX) / 2;
  const cardHeight = (height - gridTop - marginY - footerHeight - gapY) / 2;
  const cardPadding = Math.max(28, Math.round(width * 0.014));
  const labelHeight = Math.max(86, Math.round(cardHeight * 0.11));
  const background = context.createLinearGradient(0, 0, width, height);
  background.addColorStop(0, '#070b14');
  background.addColorStop(1, '#101a2b');
  context.fillStyle = background;
  context.fillRect(0, 0, width, height);

  context.fillStyle = '#3b82f6';
  drawExportRoundedRect(context, marginX, marginY + 4, 14, headerHeight - 28, 7);
  context.fill();
  context.textAlign = 'left';
  context.textBaseline = 'alphabetic';
  context.fillStyle = '#f8fafc';
  context.font = `700 ${Math.round(width * 0.024)}px "Segoe UI", Arial, sans-serif`;
  context.fillText('SCREENSHOT COMPARISON', marginX + 42, marginY + Math.round(headerHeight * 0.48));
  context.fillStyle = '#9fb0c8';
  context.font = `500 ${Math.round(width * 0.012)}px "Segoe UI", Arial, sans-serif`;
  context.fillText(`${selectedImages.length} PHOTOS  ·  MARKED REVIEW  ·  4K`, marginX + 44, marginY + Math.round(headerHeight * 0.78));

  const stageRect = annotationCanvas.getBoundingClientRect();
  const sourceRects = selectedImages.map((item) => {
    const rect = document.getElementById(`gridImg${item.slot}`).getBoundingClientRect();
    return {
      slot: item.slot,
      x: rect.left - stageRect.left,
      y: rect.top - stageRect.top,
      width: rect.width,
      height: rect.height,
    };
  });
  const imageTargets = [];

  selectedImages.forEach((item, index) => {
    const row = Math.floor(index / 2);
    let column = index % 2;
    if (selectedImages.length === 3 && index === 2) column = 0.5;
    const cardX = marginX + column * (cardWidth + gapX);
    const cardY = gridTop + row * (cardHeight + gapY);
    const radius = Math.max(20, Math.round(width * 0.012));

    context.save();
    context.shadowColor = 'rgba(0, 0, 0, 0.36)';
    context.shadowBlur = Math.round(width * 0.012);
    context.shadowOffsetY = Math.round(width * 0.004);
    drawExportRoundedRect(context, cardX, cardY, cardWidth, cardHeight, radius);
    context.fillStyle = '#111c2c';
    context.fill();
    context.restore();
    drawExportRoundedRect(context, cardX, cardY, cardWidth, cardHeight, radius);
    context.lineWidth = Math.max(2, Math.round(width * 0.001));
    context.strokeStyle = '#26364c';
    context.stroke();

    const badgeHeight = Math.round(labelHeight * 0.66);
    const badgeWidth = Math.max(86, Math.round(cardWidth * 0.1));
    const badgeX = cardX + cardPadding;
    const badgeY = cardY + Math.round((labelHeight - badgeHeight) / 2);
    drawExportRoundedRect(context, badgeX, badgeY, badgeWidth, badgeHeight, Math.round(badgeHeight / 2));
    context.fillStyle = '#1d4ed8';
    context.fill();
    context.fillStyle = '#ffffff';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.font = `700 ${Math.round(badgeHeight * 0.38)}px "Segoe UI", Arial, sans-serif`;
    context.fillText(String(index + 1).padStart(2, '0'), badgeX + badgeWidth / 2, badgeY + badgeHeight / 2);

    const imageWidth = item.image.naturalWidth || item.image.width;
    const imageHeight = item.image.naturalHeight || item.image.height;
    const titleX = badgeX + badgeWidth + cardPadding;
    const headerCenterY = cardY + labelHeight / 2;
    context.textAlign = 'left';
    context.fillStyle = '#f8fafc';
    context.font = `700 ${Math.round(labelHeight * 0.25)}px "Segoe UI", Arial, sans-serif`;
    context.fillText(`PHOTO ${index + 1}`, titleX, headerCenterY - Math.round(labelHeight * 0.08));
    context.fillStyle = '#9fb0c8';
    context.font = `500 ${Math.round(labelHeight * 0.15)}px "Segoe UI", Arial, sans-serif`;
    context.fillText(`Slot ${item.slot}`, titleX, headerCenterY + Math.round(labelHeight * 0.2));
    context.textAlign = 'right';
    context.font = `500 ${Math.round(labelHeight * 0.17)}px "Segoe UI", Arial, sans-serif`;
    context.fillText(`${imageWidth} × ${imageHeight}`, cardX + cardWidth - cardPadding, headerCenterY);

    const frame = {
      x: cardX + cardPadding,
      y: cardY + labelHeight,
      width: cardWidth - cardPadding * 2,
      height: cardHeight - labelHeight - cardPadding,
    };
    drawExportRoundedRect(context, frame.x, frame.y, frame.width, frame.height, Math.max(12, Math.round(width * 0.006)));
    context.fillStyle = '#080d17';
    context.fill();
    const imageScale = Math.min(frame.width / imageWidth, frame.height / imageHeight);
    const drawnImage = {
      x: frame.x + (frame.width - imageWidth * imageScale) / 2,
      y: frame.y + (frame.height - imageHeight * imageScale) / 2,
      width: imageWidth * imageScale,
      height: imageHeight * imageScale,
    };
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(item.image, drawnImage.x, drawnImage.y, drawnImage.width, drawnImage.height);
    imageTargets.push({ source: sourceRects[index], target: drawnImage });
  });

  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = '#718198';
  context.font = `500 ${Math.max(22, Math.round(width * 0.01))}px "Segoe UI", Arial, sans-serif`;
  context.fillText('MARKED COMPARE  ·  EXPORTED IN 4K', width / 2, height - marginY / 2);

  annotations.forEach((annotation) => {
    const targetsForPoints = annotation.points.map((point) => {
      const x = point.x * annotationCanvas.clientWidth;
      const y = point.y * annotationCanvas.clientHeight;
      let nearestIndex = 0;
      let nearestDistance = Infinity;
      imageTargets.forEach(({ source }, index) => {
        const dx = Math.max(source.x - x, 0, x - source.x - source.width);
        const dy = Math.max(source.y - y, 0, y - source.y - source.height);
        const distance = dx * dx + dy * dy;
        if (distance < nearestDistance) {
          nearestDistance = distance;
          nearestIndex = index;
        }
      });
      return { x, y, targetIndex: nearestIndex };
    });
    const primaryTarget = imageTargets[targetsForPoints[0]?.targetIndex ?? 0];
    if (!primaryTarget || !primaryTarget.source.width || !primaryTarget.source.height) return;
    const points = targetsForPoints.map(({ x, y, targetIndex }) => {
      const { source, target } = imageTargets[targetIndex];
      const relativeX = Math.max(0, Math.min(1, (x - source.x) / source.width));
      const relativeY = Math.max(0, Math.min(1, (y - source.y) / source.height));
      return {
        x: (target.x + relativeX * target.width) / width,
        y: (target.y + relativeY * target.height) / height,
      };
    });
    const outputAnnotation = { ...annotation, points };
    const lineScale = primaryTarget.target.width / primaryTarget.source.width;
    drawCompareAnnotation(context, outputAnnotation, width, height, false, lineScale);
  });
}

function drawExportRoundedRect(context, x, y, width, height, radius) {
  const corner = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + corner, y);
  context.lineTo(x + width - corner, y);
  context.quadraticCurveTo(x + width, y, x + width, y + corner);
  context.lineTo(x + width, y + height - corner);
  context.quadraticCurveTo(x + width, y + height, x + width - corner, y + height);
  context.lineTo(x + corner, y + height);
  context.quadraticCurveTo(x, y + height, x, y + height - corner);
  context.lineTo(x, y + corner);
  context.quadraticCurveTo(x, y, x + corner, y);
  context.closePath();
}

function clearCompareSlot(slot) {
  if (!COMPARE_SLOTS.includes(slot)) return;
  releaseCompareObjectUrl(slot);
  state[`compareImg${slot}`] = null;
  state[`compareSelection${slot}`] = null;
  state[`compareName${slot}`] = null;
  state[`compareBlob${slot}`] = null;
  state.compareAnnotations = [];
  state.compareAnnotationSelectedIndex = null;
  resetCompareAnnotationHistory();
  document.getElementById(`compareSelect${slot}`).value = '';
  scheduleCompareWorkspaceSave();
  renderComparisonView();
}

function swapCompareSlots() {
  [state.compareImgA, state.compareImgB] = [state.compareImgB, state.compareImgA];
  [state.compareUrlA, state.compareUrlB] = [state.compareUrlB, state.compareUrlA];
  [state.compareSelectionA, state.compareSelectionB] = [state.compareSelectionB, state.compareSelectionA];
  [state.compareNameA, state.compareNameB] = [state.compareNameB, state.compareNameA];
  [state.compareBlobA, state.compareBlobB] = [state.compareBlobB, state.compareBlobA];
  document.getElementById('compareSelectA').value = state.compareSelectionA || '';
  document.getElementById('compareSelectB').value = state.compareSelectionB || '';
  scheduleCompareWorkspaceSave();
  renderComparisonView();
}

function setCompareZoom(value) {
  state.compareZoom = Math.max(50, Math.min(300, value));
  document.getElementById('compareZoomLabel').textContent = `${state.compareZoom}%`;
  const scale = state.compareZoom / 100;
  ['modeSideBySide', 'modeGrid', 'modeSlider', 'modeOverlay', 'modeDiff'].forEach((id) => {
    const element = document.getElementById(id);
    if (element) {
      element.style.transform = `scale(${scale})`;
      element.style.transformOrigin = 'top center';
    }
  });
  resizeCompareAnnotationCanvas();
}

async function toggleCompareFullscreen() {
  const compareView = document.getElementById('view-compare');
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await compareView.requestFullscreen();
    }
  } catch (error) {
    console.error('Could not change Compare UI fullscreen mode.', error);
    showToast('Full screen is not available in this browser.');
  }
}

function getComparisonFrameSize(imgA, imgB) {
  const width = Math.max(imgA.naturalWidth, imgB.naturalWidth);
  const height = Math.max(imgA.naturalHeight, imgB.naturalHeight);
  const stage = document.getElementById('compareStage');
  const maxWidth = Math.max(1, Math.min(900, stage.clientWidth - 40));
  const maxHeight = 540;
  const scale = Math.min(maxWidth / width, maxHeight / height);
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

function loadCompareDirect(file, slot) {
  if (!file) return;
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    showToast('Choose a PNG, JPEG, or WEBP screenshot.');
    return;
  }
  const imageUrl = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    releaseCompareObjectUrl(slot);
    state.compareAnnotations = [];
    state.compareAnnotationSelectedIndex = null;
    resetCompareAnnotationHistory();
    state[`compareUrl${slot}`] = imageUrl;
    state[`compareImg${slot}`] = img;
    state[`compareSelection${slot}`] = null;
    state[`compareName${slot}`] = file.name;
    state[`compareBlob${slot}`] = file;
    document.getElementById(`compareSelect${slot}`).value = '';
    scheduleCompareWorkspaceSave();
    renderComparisonView();
  };
  img.onerror = () => {
    URL.revokeObjectURL(imageUrl);
    showToast(`Could not load "${file.name}" as an image.`);
  };
  img.src = imageUrl;
}

function handlePastedCompareImages(blobs) {
  if (!blobs.length) return;
  const files = blobs.slice(0, COMPARE_SLOTS.length);
  const emptySlots = COMPARE_SLOTS.filter((slot) => !state[`compareImg${slot}`]);
  const firstSlot = emptySlots[0] || (COMPARE_SLOTS.includes(state.comparePasteSlot) ? state.comparePasteSlot : 'A');
  const startIndex = COMPARE_SLOTS.indexOf(firstSlot);
  const replacementOrder = COMPARE_SLOTS.slice(startIndex).concat(COMPARE_SLOTS.slice(0, startIndex));
  const assignmentOrder = emptySlots.concat(replacementOrder.filter((slot) => !emptySlots.includes(slot)));
  const slots = files.map((_, index) => assignmentOrder[index]);

  files.forEach((blob, index) => {
    const slot = slots[index];
    const extension = blob.type === 'image/jpeg' ? 'jpg'
      : blob.type === 'image/webp' ? 'webp'
      : 'png';
    const file = new File([blob], `Pasted ${slot} ${new Date().toLocaleTimeString().replace(/[/:]/g, '-')}.${extension}`, {
      type: blob.type,
    });
    loadCompareDirect(file, slot);
  });

  const lastSlotIndex = COMPARE_SLOTS.indexOf(slots[slots.length - 1]);
  state.comparePasteSlot = COMPARE_SLOTS[(lastSlotIndex + 1) % COMPARE_SLOTS.length];
  if (blobs.length > files.length) showToast('Only the first four pasted images were added.');
  else showToast(`Pasted ${files.length} image${files.length === 1 ? '' : 's'} into slots ${slots.join(', ')}.`);
}

function releaseCompareObjectUrl(slot) {
  const key = `compareUrl${slot}`;
  if (!state[key]) return;
  URL.revokeObjectURL(state[key]);
  state[key] = null;
}

function syncCompareSelectors() {
  COMPARE_SLOTS.forEach((slot) => {
    const selector = document.getElementById(`compareSelect${slot}`);
    const previousSelection = state[`compareSelection${slot}`];
    selector.innerHTML = '<option value="">Choose uploaded image</option>';
    state.screenshots.forEach((screenshot) => selector.add(new Option(screenshot.name, screenshot.id)));

    const screenshot = state.screenshots.find((item) => item.id === previousSelection);
    if (previousSelection) {
      state[`compareSelection${slot}`] = screenshot?.id || null;
      if (screenshot) {
        releaseCompareObjectUrl(slot);
        state[`compareImg${slot}`] = screenshot.img;
        state[`compareName${slot}`] = screenshot.name;
        state[`compareBlob${slot}`] = screenshot.sourceBlob || null;
      }
    }
    selector.value = state[`compareSelection${slot}`] || '';
  });
  renderComparisonView();
}

function updateCompareSlotStatus(slot, image, name) {
  const status = document.getElementById(`compareStatus${slot}`);
  const info = document.getElementById(`compareInfo${slot}`);
  const clearButton = document.getElementById(`compareClear${slot}`);
  const selected = Boolean(image);
  const emptyLabel = slot === 'A' ? 'baseline' : slot === 'B' ? 'target' : 'photo';
  status.textContent = selected ? 'Ready' : 'Waiting for image';
  status.classList.toggle('is-loaded', selected);
  info.textContent = selected
    ? `${name || 'Screenshot'} · ${image.naturalWidth} × ${image.naturalHeight} px`
    : `No ${emptyLabel} selected`;
  clearButton.disabled = !selected;
}

function getCompareSelectedImages() {
  return COMPARE_SLOTS
    .map((slot) => ({
      slot,
      image: state[`compareImg${slot}`],
      name: state[`compareName${slot}`],
    }))
    .filter((item) => item.image);
}

function renderCompareGrid(selectedImages) {
  COMPARE_SLOTS.forEach((slot) => {
    const pane = document.getElementById(`gridPane${slot}`);
    const imageElement = document.getElementById(`gridImg${slot}`);
    const resolution = document.getElementById(`gridResolution${slot}`);
    const item = selectedImages.find((selected) => selected.slot === slot);
    pane.hidden = !item;
    if (!item) return;
    setCompareImageSource(imageElement.id, item.image.src);
    resolution.textContent = `${item.name || 'Screenshot'} · ${item.image.naturalWidth} × ${item.image.naturalHeight}`;
  });
}

function renderComparisonView() {
  const imgA = state.compareImgA;
  const imgB = state.compareImgB;
  const selectedImages = getCompareSelectedImages();
  const pairReady = Boolean(imgA && imgB);
  if (selectedImages.length > 2 || (!pairReady && selectedImages.length >= 2)) {
    state.compareMode = 'grid';
  } else if (pairReady && state.compareMode === 'grid') {
    state.compareMode = 'sidebyside';
  } else if (selectedImages.length < 2 && state.compareMode === 'grid') {
    state.compareMode = 'sidebyside';
  }
  const gridMode = state.compareMode === 'grid';
  const empty = document.getElementById('compareEmpty');
  const side = document.getElementById('modeSideBySide');
  const slider = document.getElementById('modeSlider');
  const overlay = document.getElementById('modeOverlay');
  const diff = document.getElementById('modeDiff');
  const grid = document.getElementById('modeGrid');
  const compareControls = document.getElementById('compareControls');
  const overlayControl = document.getElementById('overlayControl');
  const diffControl = document.getElementById('diffControl');
  const smartSummary = document.getElementById('smartCompareSummary');

  COMPARE_SLOTS.forEach((slot) =>
    updateCompareSlotStatus(slot, state[`compareImg${slot}`], state[`compareName${slot}`])
  );
  document.getElementById('compareSwapBtn').disabled = !pairReady;
  document.querySelectorAll('[data-mode]').forEach((button) => {
    const isGridButton = button.dataset.mode === 'grid';
    button.hidden = isGridButton
      ? !(selectedImages.length > 2 || (!pairReady && selectedImages.length >= 2))
      : !pairReady || selectedImages.length > 2;
    button.classList.toggle('active', button.dataset.mode === (state.compareMode === 'sidebyside' ? 'side-by-side' : state.compareMode));
    button.setAttribute('aria-pressed', String(button.classList.contains('active')));
  });
  empty.hidden = selectedImages.length >= 2;
  const emptyHint = document.getElementById('compareEmptyHint');
  if (!selectedImages.length) {
    emptyHint.textContent = 'Add screenshots above to start your comparison.';
  } else if (selectedImages.length === 1) {
    emptyHint.textContent = 'One photo is ready. Add at least one more photo to compare.';
  }
  side.hidden = true;
  slider.hidden = true;
  overlay.hidden = true;
  diff.hidden = true;
  grid.hidden = !gridMode;
  compareControls.hidden = !pairReady || (state.compareMode !== 'overlay' && state.compareMode !== 'diff' && state.compareMode !== 'smart');
  overlayControl.hidden = !pairReady || state.compareMode !== 'overlay';
  diffControl.hidden = !pairReady || (state.compareMode !== 'diff' && state.compareMode !== 'smart');
  if (smartSummary) smartSummary.hidden = state.compareMode !== 'smart';
  if (gridMode && selectedImages.length >= 2) {
    renderCompareGrid(selectedImages);
    resizeCompareAnnotationCanvas();
    return;
  }
  if (!pairReady) {
    resizeCompareAnnotationCanvas();
    return;
  }

  const sourceA = imgA.src;
  const sourceB = imgB.src;
  if (state.compareMode === 'sidebyside') {
    side.hidden = false;
    setCompareImageSource('sideImgA', sourceA);
    setCompareImageSource('sideImgB', sourceB);
    document.getElementById('sideResolutionA').textContent = `${imgA.naturalWidth} × ${imgA.naturalHeight}`;
    document.getElementById('sideResolutionB').textContent = `${imgB.naturalWidth} × ${imgB.naturalHeight}`;
  } else if (state.compareMode === 'slider') {
    slider.hidden = false;
    const sliderContainer = document.getElementById('sliderContainer');
    const sliderClip = document.getElementById('sliderClip');
    const sliderImgA = document.getElementById('sliderImgA');
    const sliderImgB = document.getElementById('sliderImgB');
    const frame = getComparisonFrameSize(imgA, imgB);
    sliderContainer.style.width = `${frame.width}px`;
    sliderContainer.style.height = `${frame.height}px`;
    setCompareImageSource('sliderImgA', sourceA);
    setCompareImageSource('sliderImgB', sourceB);
    sliderImgB.style.width = `${frame.width}px`;
    sliderImgB.style.height = `${frame.height}px`;
    const split = Number(document.getElementById('splitRange').value);
    sliderClip.style.width = `${split}%`;
    document.getElementById('sliderDivider').style.left = `${split}%`;
  } else if (state.compareMode === 'overlay') {
    overlay.hidden = false;
    const overlayContainer = document.querySelector('.overlay-container');
    const frame = getComparisonFrameSize(imgA, imgB);
    overlayContainer.style.width = `${frame.width}px`;
    overlayContainer.style.height = `${frame.height}px`;
    setCompareImageSource('overlayImgA', sourceA);
    setCompareImageSource('overlayImgB', sourceB);
    document.getElementById('overlayImgB').style.opacity = Number(document.getElementById('overlayOpacity').value) / 100;
  } else {
    diff.hidden = false;
    const scale = Math.min(1, 1600 / Math.max(imgA.naturalWidth, imgA.naturalHeight, imgB.naturalWidth, imgB.naturalHeight));
    const W = Math.max(1, Math.round(Math.max(imgA.naturalWidth, imgB.naturalWidth) * scale));
    const H = Math.max(1, Math.round(Math.max(imgA.naturalHeight, imgB.naturalHeight) * scale));
    const diffCanvas = document.getElementById('diffCanvas');
    diffCanvas.width = W;
    diffCanvas.height = H;
    const diffCtx = diffCanvas.getContext('2d', { willReadFrequently: true });
    const sourceCanvas = document.createElement('canvas');
    sourceCanvas.width = W;
    sourceCanvas.height = H;
    const sourceCtx = sourceCanvas.getContext('2d', { willReadFrequently: true });
    sourceCtx.drawImage(imgA, 0, 0, Math.max(1, Math.round(imgA.naturalWidth * scale)), Math.max(1, Math.round(imgA.naturalHeight * scale)));
    const dataA = sourceCtx.getImageData(0, 0, W, H).data;
    sourceCtx.clearRect(0, 0, W, H);
    sourceCtx.drawImage(imgB, 0, 0, Math.max(1, Math.round(imgB.naturalWidth * scale)), Math.max(1, Math.round(imgB.naturalHeight * scale)));
    const dataB = sourceCtx.getImageData(0, 0, W, H).data;
    const output = diffCtx.createImageData(W, H);
    const threshold = Number(document.getElementById('diffThreshold').value);
    let differingPixels = 0;
    let minX = W;
    let minY = H;
    let maxX = 0;
    let maxY = 0;

    for (let i = 0; i < dataA.length; i += 4) {
      const delta = (Math.abs(dataA[i] - dataB[i]) + Math.abs(dataA[i + 1] - dataB[i + 1]) + Math.abs(dataA[i + 2] - dataB[i + 2])) / 3;
      const alphaDelta = Math.abs(dataA[i + 3] - dataB[i + 3]);
      if (delta > threshold || alphaDelta > threshold) {
        differingPixels++;
        const pixelIndex = i / 4;
        const x = pixelIndex % W;
        const y = Math.floor(pixelIndex / W);
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
        output.data[i] = 239;
        output.data[i + 1] = 68;
        output.data[i + 2] = 68;
      } else {
        output.data[i] = dataA[i] * 0.45;
        output.data[i + 1] = dataA[i + 1] * 0.45;
        output.data[i + 2] = dataA[i + 2] * 0.45;
      }
      output.data[i + 3] = 255;
    }

    diffCtx.putImageData(output, 0, 0);
    sourceCanvas.width = 0;
    sourceCanvas.height = 0;
    document.getElementById('diffStatBadge').textContent =
      `Difference: ${((differingPixels / (W * H)) * 100).toFixed(2)}%`;
    if (state.compareMode === 'smart') {
      const percent = (differingPixels / (W * H)) * 100;
      const dimensionsMatch = imgA.naturalWidth === imgB.naturalWidth && imgA.naturalHeight === imgB.naturalHeight;
      const status = percent < 0.5 ? 'Looks visually consistent'
        : percent < 5 ? 'Minor visual differences detected'
        : 'Significant visual differences detected';
      document.getElementById('smartSummaryStatus').textContent = status;
      document.getElementById('smartDiffPercent').textContent = `${percent.toFixed(2)}%`;
      document.getElementById('smartDimensionStatus').textContent = dimensionsMatch ? 'Exact match' : 'Rescaled for analysis';
      document.getElementById('smartChangedArea').textContent = differingPixels
        ? `${Math.max(1, maxX - minX + 1)} × ${Math.max(1, maxY - minY + 1)} px`
        : 'None';
    }
  }
  resizeCompareAnnotationCanvas();
}

function setCompareImageSource(id, source) {
  const image = document.getElementById(id);
  if (image.getAttribute('src') !== source) image.src = source;
}

/* ==========================================================================
   9. QA BUG ANNOTATION & TRACKER
   ========================================================================== */
function suggestNextBugId() {
  const num = state.bugs.length + 1;
  document.getElementById('bugId').value = `BUG-${String(num).padStart(3, '0')}`;
}

function updateBugCountBadge() {
  document.getElementById('bugCountBadge').textContent = state.bugs.length;
}

function bindBugForm() {
  document.getElementById('bugForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const scr = getActiveScreenshot();
    const form = e.currentTarget;

    let snapshotDataUrl = '';
    if (scr) {
      const snapCanvas = document.createElement('canvas');
      const snapCtx = snapCanvas.getContext('2d');
      const scale = Math.min(1, 960 / Math.max(scr.width, scr.height));
      try {
        renderCanvas(snapCtx, snapCanvas, false, scale);
        const snapshotBlob = await canvasToBlob(snapCanvas, 0.72, 'image/jpeg');
        snapshotDataUrl = await blobToDataUrl(snapshotBlob);
        snapCanvas.width = 0;
        snapCanvas.height = 0;
      } catch (error) {
        console.error('Could not create the bug report screenshot.', error);
        showToast('Could not attach the screenshot. Try a smaller image.');
        return;
      }
    }

    const bugEntry = {
      uid: 'b_' + Date.now(),
      bugId: document.getElementById('bugId').value.trim(),
      title: document.getElementById('bugTitle').value.trim(),
      expected: document.getElementById('bugExpected').value.trim(),
      actual: document.getElementById('bugActual').value.trim(),
      severity: document.getElementById('bugSeverity').value,
      platform: document.getElementById('bugPlatform').value,
      screenName: document.getElementById('bugScreen').value.trim(),
      description: document.getElementById('bugDescription').value.trim(),
      status: document.getElementById('bugStatus').value,
      timestamp: new Date().toLocaleString(),
      screenshot: snapshotDataUrl,
    };

    state.deleteUndoStack = [];
    state.deleteRedoStack = [];
    state.bugs.unshift(bugEntry);
    saveBugsToStorage();
    renderBugTable();
    renderReportPreview();

    form.reset();
    suggestNextBugId();
    alert(`Bug ${bugEntry.bugId} attached and saved to QA Report.`);
  });

  document.getElementById('filterSeverity').addEventListener('change', renderBugTable);
  document.getElementById('filterStatus').addEventListener('change', renderBugTable);
  document.getElementById('filterPlatform').addEventListener('change', renderBugTable);
  document.getElementById('filterSearch').addEventListener('input', renderBugTable);
  document.getElementById('reviewOpenBugsBtn').addEventListener('click', () => {
    document.getElementById('filterSeverity').value = 'ALL';
    document.getElementById('filterStatus').value = 'OPEN';
    document.getElementById('filterPlatform').value = 'ALL';
    document.getElementById('filterSearch').value = '';
    renderBugTable();
  });
  document.getElementById('clearAllBugsBtn').addEventListener('click', () => {
    if (!state.bugs.length) return;
    if (!confirm('Delete all logged QA bugs?')) return;
    recordDeleteAction({ type: 'bugs', bugs: state.bugs.slice() });
    state.bugs = [];
    saveBugsToStorage();
    renderBugTable();
    renderReportPreview();
    suggestNextBugId();
  });
}

function renderBugTable() {
  const container = document.getElementById('reportList');
  const severity = document.getElementById('filterSeverity').value;
  const status = document.getElementById('filterStatus').value;
  const platform = document.getElementById('filterPlatform').value;
  const query = document.getElementById('filterSearch').value.trim().toLowerCase();
  const filtered = state.bugs.filter((bug) => {
    const matchesSeverity = severity === 'ALL'
      || (severity === 'HIGH_RISK' ? ['Critical', 'High'].includes(bug.severity) : bug.severity === severity);
    const matchesStatus = status === 'ALL'
      || (status === 'OPEN' ? (bug.status || 'Open') !== 'Resolved' : (bug.status || 'Open') === status);
    const matchesPlatform = platform === 'ALL' || bug.platform === platform;
    const text = [bug.bugId, bug.title, bug.screenName, bug.description].join(' ').toLowerCase();
    return matchesSeverity && matchesStatus && matchesPlatform && (!query || text.includes(query));
  });
  container.replaceChildren();
  document.getElementById('reportResultCount').textContent =
    `${filtered.length} ${filtered.length === 1 ? 'defect' : 'defects'}${filtered.length !== state.bugs.length ? ` · ${state.bugs.length} total` : ''}`;

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-stage';
    empty.innerHTML = '<div class="empty-stage-icon">📋</div><h3>No matching bugs</h3><p>Log a defect from the Editor or adjust the filters.</p>';
    container.appendChild(empty);
    return;
  }

  filtered.forEach((bug) => {
    const card = document.createElement('article');
    card.className = 'report-bug-card';
    const image = bug.screenshot ? `<img src="${bug.screenshot}" alt="Screenshot for ${escapeHtml(bug.bugId)}" />` : '<div class="report-no-image">No Screenshot</div>';
    card.innerHTML = `
      <div class="report-bug-image">${image}</div>
      <div class="report-bug-content">
        <div class="report-bug-title">
          <div><span class="report-bug-id">${escapeHtml(bug.bugId)}</span><strong>${escapeHtml(bug.title)}</strong></div>
          <div class="report-bug-badges">
            <span class="sev-badge sev-${escapeHtml(bug.severity)}">${escapeHtml(bug.severity)}</span>
            <span class="report-status-badge status-${escapeHtml((bug.status || 'Open').replace(/\s+/g, '-'))}">${escapeHtml(bug.status || 'Open')}</span>
          </div>
        </div>
        <div class="report-bug-meta"><span>${escapeHtml(bug.platform || 'Platform not set')}</span><span>${escapeHtml(bug.screenName || 'Screen not set')}</span><time>${escapeHtml(bug.timestamp || '')}</time></div>
        <div class="report-result-pair">
          <p><strong>Expected</strong>${escapeHtml(bug.expected || '—')}</p>
          <p><strong>Actual</strong>${escapeHtml(bug.actual || '—')}</p>
        </div>
        ${bug.description ? `<p class="report-notes"><strong>Notes</strong>${escapeHtml(bug.description)}</p>` : ''}
        <div class="report-bug-actions">
          <label>Status
            <select class="select-sm status-updater" data-uid="${escapeHtml(bug.uid)}">
              ${['Open', 'In Progress', 'Retest', 'Resolved'].map((status) => `<option${bug.status === status ? ' selected' : ''}>${status}</option>`).join('')}
            </select>
          </label>
          <button type="button" class="btn btn-xs btn-danger-ghost delete-bug-btn" data-uid="${escapeHtml(bug.uid)}">Delete</button>
        </div>
      </div>
    `;
    container.appendChild(card);
  });

  document.querySelectorAll('.status-updater').forEach((sel) => {
    sel.addEventListener('change', (e) => {
      const target = state.bugs.find((b) => b.uid === e.target.dataset.uid);
      if (target) {
        target.status = e.target.value;
        saveBugsToStorage();
        renderBugTable();
        renderReportPreview();
      }
    });
  });

  document.querySelectorAll('.delete-bug-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const index = state.bugs.findIndex((bug) => bug.uid === e.currentTarget.dataset.uid);
      if (index < 0) return;
      recordDeleteAction({ type: 'bug', bug: state.bugs[index], index });
      state.bugs.splice(index, 1);
      saveBugsToStorage();
      renderBugTable();
      renderReportPreview();
      suggestNextBugId();
    });
  });
}

/* ==========================================================================
   10. QA REPORT PREVIEW & EXPORT (JSON & PDF)
   ========================================================================== */
function renderReportPreview() {
  const openBugs = state.bugs.filter((bug) => (bug.status || 'Open') !== 'Resolved');
  const openBlockers = openBugs.filter((bug) => ['Critical', 'High'].includes(bug.severity));
  const inProgress = state.bugs.filter((bug) => bug.status === 'In Progress');
  const resolved = state.bugs.filter((bug) => bug.status === 'Resolved');
  document.getElementById('statTotal').textContent = state.bugs.length;
  document.getElementById('statHigh').textContent = openBlockers.length;
  document.getElementById('statProgress').textContent = inProgress.length;
  document.getElementById('statResolved').textContent = resolved.length;

  const title = document.getElementById('smartReportTitle');
  const detail = document.getElementById('smartReportDetail');
  const status = document.getElementById('smartReportStatus');
  const facts = document.getElementById('smartReportFacts');
  const reviewButton = document.getElementById('reviewOpenBugsBtn');
  const hotspotCounts = new Map();
  openBugs.forEach((bug) => {
    const screen = (bug.screenName || '').trim();
    if (screen) hotspotCounts.set(screen, (hotspotCounts.get(screen) || 0) + 1);
  });
  const hotspot = [...hotspotCounts.entries()].sort((a, b) => b[1] - a[1])[0];

  if (!state.bugs.length) {
    title.textContent = 'No defects logged yet';
    detail.textContent = 'Log defects to see release risk and suggested next steps here.';
    status.textContent = 'No data';
    status.className = 'smart-report-status';
    facts.replaceChildren();
    reviewButton.disabled = true;
    return;
  }

  if (openBlockers.length) {
    title.textContent = `${openBlockers.length} open ${openBlockers.length === 1 ? 'blocker needs' : 'blockers need'} attention`;
    detail.textContent = 'Prioritize open Critical and High defects, then retest fixes before marking them resolved.';
    status.textContent = 'Attention needed';
    status.className = 'smart-report-status is-risk';
  } else if (openBugs.length) {
    title.textContent = `${openBugs.length} open ${openBugs.length === 1 ? 'defect' : 'defects'} to follow up`;
    detail.textContent = 'No unresolved Critical or High defects. Review remaining items and confirm fixes during retest.';
    status.textContent = 'Follow up';
    status.className = 'smart-report-status is-watch';
  } else {
    title.textContent = 'All logged defects are resolved';
    detail.textContent = 'The current bug log has no unresolved defects. Keep the report updated as testing continues.';
    status.textContent = 'Clear';
    status.className = 'smart-report-status is-clear';
  }

  facts.replaceChildren();
  [
    `${openBugs.length} open`,
    `${resolved.length} resolved`,
    hotspot ? `Most reported screen: ${hotspot[0]} (${hotspot[1]})` : `${inProgress.length} in progress`,
  ].forEach((text) => {
    const fact = document.createElement('span');
    fact.textContent = text;
    facts.appendChild(fact);
  });
  reviewButton.disabled = openBugs.length === 0;
}

function bindReportEvents() {
  // Download JSON
  document.getElementById('exportJsonBtn').addEventListener('click', () => {
    const payload = {
      project: 'Ni hao LOLC',
      generatedAt: new Date().toISOString(),
      totalBugs: state.bugs.length,
      defects: state.bugs,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    downloadBlob(blob, `QA_Report_${Date.now()}.json`);
  });

  // Download PDF
  document.getElementById('exportPdfBtn').addEventListener('click', () => {
    window.print();
  });
}

/* ==========================================================================
   11. BUILT-IN SAMPLE MOBILE SCREENSHOTS (For Instant Testing)
   ========================================================================== */
function generateSampleMobileScreens() {
  const createMockScreen = (variant) => {
    const c = document.createElement('canvas');
    c.width = 390;
    c.height = 844;
    const g = c.getContext('2d');

    // Phone Background
    g.fillStyle = '#0f172a';
    g.fillRect(0, 0, 390, 844);

    // Header
    g.fillStyle = '#1e293b';
    g.fillRect(0, 0, 390, 88);
    g.fillStyle = '#f8fafc';
    g.font = 'bold 18px sans-serif';
    g.fillText('Transfer Funds', 24, 56);

    // Balance Card
    g.fillStyle = '#2563eb';
    g.beginPath();
    g.roundRect(20, 110, 350, 130, 16);
    g.fill();
    g.fillStyle = '#dbeafe';
    g.font = '13px sans-serif';
    g.fillText('Available Balance', 40, 145);
    g.fillStyle = '#ffffff';
    g.font = 'bold 28px sans-serif';
    g.fillText('$4,850.00', 40, 185);

    // Input Field
    g.fillStyle = '#1e293b';
    g.beginPath();
    g.roundRect(20, 270, 350, 56, 10);
    g.fill();
    g.fillStyle = '#94a3b8';
    g.font = '14px sans-serif';
    g.fillText('Recipient: 017 342 754', 36, 303);

    // Transaction Details Box
    g.fillStyle = '#1e293b';
    g.beginPath();
    g.roundRect(20, 350, 350, 150, 12);
    g.fill();
    g.fillStyle = '#f1f5f9';
    g.fillText('Amount: $250.00', 36, 388);
    g.fillText('Fee: $0.00', 36, 422);
    g.fillText('Total: $250.00', 36, 456);

    // CTA Button (Variant B simulates an alignment/clipping UI bug)
    g.fillStyle = '#10b981';
    g.beginPath();
    if (variant === 'A') {
      g.roundRect(20, 680, 350, 54, 12);
    } else {
      g.roundRect(75, 692, 330, 54, 12); // Misaligned overflow bug
    }
    g.fill();
    g.fillStyle = '#ffffff';
    g.font = 'bold 16px sans-serif';
    g.fillText(variant === 'A' ? 'Confirm Transfer' : 'Confirm Transfer Now >>', variant === 'A' ? 128 : 135, variant === 'A' ? 712 : 724);

    // Bottom Navigation Bar
    g.fillStyle = '#1e293b';
    g.fillRect(0, 774, 390, 70);
    g.fillStyle = '#94a3b8';
    g.font = '12px sans-serif';
    g.fillText('Home          Transfer          Cards          Profile', 42, 814);

    return c;
  };

  ['Baseline_Transfer_v1.png', 'Build_Transfer_v2_Buggy.png'].forEach((name, idx) => {
    const sampleCanvas = createMockScreen(idx === 0 ? 'A' : 'B');
    sampleCanvas.toBlob((blob) => {
      if (!blob) {
        showToast(`Could not create ${name}.`);
        return;
      }
      handleImageBlob(blob, name);
    }, 'image/png');
  });
}