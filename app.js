/* =========================================================
   ટોપિક કથા — Offline-First PWA & Android APK Reader
   ========================================================= */

const DB_NAME = 'topic-katha-db';
const DB_VERSION = 1;
const FIREBASE_API_KEY = 'AIzaSyBDCA0DSu-JQ4SoBVg-V8Ab4N-5KnQilbY';
const FIREBASE_PROJECT_ID = 'katha-b3438';
const AUTH_STORAGE_KEY = 'katha_firebase_auth';

// App State
const state = {
  topics: [],
  filteredTopics: [],
  activeTopicId: null,
  editingTopicId: null,
  activeSection: 'vishay',
  currentFolderPath: [],
  searchQuery: '',
  onlyBookmarks: false,
  bookmarks: new Set(),
  fontSize: 20,
  theme: 'sepia',
  kathaMode: false,
  wakeLock: null,
  deferredInstallPrompt: null,
  isSyncing: false,
  currentHeadings: [],
  activeHeadingId: '',
  readerChapterList: [],
  loadedChapters: [],
  // અંગત ડેટા: બુકમાર્ક, વાંચન સ્થાન, હાઇલાઇટ/નોંધ (Firebase users/{uid} માં સિંક)
  userData: { bookmarks: {}, progress: {}, highlights: {} },
  userDirty: false,
  userSyncing: false,
  userSyncError: '',
  lastUserSync: '',
  searchMeta: new Map(),
  editMode: false,
  recentExpanded: false,
  nav: null,
  activeSince: 0,
};

const MAX_DOC_BYTES = 950000;

// DOM Elements
const el = {
  homeTopbar: document.getElementById('homeTopbar'),
  statusDot: document.getElementById('statusDot'),
  statusText: document.getElementById('statusText'),
  syncNowBtn: document.getElementById('syncNowBtn'),
  installAppBtn: document.getElementById('installAppBtn'),
  fontDecreaseBtn: document.getElementById('fontDecreaseBtn'),
  fontIncreaseBtn: document.getElementById('fontIncreaseBtn'),
  kathaModeBtn: document.getElementById('kathaModeBtn'),
  themeToggleBtn: document.getElementById('themeToggleBtn'),
  readerThemeBtn: document.getElementById('readerThemeBtn'),

  loginView: document.getElementById('loginView'),
  loginForm: document.getElementById('loginForm'),
  loginEmailInput: document.getElementById('loginEmailInput'),
  loginPasswordInput: document.getElementById('loginPasswordInput'),
  loginError: document.getElementById('loginError'),
  loginSubmitBtn: document.getElementById('loginSubmitBtn'),

  homeView: document.getElementById('homeView'),
  homeControls: document.querySelector('.home-controls'),
  tabVishay: document.getElementById('tabVishay'),
  tabShastra: document.getElementById('tabShastra'),
  searchInput: document.getElementById('searchInput'),
  clearSearchBtn: document.getElementById('clearSearchBtn'),
  bookmarkFilterBtn: document.getElementById('bookmarkFilterBtn'),
  topicsDirectory: document.getElementById('topicsDirectory'),

  readerScroll: document.getElementById('readerScroll'),
  editTopicBtn: document.getElementById('editTopicBtn'),
  articleBookmarkBtn: document.getElementById('articleBookmarkBtn'),
  readerSettingsWrap: document.getElementById('readerSettingsWrap'),
  readerSettingsBtn: document.getElementById('readerSettingsBtn'),
  readerSettingsMenu: document.getElementById('readerSettingsMenu'),
  kathaModeState: document.getElementById('kathaModeState'),
  readerThemeState: document.getElementById('readerThemeState'),
  chapterStrip: document.getElementById('chapterStrip'),

  articleView: document.getElementById('articleView'),
  chaptersContainer: document.getElementById('chaptersContainer'),
  nextChapterSentinel: document.getElementById('nextChapterSentinel'),
  articleEndOrnament: document.getElementById('articleEndOrnament'),

  openTocSheetBtn: document.getElementById('openTocSheetBtn'),
  readerBackBtn: document.getElementById('readerBackBtn'),
  homeBackBtn: document.getElementById('homeBackBtn'),

  tocSheetBackdrop: document.getElementById('tocSheetBackdrop'),
  tocSheet: document.getElementById('tocSheet'),
  tocSheetCount: document.getElementById('tocSheetCount'),
  closeTocSheetBtn: document.getElementById('closeTocSheetBtn'),
  tocList: document.getElementById('tocList'),

  noteModal: document.getElementById('noteModal'),
  noteModalTitle: document.getElementById('noteModalTitle'),
  noteForm: document.getElementById('noteForm'),
  closeNoteModalBtn: document.getElementById('closeNoteModalBtn'),
  noteTitleInput: document.getElementById('noteTitleInput'),
  noteContentInput: document.getElementById('noteContentInput'),
  downloadNoteBtn: document.getElementById('downloadNoteBtn'),
  toast: document.getElementById('toast'),

  // In-reader find
  readerFindBtn: document.getElementById('readerFindBtn'),
  findBar: document.getElementById('findBar'),
  findInput: document.getElementById('findInput'),
  findCount: document.getElementById('findCount'),
  findPrevBtn: document.getElementById('findPrevBtn'),
  findNextBtn: document.getElementById('findNextBtn'),
  findCloseBtn: document.getElementById('findCloseBtn'),

  // Highlights & notes
  notesBtn: document.getElementById('notesBtn'),
  notesModal: document.getElementById('notesModal'),
  notesCount: document.getElementById('notesCount'),
  notesList: document.getElementById('notesList'),
  notesSyncStatus: document.getElementById('notesSyncStatus'),
  notesExportBtn: document.getElementById('notesExportBtn'),
  closeNotesModalBtn: document.getElementById('closeNotesModalBtn'),
  hlModal: document.getElementById('hlModal'),
  hlPreview: document.getElementById('hlPreview'),
  hlColors: document.getElementById('hlColors'),
  hlNoteInput: document.getElementById('hlNoteInput'),
  hlSaveBtn: document.getElementById('hlSaveBtn'),
  hlRemoveBtn: document.getElementById('hlRemoveBtn'),
  hlCloseBtn: document.getElementById('hlCloseBtn'),
  selToolbar: document.getElementById('selToolbar'),
  fullEditBtn: document.getElementById('fullEditBtn'),
  nameModal: document.getElementById('nameModal'),
  nameModalTitle: document.getElementById('nameModalTitle'),
  nameModalCount: document.getElementById('nameModalCount'),
  nameList: document.getElementById('nameList'),
  closeNameModalBtn: document.getElementById('closeNameModalBtn'),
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

/* ---------------- Toast ---------------- */
let toastTimer = null;
function showToast(message, action = null) {
  el.toast.textContent = message;
  el.toast.classList.toggle('has-action', Boolean(action));
  el.toast.classList.toggle('toast-mini', Boolean(action?.mini));
  if (action) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-action';
    btn.textContent = action.label;
    btn.addEventListener('click', () => {
      el.toast.hidden = true;
      action.onClick();
    });
    el.toast.appendChild(btn);
  }
  el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.toast.hidden = true;
  }, action?.mini ? 2500 : action ? 4000 : 2600);
}

/* ---------------- Gujarati Person & Village Name Highlighter ---------------- */
const GUJ_MATRAS = '[\\u0A81-\\u0A83\\u0ABE-\\u0ACC\\u0ACD]*';
const GUJ_SUFFIX = '(?:ને|ના|નો|ની|નું|નાં|થી|માં|એ|ઓ)?';
const GUJ_END = `${GUJ_MATRAS}${GUJ_SUFFIX}(?=$|[^\\u0A80-\\u0AFF])`;

const PLACE_REGEX = new RegExp(
  '(^|[^\\u0A80-\\u0AFF])(' +
    '(?:' +
      'ગઢપુર|ગઢડ|કંથકોટ|માણાવદર|ભુજ|ઝીંઝર|શિહોર|રામેશ્વર|તિરુપતિ|વેંકટાદ્રિ|' +
      'વડતાલ|લોયા|સારંગપુર|જુનાગઢ|જૂનાગઢ|અમદાવાદ|ધોલેરા|કાશી|વૃંદાવન|દ્વારકા|અયોધ્યા|' +
      'ભૂતપુરી|સિરપુર|બંગદેશ|ભાલપ્રદેશ|સોરઠ|કાઠિયાવાડ|' +
      '[\\u0A80-\\u0AFF]{2,}(?:પુર|પુરી|નગર|ગઢ|કોટ|વદર)|' +
      '[\\u0A80-\\u0AFF]{2,}\\s+ગામ' +
    ')' +
    GUJ_END +
  ')',
  'g'
);

const PERSON_REGEX = new RegExp(
  '(^|[^\\u0A80-\\u0AFF])(' +
    '(?:' +
      'શ્રીજીમહારાજ|શ્રીહરિ|મહારાજ|' +
      'નીલકંઠ\\s+વર્ણી|નીલકંઠ\\s+બ્રહ્મચારી|' +
      'સ્વામિનારાયણ|પુરુષોત્તમ\\s+નારાયણ|બાલાજી\\s+ભગવાન|' +
      '[\\u0A80-\\u0AFF]{2,}\\s+(?:ભક્ત|ભગત|સ્વામી|મહારાજ|ભટ્ટ|દવે|પટેલ|શાહ|શર્મા|દાસ)|' +
      '[\\u0A80-\\u0AFF]{2,}(?:ભક્ત|ભગત|સ્વામી|ભાઈ|બહેન|દાસ)|' +
      'સેવકરામ|મંથરા|શકુનિ|પિબેક|દશરથ|કચર|માવા|ખોડા' +
    ')' +
    GUJ_END +
  ')',
  'g'
);

function highlightEntitiesInText(escapedText) {
  let out = escapedText;
  // Explicit markers if authored: [[@Person]] or [[#Place]]
  out = out.replace(/\[\[@([^\]]+)\]\]/g, '<span class="name-person">$1</span>');
  out = out.replace(/\[\[#([^\]]+)\]\]/g, '<span class="name-place">$1</span>');

  // Split by HTML tags so we never replace inside tags
  const parts = out.split(/(<[^>]+>)/g);
  return parts
    .map((part) => {
      if (part.startsWith('<')) return part;
      const res = part.replace(PLACE_REGEX, '$1<span class="name-place">$2</span>');
      const subParts = res.split(/(<span[^>]*>.*?<\/span>)/g);
      return subParts
        .map((sp) => {
          if (sp.startsWith('<span')) return sp;
          return sp.replace(PERSON_REGEX, '$1<span class="name-person">$2</span>');
        })
        .join('');
    })
    .join('');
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
    const val = line.slice(colonIdx + 1).trim();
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

function formatInlineMarkdown(text, highlightNames = true) {
  let out = escapeHtml(text);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  if (highlightNames) {
    out = highlightEntitiesInText(out);
  }
  return out;
}

const CALLOUT_TYPES = {
  'હાસ્ય': { cls: 'callout-hasya', icon: '😄', label: 'હાસ્ય' },
  'સંશોધન': { cls: 'callout-research', icon: '🔬', label: 'આજનું સંશોધન' },
  'કવિ': { cls: 'callout-kavi', icon: '✍️', label: 'કવિની પંક્તિ' },
  'ચરિત્ર': { cls: 'callout-charitra', icon: '🪔', label: 'ભગવાનનું ચરિત્ર' },
  'વચનામૃત': { cls: 'callout-vach', icon: '📖', label: 'વચનામૃત' },
  'દૃષ્ટાંત': { cls: 'callout-drashtant', icon: '💡', label: 'દૃષ્ટાંત' },
};

function renderCallout(type, title, bodyLines, srcAttr) {
  const c = CALLOUT_TYPES[type];
  const paras = [];
  let cur = [];
  for (const raw of bodyLines) {
    if (!raw.trim()) {
      if (cur.length) paras.push(cur);
      cur = [];
    } else {
      cur.push(raw.trim().replace(/^>\s?/, ''));
    }
  }
  if (cur.length) paras.push(cur);
  const isPoem = type === 'કવિ';
  const inner = paras
    .map((p) => `<p>${p.map((l) => formatInlineMarkdown(l, !isPoem)).join(isPoem ? '<br />' : ' ')}</p>`)
    .join('');
  const head = `<div class="callout-head">${c.icon} ${c.label}${title ? ` — ${formatInlineMarkdown(title, false)}` : ''}</div>`;
  return `<div class="callout ${c.cls}"${srcAttr}>${head}${inner}</div>`;
}

function legacyProseHeadings(verseLines, proseLines) {
  const verseKey = (line) => line.trim().match(/^>\s+.*।।\s*([૦-૯0-9]+)\s*।।\s*\.?$/u)?.[1];
  const sectionByVerse = new Map();
  let section;
  for (const line of verseLines) {
    const match = line.trim().match(/^###\s+(.+)$/);
    if (match) section = match[1];
    const key = verseKey(line);
    if (key && section && !sectionByVerse.has(key)) sectionByVerse.set(key, section);
  }

  const headings = new Map();
  const seen = new Set();
  let quoteStart = 0;
  for (const [index, line] of proseLines.entries()) {
    if (!line.trimStart().startsWith('>')) {
      quoteStart = index + 1;
      continue;
    }
    const sectionTitle = sectionByVerse.get(verseKey(line));
    if (sectionTitle && !seen.has(sectionTitle)) {
      headings.set(quoteStart, sectionTitle);
      seen.add(sectionTitle);
      quoteStart = index + 1;
    }
  }
  if (!headings.size) headings.set(0, 'સળંગ ગદ્ય');
  return headings;
}

function renderMarkdown(mdText, idPrefix = 'sec', lineOffset = 0) {
  const lines = mdText.replace(/\r\n/g, '\n').split('\n');
  const html = [];
  const headings = [];
  let inList = null;
  let quoteLines = [];
  let quoteType = 'shastra';
  let hasVerseExtra = false;
  let paragraphBuffer = [];
  // Source line ranges (for inline editing): data-src="start-end"
  let pStart = 0;
  let pEnd = 0;
  let qStart = null;
  let qEnd = 0;
  const src = (a, b) => ` data-src="${a + lineOffset}-${b + lineOffset}"`;

  const flushParagraph = () => {
    if (paragraphBuffer.length > 0) {
      const joined = paragraphBuffer
        .map((ln) => {
          const hardBreak = /  $/.test(ln);
          const clean = formatInlineMarkdown(ln.trim(), true);
          return hardBreak ? `${clean}<br />` : `${clean} `;
        })
        .join('')
        .trim();
      html.push(`<p${src(pStart, pEnd)}>${joined}</p>`);
      paragraphBuffer = [];
    }
  };

  const closeList = () => {
    if (inList) {
      html.push(`</${inList}>`);
      inList = null;
    }
  };

  const isColophonText = (txt) => /^[*_\s]*[ઈઇ]તિ\s*શ્રી/u.test(txt.trim());

  const closeQuote = () => {
    const qs = src(qStart ?? 0, qEnd);
    qStart = null;
    if (quoteLines.length > 0) {
      const rawJoined = quoteLines.join(' ').trim();
      const inner = quoteLines
        .map((q) => formatInlineMarkdown(q, false))
        .join('<br />');
      if (isColophonText(rawJoined)) {
        html.push(`<div class="colophon-note"${qs}>${inner}</div>`);
      } else if (quoteType === 'kirtan') {
        html.push(`<blockquote class="kirtan-quote"${qs}><p>${inner}</p></blockquote>`);
      } else {
        html.push(`<blockquote${qs}><p>${inner}</p></blockquote>`);
      }
      quoteLines = [];
    }
  };

  for (let ln = 0; ln < lines.length; ln++) {
    const rawLine = lines[ln];
    const line = rawLine.trim();

    if (!line) {
      flushParagraph();
      closeList();
      closeQuote();
      continue;
    }

    if (line === ':::સંપૂર્ણ ગદ્ય') {
      const end = lines.findIndex((candidate, index) => index > ln && candidate.trim() === ':::અંત ગદ્ય');
      if (end !== -1) {
        flushParagraph();
        closeList();
        closeQuote();
        const proseLines = lines.slice(ln + 1, end);
        const prose = renderMarkdown(proseLines.join('\n'), `${idPrefix}-prose`, lineOffset + ln + 1);
        let proseHtml = prose.html;
        if (!prose.headings.length) {
          const legacyHeadings = legacyProseHeadings(lines.slice(0, ln), proseLines);
          for (const [index, title] of legacyHeadings) {
            const id = `${idPrefix}-prose-legacy-${index}`;
            const heading = `<h3 id="${id}">${escapeHtml(title)}</h3>`;
            const sourceLine = index + ln + 1 + lineOffset;
            const block = new RegExp(`<[a-z0-9]+[^<>]* data-src="${sourceLine}-\\d+"[^<>]*>`, 'i');
            if (block.test(proseHtml)) proseHtml = proseHtml.replace(block, (target) => heading + target);
            else if (index === 0) proseHtml = heading + proseHtml;
            else continue;
            prose.headings.push({ level: 3, text: title, id });
          }
        }
        html.push(`<div class="full-prose">${proseHtml}</div>`);
        headings.push(...prose.headings.map((heading) => ({ ...heading, fullProse: true })));
        ln = end;
        continue;
      }
    }

    // Optional verses: :::પદ્ય ... ::: (shown only when "બધી પંક્તિ" is ON)
    if (/^:::\s*પદ્ય\s*$/u.test(line)) {
      flushParagraph();
      closeList();
      closeQuote();
      const stanzas = [];
      let cur = [];
      let j = ln + 1;
      while (j < lines.length && lines[j].trim() !== ':::') {
        const t = lines[j].trim().replace(/^>\s?/, '').trim();
        if (!t) {
          if (cur.length) stanzas.push(cur);
          cur = [];
        } else {
          cur.push(t);
        }
        j++;
      }
      if (cur.length) stanzas.push(cur);
      const endLn = Math.min(j, lines.length - 1);
      const inner = stanzas
        .map((st) => `<p>${st.map((l) => formatInlineMarkdown(l, false)).join('<br />')}</p>`)
        .join('');
      html.push(`<blockquote class="verse-extra"${src(ln, endLn)}>${inner}</blockquote>`);
      hasVerseExtra = true;
      ln = endLn;
      continue;
    }

    // Colored callouts: :::હાસ્ય / :::સંશોધન / :::કવિ [optional title] ... :::
    const calloutOpen = line.match(/^:::\s*(હાસ્ય|સંશોધન|કવિ|ચરિત્ર|વચનામૃત|દૃષ્ટાંત)\s*(.*)$/u);
    if (calloutOpen) {
      flushParagraph();
      closeList();
      closeQuote();
      const body = [];
      let j = ln + 1;
      while (j < lines.length && lines[j].trim() !== ':::') {
        body.push(lines[j]);
        j++;
      }
      const endLn = Math.min(j, lines.length - 1);
      html.push(renderCallout(calloutOpen[1], calloutOpen[2].trim(), body, src(ln, endLn)));
      ln = endLn;
      continue;
    }

    if (/^[-*_]{3,}$/.test(line)) {
      flushParagraph();
      closeList();
      closeQuote();
      html.push(`<hr${src(ln, ln)} />`);
      continue;
    }

    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      flushParagraph();
      closeList();
      closeQuote();
      const level = headingMatch[1].length;
      const text = headingMatch[2].trim();
      const id = `${idPrefix}-${headings.length + 1}`;
      headings.push({ level, text, id });
      html.push(`<h${level} id="${id}"${src(ln, ln)}>${formatInlineMarkdown(text, false)}</h${level}>`);
      continue;
    }

    const ragaMatch = line.match(/^>>\s*(.+?)\s*>>$/);
    if (ragaMatch) {
      flushParagraph();
      closeList();
      closeQuote();
      html.push(
        `<div class="raga-wrap"${src(ln, ln)}><span class="raga-badge">${formatInlineMarkdown(ragaMatch[1].trim(), false)}</span></div>`
      );
      continue;
    }

    if (line.startsWith('>>')) {
      flushParagraph();
      closeList();
      if (quoteLines.length > 0 && quoteType !== 'kirtan') closeQuote();
      quoteType = 'kirtan';
      if (qStart === null) qStart = ln;
      qEnd = ln;
      const quoteText = line.replace(/^>>\s?/, '').trim();
      if (quoteText) quoteLines.push(quoteText);
      continue;
    }

    if (line.startsWith('>')) {
      flushParagraph();
      closeList();
      if (quoteLines.length > 0 && quoteType !== 'shastra') closeQuote();
      quoteType = 'shastra';
      if (qStart === null) qStart = ln;
      qEnd = ln;
      const quoteText = line.replace(/^>\s?/, '').trim();
      if (quoteText) quoteLines.push(quoteText);
      continue;
    } else {
      closeQuote();
    }

    const ulMatch = line.match(/^[-*•]\s+(.+)$/);
    if (ulMatch) {
      flushParagraph();
      if (inList !== 'ul') {
        closeList();
        html.push('<ul>');
        inList = 'ul';
      }
      html.push(`<li${src(ln, ln)}>${formatInlineMarkdown(ulMatch[1], true)}</li>`);
      continue;
    }

    const olMatch = line.match(/^\d+[.)]\s+(.+)$/);
    if (olMatch) {
      flushParagraph();
      if (inList !== 'ol') {
        closeList();
        html.push('<ol>');
        inList = 'ol';
      }
      html.push(`<li${src(ln, ln)}>${formatInlineMarkdown(olMatch[1], true)}</li>`);
      continue;
    }

    closeList();
    if (paragraphBuffer.length === 0) pStart = ln;
    pEnd = ln;
    paragraphBuffer.push(rawLine);
  }

  flushParagraph();
  closeList();
  closeQuote();

  return { html: html.join('\n'), headings };
}

/* ---------------- Firebase Auth & Firestore Sync Engine ---------------- */
// નબળા નેટમાં વિનંતી કાયમ અટકી ન રહે — 20 સેકન્ડ પછી છોડી દો
function fetchT(url, opts = {}, ms = 20000) {
  const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined;
  return fetch(url, signal ? { ...opts, signal } : opts);
}

function getStoredAuth() {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveStoredAuth(auth) {
  localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(auth));
}

function clearStoredAuth() {
  localStorage.removeItem(AUTH_STORAGE_KEY);
}

async function signInWithEmailPassword(email, password) {
  const url = `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${FIREBASE_API_KEY}`;
  const res = await fetchT(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error?.message || 'LOGIN_FAILED');
  }
  const auth = {
    idToken: data.idToken,
    refreshToken: data.refreshToken,
    expiresAt: Date.now() + Number(data.expiresIn || 3600) * 1000,
    email: data.email,
    localId: data.localId,
  };
  saveStoredAuth(auth);
  return auth;
}

function getUid() {
  const auth = getStoredAuth();
  if (!auth) return null;
  if (auth.localId) return auth.localId;
  try {
    const payload = auth.idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const data = JSON.parse(atob(payload));
    return data.user_id || data.sub || null;
  } catch {
    return null;
  }
}

async function getValidIdToken() {
  const auth = getStoredAuth();
  if (!auth?.refreshToken) return null;
  if (auth.idToken && Date.now() < (auth.expiresAt || 0) - 60000) {
    return auth.idToken;
  }
  const url = `https://securetoken.googleapis.com/v1/token?key=${FIREBASE_API_KEY}`;
  const res = await fetchT(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(auth.refreshToken)}`,
  });
  if (!res.ok) {
    if (res.status === 400 || res.status === 401) {
      clearStoredAuth();
      showLoginScreen();
    }
    throw new Error('TOKEN_REFRESH_FAILED');
  }
  const data = await res.json();
  const updated = {
    ...auth,
    idToken: data.id_token,
    refreshToken: data.refresh_token || auth.refreshToken,
    expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000,
  };
  saveStoredAuth(updated);
  return updated.idToken;
}

function updateConnectionUI() {
  const online = navigator.onLine;
  el.statusDot.className = 'status-dot';
  if (state.isSyncing) {
    el.statusDot.classList.add('syncing');
    el.statusText.textContent = 'સિંક થઈ રહ્યું છે...';
  } else if (online) {
    el.statusText.textContent = 'ઓનલાઇન';
  } else {
    el.statusDot.classList.add('offline');
    el.statusText.textContent = 'ઓફલાઇન';
  }
}

function readFsStr(fields, key, fallback = '') {
  return fields?.[key]?.stringValue ?? fallback;
}

async function listFirestoreKathaMeta(idToken) {
  const docs = [];
  let pageToken = '';
  const base = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/kathas`;

  do {
    const params = new URLSearchParams({ pageSize: '300' });
    params.append('mask.fieldPaths', 'title');
    params.append('mask.fieldPaths', 'section');
    params.append('mask.fieldPaths', 'folderPath');
    params.append('mask.fieldPaths', 'format');
    params.append('mask.fieldPaths', 'updatedAt');
    if (pageToken) params.set('pageToken', pageToken);

    const res = await fetchT(`${base}?${params.toString()}`, {
      headers: { Authorization: `Bearer ${idToken}` },
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (Array.isArray(data.documents)) {
      docs.push(...data.documents);
    }
    pageToken = data.nextPageToken || '';
  } while (pageToken);

  return docs;
}

async function fetchFirestoreKathaDoc(docName, idToken) {
  const res = await fetchT(`https://firestore.googleapis.com/v1/${docName}`, {
    headers: { Authorization: `Bearer ${idToken}` },
    cache: 'no-store',
  });
  if (!res.ok) return null;
  return res.json();
}

async function patchFirestoreKathaDoc(topic, idToken) {
  const url =
    `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}` +
    `/databases/(default)/documents/kathas/${encodeURIComponent(topic.id)}` +
    `?updateMask.fieldPaths=title&updateMask.fieldPaths=content&updateMask.fieldPaths=updatedAt`;
  const res = await fetchT(url, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      fields: {
        title: { stringValue: topic.title },
        content: { stringValue: topic.content },
        updatedAt: { stringValue: topic.updatedAt },
      },
    }),
  });
  if (!res.ok) throw new Error(`PATCH HTTP ${res.status}`);
  return res.json();
}

