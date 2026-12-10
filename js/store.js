/**
 * LocalStorage persistence store for EJU Mock Exam App.
 * Keys are prefixed with `eju_mock_v1_`.
 */

const PREFIX = 'eju_mock_v1_';

const KEYS = {
  IN_PROGRESS: `${PREFIX}in_progress`,
  HISTORY: `${PREFIX}history`,
  WRONGBOOK: `${PREFIX}wrongbook`,
  BOOKMARKS: `${PREFIX}bookmarks`,
  VOCAB: `${PREFIX}vocab`,
  PREFS: `${PREFIX}prefs`,
};

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.warn('localStorage write failed:', err);
  }
}

/* Preferences (theme, fontSize) */
export function getPrefs() {
  return {
    theme: 'light',
    fontSize: 'md',
    ...readJSON(KEYS.PREFS, {}),
  };
}

export function savePrefs(partial) {
  const next = { ...getPrefs(), ...partial };
  writeJSON(KEYS.PREFS, next);
  return next;
}

/* In-progress exam sessions: map keyed by `${examId}::${mode}` */
export function getAllInProgress() {
  return readJSON(KEYS.IN_PROGRESS, {});
}

export function getInProgress(examId, mode) {
  const all = getAllInProgress();
  return all[`${examId}::${mode}`] || null;
}

export function saveInProgress(examId, mode, state) {
  const all = getAllInProgress();
  all[`${examId}::${mode}`] = {
    ...state,
    examId,
    mode,
    updatedAt: new Date().toISOString(),
  };
  writeJSON(KEYS.IN_PROGRESS, all);
}

export function clearInProgress(examId, mode) {
  const all = getAllInProgress();
  delete all[`${examId}::${mode}`];
  writeJSON(KEYS.IN_PROGRESS, all);
}

/* Submitted exam history */
export function getHistory() {
  const list = readJSON(KEYS.HISTORY, []);
  return Array.isArray(list) ? list : [];
}

export function getAttemptById(attemptId) {
  return getHistory().find((item) => item.attemptId === attemptId) || null;
}

export function saveAttempt(attempt) {
  const list = getHistory();
  list.unshift(attempt);
  // Keep latest 100 attempts
  if (list.length > 100) list.length = 100;
  writeJSON(KEYS.HISTORY, list);
  return attempt;
}

export function deleteAttempt(attemptId) {
  const list = getHistory().filter((item) => item.attemptId !== attemptId);
  writeJSON(KEYS.HISTORY, list);
}

/* Wrongbook: map keyed by `${examId}::${questionId}` */
export function getWrongbook() {
  return readJSON(KEYS.WRONGBOOK, {});
}

export function recordWrongQuestion(examId, questionId, meta = {}) {
  const wb = getWrongbook();
  const key = `${examId}::${questionId}`;
  const prev = wb[key] || {
    key,
    examId,
    questionId,
    wrongCount: 0,
    mastered: false,
  };
  wb[key] = {
    ...prev,
    ...meta,
    wrongCount: prev.wrongCount + 1,
    mastered: false,
    lastWrongAt: new Date().toISOString(),
  };
  writeJSON(KEYS.WRONGBOOK, wb);
}

export function setWrongMastered(key, mastered) {
  const wb = getWrongbook();
  if (wb[key]) {
    wb[key].mastered = Boolean(mastered);
    wb[key].updatedAt = new Date().toISOString();
    writeJSON(KEYS.WRONGBOOK, wb);
  }
}

export function removeWrongEntry(key) {
  const wb = getWrongbook();
  delete wb[key];
  writeJSON(KEYS.WRONGBOOK, wb);
}

/* Bookmarks: map keyed by `${examId}::${questionId}` */
export function getBookmarks() {
  return readJSON(KEYS.BOOKMARKS, {});
}

export function isBookmarked(examId, questionId) {
  const bm = getBookmarks();
  return Boolean(bm[`${examId}::${questionId}`]);
}

export function toggleBookmark(examId, questionId, meta = {}) {
  const bm = getBookmarks();
  const key = `${examId}::${questionId}`;
  if (bm[key]) {
    delete bm[key];
    writeJSON(KEYS.BOOKMARKS, bm);
    return false;
  }
  bm[key] = {
    key,
    examId,
    questionId,
    ...meta,
    savedAt: new Date().toISOString(),
  };
  writeJSON(KEYS.BOOKMARKS, bm);
  return true;
}

/* Vocabulary Notebook: map keyed by word */
export function getVocab() {
  return readJSON(KEYS.VOCAB, {});
}

export function isVocabSaved(word) {
  if (!word) return false;
  const vocab = getVocab();
  return Boolean(vocab[word]);
}

export function toggleVocab({ word, reading = '', meaning = '', examId = '', examTitle = '', label = '' }) {
  if (!word) return false;
  const vocab = getVocab();
  if (vocab[word]) {
    delete vocab[word];
    writeJSON(KEYS.VOCAB, vocab);
    return false;
  }
  vocab[word] = {
    word,
    reading,
    meaning,
    examId,
    examTitle,
    label,
    savedAt: new Date().toISOString(),
  };
  writeJSON(KEYS.VOCAB, vocab);
  return true;
}

export function removeVocab(word) {
  const vocab = getVocab();
  delete vocab[word];
  writeJSON(KEYS.VOCAB, vocab);
}

/* Backup Export / Import */
export function exportBackup() {
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      prefs: getPrefs(),
      inProgress: getAllInProgress(),
      history: getHistory(),
      wrongbook: getWrongbook(),
      bookmarks: getBookmarks(),
      vocab: getVocab(),
    },
    null,
    2
  );
}

export function importBackup(jsonStr) {
  const data = JSON.parse(jsonStr);
  if (!data || typeof data !== 'object') {
    throw new Error('无效的备份文件格式');
  }
  if (data.prefs) writeJSON(KEYS.PREFS, data.prefs);
  if (data.inProgress) writeJSON(KEYS.IN_PROGRESS, data.inProgress);
  if (Array.isArray(data.history)) writeJSON(KEYS.HISTORY, data.history);
  if (data.wrongbook) writeJSON(KEYS.WRONGBOOK, data.wrongbook);
  if (data.bookmarks) writeJSON(KEYS.BOOKMARKS, data.bookmarks);
  if (data.vocab) writeJSON(KEYS.VOCAB, data.vocab);
}
