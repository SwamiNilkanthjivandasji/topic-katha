/* =========================================================
   ટોપિક કથા — Offline-First PWA & Sync Engine
   ========================================================= */

const DB_NAME = 'topic-katha-db';
const DB_VERSION = 1;
const TOPICS_INDEX_URL = './topics/index.json';

// App State
const state = {
  topics: [],
  filteredTopics: [],
  activeTopicId: null,
  activeCategory: 'બધા',
  searchQuery: '',
  onlyBookmarks: false,
  bookmarks: new Set(),
  fontSize: 19,
  theme: 'sepia',
  kathaMode: false,
  wakeLock: null,
  deferredInstallPrompt: null,
  isSyncing: false,
};

// DOM Elements
const el = {
  appShell: document.getElementById('appShell'),
  sidebar: document.getElementById('sidebar'),
  sidebarBackdrop: document.getElementById('sidebarBackdrop'),
  menuToggleBtn: document.getElementById('menuToggleBtn'),
  closeSidebarBtn: document.getElementById('closeSidebarBtn'),
  searchInput: document.getElementById('searchInput'),
  clearSearchBtn: document.getElementById('clearSearchBtn'),
  categoryBar: document.getElementById('categoryBar'),
  topicCountLabel: document.getElementById('topicCountLabel'),
  bookmarkFilterBtn: document.getElementById('bookmarkFilterBtn'),
  topicList: document.getElementById('topicList'),
  statusDot: document.getElementById('statusDot'),
  statusText: document.getElementById('statusText'),
  syncNowBtn: document.getElementById('syncNowBtn'),
  lastSyncTime: document.getElementById('lastSyncTime'),
  breadcrumb: document.getElementById('breadcrumb'),
  installAppBtn: document.getElementById('installAppBtn'),
  welcomeInstallBtn: document.getElementById('welcomeInstallBtn'),
  fontDecreaseBtn: document.getElementById('fontDecreaseBtn'),
  fontIncreaseBtn: document.getElementById('fontIncreaseBtn'),
  kathaModeBtn: document.getElementById('kathaModeBtn'),
  themeToggleBtn: document.getElementById('themeToggleBtn'),
  newNoteBtn: document.getElementById('newNoteBtn'),
  readerScroll: document.getElementById('readerScroll'),
  welcomeView: document.getElementById('welcomeView'),
  welcomeStats: document.getElementById('welcomeStats'),
  openFirstTopicBtn: document.getElementById('openFirstTopicBtn'),
  recentSection: document.getElementById('recentSection'),
  topicCardsGrid: document.getElementById('topicCardsGrid'),
  articleView: document.getElementById('articleView'),
  articleCategory: document.getElementById('articleCategory'),
  articleFormat: document.getElementById('articleFormat'),
  articleReadTime: document.getElementById('articleReadTime'),
  articleTitle: document.getElementById('articleTitle'),
  articleSource: document.getElementById('articleSource'),
  articleDate: document.getElementById('articleDate'),
  articleBookmarkBtn: document.getElementById('articleBookmarkBtn'),
  articleTocToggleBtn: document.getElementById('articleTocToggleBtn'),
  articleTags: document.getElementById('articleTags'),
  tocBox: document.getElementById('tocBox'),
  tocList: document.getElementById('tocList'),
  articleBody: document.getElementById('articleBody'),
  prevTopicBtn: document.getElementById('prevTopicBtn'),
  prevTopicTitle: document.getElementById('prevTopicTitle'),
  nextTopicBtn: document.getElementById('nextTopicBtn'),
  nextTopicTitle: document.getElementById('nextTopicTitle'),
  noteModal: document.getElementById('noteModal'),
  noteForm: document.getElementById('noteForm'),
  closeNoteModalBtn: document.getElementById('closeNoteModalBtn'),
  noteTitleInput: document.getElementById('noteTitleInput'),
  noteCategoryInput: document.getElementById('noteCategoryInput'),
  noteSourceInput: document.getElementById('noteSourceInput'),
  noteContentInput: document.getElementById('noteContentInput'),
  downloadNoteBtn: document.getElementById('downloadNoteBtn'),
  toast: document.getElementById('toast'),
};