async function pushPendingEdits(idToken) {
  const all = await dbGetAllTopics();
  const pending = all.filter((t) => t.pendingSync && !t.isLocalDraft);
  if (pending.length === 0) return 0;

  let pushed = 0;
  const updated = [];
  for (const t of pending) {
    try {
      await patchFirestoreKathaDoc(t, idToken);
      updated.push({ ...t, pendingSync: false });
      pushed++;
    } catch (err) {
      console.warn('Pending edit push failed:', t.id, err);
    }
  }
  if (updated.length > 0) {
    await dbPutTopics(updated);
  }
  return pushed;
}

async function syncTopics(manual = false) {
  if (state.isSyncing) return;
  if (!getStoredAuth()) return;
  if (!navigator.onLine) {
    updateConnectionUI();
    if (manual) showToast('ઇન્ટરનેટ નથી — ઓફલાઇન ડેટા બતાવી રહ્યા છીએ');
    return;
  }

  state.isSyncing = true;
  updateConnectionUI();
  swRegistration?.update().catch(() => {});

  try {
    const idToken = await getValidIdToken();
    if (!idToken) return;

    const pushedCount = await pushPendingEdits(idToken);

    const remoteMetaDocs = await listFirestoreKathaMeta(idToken);
    const existingTopics = await dbGetAllTopics();
    const existingMap = new Map(existingTopics.map((t) => [t.id, t]));

    const toFetch = [];
    const validRemoteIds = new Set();

    for (const doc of remoteMetaDocs) {
      const docId = doc.name.split('/').pop();
      validRemoteIds.add(docId);
      const fields = doc.fields || {};
      const updatedAt = readFsStr(fields, 'updatedAt');
      const existing = existingMap.get(docId);

      if (existing?.pendingSync) continue;
      if (!existing || !existing.content || existing.updatedAt !== updatedAt) {
        toFetch.push(doc.name);
      }
    }

    const toSave = [];
    // Fetch in batches of 10 so sync stays fast and polite
    for (let i = 0; i < toFetch.length; i += 10) {
      const batch = toFetch.slice(i, i + 10);
      const results = await Promise.all(
        batch.map((name) => fetchFirestoreKathaDoc(name, idToken))
      );
      for (const fullDoc of results) {
        if (!fullDoc) continue;
        const docId = fullDoc.name.split('/').pop();
        const f = fullDoc.fields || {};
        toSave.push({
          id: docId,
          title: readFsStr(f, 'title', docId),
          section: readFsStr(f, 'section', 'vishay'),
          folderPath: readFsStr(f, 'folderPath', ''),
          format: readFsStr(f, 'format', '.md'),
          updatedAt: readFsStr(f, 'updatedAt', ''),
          content: readFsStr(f, 'content', ''),
          isLocalDraft: false,
        });
      }
    }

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

    await loadTopicsFromDB();
    syncUserData();
    if (manual || toSave.length > 0 || pushedCount > 0) {
      if (toSave.length > 0 || pushedCount > 0) {
        showToast(`${toSave.length + pushedCount} કથા સફળતાપૂર્વક સિંક થઈ!`);
      } else {
        showToast('બધી કથાઓ પહેલેથી અપડેટ છે');
      }
    }
  } catch (err) {
    console.warn('Firestore sync failed:', err);
    if (manual) {
      showToast('સિંક કરવામાં સમસ્યા આવી, ઓફલાઇન ડેટા ચાલુ છે');
    }
  } finally {
    state.isSyncing = false;
    updateConnectionUI();
  }
}

function showLoginScreen() {
  el.loginView.hidden = false;
  el.homeView.hidden = true;
  el.readerScroll.hidden = true;
  el.syncNowBtn.hidden = true;
}

function hideLoginScreen() {
  el.loginView.hidden = true;
  el.homeView.hidden = false;
  el.syncNowBtn.hidden = false;
}

/* ---------------- User Data: Bookmarks, Progress, Highlights (synced) ---------------- */
const USERDATA_KEY = 'userData';

function emptyUserData() {
  return { bookmarks: {}, progress: {}, highlights: {} };
}

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

function mergeMaps(a = {}, b = {}) {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) {
    if (!v) continue;
    if (!out[k] || (v.t || 0) > (out[k].t || 0)) out[k] = v;
  }
  return out;
}

function pruneUserData(ud) {
  const cutoff = Date.now() - 90 * 24 * 3600 * 1000;
  for (const [k, h] of Object.entries(ud.highlights)) {
    if (h.deleted && (h.t || 0) < cutoff) delete ud.highlights[k];
  }
  for (const [k, b] of Object.entries(ud.bookmarks)) {
    if (!b.on && (b.t || 0) < cutoff) delete ud.bookmarks[k];
  }
  const prog = Object.entries(ud.progress).sort((x, y) => (y[1].t || 0) - (x[1].t || 0));
  if (prog.length > 600) {
    for (const [k] of prog.slice(600)) delete ud.progress[k];
  }
  return ud;
}

function mergeUserData(a, b) {
  return pruneUserData({
    bookmarks: mergeMaps(a?.bookmarks, b?.bookmarks),
    progress: mergeMaps(a?.progress, b?.progress),
    highlights: mergeMaps(a?.highlights, b?.highlights),
  });
}

function deriveBookmarks() {
  state.bookmarks = new Set(
    Object.entries(state.userData.bookmarks)
      .filter(([, v]) => v.on)
      .map(([k]) => k)
  );
}

async function loadUserData() {
  let ud = await dbGetMeta(USERDATA_KEY, null);
  if (!ud) {
    ud = emptyUserData();
    // જૂના (ફક્ત આ ડિવાઇસના) બુકમાર્ક નવા ફોર્મેટમાં લાવો
    const old = await dbGetMeta('bookmarks', []);
    for (const id of old) ud.bookmarks[id] = { on: true, t: 1 };
    if (old.length) state.userDirty = true;
  }
  state.userData = mergeUserData(emptyUserData(), ud);
  state.lastUserSync = await dbGetMeta('lastUserSync', '');
  deriveBookmarks();
}

let userSaveTimer = null;
let userPushTimer = null;
function touchUserData() {
  state.userDirty = true;
  clearTimeout(userSaveTimer);
  userSaveTimer = setTimeout(() => dbSetMeta(USERDATA_KEY, state.userData), 300);
  clearTimeout(userPushTimer);
  userPushTimer = setTimeout(() => syncUserData(), 8000);
}

function userDocUrl(uid) {
  return (
    `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}` +
    `/databases/(default)/documents/users/${encodeURIComponent(uid)}`
  );
}

async function syncUserData() {
  if (state.userSyncing || !navigator.onLine || !getStoredAuth()) return;
  state.userSyncing = true;
  clearTimeout(userPushTimer);
  try {
    const idToken = await getValidIdToken();
    const uid = getUid();
    if (!idToken || !uid) return;
    const url = userDocUrl(uid);

    const res = await fetchT(url, {
      headers: { Authorization: `Bearer ${idToken}` },
      cache: 'no-store',
    });
    let remote = emptyUserData();
    if (res.ok) {
      const doc = await res.json();
      try {
        remote = JSON.parse(doc.fields?.data?.stringValue || '{}');
      } catch {
        remote = emptyUserData();
      }
    } else if (res.status !== 404) {
      throw new Error(res.status === 403 ? 'RULES' : `HTTP ${res.status}`);
    }

    const remoteNorm = mergeUserData(emptyUserData(), remote);
    const merged = mergeUserData(remoteNorm, state.userData);
    const mergedStr = stableStringify(merged);

    if (mergedStr !== stableStringify(remoteNorm)) {
      const put = await fetchT(url, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({
          fields: {
            data: { stringValue: JSON.stringify(merged) },
            updatedAt: { integerValue: String(Date.now()) },
          },
        }),
        keepalive: mergedStr.length < 60000,
      });
      if (!put.ok) throw new Error(put.status === 403 ? 'RULES' : `PATCH ${put.status}`);
    }

    const localChanged = mergedStr !== stableStringify(state.userData);
    state.userData = merged;
    state.userDirty = false;
    state.userSyncError = '';
    state.lastUserSync = new Date().toLocaleString('gu-IN', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
    await dbSetMeta(USERDATA_KEY, merged);
    await dbSetMeta('lastUserSync', state.lastUserSync);

    if (localChanged) {
      deriveBookmarks();
      if (!el.homeView.hidden) renderTopicsDirectory();
      if (!el.readerScroll.hidden) {
        refreshReaderHighlights();
        updateReaderBookmarkButton(state.activeTopicId);
      }
    }
  } catch (err) {
    state.userSyncError = err.message;
    console.warn('User data sync failed:', err);
  } finally {
    state.userSyncing = false;
  }
}

/* ---------------- Search (all kathas, with snippets) ---------------- */
const searchCache = new Map(); // id -> { u, text }

function getSearchText(topic) {
  let c = searchCache.get(topic.id);
  if (!c || c.u !== topic.updatedAt) {
    // Replace markdown symbols with spaces so positions stay the same as content
    const plain = topic.content.replace(/[#>*`_]/g, ' ').toLowerCase();
    c = { u: topic.updatedAt, text: plain, title: (topic.title || '').toLowerCase() };
    searchCache.set(topic.id, c);
  }
  return c;
}

function countOccurrences(text, term, limit = 9999) {
  if (!term) return 0;
  let n = 0;
  let i = text.indexOf(term);
  while (i !== -1 && n < limit) {
    n++;
    i = text.indexOf(term, i + term.length);
  }
  return n;
}

function highlightTermsHtml(text, terms) {
  let html = escapeHtml(text);
  const sorted = [...terms].filter(Boolean).sort((a, b) => b.length - a.length);
  if (sorted.length === 0) return html;
  const re = new RegExp(
    `(${sorted.map((t) => escapeHtml(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`,
    'gi'
  );
  return html.replace(re, '<mark>$1</mark>');
}

function makeSnippets(topic, phrase, terms, max = 2) {
  const { text } = getSearchText(topic);
  const needle = text.includes(phrase) ? phrase : terms[0];
  const snippets = [];
  let pos = text.indexOf(needle);
  let occ = 0;
  let lastEnd = -1;
  while (pos !== -1 && snippets.length < max) {
    if (pos > lastEnd) {
      const start = Math.max(0, pos - 45);
      const end = Math.min(text.length, pos + needle.length + 70);
      let raw = topic.content.slice(start, end).replace(/[#>*`_]/g, ' ').replace(/\s+/g, ' ').trim();
      if (start > 0) raw = `…${raw}`;
      if (end < text.length) raw = `${raw}…`;
      snippets.push({ html: highlightTermsHtml(raw, terms), occurrence: occ, needle });
      lastEnd = end;
    }
    occ++;
    pos = text.indexOf(needle, pos + needle.length);
  }
  return snippets;
}

function runSearch(query, candidates) {
  const phrase = query.trim().toLowerCase().replace(/\s+/g, ' ');
  const terms = phrase.split(' ').filter(Boolean);
  const results = [];
  for (const t of candidates) {
    const s = getSearchText(t);
    const all = `${s.title}\n${s.text}`;
    if (!terms.every((term) => all.includes(term))) continue;
    let rank = 2;
    if (s.title.includes(phrase)) rank = 0;
    else if (terms.every((term) => s.title.includes(term))) rank = 1;
    const count = countOccurrences(s.text, s.text.includes(phrase) ? phrase : terms[0]);
    results.push({ topic: t, rank, count });
  }
  results.sort(
    (a, b) =>
      a.rank - b.rank ||
      b.count - a.count ||
      a.topic.title.localeCompare(b.topic.title, 'gu', { numeric: true })
  );
  state.searchMeta = new Map(
    results.map((r) => [r.topic.id, { count: r.count, phrase, terms }])
  );
  return results.map((r) => r.topic);
}

/* ---------------- Quick jump: "ગ.પ્ર. 12", "સારંગપુર 5", "પરચો 45" ---------------- */
const GU_DIGITS = '૦૧૨૩૪૫૬૭૮૯';
function toAsciiDigits(str) {
  return str.replace(/[૦-૯]/g, (d) => String(GU_DIGITS.indexOf(d)));
}
// Letters only, without matras / virama / anusvara, so "પરચો" ≈ "પરચા", "ગ.પ્ર." ≈ "ગપર"
function jumpLetters(str) {
  return toAsciiDigits(str)
    .replace(/[ઁ-ઃ઼-્]/g, '')
    .replace(/[^઀-૿a-zA-Z]/g, '')
    .toLowerCase();
}
function firstNumber(str) {
  const m = toAsciiDigits(str).match(/\d+/);
  return m ? Number(m[0]) : null;
}

const jumpCache = new Map(); // id -> { u, num, keys }
function getJumpInfo(topic) {
  let c = jumpCache.get(topic.id);
  if (!c || c.u !== topic.updatedAt || c.title !== topic.title) {
    const keys = [jumpLetters(topic.title.replace(/\d+|[૦-૯]+/g, ' '))];
    for (const part of getTopicFolderParts(topic)) keys.push(jumpLetters(part));
    c = { u: topic.updatedAt, title: topic.title, num: firstNumber(topic.title), keys: keys.filter(Boolean) };
    jumpCache.set(topic.id, c);
  }
  return c;
}

function findQuickJumps(query) {
  const num = firstNumber(query);
  const letters = jumpLetters(query.replace(/\d+|[૦-૯]+/g, ' '));
  if (num == null || !letters) return [];
  const hits = [];
  for (const t of state.topics) {
    const info = getJumpInfo(t);
    if (info.num !== num) continue;
    const titleHit = info.keys[0].startsWith(letters);
    const folderHit = info.keys.slice(1).some((k) => k.startsWith(letters));
    if (titleHit || folderHit) hits.push({ topic: t, rank: titleHit ? 0 : 1 });
  }
  hits.sort(
    (a, b) =>
      a.rank - b.rank ||
      topicLocationLabel(a.topic).localeCompare(topicLocationLabel(b.topic), 'gu', { numeric: true })
  );
  return hits.slice(0, 6).map((h) => h.topic);
}

function renderQuickJumps(topics) {
  if (!topics.length) return;
  const wrap = document.createElement('div');
  wrap.className = 'jump-section';
  wrap.innerHTML = '<div class="recent-heading">⚡ સીધા જાઓ</div>';
  for (const t of topics) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'jump-card';
    b.innerHTML = `
      <span class="jump-card-title">${escapeHtml(t.title)}</span>
      <span class="jump-card-loc">${escapeHtml(topicLocationLabel(t))}</span>
    `;
    b.addEventListener('click', () => openTopicInContext(t));
    wrap.appendChild(b);
  }
  el.topicsDirectory.appendChild(wrap);
}

/* ---------------- Name tap: where else does this person / place appear? ---------------- */
const NAME_SUFFIXES = ['નાં', 'ને', 'ના', 'નો', 'ની', 'નું', 'થી', 'માં', 'એ', 'ઓ'];
function baseName(text) {
  let t = text.replace(/\s+/g, ' ').trim();
  for (const suf of NAME_SUFFIXES) {
    if (t.endsWith(suf) && t.length - suf.length >= 2) {
      t = t.slice(0, -suf.length);
      break;
    }
  }
  if (/[ેો]$/.test(t) && t.length > 3) t = t.slice(0, -1);
  return t;
}

function searchMatches(query, candidates) {
  const saved = state.searchMeta;
  const topics = runSearch(query, candidates);
  const meta = state.searchMeta;
  state.searchMeta = saved;
  return topics.map((t) => ({ topic: t, ...meta.get(t.id) }));
}

function openNameModal(name, kind) {
  const query = baseName(name);
  const results = searchMatches(query, state.topics).filter((r) => r.count > 0);
  const total = results.reduce((s, r) => s + r.count, 0);
  el.nameModalTitle.textContent = `${kind === 'place' ? '📍' : '👤'} ${query}`;
  el.nameModalCount.textContent = `${results.length} કથામાં ${total} વખત`;
  el.nameList.innerHTML = '';
  if (!results.length) {
    el.nameList.innerHTML = '<div class="empty-list">બીજે ક્યાંય મળ્યું નથી.</div>';
  }

  for (const r of results.slice(0, 60)) {
    const card = document.createElement('div');
    card.className = 'topic-card search-result-card';
    const isHere = r.topic.id === state.activeTopicId;
    card.innerHTML = `
      <button type="button" class="search-result-head">
        <div class="topic-card-header">
          <div class="topic-card-title">${escapeHtml(r.topic.title)}${isHere ? ' <span class="here-badge">આ કથા</span>' : ''}</div>
        </div>
        <div class="search-result-meta">
          <span>${escapeHtml(topicLocationLabel(r.topic))}</span>
          <span class="match-count">${r.count} વખત</span>
        </div>
      </button>
    `;
    const go = (occurrence, needle) => {
      el.nameModal.close();
      openTopicInContext(r.topic, { query: needle || query, occurrence, push: true });
    };
    card.querySelector('.search-result-head').addEventListener('click', () => go(0));
    for (const sn of makeSnippets(r.topic, r.phrase, r.terms)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'search-snippet';
      b.innerHTML = sn.html;
      b.addEventListener('click', () => go(sn.occurrence, sn.needle));
      card.appendChild(b);
    }
    el.nameList.appendChild(card);
  }
  el.nameModal.showModal();
  el.nameList.scrollTop = 0;
}

function setupNameTaps() {
  el.chaptersContainer.addEventListener('click', (e) => {
    if (state.editMode || e.target.closest('mark.hl') || selectionJustCleared()) return;
    const span = e.target.closest('.name-person, .name-place');
    if (!span) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    openNameModal(span.textContent, span.classList.contains('name-place') ? 'place' : 'person');
  });
}

/* ---------------- Rendering Main Screen & Reader ---------------- */
async function loadTopicsFromDB() {
  const all = await dbGetAllTopics();
  all.sort((a, b) => a.title.localeCompare(b.title, 'gu', { numeric: true }));
  state.topics = all;
  applyFilters();

  if (state.activeTopicId && !activeEditor) {
    const current = state.topics.find((t) => t.id === state.activeTopicId);
    if (current) renderArticle(current, false);
  }
}

function applySectionUI(section) {
  state.activeSection = section;
  el.tabVishay.classList.toggle('active', section === 'vishay');
  el.tabVishay.setAttribute('aria-selected', String(section === 'vishay'));
  el.tabShastra.classList.toggle('active', section === 'shastra');
  el.tabShastra.setAttribute('aria-selected', String(section === 'shastra'));
}

function restoreHomeNavigation(section, folderPath = []) {
  const sectionChanged = state.activeSection !== section;
  applySectionUI(section);
  state.currentFolderPath = folderPath;
  if (sectionChanged) {
    applyFilters();
  } else {
    renderTopicsDirectory();
  }
}

/* ---------------- History / Back navigation ----------------
   ક્રમ: હોમ (વિષયવાર, d=0) → શાસ્ત્ર (d=1) → ફોલ્ડર (d+1) → કથા (d+1).
   દરેક back બરાબર એક પગલું પાછળ જાય. મેનુ/વિષયસૂચિ/શોધ ખુલ્લા હોય તો
   back પહેલાં તેને બંધ કરે અને history ની entry પાછી મૂકે. */
const NAV_BASE = { view: 'home', section: 'vishay', folderPath: [], d: 0 };
let pendingAfterPop = null;

function navUrl(navState) {
  return navState.view === 'reader'
    ? `${location.pathname}${location.search}#${encodeURIComponent(navState.topicId)}`
    : `${location.pathname}${location.search}`;
}

function navPush(navState) {
  state.nav = navState;
  history.pushState(navState, '', navUrl(navState));
}

function navReplace(navState) {
  state.nav = navState;
  history.replaceState(navState, '', navUrl(navState));
}

function navDepth() {
  return state.nav?.d || 0;
}

function homeNavState() {
  return {
    view: 'home',
    section: state.activeSection,
    folderPath: [...state.currentFolderPath],
    d: (state.activeSection === 'shastra' ? 1 : 0) + state.currentFolderPath.length,
  };
}

function updateHomeBackBtn() {
  const inFolder = state.currentFolderPath.length > 0;
  const show = inFolder || state.activeSection === 'shastra';
  el.homeBackBtn.hidden = !show;
  if (!show) return;

  let label;
  let ariaLabel;
  if (inFolder && state.activeSection === 'shastra' && state.currentFolderPath.length === 1) {
    // શાસ્ત્રની અનુક્રમણિકામાંથી શાસ્ત્રોની યાદી પર પાછા
    label = '← શાસ્ત્ર યાદી';
    ariaLabel = 'શાસ્ત્ર યાદી પર પાછા જાઓ';
  } else if (inFolder) {
    label = '← પાછા';
    ariaLabel = 'પાછલી યાદી પર જાઓ';
  } else {
    label = '← વિષયવાર';
    ariaLabel = 'વિષયવાર કથા પર પાછા જાઓ';
  }
  el.homeBackBtn.textContent = label;
  el.homeBackBtn.title = ariaLabel;
  el.homeBackBtn.setAttribute('aria-label', ariaLabel);
}

/** Home-screen back: pop one folder level, or shastra root → vishay root. */
function goHomeBack() {
  if (state.currentFolderPath.length > 0) {
    state.currentFolderPath.pop();
    navReplace({ ...homeNavState() });
    renderTopicsDirectory();
    updateHomeBackBtn();
    return;
  }
  if (state.activeSection === 'shastra') {
    setActiveSection('vishay');
    return;
  }
  // at vishay root: stay
}

/** Go back to the base (vishay root) entry, then run fn. */
function goToBaseThen(fn) {
  const d = navDepth();
  if (d > 0) {
    pendingAfterPop = fn;
    history.go(-d);
  } else {
    fn();
  }
}

let homeSectionTransitioning = false;
let animateHomeSectionSwitch = null;

function setActiveSection(section, fromPopState = false, onApplied = null, fromSwipe = false) {
  if (homeSectionTransitioning && !fromSwipe && !fromPopState) return;
  if (fromPopState) {
    applySectionUI(section);
    state.currentFolderPath = [];
    applyFilters();
    onApplied?.();
    return;
  }
  if (section === state.activeSection && state.currentFolderPath.length === 0) {
    onApplied?.();
    return;
  }
  goToBaseThen(() => {
    applySectionUI(section);
    state.currentFolderPath = [];
    applyFilters();
    if (section === 'shastra') navPush({ view: 'home', section: 'shastra', folderPath: [], d: 1 });
    else navReplace({ ...NAV_BASE });
    onApplied?.();
  });
}

/** Something open on top of the page that back should close first? */
function closeTopOverlay() {
  if (!el.readerSettingsMenu.hidden) {
    closeReaderSettingsMenu();
    return true;
  }
  if (!el.tocSheet.hidden && el.tocSheet.classList.contains('open')) {
    closeTocSheet();
    return true;
  }
  for (const dlg of [el.noteModal, el.hlModal, el.notesModal, el.nameModal]) {
    if (dlg.open) {
      dlg.close();
      return true;
    }
  }
  if (activeEditor) {
    cancelInlineEditor();
    return true;
  }
  if (state.editMode) {
    setEditMode(false);
    return true;
  }
  if (!el.findBar.hidden) {
    closeFindBar();
    return true;
  }
  if (!el.selToolbar.hidden) {
    window.getSelection()?.removeAllRanges();
    hideSelectionToolbar();
    return true;
  }
  return false;
}

function handlePopState(e) {
  const target = e.state && typeof e.state === 'object' && e.state.view ? e.state : { ...NAV_BASE };

  if (pendingAfterPop) {
    const fn = pendingAfterPop;
    pendingAfterPop = null;
    state.nav = target;
    if (state.activeTopicId) showHomeScreen(true);
    fn();
    return;
  }

  // Back while a menu / sheet / find bar is open: close it and keep our place in history
  if (closeTopOverlay()) {
    history.pushState(state.nav, '', navUrl(state.nav));
    return;
  }

  state.nav = target;
  if (target.view === 'reader' && state.topics.some((t) => t.id === target.topicId)) {
    if (target.section) {
      if (target.section !== state.activeSection) applySectionUI(target.section);
      state.currentFolderPath = [...(target.folderPath || [])];
    }
    openTopic(target.topicId, true);
    return;
  }

  if (state.activeTopicId) showHomeScreen(true);
  const section = target.section === 'shastra' ? 'shastra' : 'vishay';
  const folderPath = Array.isArray(target.folderPath) ? [...target.folderPath] : [];
  if (section !== state.activeSection || folderPath.join('/') !== state.currentFolderPath.join('/')) {
    restoreHomeNavigation(section, folderPath);
  } else {
    renderTopicsDirectory();
  }
}

function getTopicFolderParts(topic) {
  if (topic.folderPath) {
    return topic.folderPath.split('/').filter(Boolean);
  }
  if (!topic.path) return [];
  const clean = topic.path.replace(/^\.\//, '');
  const parts = clean.split('/');
  if (parts.length <= 2) return [];
  return parts.slice(1, -1);
}

function applyFilters() {
  const q = state.searchQuery.trim();
  if (q) {
    // શોધ બંને વિભાગ (વિષયવાર + શાસ્ત્ર) માં થાય છે
    const candidates = state.onlyBookmarks
      ? state.topics.filter((t) => state.bookmarks.has(t.id))
      : state.topics;
    state.filteredTopics = runSearch(q, candidates);
  } else {
    state.searchMeta = new Map();
    state.filteredTopics = state.topics.filter((t) => {
      if ((t.section || 'vishay') !== state.activeSection) return false;
      if (state.onlyBookmarks && !state.bookmarks.has(t.id)) return false;
      return true;
    });
  }

  renderTopicsDirectory();
}

function sectionLabel(section) {
  return section === 'shastra' ? 'શાસ્ત્ર' : 'વિષયવાર';
}

function topicLocationLabel(topic) {
  const parts = getTopicFolderParts(topic);
  return [sectionLabel(topic.section || 'vishay'), ...parts].join(' › ');
}

/** Open a topic with its own folder as the chapter list (used by recent, search, notes). */
function openTopicInContext(topic, opts = {}) {
  const sec = topic.section || 'vishay';
  if (sec !== state.activeSection) applySectionUI(sec);
  state.currentFolderPath = getTopicFolderParts(topic);
  applyFilters();
  openTopic(topic.id, false, opts);
}

function progressBarHtml(topicId) {
  const pr = state.userData.progress[topicId];
  if (!pr) return '';
  const pct = Math.round(Math.min(1, pr.p || 0) * 100);
  if (pct >= 98) return '<div class="read-done">✓ વાંચ્યું</div>';
  return `<div class="read-progress" title="${pct}% વાંચ્યું"><span style="width:${pct}%"></span></div>`;
}

function bookOrder(section, book) {
  return state.topics
    .filter((t) => (t.section || 'vishay') === section && getTopicFolderParts(t)[0] === book)
    .map((t) => ({ t, key: `${getTopicFolderParts(t).join('/')}/${t.title}` }))
    .sort((a, b) => a.key.localeCompare(b.key, 'gu', { numeric: true }))
    .map((x) => x.t);
}

/**
 * "છેલ્લે વાંચેલું" — one row per book (top folder) or loose katha.
 * Finished chapter → suggest the next one; finished loose katha → hidden.
 */
function getRecentItems() {
  const groups = new Map();
  for (const [id, pr] of Object.entries(state.userData.progress)) {
    if (pr.h) continue;
    const topic = state.topics.find((t) => t.id === id);
    if (!topic || (topic.section || 'vishay') !== state.activeSection) continue;
    const book = getTopicFolderParts(topic)[0] || '';
    const key = book ? `book:${book}` : `topic:${id}`;
    const cur = groups.get(key);
    if (!cur || (pr.t || 0) > (cur.pr.t || 0)) groups.set(key, { key, book, topic, pr });
  }

  const items = [];
  for (const g of [...groups.values()].sort((a, b) => (b.pr.t || 0) - (a.pr.t || 0))) {
    const done = (g.pr.p || 0) >= 0.98;
    if (!done) {
      items.push({ ...g, isNext: false });
    } else if (g.book) {
      const order = bookOrder(g.topic.section || 'vishay', g.book);
      const next = order[order.findIndex((t) => t.id === g.topic.id) + 1];
      if (next) items.push({ ...g, topic: next, pr: state.userData.progress[next.id] || { p: 0 }, isNext: true });
    }
  }
  return items;
}

function dismissRecent(item) {
  const t = Date.now();
  for (const [id, pr] of Object.entries(state.userData.progress)) {
    const topic = state.topics.find((x) => x.id === id);
    if (!topic) continue;
    const book = getTopicFolderParts(topic)[0] || '';
    const key = book ? `book:${book}` : `topic:${id}`;
    if (key === item.key) state.userData.progress[id] = { ...pr, h: 1, t };
  }
  touchUserData();
  renderTopicsDirectory();
}

function renderRecentSection() {
  const all = getRecentItems();
  if (all.length === 0) return;
  const items = all.slice(0, 1); // ફક્ત સૌથી છેલ્લે વાંચેલું એક જ

  const wrap = document.createElement('div');
  wrap.className = 'recent-section';
  wrap.innerHTML = '<div class="recent-heading">📖 છેલ્લે વાંચેલું</div>';

  for (const item of items) {
    const { topic, pr, book, isNext } = item;
    const pct = Math.round(Math.min(1, pr.p || 0) * 100);
    const row = document.createElement('div');
    row.className = 'recent-row';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'recent-card';
    const title = book || topic.title;
    const sub = book
      ? `${isNext ? '▶ આગળનું: ' : ''}${topic.title}`
      : topicLocationLabel(topic);
    btn.innerHTML = `
      <div class="recent-card-text">
        <div class="recent-card-title">${escapeHtml(title)}</div>
        <div class="recent-card-loc">${escapeHtml(sub)}</div>
      </div>
      <div class="recent-card-pct">${isNext ? 'નવું' : `${pct}%`}</div>
      <div class="read-progress"><span style="width:${isNext ? 0 : pct}%"></span></div>
    `;
    btn.addEventListener('click', () => openTopicInContext(topic));

    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'recent-dismiss';
    x.title = 'લિસ્ટમાંથી કાઢો';
    x.setAttribute('aria-label', 'લિસ્ટમાંથી કાઢો');
    x.textContent = '✕';
    x.addEventListener('click', () => dismissRecent(item));

    row.append(btn, x);
    wrap.appendChild(row);
  }

  el.topicsDirectory.appendChild(wrap);
}

function createSearchResultCard(topic) {
  const meta = state.searchMeta.get(topic.id);
  const card = document.createElement('div');
  card.className = 'topic-card search-result-card';
  const isStarred = state.bookmarks.has(topic.id);
  const titleHtml = meta ? highlightTermsHtml(topic.title, meta.terms) : escapeHtml(topic.title);

  card.innerHTML = `
    <button type="button" class="search-result-head">
      <div class="topic-card-header">
        <div class="topic-card-title">${titleHtml}</div>
        ${isStarred ? '<span class="topic-card-star" title="બુકમાર્ક">★</span>' : ''}
      </div>
      <div class="search-result-meta">
        <span>${escapeHtml(topicLocationLabel(topic))}</span>
        ${meta?.count ? `<span class="match-count">${meta.count} વખત</span>` : ''}
      </div>
    </button>
  `;
  card.querySelector('.search-result-head').addEventListener('click', () =>
    openTopicInContext(topic, meta?.count ? { query: meta.phrase, occurrence: 0 } : {})
  );

  if (meta) {
    for (const sn of makeSnippets(topic, meta.phrase, meta.terms)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'search-snippet';
      b.innerHTML = sn.html;
      b.addEventListener('click', () =>
        openTopicInContext(topic, { query: sn.needle, occurrence: sn.occurrence })
      );
      card.appendChild(b);
    }
  }
  return card;
}

function renderTopicsDirectory() {
  const q = state.searchQuery.trim();
  const isFlatSearch = Boolean(q || state.onlyBookmarks);

  el.topicsDirectory.innerHTML = '';
  updateHomeBackBtn();

  if (isFlatSearch) {
    const jumps = q ? findQuickJumps(q) : [];
    renderQuickJumps(jumps);
    if (state.filteredTopics.length === 0) {
      if (jumps.length) return;
      const empty = document.createElement('div');
      empty.className = 'empty-list';
      empty.textContent = 'કોઈ કથા મળી નથી. શોધ બદલીને જુઓ.';
      el.topicsDirectory.appendChild(empty);
      return;
    }
    for (const topic of state.filteredTopics.slice(0, 120)) {
      el.topicsDirectory.appendChild(q ? createSearchResultCard(topic) : createTopicCard(topic));
    }
    return;
  }

  if (state.currentFolderPath.length === 0) {
    renderRecentSection();
  }

  // Folder + File browsing at state.currentFolderPath
  const depth = state.currentFolderPath.length;
  const subFolderCounts = new Map();
  const currentFiles = [];

  for (const topic of state.filteredTopics) {
    const parts = getTopicFolderParts(topic);
    const matchesPrefix = state.currentFolderPath.every((seg, i) => parts[i] === seg);
    if (!matchesPrefix) continue;

    if (parts.length === depth) {
      currentFiles.push(topic);
    } else if (parts.length > depth) {
      const nextFolder = parts[depth];
      subFolderCounts.set(nextFolder, (subFolderCounts.get(nextFolder) || 0) + 1);
    }
  }

  const sortedFolders = [...subFolderCounts.keys()].sort((a, b) => a.localeCompare(b, 'gu', { numeric: true }));

  if (sortedFolders.length === 0 && currentFiles.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-list';
    empty.textContent = 'આ વિભાગમાં હજી કોઈ કથા ઉમેરેલી નથી.';
    el.topicsDirectory.appendChild(empty);
    return;
  }

  for (const folderName of sortedFolders) {
    const count = subFolderCounts.get(folderName);
    const fCard = document.createElement('button');
    fCard.className = 'folder-card';
    fCard.innerHTML = `
      <div class="folder-card-left">
        <span class="folder-card-icon" aria-hidden="true">📁</span>
        <div>
          <div class="folder-card-name">${escapeHtml(folderName)}</div>
          <div class="folder-card-count">${count} કથા</div>
        </div>
      </div>
      <span class="folder-card-arrow" aria-hidden="true">›</span>
    `;
    fCard.addEventListener('click', () => {
      state.currentFolderPath.push(folderName);
      navPush({ ...homeNavState(), d: navDepth() + 1 });
      renderTopicsDirectory();
    });
    el.topicsDirectory.appendChild(fCard);
  }

  for (const topic of currentFiles) {
    el.topicsDirectory.appendChild(createTopicCard(topic));
  }
}

function createTopicCard(topic) {
  const card = document.createElement('button');
  card.className = 'topic-card';
  const isStarred = state.bookmarks.has(topic.id);

  card.innerHTML = `
    <div class="topic-card-header">
      <div class="topic-card-title">${escapeHtml(topic.title)}</div>
      ${isStarred ? '<span class="topic-card-star" title="બુકમાર્ક">★</span>' : ''}
    </div>
    ${progressBarHtml(topic.id)}
  `;

  card.addEventListener('click', () =>
    state.onlyBookmarks ? openTopicInContext(topic) : openTopic(topic.id)
  );
  return card;
}

function closeReaderSettingsMenu() {
  if (!el.readerSettingsMenu || el.readerSettingsMenu.hidden) return;
  el.readerSettingsMenu.hidden = true;
  el.readerSettingsBtn.setAttribute('aria-expanded', 'false');
}

function showHomeScreen(fromPopState = false) {
  if (!fromPopState && state.nav?.view === 'reader') {
    history.back();
    return;
  }
  closeTocSheet();
  closeReaderSettingsMenu();
  closeFindBar();
  if (state.editMode) setEditMode(false);
  hideSelectionToolbar();
  recordReadingProgress();
  state.activeTopicId = null;
  renderTopicsDirectory();
  state.loadedChapters = [];
  el.homeTopbar.hidden = false;
  el.homeView.hidden = false;
  el.readerScroll.hidden = true;

  if (state.kathaMode) {
    toggleKathaMode();
  }
}

function openTopic(topicId, fromPopState = false, opts = {}) {
  const topic = state.topics.find((t) => t.id === topicId);
  if (!topic) return;
  const wasOnHome = !state.activeTopicId;
  if (activeEditor) commitInlineEditor();
  if (!wasOnHome && state.activeTopicId !== topicId) recordReadingProgress();
  if (state.activeTopicId !== topicId) state.activeSince = Date.now();
  state.activeTopicId = topicId;
  if (!opts.query) closeFindBar();
  if (!fromPopState) {
    const readerState = {
      view: 'reader',
      topicId,
      section: state.activeSection,
      folderPath: [...state.currentFolderPath],
    };
    if (wasOnHome || opts.push) navPush({ ...readerState, d: navDepth() + 1 });
    else navReplace({ ...readerState, d: navDepth() });
  }

  el.homeTopbar.hidden = true;
  el.homeView.hidden = true;
  el.readerScroll.hidden = false;

  renderArticle(topic, true);

  if (opts.block != null) {
    scrollToBlock(topicId, opts.block, true);
  } else if (opts.query) {
    openFindBar(opts.query, topicId, opts.occurrence || 0);
  } else if (!opts.noResume) {
    resumeInTopic(topicId);
  }
  maybeShowHighlightHint();
}

/** દરેક કથા/પ્રકરણ જ્યાં છેલ્લે વાંચ્યું હોય ત્યાંથી જ ખૂલે */
function resumeInTopic(topicId) {
  const pr = state.userData.progress[topicId];
  if (!pr || pr.b <= 1 || (pr.p || 0) >= 0.98) return false;
  scrollToBlock(topicId, pr.b, false);
  showToast('↺ છેલ્લેથી', {
    label: 'શરૂઆતથી',
    onClick: () => scrollToBlock(topicId, 0, false, true),
    mini: true,
  });
  return true;
}

/* ---------------- Reading Position (resume) ---------------- */
function getReaderTopEdge() {
  const tb = document.getElementById('readerTopbar');
  return (tb ? tb.getBoundingClientRect().bottom : 0) + 8;
}

function getChapterSection(topicId) {
  return state.loadedChapters.find((c) => c.topic.id === topicId)?.sectionEl || null;
}

function scrollToBlock(topicId, b, flash = false, toChapterTop = false) {
  const sectionEl = getChapterSection(topicId);
  if (!sectionEl) return;
  const block = toChapterTop ? null : sectionEl.querySelector(`.article-body [data-b="${b}"]`);
  const target = block?.getClientRects().length ? block : sectionEl;
  const prevBehavior = el.readerScroll.style.scrollBehavior;
  el.readerScroll.style.scrollBehavior = 'auto';
  el.readerScroll.scrollTop += target.getBoundingClientRect().top - getReaderTopEdge() - 6;
  el.readerScroll.style.scrollBehavior = prevBehavior;
  if (flash && target !== sectionEl) {
    target.classList.add('flash');
    setTimeout(() => target.classList.remove('flash'), 1800);
  }
}

function findFirstVisibleBlock(sectionEl) {
  const blocks = [...sectionEl.querySelectorAll('.article-body [data-b]')]
    .filter((block) => block.getClientRects().length);
  if (blocks.length === 0) return null;
  const edge = getReaderTopEdge();
  let lo = 0;
  let hi = blocks.length - 1;
  let ans = blocks.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (blocks[mid].getBoundingClientRect().bottom > edge) {
      ans = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  return { b: Number(blocks[ans].dataset.b), total: blocks.length, position: ans };
}

let progressTimer = null;
function scheduleProgressSave() {
  if (progressTimer) return;
  progressTimer = setTimeout(() => {
    progressTimer = null;
    recordReadingProgress();
  }, 800);
}

function recordReadingProgress() {
  if (el.readerScroll.hidden || !state.activeTopicId) return;
  const id = state.activeTopicId;
  const sectionEl = getChapterSection(id);
  if (!sectionEl) return;
  const v = findFirstVisibleBlock(sectionEl);
  if (!v) return;
  let p = (v.position + 1) / v.total;
  if (sectionEl.getBoundingClientRect().bottom <= window.innerHeight + 4) p = 1;
  p = Math.round(p * 1000) / 1000;
  const prev = state.userData.progress[id];
  if (prev && prev.b === v.b && prev.p === p && !prev.h) return;
  // ફક્ત ખોલીને બંધ કરેલી કથા "છેલ્લે વાંચેલું" માં ન આવે:
  // ઓછામાં ઓછી 20 સેકન્ડ વાંચી હોય અથવા થોડું આગળ વાંચ્યું હોય તો જ નોંધો
  if (!prev && Date.now() - state.activeSince < 20000 && v.position < 3 && p < 0.98) return;
  state.userData.progress[id] = { b: v.b, p, t: Date.now() };
  touchUserData();
}

/* ---------------- Highlights & Notes (select text → highlight) ---------------- */
const HL_COLORS = [
  { c: 'yellow', label: 'પીળો' },
  { c: 'green', label: 'લીલો' },
  { c: 'pink', label: 'ગુલાબી' },
  { c: 'blue', label: 'ભૂરો' },
  { c: 'none', label: 'ફક્ત નોંધ' },
];

function assignBlockIndices(bodyEl) {
  let i = 0;
  const prose = bodyEl.querySelector(':scope > .full-prose');
  const blocks = [...bodyEl.children].filter((child) => child !== prose);
  if (prose) blocks.push(...prose.children);
  for (const child of blocks) {
    if (child.tagName === 'UL' || child.tagName === 'OL') {
      for (const li of child.children) li.dataset.b = String(i++);
    } else {
      child.dataset.b = String(i++);
    }
  }
}

function blockText(node) {
  return (node.textContent || '').replace(/\s+/g, ' ').trim();
}

function newHlId() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Find the block + character range for a saved highlight (survives small edits). */
function resolveHighlight(sectionEl, h) {
  const blocks = [...sectionEl.querySelectorAll('.article-body [data-b]')];
  const direct = blocks.find((n) => n.dataset.b === String(h.b));
  const prefix = (h.x || '').slice(0, 60);

  // Old style (whole paragraph) highlight
  if (h.q == null) {
    let node = direct && blockText(direct).startsWith(prefix) ? direct : null;
    if (!node && prefix) node = blocks.find((n) => blockText(n).startsWith(prefix)) || null;
    return node ? { node, s: 0, e: node.textContent.length } : null;
  }

  const tryNode = (n) => {
    if (!n) return null;
    const t = n.textContent;
    if (t.slice(h.s, h.e) === h.q) return { node: n, s: h.s, e: h.e };
    const i = t.indexOf(h.q);
    return i >= 0 ? { node: n, s: i, e: i + h.q.length } : null;
  };
  const byPrefix = prefix ? blocks.find((n) => blockText(n).startsWith(prefix)) : null;
  return tryNode(byPrefix) || tryNode(direct) || blocks.reduce((acc, n) => acc || tryNode(n), null);
}

/** Wrap characters [s, e) of block's text in <mark> elements. */
function wrapTextRange(block, s, e, make) {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  const targets = [];
  let pos = 0;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const len = node.nodeValue.length;
    const a = Math.max(s, pos);
    const b = Math.min(e, pos + len);
    if (b > a) targets.push({ node, a: a - pos, b: b - pos });
    pos += len;
    if (pos >= e) break;
  }
  const marks = [];
  for (const { node, a, b } of targets) {
    let mid = node;
    if (a > 0) mid = mid.splitText(a);
    if (b - a < mid.nodeValue.length) mid.splitText(b - a);
    const m = make();
    mid.parentNode.replaceChild(m, mid);
    m.appendChild(mid);
    marks.push(m);
  }
  return marks;
}

function clearHighlightMarks(root) {
  const parents = new Set();
  for (const m of root.querySelectorAll('mark.hl')) {
    const p = m.parentNode;
    while (m.firstChild) p.insertBefore(m.firstChild, m);
    p.removeChild(m);
    parents.add(p);
  }
  for (const p of parents) p.normalize();
}

function applyHighlightsToChapter(topicId, sectionEl) {
  clearHighlightMarks(sectionEl);
  const entries = Object.entries(state.userData.highlights)
    .filter(([, h]) => !h.deleted && h.id === topicId)
    .sort((a, b) => (a[1].t || 0) - (b[1].t || 0));
  for (const [key, h] of entries) {
    const r = resolveHighlight(sectionEl, h);
    if (!r) continue; // કથાનું લખાણ બદલાયું — નોંધ યાદીમાં રહે છે
    const marks = wrapTextRange(r.node, r.s, r.e, () => {
      const m = document.createElement('mark');
      m.className = `hl hl-${h.c || 'yellow'}`;
      m.dataset.hk = key;
      return m;
    });
    const last = marks[marks.length - 1];
    if (last && h.n && (h.l || !h.g)) {
      last.classList.add('hl-end');
      last.dataset.note = h.n;
    }
  }
}

function refreshReaderHighlights() {
  for (const ch of state.loadedChapters) applyHighlightsToChapter(ch.topic.id, ch.sectionEl);
}

function groupKeys(key) {
  const h = state.userData.highlights[key];
  if (!h) return [];
  if (!h.g) return [key];
  return Object.entries(state.userData.highlights)
    .filter(([, x]) => !x.deleted && x.g === h.g)
    .map(([k]) => k);
}

/* --- text selection → toolbar --- */
function offsetInBlock(block, container, offset) {
  const r = document.createRange();
  r.selectNodeContents(block);
  r.setEnd(container, offset);
  return r.toString().length;
}

function getSelectionSegments() {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
  if (el.readerScroll.hidden || state.editMode) return null;
  const range = sel.getRangeAt(0);
  const anc =
    range.commonAncestorContainer.nodeType === 1
      ? range.commonAncestorContainer
      : range.commonAncestorContainer.parentElement;
  const body = anc?.closest('.article-body');
  if (!body) return null;
  const sectionEl = body.closest('.chapter-block');
  const segments = [];
  for (const block of body.querySelectorAll('[data-b]')) {
    if (!range.intersectsNode(block)) continue;
    const t = block.textContent;
    let s = block.contains(range.startContainer)
      ? offsetInBlock(block, range.startContainer, range.startOffset)
      : 0;
    let e = block.contains(range.endContainer)
      ? offsetInBlock(block, range.endContainer, range.endOffset)
      : t.length;
    ({ s, e } = snapToGraphemes(t, s, e));
    while (s < e && /\s/.test(t[s])) s++;
    while (e > s && /\s/.test(t[e - 1])) e--;
    if (e > s) segments.push({ block, s, e, q: t.slice(s, e) });
  }
  return segments.length ? { topicId: sectionEl.dataset.topicId, sectionEl, segments } : null;
}

const graphemeSegmenter =
  typeof Intl !== 'undefined' && Intl.Segmenter
    ? new Intl.Segmenter('gu', { granularity: 'grapheme' })
    : null;

/** Expand [s, e) so that Gujarati conjuncts / matras are never cut in half. */
function snapToGraphemes(text, s, e) {
  if (!graphemeSegmenter) return { s, e };
  let ns = s;
  let ne = e;
  for (const seg of graphemeSegmenter.segment(text)) {
    const end = seg.index + seg.segment.length;
    if (seg.index < s && end > s) ns = seg.index;
    if (seg.index < e && end > e) ne = end;
    if (seg.index > e) break;
  }
  return { s: ns, e: ne };
}

let pendingSelection = null;
let selToolbarTimer = null;

/* Chrome નું Copy/Select-all મેનુ હંમેશાં બધાની ઉપર આવે છે અને સિલેક્શનની નજીક દેખાય છે.
   એટલે આપણી પટ્ટી સિલેક્શનની સામેની બાજુએ મૂકીએ (સિલેક્શન ઉપર → પટ્ટી નીચે, અને ઊલટું).
   અને સિલેક્શન છૂટી જાય તો પણ પટ્ટી 6 સેકન્ડ રહે, ડેશવાળી રેખાથી પસંદ કરેલું લખાણ દેખાય. */
const SEL_KEEP_MS = 6000;
let selKeepTimer = null;
let pendingMarks = [];
let lastSelectionAt = 0;

function placeSelectionToolbar(segs) {
  const sel = window.getSelection();
  let rect = null;
  if (sel && sel.rangeCount && !sel.isCollapsed) rect = sel.getRangeAt(0).getBoundingClientRect();
  if (!rect && pendingMarks.length) {
    const a = pendingMarks[0].getBoundingClientRect();
    const b = pendingMarks[pendingMarks.length - 1].getBoundingClientRect();
    rect = { top: a.top, height: b.bottom - a.top };
  }
  if (!rect && segs?.segments?.length) rect = segs.segments[0].block.getBoundingClientRect();
  const mid = rect ? rect.top + rect.height / 2 : window.innerHeight;
  const atTop = mid > window.innerHeight * 0.5;
  el.selToolbar.classList.toggle('at-top', atTop);
  el.selToolbar.classList.toggle('at-bottom', !atTop);
  if (atTop) {
    const tb = document.getElementById('readerTopbar');
    const top = tb && !el.readerScroll.hidden ? tb.getBoundingClientRect().bottom + 8 : 12;
    el.selToolbar.style.top = `${Math.max(8, top)}px`;
  } else {
    el.selToolbar.style.top = '';
  }
}

function clearPendingMarks() {
  const parents = new Set();
  for (const m of pendingMarks) {
    const p = m.parentNode;
    if (!p) continue;
    while (m.firstChild) p.insertBefore(m.firstChild, m);
    p.removeChild(m);
    parents.add(p);
  }
  for (const p of parents) p.normalize();
  pendingMarks = [];
}

function drawPendingMarks(sel) {
  clearPendingMarks();
  for (const seg of sel.segments) {
    if (!seg.block.isConnected) continue;
    pendingMarks.push(
      ...wrapTextRange(seg.block, seg.s, seg.e, () => {
        const m = document.createElement('mark');
        m.className = 'hl-pending';
        return m;
      })
    );
  }
}

function hideSelectionToolbar() {
  clearTimeout(selKeepTimer);
  clearPendingMarks();
  el.selToolbar.hidden = true;
  pendingSelection = null;
  csel.active = false;
  csel.anchor = null;
  csel.focus = null;
  if (selHandles) for (const h of selHandles) h.hidden = true;
}

function selectionJustCleared() {
  return Date.now() - lastSelectionAt < 600 || pendingMarks.length > 0;
}

function updateSelectionToolbar() {
  if (el.hlModal.open) return;
  const segs = getSelectionSegments();
  if (segs) {
    clearTimeout(selKeepTimer);
    clearPendingMarks();
    pendingSelection = segs;
    lastSelectionAt = Date.now();
    placeSelectionToolbar(segs);
    el.selToolbar.hidden = false;
    return;
  }
  if (pendingSelection && !el.selToolbar.hidden) {
    // Selection was cleared (e.g. a tap to close Chrome's menu) — keep our bar for a moment
    if (!pendingMarks.length) drawPendingMarks(pendingSelection);
    clearTimeout(selKeepTimer);
    selKeepTimer = setTimeout(hideSelectionToolbar, SEL_KEEP_MS);
    return;
  }
  hideSelectionToolbar();
}

function createHighlightsFromSelection(sel, color, note) {
  clearTimeout(selKeepTimer);
  clearPendingMarks();
  const g = sel.segments.length > 1 ? newHlId() : '';
  const t = Date.now();
  sel.segments.forEach((seg, i) => {
    const key = `${sel.topicId}::${newHlId()}`;
    state.userData.highlights[key] = {
      id: sel.topicId,
      b: Number(seg.block.dataset.b),
      x: blockText(seg.block).slice(0, 60),
      s: seg.s,
      e: seg.e,
      q: seg.q.slice(0, 1500),
      c: color,
      n: note,
      t,
      ...(g ? { g, l: i === sel.segments.length - 1 ? 1 : 0 } : {}),
    };
  });
  applyHighlightsToChapter(sel.topicId, sel.sectionEl);
  touchUserData();
  window.getSelection()?.removeAllRanges();
  hideSelectionToolbar();
}

/* --- highlight / note sheet --- */
let hlTarget = null; // { mode: 'new', sel, color } | { mode: 'edit', keys, topicId, color }

function openHighlightSheetForSelection() {
  if (!pendingSelection) return;
  hlTarget = { mode: 'new', sel: pendingSelection, color: 'yellow' };
  const text = pendingSelection.segments.map((s) => s.q).join(' … ');
  el.hlPreview.textContent = text.length > 220 ? `${text.slice(0, 220)}…` : text;
  el.hlNoteInput.value = '';
  el.hlRemoveBtn.hidden = true;
  renderHlColorButtons();
  el.hlModal.showModal();
}

function openHighlightSheetForMark(mark) {
  const key = mark.dataset.hk;
  const h = state.userData.highlights[key];
  if (!h) return;
  const keys = groupKeys(key);
  const items = keys.map((k) => state.userData.highlights[k]);
  hlTarget = { mode: 'edit', keys, topicId: h.id, color: h.c || 'yellow' };
  const text = items.map((x) => x.q ?? x.x ?? '').join(' … ');
  el.hlPreview.textContent = text.length > 220 ? `${text.slice(0, 220)}…` : text;
  el.hlNoteInput.value = h.n || '';
  el.hlRemoveBtn.hidden = false;
  renderHlColorButtons();
  el.hlModal.showModal();
}

function renderHlColorButtons() {
  el.hlColors.innerHTML = '';
  for (const { c, label } of HL_COLORS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `hl-color-btn hl-swatch-${c}${hlTarget?.color === c ? ' active' : ''}`;
    b.textContent = label;
    b.setAttribute('aria-pressed', String(hlTarget?.color === c));
    b.addEventListener('click', () => {
      hlTarget.color = c;
      renderHlColorButtons();
    });
    el.hlColors.appendChild(b);
  }
}

function repaintTopic(topicId) {
  const sectionEl = getChapterSection(topicId);
  if (sectionEl) applyHighlightsToChapter(topicId, sectionEl);
}

function saveHighlight() {
  if (!hlTarget) return;
  const note = el.hlNoteInput.value.trim();
  const { color } = hlTarget;
  if (color === 'none' && !note) {
    removeHighlight();
    return;
  }
  if (hlTarget.mode === 'new') {
    createHighlightsFromSelection(hlTarget.sel, color, note);
  } else {
    const t = Date.now();
    for (const k of hlTarget.keys) {
      state.userData.highlights[k] = { ...state.userData.highlights[k], c: color, n: note, t };
    }
    repaintTopic(hlTarget.topicId);
    touchUserData();
  }
  el.hlModal.close();
  hlTarget = null;
  showToast(note ? 'નોંધ સેવ થઈ' : 'હાઇલાઇટ થયું');
}

function removeHighlight() {
  if (!hlTarget) return;
  if (hlTarget.mode === 'edit') {
    const t = Date.now();
    for (const k of hlTarget.keys) state.userData.highlights[k] = { deleted: true, t };
    repaintTopic(hlTarget.topicId);
    touchUserData();
  }
  el.hlModal.close();
  hlTarget = null;
}

function setupHighlightInteractions() {
  setupCustomSelection();
  // એપ આખી ઝૂમ ન થાય (અક્ષરનું કદ ⚙ માંથી બદલાય છે)
  document.addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && ['+', '-', '=', '0'].includes(e.key)) e.preventDefault();
  });
  for (const g of ['gesturestart', 'gesturechange']) document.addEventListener(g, (e) => e.preventDefault());

  // keep the text selection alive while tapping the toolbar
  // (Only mouse: keep focus where it is. On touch, preventDefault would swallow the tap.)
  el.selToolbar.addEventListener('mousedown', (e) => e.preventDefault());
  el.selToolbar.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const sel = getSelectionSegments() || pendingSelection;
    if (!sel) return;
    pendingSelection = sel;
    if (btn.dataset.color) {
      createHighlightsFromSelection(sel, btn.dataset.color, '');
    } else if (btn.id === 'selNoteBtn') {
      openHighlightSheetForSelection();
    } else if (btn.id === 'selCopyBtn') {
      navigator.clipboard?.writeText(sel.segments.map((s) => s.q).join('\n')).then(
        () => showToast('કૉપિ થયું'),
        () => {}
      );
    } else if (btn.id === 'selCloseBtn') {
      window.getSelection()?.removeAllRanges();
      hideSelectionToolbar();
    }
  });

  // tap an existing highlight → edit / note / delete
  el.chaptersContainer.addEventListener('click', (e) => {
    if (state.editMode) return;
    const mark = e.target.closest('mark.hl');
    if (!mark || selectionJustCleared()) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    openHighlightSheetForMark(mark);
  });
}