/* ---------------- IndexedDB Helpers ---------------- */
function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('topics')) {
        db.createObjectStore('topics', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbGetAllTopics() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('topics', 'readonly');
    const req = tx.objectStore('topics').getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function dbPutTopics(topics) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('topics', 'readwrite');
    const store = tx.objectStore('topics');
    for (const t of topics) {
      store.put(t);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function dbDeleteMissingRemoteTopics(validRemoteIds) {
  const all = await dbGetAllTopics();
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('topics', 'readwrite');
    const store = tx.objectStore('topics');
    for (const t of all) {
      if (!t.isLocalDraft && !validRemoteIds.has(t.id)) {
        store.delete(t.id);
      }
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function dbGetMeta(key, fallback = null) {
  const db = await openDB();
  return new Promise((resolve) => {
    const tx = db.transaction('meta', 'readonly');
    const req = tx.objectStore('meta').get(key);
    req.onsuccess = () => resolve(req.result ? req.result.value : fallback);
    req.onerror = () => resolve(fallback);
  });
}

async function dbSetMeta(key, value) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('meta', 'readwrite');
    tx.objectStore('meta').put({ key, value });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/* ---------------- Toast & UI Feedback ---------------- */
let toastTimer = null;
function showToast(message) {
  el.toast.textContent = message;
  el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.toast.hidden = true;
  }, 3000);
}

/* ---------------- Frontmatter & Markdown Parser ---------------- */
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function parseFrontmatter(raw) {
  const normalized = raw.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) {
    return { meta: {}, body: normalized };
  }
  const endIdx = normalized.indexOf('\n---\n', 4);
  if (endIdx === -1) {
    return { meta: {}, body: normalized };
  }
  const yamlBlock = normalized.slice(4, endIdx);
  const body = normalized.slice(endIdx + 5);
  const meta = {};
  for (const line of yamlBlock.split('\n')) {
    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;
    const key = line.slice(0, colonIdx).trim();
    let val = line.slice(colonIdx + 1).trim();
    if (val.startsWith('[') && val.endsWith(']')) {
      meta[key] = val
        .slice(1, -1)
        .split(',')
        .map((s) => s.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean);
    } else {
      meta[key] = val.replace(/^["']|["']$/g, '');
    }
  }
  return { meta, body };
}

function formatInlineMarkdown(text) {
  let out = escapeHtml(text);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  return out;
}

function renderMarkdown(mdText) {
  const lines = mdText.replace(/\r\n/g, '\n').split('\n');
  const html = [];
  const headings = [];
  let inList = null; // 'ul' | 'ol'
  let inQuote = false;
  let paragraphBuffer = [];

  const flushParagraph = () => {
    if (paragraphBuffer.length > 0) {
      html.push(`<p>${formatInlineMarkdown(paragraphBuffer.join(' '))}</p>`);
      paragraphBuffer = [];
    }
  };

  const closeList = () => {
    if (inList) {
      html.push(`</${inList}>`);
      inList = null;
    }
  };

  const closeQuote = () => {
    if (inQuote) {
      html.push('</blockquote>');
      inQuote = false;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (!line) {
      flushParagraph();
      closeList();
      closeQuote();
      continue;
    }

    // Horizontal rule
    if (/^[-*_]{3,}$/.test(line)) {
      flushParagraph();
      closeList();
      closeQuote();
      html.push('<hr />');
      continue;
    }

    // Headings
    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      flushParagraph();
      closeList();
      closeQuote();
      const level = headingMatch[1].length;
      const text = headingMatch[2].trim();
      const id = `sec-${headings.length + 1}`;
      headings.push({ level, text, id });
      html.push(`<h${level} id="${id}">${formatInlineMarkdown(text)}</h${level}>`);
      continue;
    }

    // Blockquote
    if (line.startsWith('>')) {
      flushParagraph();
      closeList();
      if (!inQuote) {
        html.push('<blockquote>');
        inQuote = true;
      }
      const quoteText = line.replace(/^>\s?/, '');
      html.push(`<p>${formatInlineMarkdown(quoteText)}</p>`);
      continue;
    } else {
      closeQuote();
    }

    // Unordered list
    const ulMatch = line.match(/^[-*•]\s+(.+)$/);
    if (ulMatch) {
      flushParagraph();
      if (inList !== 'ul') {
        closeList();
        html.push('<ul>');
        inList = 'ul';
      }
      html.push(`<li>${formatInlineMarkdown(ulMatch[1])}</li>`);
      continue;
    }

    // Ordered list
    const olMatch = line.match(/^\d+[.)]\s+(.+)$/);
    if (olMatch) {
      flushParagraph();
      if (inList !== 'ol') {
        closeList();
        html.push('<ol>');
        inList = 'ol';
      }
      html.push(`<li>${formatInlineMarkdown(olMatch[1])}</li>`);
      continue;
    }

    closeList();
    paragraphBuffer.push(line);
  }

  flushParagraph();
  closeList();
  closeQuote();

  return { html: html.join('\n'), headings };
}

function estimateReadingMinutes(text) {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 160));
}

/* ---------------- Sync Engine (Online <-> Offline) ---------------- */
function updateConnectionUI() {
  const online = navigator.onLine;
  el.statusDot.className = 'status-dot';
  if (state.isSyncing) {
    el.statusDot.classList.add('syncing');
    el.statusText.textContent = 'સિંક થઈ રહ્યું છે...';
  } else if (online) {
    el.statusText.textContent = 'ઓનલાઇન • સિંક તૈયાર';
  } else {
    el.statusDot.classList.add('offline');
    el.statusText.textContent = 'ઓફલાઇન મોડ (સેવ કરેલ)';
  }
}

async function syncTopics(manual = false) {
  if (state.isSyncing) return;
  if (!navigator.onLine) {
    updateConnectionUI();
    if (manual) showToast('ઇન્ટરનેટ નથી — ઓફલાઇન ડેટા બતાવી રહ્યા છીએ');
    return;
  }

  state.isSyncing = true;
  updateConnectionUI();

  try {
    const cacheBust = `t=${Date.now()}`;
    const indexRes = await fetch(`${TOPICS_INDEX_URL}?${cacheBust}`, { cache: 'no-store' });
    if (!indexRes.ok) throw new Error(`HTTP ${indexRes.status}`);

    const indexData = await indexRes.json();
    const remoteItems = Array.isArray(indexData.topics) ? indexData.topics : [];

    const existingTopics = await dbGetAllTopics();
    const existingMap = new Map(existingTopics.map((t) => [t.id, t]));

    const toSave = [];
    const validRemoteIds = new Set();

    await Promise.all(
      remoteItems.map(async (item) => {
        validRemoteIds.add(item.id);
        const existing = existingMap.get(item.id);
        const needsFetch =
          !existing ||
          !existing.content ||
          existing.updatedAt !== item.updatedAt ||
          existing.path !== item.path;

        if (!needsFetch) return;

        const fileRes = await fetch(`${item.path}?${cacheBust}`, { cache: 'no-store' });
        if (!fileRes.ok) return;
        const rawText = await fileRes.text();
        const { meta, body } = parseFrontmatter(rawText);

        toSave.push({
          id: item.id,
          title: meta.title || item.title || item.id,
          category: meta.category || item.category || 'સામાન્ય',
          source: meta.source || item.source || '',
          date: meta.date || item.date || '',
          tags: Array.isArray(meta.tags) ? meta.tags : item.tags || [],
          format: item.path.endsWith('.txt') ? '.txt' : '.md',
          path: item.path,
          updatedAt: item.updatedAt || '',
          content: body,
          isLocalDraft: false,
        });
      })
    );

    if (toSave.length > 0) {
      await dbPutTopics(toSave);
    }
    await dbDeleteMissingRemoteTopics(validRemoteIds);

    const nowStr = new Date().toLocaleString('gu-IN', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
    await dbSetMeta('lastSync', nowStr);
    el.lastSyncTime.textContent = `છેલ્લું સિંક: ${nowStr}`;

    await loadTopicsFromDB();
    if (manual || toSave.length > 0) {
      showToast(
        toSave.length > 0
          ? `${toSave.length} ટોપિક સફળતાપૂર્વક સિંક થયા!`
          : 'બધા ટોપિક પહેલેથી અપડેટ છે'
      );
    }
  } catch (err) {
    console.warn('Sync skipped or failed:', err);
    if (manual) {
      showToast('સિંક કરવામાં સમસ્યા આવી, ઓફલાઇન ડેટા ચાલુ છે');
    }
  } finally {
    state.isSyncing = false;
    updateConnectionUI();
  }
}

/* ---------------- Rendering Topics & Reader ---------------- */
async function loadTopicsFromDB() {
  const all = await dbGetAllTopics();
  all.sort((a, b) => a.title.localeCompare(b.title, 'gu'));
  state.topics = all;
  renderCategories();
  applyFilters();
  renderWelcomeStats();

  if (state.activeTopicId) {
    const current = state.topics.find((t) => t.id === state.activeTopicId);
    if (current) renderArticle(current, false);
  }
}

function renderCategories() {
  const categories = ['બધા', ...new Set(state.topics.map((t) => t.category || 'સામાન્ય'))];
  el.categoryBar.innerHTML = '';
  for (const cat of categories) {
    const btn = document.createElement('button');
    btn.className = `cat-pill${state.activeCategory === cat ? ' active' : ''}`;
    btn.textContent = cat;
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(state.activeCategory === cat));
    btn.addEventListener('click', () => {
      state.activeCategory = cat;
      renderCategories();
      applyFilters();
    });
    el.categoryBar.appendChild(btn);
  }
}

function applyFilters() {
  const q = state.searchQuery.trim().toLowerCase();
  state.filteredTopics = state.topics.filter((t) => {
    if (state.activeCategory !== 'બધા' && t.category !== state.activeCategory) {
      return false;
    }
    if (state.onlyBookmarks && !state.bookmarks.has(t.id)) {
      return false;
    }
    if (!q) return true;
    const haystack = `${t.title} ${t.category} ${t.source} ${(t.tags || []).join(' ')} ${t.content}`.toLowerCase();
    return haystack.includes(q);
  });

  renderTopicList();
}

function renderTopicList() {
  el.topicCountLabel.textContent = `${state.filteredTopics.length} ટોપિક`;
  el.topicList.innerHTML = '';

  if (state.filteredTopics.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-list';
    empty.textContent = 'કોઈ ટોપિક મળ્યો નથી.';
    el.topicList.appendChild(empty);
    return;
  }

  for (const topic of state.filteredTopics) {
    const btn = document.createElement('button');
    btn.className = `topic-item${topic.id === state.activeTopicId ? ' active' : ''}`;
    const isStarred = state.bookmarks.has(topic.id);

    btn.innerHTML = `
      <div class="topic-item-top">
        <span class="topic-item-title">${escapeHtml(topic.title)}</span>
        ${isStarred ? '<span class="topic-item-star" title="બુકમાર્ક">★</span>' : ''}
      </div>
      <div class="topic-item-sub">
        <span class="topic-item-cat">${escapeHtml(topic.category || 'સામાન્ય')}</span>
        <span>${topic.isLocalDraft ? 'સ્થાનિક નોંધ' : escapeHtml(topic.format || '.md')}</span>
      </div>
    `;

    btn.addEventListener('click', () => {
      openTopic(topic.id);
      closeMobileSidebar();
    });
    el.topicList.appendChild(btn);
  }
}

function renderWelcomeStats() {
  const cats = new Set(state.topics.map((t) => t.category)).size;
  el.welcomeStats.innerHTML = `
    <span class="stat-chip">📚 કુલ ટોપિક: ${state.topics.length}</span>
    <span class="stat-chip">🗂️ વિભાગો: ${cats}</span>
    <span class="stat-chip">★ બુકમાર્ક: ${state.bookmarks.size}</span>
  `;

  if (state.topics.length > 0) {
    el.openFirstTopicBtn.hidden = false;
    el.recentSection.hidden = false;
    el.topicCardsGrid.innerHTML = '';
    for (const t of state.topics.slice(0, 6)) {
      const card = document.createElement('button');
      card.className = 'topic-card';
      const plainExcerpt = t.content.replace(/[#>*`\-]/g, '').trim().slice(0, 95);
      card.innerHTML = `
        <span class="topic-card-cat">${escapeHtml(t.category || 'સામાન્ય')}</span>
        <div class="topic-card-title">${escapeHtml(t.title)}</div>
        <div class="topic-card-excerpt">${escapeHtml(plainExcerpt)}...</div>
      `;
      card.addEventListener('click', () => openTopic(t.id));
      el.topicCardsGrid.appendChild(card);
    }
  } else {
    el.openFirstTopicBtn.hidden = true;
    el.recentSection.hidden = true;
  }
}

function openTopic(topicId) {
  const topic = state.topics.find((t) => t.id === topicId);
  if (!topic) return;
  state.activeTopicId = topicId;
  history.replaceState(null, '', `#${encodeURIComponent(topicId)}`);
  renderTopicList();
  renderArticle(topic, true);
}

function renderArticle(topic, scrollToTop = true) {
  el.welcomeView.hidden = true;
  el.articleView.hidden = false;

  el.breadcrumb.textContent = `${topic.category} / ${topic.title}`;
  el.articleCategory.textContent = topic.category || 'સામાન્ય';
  el.articleFormat.textContent = topic.isLocalDraft ? 'ડ્રાફ્ટ' : topic.format || '.md';
  el.articleReadTime.textContent = `⏱ ~${estimateReadingMinutes(topic.content)} મિનિટ વાંચન`;
  el.articleTitle.textContent = topic.title;
  el.articleSource.textContent = topic.source ? `📖 સ્ત્રોત: ${topic.source}` : '';
  el.articleDate.textContent = topic.date ? `📅 ${topic.date}` : '';

  const isBookmarked = state.bookmarks.has(topic.id);
  el.articleBookmarkBtn.setAttribute('aria-pressed', String(isBookmarked));
  el.articleBookmarkBtn.textContent = isBookmarked ? '★ બુકમાર્ક કરેલ' : '☆ બુકમાર્ક';

  el.articleTags.innerHTML = '';
  for (const tag of topic.tags || []) {
    const span = document.createElement('span');
    span.className = 'tag-chip';
    span.textContent = `#${tag}`;
    el.articleTags.appendChild(span);
  }

  if (topic.format === '.txt') {
    el.articleBody.innerHTML = `<div class="txt-plain">${escapeHtml(topic.content)}</div>`;
    el.articleTocToggleBtn.hidden = true;
    el.tocBox.hidden = true;
  } else {
    const { html, headings } = renderMarkdown(topic.content);
    el.articleBody.innerHTML = html;

    if (headings.length >= 2) {
      el.articleTocToggleBtn.hidden = false;
      el.tocList.innerHTML = '';
      for (const h of headings) {
        const li = document.createElement('li');
        li.style.marginLeft = `${(h.level - 1) * 12}px`;
        const a = document.createElement('a');
        a.href = `#${h.id}`;
        a.textContent = h.text;
        a.addEventListener('click', (e) => {
          e.preventDefault();
          document.getElementById(h.id)?.scrollIntoView({ behavior: 'smooth' });
        });
        li.appendChild(a);
        el.tocList.appendChild(li);
      }
    } else {
      el.articleTocToggleBtn.hidden = true;
      el.tocBox.hidden = true;
    }
  }

  // Prev / Next navigation
  const idx = state.filteredTopics.findIndex((t) => t.id === topic.id);
  const prev = idx > 0 ? state.filteredTopics[idx - 1] : null;
  const next = idx >= 0 && idx < state.filteredTopics.length - 1 ? state.filteredTopics[idx + 1] : null;

  if (prev) {
    el.prevTopicBtn.hidden = false;
    el.prevTopicTitle.textContent = prev.title;
    el.prevTopicBtn.onclick = () => openTopic(prev.id);
  } else {
    el.prevTopicBtn.hidden = true;
  }

  if (next) {
    el.nextTopicBtn.hidden = false;
    el.nextTopicTitle.textContent = next.title;
    el.nextTopicBtn.onclick = () => openTopic(next.id);
  } else {
    el.nextTopicBtn.hidden = true;
  }

  if (scrollToTop) {
    el.readerScroll.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

/* ---------------- User Controls ---------------- */
function closeMobileSidebar() {
  el.appShell.classList.remove('sidebar-open');
}

function toggleSidebar() {
  if (window.innerWidth <= 860) {
    el.appShell.classList.toggle('sidebar-open');
  } else {
    el.appShell.classList.toggle('sidebar-collapsed');
  }
}

function applyFontSize(size) {
  state.fontSize = Math.min(28, Math.max(14, size));
  document.documentElement.style.setProperty('--reader-font-size', `${state.fontSize}px`);
  localStorage.setItem('katha_font_size', String(state.fontSize));
}

function applyTheme(theme) {
  state.theme = theme;
  document.documentElement.setAttribute('data-theme', theme);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', theme === 'night-sepia' ? '#241E18' : '#F4ECD8');
  }
  localStorage.setItem('katha_theme', theme);
}

async function toggleKathaMode() {
  state.kathaMode = !state.kathaMode;
  document.body.classList.toggle('katha-mode', state.kathaMode);
  el.kathaModeBtn.setAttribute('aria-pressed', String(state.kathaMode));

  if (state.kathaMode && 'wakeLock' in navigator) {
    try {
      state.wakeLock = await navigator.wakeLock.request('screen');
      showToast('કથા મોડ ચાલુ — સ્ક્રીન બંધ નહીં થાય');
    } catch {
      showToast('કથા મોડ ચાલુ');
    }
  } else {
    if (state.wakeLock) {
      await state.wakeLock.release();
      state.wakeLock = null;
    }
    if (!state.kathaMode) showToast('કથા મોડ બંધ');
  }
}

async function toggleBookmark(topicId) {
  if (!topicId) return;
  if (state.bookmarks.has(topicId)) {
    state.bookmarks.delete(topicId);
  } else {
    state.bookmarks.add(topicId);
  }
  await dbSetMeta('bookmarks', [...state.bookmarks]);
  applyFilters();
  renderWelcomeStats();
  const current = state.topics.find((t) => t.id === topicId);
  if (current) renderArticle(current, false);
}

/* ---------------- Local Note Creation & Download ---------------- */
function buildMarkdownFileContent() {
  const title = el.noteTitleInput.value.trim() || 'નવો ટોપિક';
  const category = el.noteCategoryInput.value.trim() || 'મારી નોંધ';
  const source = el.noteSourceInput.value.trim();
  const date = new Date().toISOString().slice(0, 10);
  const body = el.noteContentInput.value.trim();

  return `---\ntitle: "${title}"\ncategory: "${category}"\nsource: "${source}"\ndate: "${date}"\n---\n\n${body}\n`;
}

async function saveLocalNote(e) {
  e.preventDefault();
  const title = el.noteTitleInput.value.trim();
  const content = el.noteContentInput.value.trim();
  if (!title || !content) return;

  const id = `draft-${Date.now()}`;
  const draft = {
    id,
    title,
    category: el.noteCategoryInput.value.trim() || 'મારી નોંધ',
    source: el.noteSourceInput.value.trim(),
    date: new Date().toISOString().slice(0, 10),
    tags: ['ડ્રાફ્ટ'],
    format: '.md',
    path: '',
    updatedAt: new Date().toISOString(),
    content,
    isLocalDraft: true,
  };

  await dbPutTopics([draft]);
  await loadTopicsFromDB();
  el.noteModal.close();
  el.noteForm.reset();
  openTopic(id);
  showToast('સ્થાનિક નોંધ ઓફલાઇન સેવ થઈ!');
}

function downloadNoteAsMarkdown() {
  const title = el.noteTitleInput.value.trim() || 'katha-topic';
  const slug = title.toLowerCase().replace(/[^\w\u0A80-\u0AFF]+/g, '-').replace(/^-|-$/g, '') || 'katha-topic';
  const blob = new Blob([buildMarkdownFileContent()], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slug}.md`;
  a.click();
  URL.revokeObjectURL(url);
}

/* ---------------- PWA Install & Service Worker ---------------- */
function setupInstallPrompt() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    el.installAppBtn.hidden = false;
    el.welcomeInstallBtn.hidden = false;
  });

  const triggerInstall = async () => {
    if (!state.deferredInstallPrompt) return;
    state.deferredInstallPrompt.prompt();
    const { outcome } = await state.deferredInstallPrompt.userChoice;
    if (outcome === 'accepted') {
      showToast('એપ ઇન્સ્ટોલ થઈ રહી છે!');
      el.installAppBtn.hidden = true;
      el.welcomeInstallBtn.hidden = true;
    }
    state.deferredInstallPrompt = null;
  };

  el.installAppBtn.addEventListener('click', triggerInstall);
  el.welcomeInstallBtn.addEventListener('click', triggerInstall);

  window.addEventListener('appinstalled', () => {
    el.installAppBtn.hidden = true;
    el.welcomeInstallBtn.hidden = true;
    showToast('ટોપિક કથા એપ ઇન્સ્ટોલ થઈ ગઈ!');
  });
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  try {
    await navigator.serviceWorker.register('./sw.js', { scope: './' });
  } catch (err) {
    console.warn('ServiceWorker registration failed:', err);
  }
}

/* ---------------- Initialization ---------------- */
async function init() {
  // Restore preferences
  const savedFont = Number(localStorage.getItem('katha_font_size'));
  if (savedFont) applyFontSize(savedFont);
  const savedTheme = localStorage.getItem('katha_theme') || 'sepia';
  applyTheme(savedTheme);

  const savedBookmarks = await dbGetMeta('bookmarks', []);
  state.bookmarks = new Set(savedBookmarks);

  const lastSync = await dbGetMeta('lastSync', '');
  if (lastSync) el.lastSyncTime.textContent = `છેલ્લું સિંક: ${lastSync}`;

  // Wire events
  el.menuToggleBtn.addEventListener('click', toggleSidebar);
  el.closeSidebarBtn.addEventListener('click', closeMobileSidebar);
  el.sidebarBackdrop.addEventListener('click', closeMobileSidebar);

  el.searchInput.addEventListener('input', () => {
    state.searchQuery = el.searchInput.value;
    el.clearSearchBtn.hidden = !state.searchQuery;
    applyFilters();
  });

  el.clearSearchBtn.addEventListener('click', () => {
    el.searchInput.value = '';
    state.searchQuery = '';
    el.clearSearchBtn.hidden = true;
    applyFilters();
  });

  el.bookmarkFilterBtn.addEventListener('click', () => {
    state.onlyBookmarks = !state.onlyBookmarks;
    el.bookmarkFilterBtn.setAttribute('aria-pressed', String(state.onlyBookmarks));
    el.bookmarkFilterBtn.textContent = state.onlyBookmarks ? '★ બુકમાર્ક' : '☆ બુકમાર્ક';
    applyFilters();
  });

  el.syncNowBtn.addEventListener('click', () => syncTopics(true));
  el.fontDecreaseBtn.addEventListener('click', () => applyFontSize(state.fontSize - 1));
  el.fontIncreaseBtn.addEventListener('click', () => applyFontSize(state.fontSize + 1));
  el.kathaModeBtn.addEventListener('click', toggleKathaMode);
  el.themeToggleBtn.addEventListener('click', () => {
    applyTheme(state.theme === 'sepia' ? 'night-sepia' : 'sepia');
  });

  el.articleBookmarkBtn.addEventListener('click', () => toggleBookmark(state.activeTopicId));
  el.articleTocToggleBtn.addEventListener('click', () => {
    el.tocBox.hidden = !el.tocBox.hidden;
  });

  el.openFirstTopicBtn.addEventListener('click', () => {
    if (state.topics.length > 0) openTopic(state.topics[0].id);
  });

  el.newNoteBtn.addEventListener('click', () => el.noteModal.showModal());
  el.closeNoteModalBtn.addEventListener('click', () => el.noteModal.close());
  el.noteForm.addEventListener('submit', saveLocalNote);
  el.downloadNoteBtn.addEventListener('click', downloadNoteAsMarkdown);

  window.addEventListener('online', () => {
    updateConnectionUI();
    syncTopics(false);
  });
  window.addEventListener('offline', updateConnectionUI);

  setupInstallPrompt();
  registerServiceWorker();
  updateConnectionUI();

  // Load cached offline data immediately, then sync in background if online
  await loadTopicsFromDB();

  const hashId = decodeURIComponent(location.hash.replace(/^#/, ''));
  if (hashId && state.topics.some((t) => t.id === hashId)) {
    openTopic(hashId);
  }

  await syncTopics(false);
}

init();