/* ---------------- Custom text selection (no Chrome copy menu / Touch-to-Search) ----------------
   કથાના લખાણમાં Chrome નું પોતાનું સિલેક્શન બંધ છે (CSS user-select:none).
   લાંબુ દબાવો → શબ્દ પસંદ, ખેંચો → વધુ લખાણ, ગોળ હેન્ડલ ખેંચી નાનું-મોટું કરો. */
const LONG_PRESS_MS = 450;
const csel = { anchor: null, focus: null, body: null, active: false, dragging: null };
let selHandles = null;

function blocksOf(body) {
  return [...body.querySelectorAll('[data-b]')];
}

function textIndexAtPoint(block, x, y) {
  const nodes = [];
  let total = 0;
  const w = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) {
    nodes.push({ n: w.currentNode, start: total });
    total += w.currentNode.nodeValue.length;
  }
  if (!total) return 0;
  const r = document.createRange();
  const rectAt = (i) => {
    let k = nodes.length - 1;
    while (k > 0 && nodes[k].start > i) k--;
    const { n, start } = nodes[k];
    const o = Math.min(i - start, n.nodeValue.length - 1);
    r.setStart(n, o);
    r.setEnd(n, o + 1);
    return r.getClientRects()[0] || r.getBoundingClientRect();
  };
  let lo = 0;
  let hi = total;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const rc = rectAt(mid);
    let before;
    if (!rc || (rc.width === 0 && rc.height === 0)) before = true;
    else if (y > rc.bottom) before = true;
    else if (y < rc.top) before = false;
    else before = x > rc.left + rc.width / 2;
    if (before) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function blockNearPoint(body, x, y) {
  const hit = document.elementFromPoint(x, y)?.closest?.('[data-b]');
  if (hit && body.contains(hit)) return hit;
  const blocks = blocksOf(body);
  for (const b of blocks) {
    if (b.getBoundingClientRect().bottom >= y) return b;
  }
  return blocks[blocks.length - 1] || null;
}

function caretAtPoint(body, x, y) {
  const block = blockNearPoint(body, x, y);
  if (!block) return null;
  return { block, off: textIndexAtPoint(block, x, y) };
}

function wordAt(block, off) {
  const t = block.textContent;
  let s = Math.min(off, t.length);
  let e = s;
  while (s > 0 && !/\s/.test(t[s - 1])) s--;
  while (e < t.length && !/\s/.test(t[e])) e++;
  if (e === s && e < t.length) e++;
  return { s, e };
}

function segmentsFromCaret(body, a, f) {
  const blocks = blocksOf(body);
  let ia = blocks.indexOf(a.block);
  let ifo = blocks.indexOf(f.block);
  if (ia < 0 || ifo < 0) return [];
  let start = a;
  let end = f;
  if (ia > ifo || (ia === ifo && a.off > f.off)) {
    [start, end] = [f, a];
    [ia, ifo] = [ifo, ia];
  }
  const segs = [];
  for (let i = ia; i <= ifo; i++) {
    const block = blocks[i];
    const t = block.textContent;
    let s = i === ia ? start.off : 0;
    let e = i === ifo ? end.off : t.length;
    ({ s, e } = snapToGraphemes(t, s, e));
    while (s < e && /\s/.test(t[s])) s++;
    while (e > s && /\s/.test(t[e - 1])) e--;
    if (e > s) segs.push({ block, s, e, q: t.slice(s, e) });
  }
  return segs;
}

function ensureSelHandles() {
  if (selHandles) return selHandles;
  selHandles = ['start', 'end'].map((which) => {
    const h = document.createElement('div');
    h.className = `sel-handle sel-handle-${which}`;
    h.hidden = true;
    h.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      h.setPointerCapture(e.pointerId);
      // dragging "start" handle moves whichever caret is earlier
      const segs = pendingSelection?.segments;
      if (!segs?.length) return;
      const first = segs[0];
      const last = segs[segs.length - 1];
      const fixed = which === 'start' ? { block: last.block, off: last.e } : { block: first.block, off: first.s };
      csel.anchor = fixed;
      csel.dragging = 'handle';
    });
    h.addEventListener('pointermove', (e) => {
      if (csel.dragging !== 'handle') return;
      const c = caretAtPoint(csel.body, e.clientX, e.clientY - 28);
      if (c) {
        csel.focus = c;
        scheduleSelectionRedraw();
      }
    });
    const end = () => {
      if (csel.dragging === 'handle') {
        lastSelectionAt = Date.now();
        csel.dragging = null;
        finishCustomSelection();
      }
    };
    h.addEventListener('pointerup', end);
    h.addEventListener('pointercancel', end);
    document.body.appendChild(h);
    return h;
  });
  return selHandles;
}

function positionSelHandles() {
  const [hs, he] = ensureSelHandles();
  if (!pendingMarks.length || el.readerScroll.hidden) {
    hs.hidden = true;
    he.hidden = true;
    return;
  }
  const r1 = pendingMarks[0].getClientRects()[0];
  const lastRects = pendingMarks[pendingMarks.length - 1].getClientRects();
  const r2 = lastRects[lastRects.length - 1];
  if (!r1 || !r2) return;
  hs.style.left = `${r1.left}px`;
  hs.style.top = `${r1.bottom}px`;
  he.style.left = `${r2.right}px`;
  he.style.top = `${r2.bottom}px`;
  hs.hidden = false;
  he.hidden = false;
}

let selRedrawQueued = false;
function scheduleSelectionRedraw() {
  if (selRedrawQueued) return;
  selRedrawQueued = true;
  requestAnimationFrame(() => {
    selRedrawQueued = false;
    if (!csel.anchor || !csel.focus || !csel.body) return;
    const segments = segmentsFromCaret(csel.body, csel.anchor, csel.focus);
    if (!segments.length) return;
    const sectionEl = csel.body.closest('.chapter-block');
    pendingSelection = { topicId: sectionEl.dataset.topicId, sectionEl, segments };
    drawPendingMarks(pendingSelection);
    positionSelHandles();
  });
}

function finishCustomSelection() {
  requestAnimationFrame(() => {
    if (!pendingSelection) return;
    lastSelectionAt = Date.now();
    clearTimeout(selKeepTimer);
    placeSelectionToolbar(pendingSelection);
    el.selToolbar.hidden = false;
    positionSelHandles();
  });
}

function startCustomSelection(body, x, y, asWord) {
  const c = caretAtPoint(body, x, y);
  if (!c) return false;
  hideSelectionToolbar();
  csel.body = body;
  if (asWord) {
    const { s, e } = wordAt(c.block, c.off);
    csel.anchor = { block: c.block, off: s };
    csel.focus = { block: c.block, off: e };
  } else {
    csel.anchor = c;
    csel.focus = c;
  }
  csel.active = true;
  scheduleSelectionRedraw();
  return true;
}

function customSelectionBusy() {
  return csel.active || Boolean(csel.dragging) || Boolean(pendingSelection);
}

function setupCustomSelection() {
  let pressTimer = null;
  let down = null; // { x, y, type, body }

  // No native long-press menu on the katha text
  el.chaptersContainer.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.article-body') && !e.target.closest('.inline-editor')) e.preventDefault();
  });

  el.chaptersContainer.addEventListener('pointerdown', (e) => {
    if (state.editMode || e.button > 0) return;
    const body = e.target.closest('.article-body');
    if (!body || e.target.closest('.inline-editor')) return;
    down = { x: e.clientX, y: e.clientY, type: e.pointerType, body, id: e.pointerId };
    clearTimeout(pressTimer);
    if (e.pointerType !== 'mouse') {
      pressTimer = setTimeout(() => {
        if (!down) return;
        if (startCustomSelection(down.body, down.x, down.y, true)) {
          csel.dragging = 'press';
          navigator.vibrate?.(12);
        }
      }, LONG_PRESS_MS);
    }
  });

  el.chaptersContainer.addEventListener('pointermove', (e) => {
    if (!down || e.pointerId !== down.id) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    if (!csel.dragging) {
      if (moved > 10) clearTimeout(pressTimer); // finger is scrolling
      if (down.type === 'mouse' && moved > 6 && (e.buttons & 1)) {
        if (startCustomSelection(down.body, down.x, down.y, false)) csel.dragging = 'press';
      }
      if (!csel.dragging) return;
    }
    if (csel.dragging === 'press') {
      const c = caretAtPoint(csel.body, e.clientX, e.clientY);
      if (c) {
        if (csel.anchor.block === csel.focus.block && csel.dragging === 'press' && down.type !== 'mouse') {
          // keep the whole first word selected when dragging from a long-press
          const w = wordAt(csel.anchor.block, csel.anchor.off);
          const blocks = blocksOf(csel.body);
          const forward =
            blocks.indexOf(c.block) > blocks.indexOf(csel.anchor.block) ||
            (c.block === csel.anchor.block && c.off >= w.s);
          csel.anchor = { block: csel.anchor.block, off: forward ? w.s : w.e };
        }
        csel.focus = c;
        scheduleSelectionRedraw();
      }
    }
  });

  const endPress = () => {
    clearTimeout(pressTimer);
    if (csel.dragging === 'press') {
      lastSelectionAt = Date.now(); // the click that follows this release must not clear it
      csel.dragging = null;
      csel.active = false;
      finishCustomSelection();
    }
    down = null;
  };
  el.chaptersContainer.addEventListener('pointerup', endPress);
  el.chaptersContainer.addEventListener('pointercancel', () => {
    clearTimeout(pressTimer);
    if (csel.dragging === 'press') endPress();
    down = null;
  });

  // While extending a selection, the page must not scroll
  el.chaptersContainer.addEventListener(
    'touchmove',
    (e) => {
      if (csel.dragging) e.preventDefault();
    },
    { passive: false }
  );

  // Tap anywhere else clears the selection (and that tap does nothing else)
  el.chaptersContainer.addEventListener(
    'click',
    (e) => {
      if (Date.now() - lastSelectionAt < 350) {
        e.stopPropagation();
        return;
      }
      if (pendingSelection && !csel.dragging) {
        hideSelectionToolbar();
        lastSelectionAt = Date.now();
        e.stopPropagation();
      }
    },
    true
  );

  el.readerScroll.addEventListener('scroll', () => {
    if (pendingMarks.length) requestAnimationFrame(positionSelHandles);
  });
}

function maybeShowHighlightHint() {
  if (localStorage.getItem('katha_hl_hint3')) return;
  setTimeout(() => {
    if (el.readerScroll.hidden || localStorage.getItem('katha_hl_hint3')) return;
    localStorage.setItem('katha_hl_hint3', '1');
    showToast('શબ્દ પર લાંબુ દબાવો, ખેંચીને વધુ લખાણ પસંદ કરો — પછી રંગ/નોંધ');
  }, 5200);
}

function getActiveHighlightsGrouped() {
  const groups = new Map();
  const seenGroup = new Set();
  const all = Object.entries(state.userData.highlights).filter(([, h]) => !h.deleted && h.id);
  for (const [key, h] of all) {
    let item;
    if (h.g) {
      if (seenGroup.has(h.g)) continue;
      seenGroup.add(h.g);
      const parts = all.filter(([, x]) => x.g === h.g).map(([, x]) => x).sort((a, b) => a.b - b.b);
      item = { ...h, b: parts[0].b, text: parts.map((x) => x.q).join(' … '), key };
    } else {
      item = { ...h, text: h.q ?? h.x ?? '', key };
    }
    if (!groups.has(h.id)) groups.set(h.id, []);
    groups.get(h.id).push(item);
  }
  const list = [...groups.entries()].map(([id, items]) => ({
    id,
    topic: state.topics.find((t) => t.id === id) || null,
    items: items.sort((a, b) => a.b - b.b || (a.s || 0) - (b.s || 0)),
    latest: Math.max(...items.map((i) => i.t || 0)),
  }));
  list.sort((a, b) => b.latest - a.latest);
  return list;
}

function renderNotesList() {
  const groups = getActiveHighlightsGrouped();
  const total = groups.reduce((s, g) => s + g.items.length, 0);
  el.notesCount.textContent = `${groups.length} કથા • ${total} હાઇલાઇટ/નોંધ`;
  el.notesList.innerHTML = '';

  if (total === 0) {
    el.notesList.innerHTML =
      '<div class="empty-list">હજી કોઈ હાઇલાઇટ નથી.<br />કથા વાંચતી વખતે લખાણ પર લાંબુ દબાવી સિલેક્ટ કરો.</div>';
  }

  for (const g of groups) {
    const groupEl = document.createElement('section');
    groupEl.className = 'notes-group';
    const title = g.topic ? g.topic.title : '(આ કથા હવે મળતી નથી)';
    const loc = g.topic ? topicLocationLabel(g.topic) : '';
    groupEl.innerHTML = `
      <div class="notes-group-title">${escapeHtml(title)}</div>
      ${loc ? `<div class="notes-group-loc">${escapeHtml(loc)}</div>` : ''}
    `;
    for (const h of g.items) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = `notes-item hl-border-${h.c || 'yellow'}`;
      item.disabled = !g.topic;
      const text = h.text;
      item.innerHTML = `
        <div class="notes-item-text">${escapeHtml(text.length > 220 ? `${text.slice(0, 220)}…` : text)}</div>
        ${h.n ? `<div class="notes-item-note">📝 ${escapeHtml(h.n)}</div>` : ''}
      `;
      item.addEventListener('click', () => {
        el.notesModal.close();
        openTopicInContext(g.topic, { block: h.b });
      });
      groupEl.appendChild(item);
    }
    el.notesList.appendChild(groupEl);
  }

  if (state.userSyncError === 'RULES') {
    el.notesSyncStatus.textContent =
      '⚠ Firebase સિંક બંધ છે: Firestore Rules અપડેટ કરવાના બાકી છે (README જુઓ). નોંધો આ ડિવાઇસમાં સુરક્ષિત છે.';
  } else if (state.userSyncError) {
    el.notesSyncStatus.textContent = `⚠ સિંક થઈ શક્યું નહીં (${state.userSyncError}) — ઓનલાઇન થતાં ફરી પ્રયત્ન થશે`;
  } else {
    el.notesSyncStatus.textContent = state.lastUserSync
      ? `☁ છેલ્લું સિંક: ${state.lastUserSync}`
      : '☁ ઓનલાઇન થતાં Firebase માં સિંક થશે';
  }
}

function openNotesModal() {
  renderNotesList();
  el.notesModal.showModal();
  syncUserData().then(() => {
    if (el.notesModal.open) renderNotesList();
  });
}

function exportNotesMarkdown() {
  const groups = getActiveHighlightsGrouped();
  const colorName = Object.fromEntries(HL_COLORS.map((x) => [x.c, x.label]));
  const lines = ['# મારી હાઇલાઇટ અને નોંધો', ''];
  for (const g of groups) {
    lines.push(`## ${g.topic ? g.topic.title : '(કથા મળતી નથી)'}`);
    if (g.topic) lines.push(`_${topicLocationLabel(g.topic)}_`);
    lines.push('');
    for (const h of g.items) {
      lines.push(`> ${h.text.replace(/\n/g, ' ')}`);
      if (h.n) lines.push('', `📝 ${h.n}`);
      if (h.c && h.c !== 'none') lines.push('', `_(${colorName[h.c] || h.c})_`);
      lines.push('');
    }
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `katha-notes-${new Date().toISOString().slice(0, 10)}.md`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------------- Inline editing inside the reader ---------------- */
let activeEditor = null; // { kind, topicId, a, b, block, wrap, input, original }

function setEditMode(on) {
  if (!on && activeEditor) commitInlineEditor();
  state.editMode = on;
  document.body.classList.toggle('edit-mode', on);
  el.editTopicBtn.setAttribute('aria-pressed', String(on));
  el.editTopicBtn.textContent = on ? '✓' : '✎';
  el.editTopicBtn.title = on ? 'સુધારો પૂરો કરો' : 'આ જ સ્ક્રીનમાં સુધારો કરો';
  if (on) {
    closeFindBar();
    window.getSelection()?.removeAllRanges();
    hideSelectionToolbar();
    showToast('સુધારવા માટે કોઈ ફકરા કે શીર્ષક પર ટૅપ કરો');
  }
}

function editorIsDirty(ed = activeEditor) {
  return Boolean(ed) && ed.input.value !== ed.original;
}

function autoSizeTextarea(t) {
  t.style.height = 'auto';
  t.style.height = `${t.scrollHeight + 4}px`;
}

function buildEditorShell(kind) {
  const wrap = document.createElement('div');
  wrap.className = `inline-editor inline-editor-${kind}`;
  const input = document.createElement(kind === 'title' ? 'input' : 'textarea');
  input.className = 'inline-editor-input';
  if (kind === 'title') input.type = 'text';
  const actions = document.createElement('div');
  actions.className = 'inline-editor-actions';
  actions.innerHTML = `
    <span class="inline-editor-hint">${
      kind === 'title'
        ? 'કથાનું શીર્ષક'
        : '## શીર્ષક • &gt; શ્લોક • &gt;&gt; કીર્તન • - યાદી • **ઘાટું** — ખાલી કરશો તો આ ભાગ નીકળી જશે'
    }</span>
    <button type="button" class="btn-secondary btn-sm" data-act="cancel">રદ</button>
    <button type="button" class="btn-primary btn-sm" data-act="save">સેવ</button>
  `;
  wrap.append(input, actions);
  actions.addEventListener('click', (e) => {
    const act = e.target.closest('button')?.dataset.act;
    if (act === 'save') commitInlineEditor();
    if (act === 'cancel') cancelInlineEditor();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') cancelInlineEditor();
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || kind === 'title')) {
      e.preventDefault();
      commitInlineEditor();
    }
  });
  return { wrap, input };
}

function openInlineEditor(block) {
  const sectionEl = block.closest('.chapter-block');
  const topic = state.topics.find((t) => t.id === sectionEl?.dataset.topicId);
  if (!topic || !block.dataset.src) return;
  const [a, b] = block.dataset.src.split('-').map(Number);
  const lines = topic.content.replace(/\r\n/g, '\n').split('\n');
  const original = lines.slice(a, b + 1).join('\n');

  const { wrap, input } = buildEditorShell('block');
  input.value = original;
  block.after(wrap);
  block.hidden = true;
  activeEditor = { kind: 'block', topicId: topic.id, a, b, block, wrap, input, original };
  input.addEventListener('input', () => autoSizeTextarea(input));
  autoSizeTextarea(input);
  input.focus({ preventScroll: true });
}

function openTitleEditor(titleEl) {
  const sectionEl = titleEl.closest('.chapter-block');
  const topic = state.topics.find((t) => t.id === sectionEl?.dataset.topicId);
  if (!topic) return;
  const { wrap, input } = buildEditorShell('title');
  input.value = topic.title;
  titleEl.after(wrap);
  titleEl.hidden = true;
  activeEditor = {
    kind: 'title',
    topicId: topic.id,
    block: titleEl,
    wrap,
    input,
    original: topic.title,
  };
  input.focus({ preventScroll: true });
}

function cancelInlineEditor() {
  const ed = activeEditor;
  if (!ed) return;
  activeEditor = null;
  ed.wrap.remove();
  ed.block.hidden = false;
}

function applyTopicEditLocally(topic, changes) {
  const updated = {
    ...topic,
    ...changes,
    updatedAt: `edit-${Date.now()}`,
    pendingSync: !topic.isLocalDraft,
  };
  const swap = (arr) => arr.map((t) => (t.id === topic.id ? updated : t));
  state.topics = swap(state.topics);
  state.filteredTopics = swap(state.filteredTopics);
  state.readerChapterList = swap(state.readerChapterList);
  return updated;
}

async function persistTopicEdit(updated) {
  await dbPutTopics([updated]);
  if (!updated.isLocalDraft && navigator.onLine && getStoredAuth()) {
    try {
      const idToken = await getValidIdToken();
      if (idToken) {
        await patchFirestoreKathaDoc(updated, idToken);
        updated.pendingSync = false;
        await dbPutTopics([{ ...updated, pendingSync: false }]);
        showToast('સુધારો સેવ થયો ✓');
        return;
      }
    } catch (err) {
      console.warn('Firestore edit sync deferred:', err);
    }
  }
  showToast(updated.isLocalDraft ? 'સુધારો સેવ થયો ✓' : 'સુધારો ઓફલાઇન સેવ થયો — ઓનલાઇન થતાં સિંક થશે');
}

function rebuildChapter(topic) {
  const idx = state.loadedChapters.findIndex((c) => c.topic.id === topic.id);
  if (idx < 0) return null;
  const old = state.loadedChapters[idx];
  const block = buildChapterBlock(topic, old.index);
  old.sectionEl.replaceWith(block.sectionEl);
  state.loadedChapters[idx] = block;
  rebuildReaderHeadingsAndToc();
  return block.sectionEl;
}

/** Save the open editor. Returns { topicId, b, delta } (delta = change in block count). */
function commitInlineEditor() {
  const ed = activeEditor;
  if (!ed) return null;
  const topic = state.topics.find((t) => t.id === ed.topicId);
  if (!topic || !editorIsDirty(ed)) {
    cancelInlineEditor();
    return { topicId: ed.topicId, b: Number(ed.block.dataset.b), delta: 0 };
  }

  let changes;
  if (ed.kind === 'title') {
    const v = ed.input.value.trim();
    if (!v) {
      showToast('શીર્ષક ખાલી ન રાખી શકાય');
      return null;
    }
    changes = { title: v };
  } else {
    const lines = topic.content.replace(/\r\n/g, '\n').split('\n');
    const text = ed.input.value.replace(/\r\n/g, '\n');
    const repl = text.trim() === '' ? [] : text.replace(/\n+$/, '').split('\n');
    const content = [...lines.slice(0, ed.a), ...repl, ...lines.slice(ed.b + 1)]
      .join('\n')
      .replace(/\n{3,}/g, '\n\n');
    if (new TextEncoder().encode(content).length > MAX_DOC_BYTES) {
      showToast('કથા ખૂબ મોટી થઈ જશે (1MB થી વધુ) — કમ્પ્યુટર પર ફાઇલમાં સુધારો કરો.');
      return null;
    }
    changes = { content };
  }

  const oldSection = getChapterSection(ed.topicId);
  const oldCount = oldSection ? oldSection.querySelectorAll('.article-body [data-b]').length : 0;
  activeEditor = null;

  const updated = applyTopicEditLocally(topic, changes);
  const newSection = rebuildChapter(updated);
  if (ed.kind === 'title') renderChapterStrip();
  persistTopicEdit(updated);

  const newCount = newSection ? newSection.querySelectorAll('.article-body [data-b]').length : 0;
  return { topicId: ed.topicId, b: Number(ed.block.dataset.b), delta: newCount - oldCount };
}

function setupInlineEditing() {
  el.editTopicBtn.addEventListener('click', () => setEditMode(!state.editMode));
  el.fullEditBtn?.addEventListener('click', () => {
    closeReaderSettingsMenu();
    if (activeEditor) commitInlineEditor();
    openNoteModalForEdit();
  });

  el.chaptersContainer.addEventListener('click', (e) => {
    if (!state.editMode || e.target.closest('.inline-editor')) return;
    let title = e.target.closest('.article-title');
    let block = e.target.closest('.article-body [data-src]');
    if (!title && !block) {
      if (e.target.closest('.txt-plain')) {
        showToast('આ .txt ફાઇલ છે — ⚙ માં "આખી કથા સુધારો" વાપરો');
      }
      return;
    }

    if (activeEditor) {
      // Save the current editor first, then re-find the tapped spot in the rebuilt chapter
      const topicId = block?.closest('.chapter-block')?.dataset.topicId ||
        title?.closest('.chapter-block')?.dataset.topicId;
      const tappedB = block ? Number(block.dataset.b) : null;
      const res = commitInlineEditor();
      if (!res) return;
      const sectionEl = getChapterSection(topicId);
      if (!sectionEl) return;
      if (title) {
        title = sectionEl.querySelector('.article-title');
      } else {
        const b = res.topicId === topicId && tappedB > res.b ? tappedB + res.delta : tappedB;
        block = sectionEl.querySelector(`.article-body [data-b="${b}"]`);
        if (block && !block.dataset.src) block = block.closest('[data-src]');
      }
      if (!title && !block) return;
    }
    if (title) openTitleEditor(title);
    else openInlineEditor(block);
  });
}

/* ---------------- Find inside the open katha ---------------- */
const finder = { query: '', topicId: null, marks: [], idx: -1 };

function clearFindMarks() {
  const parents = new Set();
  for (const m of el.chaptersContainer.querySelectorAll('mark.find-hit')) {
    const p = m.parentNode;
    p.replaceChild(document.createTextNode(m.textContent), m);
    parents.add(p);
  }
  for (const p of parents) p.normalize();
  finder.marks = [];
  finder.idx = -1;
}

function markMatches(root, query) {
  const q = query.toLowerCase();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.nodeValue.toLowerCase().includes(q) && node.parentElement.getClientRects().length) {
      nodes.push(node);
    }
  }
  const marks = [];
  for (const node of nodes) {
    const text = node.nodeValue;
    const lower = text.toLowerCase();
    const frag = document.createDocumentFragment();
    let pos = 0;
    let i = lower.indexOf(q);
    while (i !== -1) {
      if (i > pos) frag.appendChild(document.createTextNode(text.slice(pos, i)));
      const m = document.createElement('mark');
      m.className = 'find-hit';
      m.textContent = text.slice(i, i + q.length);
      frag.appendChild(m);
      marks.push(m);
      pos = i + q.length;
      i = lower.indexOf(q, pos);
    }
    if (pos < text.length) frag.appendChild(document.createTextNode(text.slice(pos)));
    node.parentNode.replaceChild(frag, node);
  }
  return marks;
}

function updateFindCount() {
  const n = finder.marks.length;
  el.findCount.textContent = finder.query ? (n ? `${finder.idx + 1}/${n}` : '૦') : '';
  el.findPrevBtn.disabled = n < 2;
  el.findNextBtn.disabled = n < 2;
}

function gotoFind(i) {
  const n = finder.marks.length;
  if (!n) return;
  finder.idx = ((i % n) + n) % n;
  finder.marks.forEach((m) => m.classList.remove('current'));
  const m = finder.marks[finder.idx];
  m.classList.add('current');
  el.readerScroll.scrollTop += m.getBoundingClientRect().top - window.innerHeight * 0.35;
  updateFindCount();
}

function runFind(query, topicId = state.activeTopicId, occurrence = null) {
  clearFindMarks();
  finder.query = query.trim();
  finder.topicId = topicId;
  const sectionEl = getChapterSection(topicId);
  if (!finder.query || !sectionEl) {
    updateFindCount();
    return;
  }
  finder.marks = markMatches(sectionEl.querySelector('.article-body') || sectionEl, finder.query);
  if (finder.marks.length === 0) {
    updateFindCount();
    return;
  }
  if (occurrence != null) {
    gotoFind(Math.min(occurrence, finder.marks.length - 1));
  } else {
    const edge = getReaderTopEdge();
    const idx = finder.marks.findIndex((m) => m.getBoundingClientRect().top >= edge);
    gotoFind(idx === -1 ? 0 : idx);
  }
}

function openFindBar(query = '', topicId = state.activeTopicId, occurrence = null) {
  el.findBar.hidden = false;
  el.readerFindBtn.setAttribute('aria-pressed', 'true');
  if (query) {
    el.findInput.value = query;
    runFind(query, topicId, occurrence);
  } else {
    el.findInput.focus();
    if (el.findInput.value) runFind(el.findInput.value, topicId);
  }
}

function closeFindBar() {
  if (!el.findBar || el.findBar.hidden) return;
  clearFindMarks();
  finder.query = '';
  el.findBar.hidden = true;
  el.readerFindBtn.setAttribute('aria-pressed', 'false');
  updateFindCount();
}

function setupFindBar() {
  let t = null;
  el.readerFindBtn.addEventListener('click', () =>
    el.findBar.hidden ? openFindBar() : closeFindBar()
  );
  el.findInput.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(() => runFind(el.findInput.value), 220);
  });
  el.findInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (finder.query !== el.findInput.value.trim()) runFind(el.findInput.value);
      else gotoFind(finder.idx + (e.shiftKey ? -1 : 1));
    } else if (e.key === 'Escape') {
      closeFindBar();
    }
  });
  el.findNextBtn.addEventListener('click', () => gotoFind(finder.idx + 1));
  el.findPrevBtn.addEventListener('click', () => gotoFind(finder.idx - 1));
  el.findCloseBtn.addEventListener('click', closeFindBar);
}

function getReaderChapterList(currentTopic) {
  let list = [];
  if (state.currentFolderPath.length > 0) {
    list = state.topics.filter((t) => {
      if ((t.section || 'vishay') !== state.activeSection) return false;
      const parts = getTopicFolderParts(t);
      return (
        parts.length === state.currentFolderPath.length &&
        state.currentFolderPath.every((seg, i) => parts[i] === seg)
      );
    });
    list.sort((a, b) => a.title.localeCompare(b.title, 'gu', { numeric: true }));
  } else {
    list = [...state.filteredTopics];
  }
  if (!list.some((t) => t.id === currentTopic.id)) {
    list = [currentTopic];
  }
  return list;
}

function updateReaderBookmarkButton(topicId) {
  const isBookmarked = state.bookmarks.has(topicId);
  el.articleBookmarkBtn.setAttribute('aria-pressed', String(isBookmarked));
  el.articleBookmarkBtn.textContent = isBookmarked ? '★' : '☆';
}

function buildChapterBlock(topic, listIndex) {
  const sectionEl = document.createElement('section');
  sectionEl.className = 'chapter-block';
  sectionEl.dataset.topicId = topic.id;

  const headerEl = document.createElement('header');
  headerEl.className = 'article-header';
  const titleId = `ch-${listIndex}-title`;
  headerEl.innerHTML = `
    <div class="article-ornament" aria-hidden="true">🪷</div>
    <h1 class="article-title" id="${titleId}">${escapeHtml(topic.title)}</h1>
  `;

  const bodyEl = document.createElement('div');
  bodyEl.className = 'article-body';

  let headings = [];
  if (topic.format === '.txt') {
    bodyEl.innerHTML = topic.content
      .replace(/\r\n/g, '\n')
      .split(/\n\s*\n/)
      .filter((p) => p.trim())
      .map((p) => `<div class="txt-plain">${escapeHtml(p)}</div>`)
      .join('');
  } else {
    const rendered = renderMarkdown(topic.content, `ch-${listIndex}-sec`);
    bodyEl.innerHTML = rendered.html;
    headings = rendered.headings;
  }

  sectionEl.appendChild(headerEl);
  sectionEl.appendChild(bodyEl);
  assignBlockIndices(bodyEl);
  applyHighlightsToChapter(topic.id, sectionEl);

  return {
    index: listIndex,
    topic,
    titleId,
    sectionEl,
    headings: headings.map((h) => ({ ...h, topicId: topic.id, topicTitle: topic.title })),
  };
}

function rebuildReaderHeadingsAndToc() {
  state.currentHeadings = state.loadedChapters.flatMap((ch) =>
    visibleReaderHeadings(ch.topic, ch.headings)
  );
  renderTocSheetList();
}

function refreshChapterNavControls() {
  const lastIdx = state.loadedChapters[state.loadedChapters.length - 1]?.index ?? 0;

  if (lastIdx < state.readerChapterList.length - 1) {
    el.nextChapterSentinel.hidden = false;
    el.articleEndOrnament.hidden = true;
  } else {
    el.nextChapterSentinel.hidden = true;
    el.articleEndOrnament.hidden = false;
  }
}

let isAppendingChapter = false;

function loadAdjacentChapter(direction) {
  if (state.loadedChapters.length === 0 || isAppendingChapter) return;
  isAppendingChapter = true;
  try {
    if (direction === -1) {
      const firstIdx = state.loadedChapters[0].index;
      if (firstIdx <= 0) return;
      const prevIdx = firstIdx - 1;
      const prevTopic = state.readerChapterList[prevIdx];
      const prevScrollHeight = el.readerScroll.scrollHeight;
      const prevScrollTop = el.readerScroll.scrollTop;

      const block = buildChapterBlock(prevTopic, prevIdx);
      el.chaptersContainer.prepend(block.sectionEl);
      state.loadedChapters.unshift(block);

      // Keep viewport anchored to the same reading position after prepending above
      const prevBehavior = el.readerScroll.style.scrollBehavior;
      el.readerScroll.style.scrollBehavior = 'auto';
      el.readerScroll.scrollTop = prevScrollTop + (el.readerScroll.scrollHeight - prevScrollHeight);
      el.readerScroll.style.scrollBehavior = prevBehavior;
    } else if (direction === 1) {
      const lastIdx = state.loadedChapters[state.loadedChapters.length - 1].index;
      if (lastIdx >= state.readerChapterList.length - 1) return;
      const nextIdx = lastIdx + 1;
      const nextTopic = state.readerChapterList[nextIdx];
      const block = buildChapterBlock(nextTopic, nextIdx);
      el.chaptersContainer.appendChild(block.sectionEl);
      state.loadedChapters.push(block);
    }

    refreshChapterNavControls();
    rebuildReaderHeadingsAndToc();
  } finally {
    isAppendingChapter = false;
  }
}

function visibleReaderHeadings(topic, headings) {
  const showFullProse = !document.documentElement.classList.contains('show-verse-prose') &&
    /^\s*:::સંપૂર્ણ ગદ્ય\s*$/m.test(topic.content) &&
    /^\s*:::અંત ગદ્ય\s*$/m.test(topic.content);
  return headings.filter((heading) => Boolean(heading.fullProse) === showFullProse);
}

function renderChapterStrip() {
  if (!el.chapterStrip) return;
  if (state.readerChapterList.length <= 1) {
    el.chapterStrip.hidden = true;
    el.chapterStrip.innerHTML = '';
    return;
  }
  el.chapterStrip.hidden = false;
  el.chapterStrip.innerHTML = '';

  for (const topic of state.readerChapterList) {
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = `chapter-strip-pill${topic.id === state.activeTopicId ? ' active' : ''}`;
    pill.dataset.topicId = topic.id;
    pill.textContent = topic.title;
    pill.addEventListener('click', () => navigateToChapter(topic.id));
    el.chapterStrip.appendChild(pill);
  }
  updateChapterStripHighlight(false);
}

function updateChapterStripHighlight(smooth = true) {
  if (!el.chapterStrip || el.chapterStrip.hidden) return;
  let activePill = null;
  for (const pill of el.chapterStrip.querySelectorAll('.chapter-strip-pill')) {
    const isActive = pill.dataset.topicId === state.activeTopicId;
    pill.classList.toggle('active', isActive);
    if (isActive) activePill = pill;
  }
  if (activePill) {
    activePill.scrollIntoView({
      inline: 'center',
      block: 'nearest',
      behavior: smooth ? 'smooth' : 'auto',
    });
  }
}

function navigateToChapter(topicId, targetElementId = null) {
  const loaded = state.loadedChapters.find((ch) => ch.topic.id === topicId);
  if (loaded) {
    if (!targetElementId && resumeInTopic(topicId)) return;
    const elToScroll = targetElementId ? document.getElementById(targetElementId) : loaded.sectionEl;
    if (elToScroll) {
      elToScroll.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    return;
  }
  openTopic(topicId, false, { noResume: Boolean(targetElementId) });
  if (targetElementId) {
    requestAnimationFrame(() => {
      const target = document.getElementById(targetElementId);
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }
}

let allowAutoPrepend = false;

function renderArticle(topic, scrollToTop = true) {
  allowAutoPrepend = false;
  if (pendingSelection || pendingMarks.length) hideSelectionToolbar();
  finder.marks = [];
  finder.idx = -1;
  if (el.findCount) updateFindCount();
  state.readerChapterList = getReaderChapterList(topic);
  const startIdx = Math.max(
    0,
    state.readerChapterList.findIndex((t) => t.id === topic.id)
  );

  el.chaptersContainer.innerHTML = '';
  state.loadedChapters = [];

  const preStart = Math.max(0, startIdx - 1);
  const postEnd = Math.min(state.readerChapterList.length - 1, startIdx + 1);
  let targetBlock = null;

  for (let i = preStart; i <= postEnd; i++) {
    const chTopic = state.readerChapterList[i];
    const block = buildChapterBlock(chTopic, i);
    el.chaptersContainer.appendChild(block.sectionEl);
    state.loadedChapters.push(block);
    if (i === startIdx) targetBlock = block;
  }

  updateReaderBookmarkButton(topic.id);
  renderChapterStrip();
  refreshChapterNavControls();
  rebuildReaderHeadingsAndToc();

  if (scrollToTop && targetBlock) {
    const prevBehavior = el.readerScroll.style.scrollBehavior;
    el.readerScroll.style.scrollBehavior = 'auto';
    if (startIdx === 0) {
      el.readerScroll.scrollTop = 0;
    } else {
      const topbarEl = document.getElementById('readerTopbar');
      const offset = (topbarEl ? topbarEl.offsetHeight : 0) + 6;
      el.readerScroll.scrollTop = Math.max(0, targetBlock.sectionEl.offsetTop - offset);
    }
    el.readerScroll.style.scrollBehavior = prevBehavior;
  }

  requestAnimationFrame(() => {
    allowAutoPrepend = true;
  });
}

/* ---------------- Swipe Left / Right for Next / Previous ---------------- */
function navigateAdjacentTopic(direction) {
  if (!state.activeTopicId || state.readerChapterList.length < 2) return;
  const idx = state.readerChapterList.findIndex((t) => t.id === state.activeTopicId);
  if (idx === -1) return;
  const targetIdx = idx + direction;
  if (targetIdx < 0) {
    showToast('આ પહેલો ટોપિક છે');
    return;
  }
  if (targetIdx >= state.readerChapterList.length) {
    showToast('આ છેલ્લો ટોપિક છે');
    return;
  }
  const nextTopic = state.readerChapterList[targetIdx];
  openTopic(nextTopic.id);
  showToast(nextTopic.title);
}

function setupSwipeNavigation() {
  let startX = 0;
  let startY = 0;
  let tracking = false;

  el.readerScroll.addEventListener(
    'touchstart',
    (e) => {
      if (
        e.touches.length !== 1 ||
        !el.tocSheet.hidden ||
        activeEditor ||
        e.target.closest?.('#readerTopbar')
      ) {
        tracking = false;
        return;
      }
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      tracking = true;
    },
    { passive: true }
  );

  el.readerScroll.addEventListener(
    'touchend',
    (e) => {
      if (!tracking || e.changedTouches.length !== 1) return;
      tracking = false;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed) return; // લખાણ સિલેક્ટ કરતી વખતે પાનું ન બદલાય
      if (customSelectionBusy() || Date.now() - lastSelectionAt < 600) return;
      const dx = e.changedTouches[0].clientX - startX;
      const dy = e.changedTouches[0].clientY - startY;

      if (Math.abs(dx) > 75 && Math.abs(dx) > Math.abs(dy) * 1.6) {
        if (dx < 0) {
          navigateAdjacentTopic(1); // Swipe left -> Next
        } else {
          navigateAdjacentTopic(-1); // Swipe right -> Previous
        }
      }
    },
    { passive: true }
  );
}

function setupHomeSectionSwipe() {
  const surfaces = [el.homeControls, el.topicsDirectory].filter(Boolean);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let startX = 0;
  let startY = 0;
  let lastX = 0;
  let lastTime = 0;
  let velocity = 0;
  let currentDx = 0;
  let tracking = false;
  let mode = null; // null | 'horizontal' | 'vertical'
  let suppressClickUntil = 0;
  let surfaceAnimationId = 0;

  // સ્વાઇપ ફક્ત મેઇન ટેબ પર જ: કોઈ બુક/ફોલ્ડરની અંદર હોઈએ, શોધ ચાલુ હોય
  // કે બુકમાર્ક ફિલ્ટર હોય ત્યારે સાઇડ સ્વાઇપથી વિભાગ બદલાતો નથી.
  const isMainTab = () =>
    !el.homeView.hidden &&
    state.currentFolderPath.length === 0 &&
    !state.searchQuery.trim() &&
    !state.onlyBookmarks &&
    !state.editMode;
  const targetForDx = (dx) => (dx < 0 ? 'shastra' : 'vishay');
  const canSwitch = (dx) => dx !== 0 && targetForDx(dx) !== state.activeSection;
  const viewWidth = () => Math.max(el.homeView.clientWidth || 0, window.innerWidth || 0, 320);

  const setSurfaceTransform = (x, opacity = 1) => {
    for (const surface of surfaces) {
      surface.style.transform = x ? `translate3d(${x}px, 0, 0)` : '';
      surface.style.opacity = opacity < 1 ? String(opacity) : '';
    }
  };

  const clearSurfaceStyles = () => {
    for (const surface of surfaces) {
      surface.style.transition = '';
      surface.style.transform = '';
      surface.style.opacity = '';
    }
    el.homeView.classList.remove('section-swipe-active');
  };

  const animateSurfaces = (x, opacity, duration, done) => {
    const animationId = ++surfaceAnimationId;
    if (reducedMotion.matches || duration <= 0) {
      setSurfaceTransform(x, opacity);
      done?.();
      return;
    }
    let finished = false;
    const finish = () => {
      if (finished || animationId !== surfaceAnimationId) return;
      finished = true;
      el.topicsDirectory.removeEventListener('transitionend', onTransitionEnd);
      done?.();
    };
    const onTransitionEnd = (event) => {
      if (event.target === el.topicsDirectory && event.propertyName === 'transform') finish();
    };
    for (const surface of surfaces) {
      surface.style.transition =
        `transform ${duration}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${duration}ms ease-out`;
    }
    el.topicsDirectory.addEventListener('transitionend', onTransitionEnd);
    requestAnimationFrame(() => {
      if (animationId === surfaceAnimationId) setSurfaceTransform(x, opacity);
    });
    setTimeout(finish, duration + 90);
  };

  const springBack = () => {
    if (reducedMotion.matches) clearSurfaceStyles();
    else animateSurfaces(0, 1, 280, clearSurfaceStyles);
  };

  const resetSurfaceIfNeeded = () => {
    if (el.homeView.classList.contains('section-swipe-active')) springBack();
  };

  const switchToSection = (target, direction) => {
    if (homeSectionTransitioning || target === state.activeSection || !isMainTab()) return false;
    const width = viewWidth();
    homeSectionTransitioning = true;
    suppressClickUntil = Date.now() + 900;
    el.homeView.classList.add('section-swipe-active');

    const finish = () => {
      clearSurfaceStyles();
      homeSectionTransitioning = false;
    };
    const enter = () => {
      el.homeView.scrollTop = 0;
      for (const surface of surfaces) surface.style.transition = 'none';
      setSurfaceTransform(-direction * width, 0);
      void el.topicsDirectory.offsetWidth; // નવી યાદીને પ્રવેશ-સ્થાન પર મૂકીને પછી એનિમેટ કરો
      animateSurfaces(0, 1, 300, finish);
    };

    if (reducedMotion.matches) {
      setActiveSection(target, false, () => {
        el.homeView.scrollTop = 0;
        finish();
      }, true);
      return true;
    }

    const progress = Math.min(Math.abs(currentDx) / width, 1);
    const outDuration = Math.max(150, Math.round(230 * (1 - progress * 0.55)));
    animateSurfaces(direction * width, 0, outDuration, () =>
      setActiveSection(target, false, enter, true)
    );
    return true;
  };

  // નીચેના ટેબ પર ટેપ કરો ત્યારે પણ એ જ સ્મૂધ એનિમેશન (ફક્ત મેઇન ટેબ પર).
  animateHomeSectionSwitch = (target) => {
    if (!isMainTab() || target === state.activeSection) return false;
    return switchToSection(target, target === 'shastra' ? -1 : 1);
  };

  el.homeView.addEventListener(
    'click',
    (e) => {
      if (Date.now() < suppressClickUntil) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true
  );

  el.homeView.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1) {
        if (!homeSectionTransitioning) resetSurfaceIfNeeded();
        tracking = false;
        mode = null;
        return;
      }
      if (
        homeSectionTransitioning ||
        !isMainTab() ||
        e.target.closest?.('input, textarea, select, .home-bottom-bar')
      ) {
        tracking = false;
        mode = null;
        return;
      }
      surfaceAnimationId++; // અગાઉનું spring-back એનિમેશન રદ કરો
      startX = lastX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      lastTime = performance.now();
      velocity = 0;
      currentDx = 0;
      mode = null;
      tracking = true;
    },
    { passive: true }
  );

  el.homeView.addEventListener(
    'touchmove',
    (e) => {
      if (!tracking || e.touches.length !== 1) return;
      const touch = e.touches[0];
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      const now = performance.now();
      if (now > lastTime) {
        velocity = (touch.clientX - lastX) / (now - lastTime);
        lastX = touch.clientX;
        lastTime = now;
      }

      if (mode === null) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        if (Math.abs(dy) > Math.abs(dx) * 1.15) {
          mode = 'vertical';
          tracking = false;
          resetSurfaceIfNeeded();
          return;
        }
        if (Math.abs(dx) <= Math.abs(dy) * 1.15) return;
        mode = 'horizontal';
        el.homeView.classList.add('section-swipe-active');
        for (const surface of surfaces) surface.style.transition = 'none';
      }
      if (mode !== 'horizontal') return;

      e.preventDefault(); // ઊભું સ્ક્રોલ સ્વાઇપ સાથે અથડાય નહીં
      if (!isMainTab()) {
        tracking = false;
        mode = null;
        springBack();
        return;
      }
      currentDx = dx;
      if (reducedMotion.matches) return;
      const width = viewWidth();
      // જે દિશામાં ટેબ બદલાવાનો નથી ત્યાં રબર-બેન્ડ જેવો પ્રતિકાર
      const resisted = canSwitch(dx) ? dx : dx * 0.28;
      const capped = Math.max(-width, Math.min(width, resisted));
      const progress = Math.min(Math.abs(capped) / width, 1);
      setSurfaceTransform(capped, 1 - progress * 0.18);
    },
    { passive: false }
  );

  const endSwipe = (finalDx) => {
    const wasHorizontal = mode === 'horizontal';
    tracking = false;
    mode = null;
    if (!wasHorizontal) {
      resetSurfaceIfNeeded();
      return;
    }
    suppressClickUntil = Date.now() + 500;
    const width = viewWidth();
    const distanceThreshold = Math.min(84, Math.max(56, width * 0.18));
    const flick =
      Math.abs(finalDx) > 28 &&
      Math.abs(velocity) > 0.45 &&
      Math.sign(velocity) === Math.sign(finalDx);
    currentDx = finalDx;
    const switched =
      isMainTab() &&
      canSwitch(finalDx) &&
      (Math.abs(finalDx) >= distanceThreshold || flick) &&
      switchToSection(targetForDx(finalDx), finalDx < 0 ? -1 : 1);
    if (!switched) springBack();
    currentDx = 0;
    velocity = 0;
  };

  el.homeView.addEventListener(
    'touchend',
    (e) => {
      if (!tracking) return;
      const finalDx =
        e.changedTouches.length === 1 ? e.changedTouches[0].clientX - startX : currentDx;
      endSwipe(finalDx);
    },
    { passive: true }
  );

  el.homeView.addEventListener(
    'touchcancel',
    () => {
      if (!homeSectionTransitioning) resetSurfaceIfNeeded();
      tracking = false;
      mode = null;
      currentDx = 0;
      velocity = 0;
    },
    { passive: true }
  );
}

/* ---------------- Sidebar Drawer: વિષયસૂચિ ---------------- */
const tocChapterExpansion = new Map();

function renderTocSheetList() {
  const chapters = state.readerChapterList.length > 0
    ? state.readerChapterList
    : state.loadedChapters.map((c) => c.topic);
  const multiChapter = chapters.length > 1;
  el.tocList.innerHTML = '';

  let totalHeadings = 0;
  const loadedHeadings = new Map(state.loadedChapters.map((ch) => [ch.topic.id, ch.headings]));

  for (let i = 0; i < chapters.length; i++) {
    const chTopic = chapters[i];
    const titleId = `ch-${i}-title`;
    const chHeadings = chTopic.format === '.txt' ? [] : visibleReaderHeadings(
      chTopic,
      loadedHeadings.get(chTopic.id) ?? renderMarkdown(chTopic.content, `ch-${i}-sec`).headings
    );
    totalHeadings += chHeadings.length;

    const isCurrentChapter = chTopic.id === state.activeTopicId;

    if (multiChapter) {
      const groupLi = document.createElement('li');
      groupLi.className = 'toc-chapter-group';

      const chBtn = document.createElement('button');
      chBtn.type = 'button';
      chBtn.className = `toc-item-btn level-1${isCurrentChapter ? ' active' : ''}`;
      chBtn.dataset.headingId = titleId;
      chBtn.dataset.topicId = chTopic.id;
      chBtn.innerHTML = `<span class="toc-item-bullet">🪷</span><span>${escapeHtml(chTopic.title)}</span>`;
      groupLi.appendChild(chBtn);

      let subUl = null;
      if (chHeadings.length > 0) {
        subUl = document.createElement('ul');
        subUl.id = `toc-ch-${i}-sections`;
        subUl.className = 'toc-sublist';
        const expanded = tocChapterExpansion.get(chTopic.id) ?? isCurrentChapter;
        subUl.hidden = !expanded;

        const arrow = document.createElement('span');
        arrow.className = 'toc-chapter-arrow';
        arrow.setAttribute('aria-hidden', 'true');
        arrow.textContent = '▸';
        chBtn.appendChild(arrow);
        chBtn.setAttribute('aria-controls', subUl.id);
        chBtn.setAttribute('aria-expanded', String(expanded));
        chBtn.addEventListener('click', () => {
          subUl.hidden = !subUl.hidden;
          const isExpanded = !subUl.hidden;
          tocChapterExpansion.set(chTopic.id, isExpanded);
          chBtn.setAttribute('aria-expanded', String(isExpanded));
        });
      } else {
        chBtn.addEventListener('click', () => {
          closeTocSheet();
          navigateToChapter(chTopic.id, titleId);
        });
      }

      if (subUl) {
        for (const h of chHeadings) {
          const subLi = document.createElement('li');
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `toc-item-btn level-${h.level}${state.activeHeadingId === h.id ? ' active' : ''}`;
          btn.dataset.headingId = h.id;
          const icon = h.level <= 2 ? '🪔' : '•';
          btn.innerHTML = `<span class="toc-item-bullet">${icon}</span><span>${escapeHtml(h.text)}</span>`;
          btn.addEventListener('click', () => {
            closeTocSheet();
            navigateToChapter(chTopic.id, h.id);
          });
          subLi.appendChild(btn);
          subUl.appendChild(subLi);
        }
        groupLi.appendChild(subUl);
      }

      el.tocList.appendChild(groupLi);
    } else {
      for (const h of chHeadings) {
        const li = document.createElement('li');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `toc-item-btn level-${h.level}${state.activeHeadingId === h.id ? ' active' : ''}`;
        btn.dataset.headingId = h.id;
        const icon = h.level <= 2 ? '🪔' : '•';
        btn.innerHTML = `<span class="toc-item-bullet">${icon}</span><span>${escapeHtml(h.text)}</span>`;
        btn.addEventListener('click', () => {
          closeTocSheet();
          navigateToChapter(chTopic.id, h.id);
        });
        li.appendChild(btn);
        el.tocList.appendChild(li);
      }
    }
  }

  if (totalHeadings === 0 && !multiChapter) {
    el.tocSheetCount.textContent = '૦ મુદ્દા';
    const empty = document.createElement('li');
    empty.className = 'toc-chapter-label';
    empty.textContent = 'આ કથામાં કોઈ પેટા-મુદ્દા નથી';
    el.tocList.appendChild(empty);
  } else {
    el.tocSheetCount.textContent = multiChapter
      ? `${chapters.length} પ્રકરણ • ${totalHeadings} મુદ્દા`
      : `${totalHeadings} મુદ્દા`;
  }
}

let tocCloseTimer = null;

function openTocSheet() {
  closeReaderSettingsMenu();
  clearTimeout(tocCloseTimer);
  renderTocSheetList();
  updateActiveHeadingHighlight();
  el.tocSheet.style.transform = '';
  el.tocSheet.classList.remove('dragging');
  el.tocSheetBackdrop.hidden = false;
  el.tocSheet.hidden = false;
  // Force reflow so CSS transition animates smoothly from translateX(-100%) -> 0
  void el.tocSheet.offsetHeight;
  el.tocSheetBackdrop.classList.add('open');
  el.tocSheet.classList.add('open');
  el.openTocSheetBtn.setAttribute('aria-expanded', 'true');

  const activeItem = el.tocList.querySelector('.toc-item-btn.active:not(.toc-sublist[hidden] button)')
    ?? [...el.tocList.querySelectorAll('.toc-item-btn[data-topic-id]')]
      .find((button) => button.dataset.topicId === state.activeTopicId);
  if (activeItem) {
    activeItem.scrollIntoView({ block: 'center', behavior: 'auto' });
  }
}

function closeTocSheet() {
  if (el.tocSheet.hidden) return;
  clearTimeout(tocCloseTimer);
  el.tocSheet.classList.remove('dragging', 'open');
  el.tocSheet.style.transform = '';
  el.tocSheetBackdrop.classList.remove('open');
  el.openTocSheetBtn.setAttribute('aria-expanded', 'false');
  el.openTocSheetBtn.blur();

  tocCloseTimer = setTimeout(() => {
    el.tocSheetBackdrop.hidden = true;
    el.tocSheet.hidden = true;
  }, 280);
}

function setupTocSheetSwipeClose() {
  let startX = 0;
  let startY = 0;
  let currentDx = 0;
  let swipeMode = null; // null | 'horizontal' | 'vertical'

  el.tocSheet.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1) {
        swipeMode = 'vertical';
        return;
      }
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      currentDx = 0;
      swipeMode = null;
    },
    { passive: true }
  );

  el.tocSheet.addEventListener(
    'touchmove',
    (e) => {
      if (swipeMode === 'vertical' || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - startX;
      const dy = e.touches[0].clientY - startY;

      if (swipeMode === null) {
        if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) {
          swipeMode = 'vertical';
          return;
        }
        if (dx < -14 && Math.abs(dx) > Math.abs(dy) * 1.5) {
          swipeMode = 'horizontal';
        } else {
          return;
        }
      }

      if (dx < 0) {
        currentDx = dx;
        el.tocSheet.classList.add('dragging');
        el.tocSheet.style.transform = `translateX(${dx}px)`;
      } else {
        currentDx = 0;
        el.tocSheet.classList.remove('dragging');
        el.tocSheet.style.transform = '';
      }
    },
    { passive: true }
  );

  el.tocSheet.addEventListener(
    'touchend',
    () => {
      const wasHorizontal = swipeMode === 'horizontal';
      swipeMode = null;
      if (!wasHorizontal) return;
      el.tocSheet.classList.remove('dragging');
      if (currentDx < -60) {
        closeTocSheet();
      } else {
        el.tocSheet.style.transform = '';
      }
      currentDx = 0;
    },
    { passive: true }
  );
}

function updateActiveHeadingHighlight() {
  const readingEdge = getReaderTopEdge() + 140;
  const currentChapter = state.loadedChapters.find((ch) => ch.topic.id === state.activeTopicId);
  let activeId = currentChapter?.titleId || '';
  for (const h of state.currentHeadings) {
    if (h.topicId !== state.activeTopicId) continue;
    const node = document.getElementById(h.id);
    if (node?.getClientRects().length && node.getBoundingClientRect().top <= readingEdge) {
      activeId = h.id;
    }
  }
  state.activeHeadingId = activeId;
  for (const btn of el.tocList.querySelectorAll('.toc-item-btn')) {
    btn.classList.toggle('active', btn.dataset.headingId === activeId);
  }
}

function syncActiveChapterOnScroll() {
  if (state.loadedChapters.length <= 1) return;
  const scrollTop = el.readerScroll.scrollTop + 150;
  let currentTopicId = state.loadedChapters[0]?.topic.id;
  for (const ch of state.loadedChapters) {
    if (ch.sectionEl.offsetTop <= scrollTop) {
      currentTopicId = ch.topic.id;
    }
  }
  if (currentTopicId && currentTopicId !== state.activeTopicId) {
    state.activeTopicId = currentTopicId;
    state.activeSince = Date.now();
    updateReaderBookmarkButton(currentTopicId);
    updateChapterStripHighlight(true);
    syncReadingToggle();
    if (state.nav?.view === 'reader') navReplace({ ...state.nav, topicId: currentTopicId });
  }
}

function handleReaderScroll() {
  closeReaderSettingsMenu();
  syncActiveChapterOnScroll();
  scheduleProgressSave();
  if (
    allowAutoPrepend &&
    state.loadedChapters.length > 0 &&
    state.loadedChapters[0].index > 0 &&
    el.readerScroll.scrollTop <= 320
  ) {
    loadAdjacentChapter(-1);
  }
  if (
    !el.nextChapterSentinel.hidden &&
    el.readerScroll.scrollTop + el.readerScroll.clientHeight >= el.readerScroll.scrollHeight - 420
  ) {
    loadAdjacentChapter(1);
  }
}

/* ---------------- User Controls ---------------- */
function applyFontSize(size) {
  state.fontSize = Math.min(28, Math.max(15, size));
  document.documentElement.style.setProperty('--reader-font-size', `${state.fontSize}px`);
  localStorage.setItem('katha_font_size', String(state.fontSize));
}

async function syncNativeStatusBar(theme) {
  const StatusBar = window.Capacitor?.Plugins?.StatusBar;
  if (!StatusBar) return;
  try {
    await StatusBar.setOverlaysWebView({ overlay: false });
    await StatusBar.setBackgroundColor({
      color: theme === 'night-sepia' ? '#28211B' : '#FAF4E6',
    });
    await StatusBar.setStyle({
      style: theme === 'night-sepia' ? 'DARK' : 'LIGHT',
    });
  } catch (err) {
    console.warn('StatusBar config skipped:', err);
  }
}

function applyTheme(theme) {
  state.theme = theme;
  document.documentElement.setAttribute('data-theme', theme);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', theme === 'night-sepia' ? '#1F1914' : '#F2E7CF');
  }
  if (el.readerThemeState) {
    el.readerThemeState.textContent = theme === 'night-sepia' ? 'રાત્રિ' : 'સેપિયા';
  }
  localStorage.setItem('katha_theme', theme);
  syncNativeStatusBar(theme);
}

async function toggleKathaMode() {
  state.kathaMode = !state.kathaMode;
  document.body.classList.toggle('katha-mode', state.kathaMode);
  el.kathaModeBtn.setAttribute('aria-pressed', String(state.kathaMode));
  if (el.kathaModeState) {
    el.kathaModeState.textContent = state.kathaMode ? 'ચાલુ' : 'બંધ';
  }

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
  state.userData.bookmarks[topicId] = { on: !state.bookmarks.has(topicId), t: Date.now() };
  deriveBookmarks();
  touchUserData();
  applyFilters();
  const current = state.topics.find((t) => t.id === topicId);
  if (current) renderArticle(current, false);
}

/* ---------------- In-App Edit ---------------- */
function openNoteModalForEdit() {
  if (!state.activeTopicId) return;
  const topic = state.topics.find((t) => t.id === state.activeTopicId);
  if (!topic) return;
  state.editingTopicId = topic.id;
  el.noteModalTitle.textContent = 'કથામાં સુધારો કરો';
  el.noteTitleInput.value = topic.title || '';
  el.noteContentInput.value = topic.content || '';
  el.noteModal.showModal();
}

function buildMarkdownFileContent() {
  const title = el.noteTitleInput.value.trim() || 'નવો ટોપિક';
  const body = el.noteContentInput.value.trim();

  return `---\ntitle: "${title}"\n---\n\n${body}\n`;
}

async function saveLocalNote(e) {
  e.preventDefault();
  const title = el.noteTitleInput.value.trim();
  const content = el.noteContentInput.value.trim();
  if (!title || !content) return;

  if (new TextEncoder().encode(content).length > MAX_DOC_BYTES) {
    showToast('કથા ખૂબ મોટી છે (1MB થી વધુ) — Firebase માં સેવ નહીં થાય. કમ્પ્યુટર પર ફાઇલમાં સુધારો કરો.');
    return;
  }

  if (state.editingTopicId) {
    const existing = state.topics.find((t) => t.id === state.editingTopicId);
    if (!existing) return;
    const updatedTopic = {
      ...existing,
      title,
      content,
      updatedAt: `edit-${Date.now()}`,
      pendingSync: !existing.isLocalDraft,
    };

    await dbPutTopics([updatedTopic]);
    await loadTopicsFromDB();
    el.noteModal.close();
    el.noteForm.reset();
    state.editingTopicId = null;
    openTopic(updatedTopic.id);

    if (!updatedTopic.isLocalDraft && navigator.onLine && getStoredAuth()) {
      try {
        const idToken = await getValidIdToken();
        if (idToken) {
          await patchFirestoreKathaDoc(updatedTopic, idToken);
          await dbPutTopics([{ ...updatedTopic, pendingSync: false }]);
          await loadTopicsFromDB();
          showToast('સુધારો Firebase માં સેવ થઈ ગયો!');
          return;
        }
      } catch (err) {
        console.warn('Firestore edit sync deferred:', err);
      }
    }
    showToast('સુધારો ઓફલાઇન સેવ થયો — ઓનલાઇન થતા સિંક થશે!');
  }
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
  });

  el.installAppBtn.addEventListener('click', async () => {
    if (!state.deferredInstallPrompt) return;
    state.deferredInstallPrompt.prompt();
    const { outcome } = await state.deferredInstallPrompt.userChoice;
    if (outcome === 'accepted') {
      showToast('એપ ઇન્સ્ટોલ થઈ રહી છે!');
      el.installAppBtn.hidden = true;
    }
    state.deferredInstallPrompt = null;
  });

  window.addEventListener('appinstalled', () => {
    el.installAppBtn.hidden = true;
    showToast('કથા એપ ઇન્સ્ટોલ થઈ ગઈ!');
  });
}

let swRegistration = null;

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || refreshing) return;
      refreshing = true;
      window.location.reload();
    });

    swRegistration = await navigator.serviceWorker.register('./sw.js', {
      scope: './',
      updateViaCache: 'none',
    });
    swRegistration.update().catch(() => {});
  } catch (err) {
    console.warn('ServiceWorker registration failed:', err);
  }
}

/* ---------------- Initialization ---------------- */
async function init() {
  const savedFont = Number(localStorage.getItem('katha_font_size'));
  if (savedFont) applyFontSize(savedFont);
  const savedTheme = localStorage.getItem('katha_theme') || 'sepia';
  applyTheme(savedTheme);

  await loadUserData();

  el.tabVishay.addEventListener('click', () => {
    if (!animateHomeSectionSwitch?.('vishay')) setActiveSection('vishay');
  });
  el.tabShastra.addEventListener('click', () => {
    if (!animateHomeSectionSwitch?.('shastra')) setActiveSection('shastra');
  });

  let searchTimer = null;
  el.searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    el.clearSearchBtn.hidden = !el.searchInput.value;
    searchTimer = setTimeout(() => {
      const v = el.searchInput.value;
      // એક અક્ષરની શોધ બહુ બધું બતાવે — ઓછામાં ઓછા 2 અક્ષર
      state.searchQuery = v.trim().length >= 2 ? v : '';
      applyFilters();
    }, 200);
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

  const toggleTheme = () => {
    applyTheme(state.theme === 'sepia' ? 'night-sepia' : 'sepia');
  };
  el.themeToggleBtn.addEventListener('click', toggleTheme);
  el.readerThemeBtn.addEventListener('click', toggleTheme);

  el.articleBookmarkBtn.addEventListener('click', () => toggleBookmark(state.activeTopicId));
  el.readerSettingsBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const isHidden = el.readerSettingsMenu.hidden;
    el.readerSettingsMenu.hidden = !isHidden;
    el.readerSettingsBtn.setAttribute('aria-expanded', String(isHidden));
  });
  document.addEventListener('click', (e) => {
    if (el.readerSettingsWrap && !el.readerSettingsWrap.contains(e.target)) {
      closeReaderSettingsMenu();
    }
  });
  el.readerBackBtn.addEventListener('click', () => {
    showHomeScreen();
  });
  el.homeBackBtn.addEventListener('click', () => {
    goHomeBack();
  });
  el.openTocSheetBtn.addEventListener('click', openTocSheet);
  el.closeTocSheetBtn.addEventListener('click', closeTocSheet);
  el.tocSheetBackdrop.addEventListener('click', closeTocSheet);
  setupTocSheetSwipeClose();
  el.readerScroll.addEventListener('scroll', handleReaderScroll, { passive: true });
  setupSwipeNavigation();
  setupHomeSectionSwipe();

  el.closeNoteModalBtn.addEventListener('click', () => el.noteModal.close());
  el.noteForm.addEventListener('submit', saveLocalNote);
  el.downloadNoteBtn.addEventListener('click', downloadNoteAsMarkdown);

  setupFindBar();
  setupHighlightInteractions();
  setupInlineEditing();
  setupNameTaps();
  el.closeNameModalBtn.addEventListener('click', () => el.nameModal.close());
  el.searchInput.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const jumps = findQuickJumps(el.searchInput.value);
    if (jumps.length) {
      e.preventDefault();
      el.searchInput.blur();
      openTopicInContext(jumps[0]);
    }
  });
  el.notesBtn.addEventListener('click', openNotesModal);
  el.closeNotesModalBtn.addEventListener('click', () => el.notesModal.close());
  el.notesExportBtn.addEventListener('click', exportNotesMarkdown);
  el.hlSaveBtn.addEventListener('click', saveHighlight);
  el.hlRemoveBtn.addEventListener('click', removeHighlight);
  el.hlCloseBtn.addEventListener('click', () => el.hlModal.close());

  // એપ બંધ / બેકગ્રાઉન્ડમાં જાય ત્યારે વાંચન સ્થાન સેવ કરી સિંક કરો
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      recordReadingProgress();
      if (state.userDirty) {
        dbSetMeta(USERDATA_KEY, state.userData);
        syncUserData();
      }
    }
  });

  window.addEventListener('online', () => {
    updateConnectionUI();
    syncTopics(false);
  });
  window.addEventListener('offline', updateConnectionUI);

  setupInstallPrompt();
  registerServiceWorker();
  updateConnectionUI();

  // Browser / PWA Back button support
  window.addEventListener('popstate', handlePopState);

  // Android Capacitor Hardware Back Button support
  const CapApp = window.Capacitor?.Plugins?.App;
  if (CapApp?.addListener) {
    CapApp.addListener('backButton', () => {
      if (closeTopOverlay()) return;
      if (navDepth() > 0) {
        history.back();
      } else if (state.activeTopicId) {
        showHomeScreen(true);
      } else if (state.currentFolderPath.length > 0 || state.activeSection === 'shastra') {
        setActiveSection('vishay', true);
        navReplace({ ...NAV_BASE });
      } else {
        CapApp.exitApp();
      }
    });
  }

  el.loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    el.loginError.hidden = true;
    el.loginSubmitBtn.disabled = true;
    el.loginSubmitBtn.textContent = 'લૉગિન થઈ રહ્યું છે...';
    try {
      await signInWithEmailPassword(
        el.loginEmailInput.value.trim(),
        el.loginPasswordInput.value
      );
      el.loginForm.reset();
      hideLoginScreen();
      await syncTopics(true);
    } catch (err) {
      el.loginError.textContent = `લૉગિન નિષ્ફળ: ${err.message}`;
      el.loginError.hidden = false;
    } finally {
      el.loginSubmitBtn.disabled = false;
      el.loginSubmitBtn.textContent = 'લૉગિન કરો';
    }
  });

  await loadTopicsFromDB();

  if (!getStoredAuth()) {
    showLoginScreen();
    return;
  }

  hideLoginScreen();
  // Base history entry (vishay home); a reader opened from the URL goes on top of it
  const hashId = decodeURIComponent(location.hash.replace(/^#/, ''));
  navReplace({ ...NAV_BASE });
  if (hashId && state.topics.some((t) => t.id === hashId)) {
    openTopic(hashId);
  }

  await syncTopics(false);
}

init();

function syncReadingToggle() {
  const button = document.getElementById('verseToggleBtn');
  const chapter = getChapterSection(state.activeTopicId);
  const hasProse = Boolean(chapter?.querySelector('.article-body > .full-prose'));
  const root = document.documentElement;
  const on = root.classList.contains(hasProse ? 'show-verse-prose' : 'show-all-verses');
  const label = hasProse ? (on ? 'ગદ્ય' : 'પદ્ય–ગદ્ય') : '📜';
  if (button.textContent !== label) button.textContent = label;
  button.classList.toggle('reading-mode-btn', hasProse);
  button.setAttribute('aria-pressed', String(on));
  button.title = hasProse ? label + ' વાંચન ખોલો' : (on ? 'પસંદ કરેલી પંક્તિઓ બતાવો' : 'બધી પંક્તિ બતાવો');
  button.setAttribute('aria-label', button.title);
  button.hidden = !hasProse && !chapter?.querySelector('.article-body .verse-extra');
}

(function setupReadingToggle() {
  const key = 'katha-show-all-verses';
  const root = document.documentElement;
  try {
    if (localStorage.getItem(key) === '1') root.classList.add('show-all-verses');
  } catch {}

  const visibleReaderBlocks = (section) =>
    [...section.querySelectorAll('.article-body [data-b]')].filter(
      (block) => block.getClientRects().length
    );

  // કડીનો નંબર (દા.ત. ।।૪૦।।) બંને સ્વરૂપોમાં સરખો હોય છે — એ જ એન્કર છે.
  const verseMarker = (block) => {
    if (!block.matches('blockquote')) return null;
    const text = block.textContent.replace(/\s+/g, ' ').trim();
    const matches = [...text.matchAll(/(?:।।|॥)\s*([૦-૯०-९0-9]+)\s*(?:।।|॥)/gu)];
    if (!matches.length) return null;
    const last = matches[matches.length - 1];
    if (!/^[.\s*†‡)\]]*$/.test(text.slice(last.index + last[0].length))) return null;
    const digits = last[1].replace(/[૦-૯०-९]/g, (ch) => {
      const gujarati = '૦૧૨૩૪૫૬૭૮૯'.indexOf(ch);
      return gujarati >= 0 ? gujarati : '०१२३४५६७८९'.indexOf(ch);
    });
    const verse = Number(digits);
    return Number.isFinite(verse) ? verse : null;
  };

  const captureReadingAnchor = () => {
    const edge = getReaderTopEdge();
    const anchorLine = edge + Math.min(140, Math.max(48, el.readerScroll.clientHeight * 0.2));
    const chapter =
      state.loadedChapters.find((ch) => {
        const rect = ch.sectionEl.getBoundingClientRect();
        return rect.top <= anchorLine && rect.bottom > anchorLine;
      }) || state.loadedChapters.find((ch) => ch.topic.id === state.activeTopicId);
    if (!chapter) return null;

    const blocks = visibleReaderBlocks(chapter.sectionEl);
    if (!blocks.length) return null;
    let anchorIndex = blocks.findIndex((block) => block.getBoundingClientRect().bottom > anchorLine);
    if (anchorIndex < 0) anchorIndex = blocks.length - 1;
    const base = {
      topicId: chapter.topic.id,
      blockIndex: anchorIndex,
      blockCount: blocks.length,
      anchorOffset: blocks[anchorIndex].getBoundingClientRect().top - edge,
    };

    const markers = blocks
      .map((block, index) => ({ block, index, verse: verseMarker(block) }))
      .filter((marker) => marker.verse != null);
    if (!markers.length || anchorIndex < markers[0].index) return base;

    const marker = [...markers].reverse().find((m) => m.index <= anchorIndex) || markers[0];
    const markerRect = marker.block.getBoundingClientRect();
    return {
      ...base,
      verse: marker.verse,
      markerRatio: markers.length > 1 ? markers.indexOf(marker) / (markers.length - 1) : 0,
      // કડી દેખાતી હોય તો એ જ જગ્યાએ રાખો; તેનું ગદ્ય વાંચતા હોઈએ તો કડી ઉપર લાવો.
      desiredOffset: markerRect.bottom <= edge ? 8 : Math.max(8, markerRect.top - edge),
    };
  };

  const restoreReadingAnchor = (anchor) => {
    if (!anchor) {
      scrollToBlock(state.activeTopicId, 0, false, true);
      return;
    }
    const section = getChapterSection(anchor.topicId) || getChapterSection(state.activeTopicId);
    if (!section) return;
    const blocks = visibleReaderBlocks(section);
    if (!blocks.length) return;

    let target = null;
    let desiredOffset = anchor.desiredOffset ?? 8;
    if (anchor.verse != null) {
      const markers = blocks
        .map((block, index) => ({ block, index, verse: verseMarker(block) }))
        .filter((marker) => marker.verse != null)
        .map((marker, index, all) => ({
          ...marker,
          ratio: all.length > 1 ? index / (all.length - 1) : 0,
        }));
      const exact = markers.filter((marker) => marker.verse === anchor.verse);
      if (exact.length) {
        target = exact.reduce(
          (best, marker) =>
            Math.abs(marker.ratio - (anchor.markerRatio || 0)) <
            Math.abs(best.ratio - (anchor.markerRatio || 0))
              ? marker
              : best,
          exact[0]
        );
      } else {
        // એ કડી અલગથી ન હોય તો તેની પહેલાંની કડીનું ગદ્ય જ તેને આવરે છે.
        target =
          [...markers].reverse().find((marker) => marker.verse < anchor.verse) || markers[0] || null;
      }
    }
    if (!target) {
      const ratio = anchor.blockCount > 1 ? anchor.blockIndex / (anchor.blockCount - 1) : 0;
      target = { block: blocks[Math.round(ratio * (blocks.length - 1))] };
      desiredOffset = anchor.anchorOffset ?? 8;
    }

    const prevBehavior = el.readerScroll.style.scrollBehavior;
    el.readerScroll.style.scrollBehavior = 'auto';
    el.readerScroll.scrollTop +=
      target.block.getBoundingClientRect().top - getReaderTopEdge() - desiredOffset;
    el.readerScroll.style.scrollBehavior = prevBehavior;
  };

  document.addEventListener('click', (event) => {
    const button = event.target.closest('#verseToggleBtn');
    if (!button) return;
    if (button.classList.contains('reading-mode-btn')) {
      const anchor = captureReadingAnchor();
      root.classList.toggle('show-verse-prose');
      rebuildReaderHeadingsAndToc();
      restoreReadingAnchor(anchor);
      syncActiveChapterOnScroll();
      updateActiveHeadingHighlight();
    } else {
      const on = root.classList.toggle('show-all-verses');
      try {
        localStorage.setItem(key, on ? '1' : '0');
      } catch {}
    }
    syncReadingToggle();
    if (finder.query && !el.findBar.hidden) runFind(finder.query);
  });

  const start = () => {
    new MutationObserver(syncReadingToggle).observe(el.readerScroll, { childList: true, subtree: true });
    syncReadingToggle();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
