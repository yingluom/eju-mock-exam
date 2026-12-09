/**
 * Main SPA Entry, Hash Router, Global Search Wiring, Lazy Exam Loader, KaTeX Helper, & Lightbox
 */

import { initSearchModal } from './search.js';
import { focusWithinDialog, restoreDialogFocus } from './dialog-focus.js';
import { getPrefs } from './store.js';
import { renderExamView } from './views/exam.js';
import { renderHomeView } from './views/home.js';
import { renderResultView } from './views/result.js';
import { renderWrongbookView } from './views/wrongbook.js';

const appRoot = document.getElementById('app');
const lightboxModal = document.getElementById('lightbox-modal');
const lightboxImg = document.getElementById('lightbox-img');
const toastContainer = document.getElementById('toast-container');

let manifestCache = null;
const examCache = new Map();
let activeViewCleanup = null;
let routeVersion = 0;
let lightboxReturnFocus = null;
let lightboxPreviousOverflow = '';

export function applyPrefs() {
  const prefs = getPrefs();
  document.documentElement.setAttribute('data-theme', prefs.theme === 'dark' ? 'dark' : 'light');
  document.documentElement.setAttribute('data-font', prefs.fontSize || 'md');
}

export function showToast(msg, duration = 2400) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  toastContainer.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, duration);
}

export function openLightbox(src) {
  if (!src) return;
  lightboxReturnFocus = document.activeElement;
  lightboxPreviousOverflow = document.body.style.overflow;
  lightboxImg.src = src;
  lightboxModal.hidden = false;
  document.body.style.overflow = 'hidden';
  lightboxModal.querySelector('.lightbox-close')?.focus();
}

export function closeLightbox() {
  if (lightboxModal.hidden) return;
  lightboxModal.hidden = true;
  lightboxImg.src = '';
  document.body.style.overflow = lightboxPreviousOverflow;
  restoreDialogFocus(lightboxReturnFocus);
}

lightboxModal?.addEventListener('click', (e) => {
  if (e.target === lightboxModal || e.target.classList.contains('lightbox-close')) {
    closeLightbox();
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !lightboxModal.hidden) {
    e.preventDefault();
    e.stopImmediatePropagation();
    closeLightbox();
  }
});
lightboxModal?.addEventListener('keydown', (event) => focusWithinDialog(lightboxModal, event));

document.getElementById('skip-content')?.addEventListener('click', () => {
  const main = appRoot.querySelector('main');
  if (!main) return;
  main.tabIndex = -1;
  main.focus();
  main.scrollIntoView({ block: 'start' });
});

export function renderMathIn(el) {
  if (!el) return;
  if (typeof window.renderMathInElement === 'function') {
    try {
      window.renderMathInElement(el, {
        delimiters: [
          { left: '$$', right: '$$', display: true },
          { left: '$', right: '$', display: false },
          { left: '\\(', right: '\\)', display: false },
          { left: '\\[', right: '\\]', display: true },
        ],
        throwOnError: false,
      });
    } catch (err) {
      console.warn('KaTeX render warning:', err);
    }
  }
}

export async function loadManifest() {
  if (manifestCache) return manifestCache;
  const res = await fetch('./data/manifest.json');
  if (!res.ok) throw new Error('无法加载试卷清单 manifest.json');
  manifestCache = await res.json();
  return manifestCache;
}

export async function loadExam(examId) {
  if (examCache.has(examId)) return examCache.get(examId);
  const res = await fetch(`./data/exams/${encodeURIComponent(examId)}.json`);
  if (!res.ok) throw new Error(`无法加载试卷 ${examId}`);
  const data = await res.json();
  examCache.set(examId, data);
  return data;
}

export function navigate(hash) {
  if (window.location.hash === hash) {
    handleRoute();
  } else {
    window.location.hash = hash;
  }
}

const searchModal = initSearchModal({ navigate });
export function openSearch(initialQuery = '') {
  searchModal.open(initialQuery);
}

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    searchModal.open();
  }
});

function parseHash() {
  const raw = window.location.hash || '#/';
  const cleaned = raw.startsWith('#') ? raw.slice(1) : raw;
  const [pathPart, queryPart = ''] = cleaned.split('?');
  const segments = pathPart.split('/').filter(Boolean);
  const query = new URLSearchParams(queryPart);
  return { segments, query };
}

async function handleRoute() {
  const version = ++routeVersion;
  const isCurrent = () => version === routeVersion;
  searchModal.close();
  if (typeof activeViewCleanup === 'function') {
    try {
      activeViewCleanup();
    } catch {
      // ignore cleanup error
    }
    activeViewCleanup = null;
  }

  applyPrefs();

  try {
    const manifest = await loadManifest();
    if (!isCurrent()) return;
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    const { segments, query } = parseHash();

    if (segments.length === 0) {
      renderHomeView(appRoot, { manifest, navigate, applyPrefs, openSearch });
      return;
    }

    if (segments[0] === 'exam' && segments[1]) {
      const examId = decodeURIComponent(segments[1]);
      const mode = query.get('mode') || 'practice';
      const attemptId = query.get('attemptId') || null;
      const initialSection = query.get('section') || null;
      const initialQid = query.get('qid') || null;
      const cleanup = await renderExamView(appRoot, {
        examId,
        mode,
        attemptId,
        initialSection,
        initialQid,
        loadExam,
        navigate,
        applyPrefs,
        renderMathIn,
        openLightbox,
        openSearch,
        showToast,
        isCurrent,
      });
      if (!isCurrent()) {
        cleanup?.();
        return;
      }
      activeViewCleanup = cleanup;
      return;
    }

    if (segments[0] === 'result' && segments[1]) {
      const attemptId = decodeURIComponent(segments[1]);
      renderResultView(appRoot, { attemptId, loadExam, navigate, openSearch, isCurrent });
      return;
    }

    if (segments[0] === 'wrongbook') {
      const tab = query.get('tab') || 'wrong';
      renderWrongbookView(appRoot, {
        initialTab: tab,
        manifest,
        loadExam,
        navigate,
        renderMathIn,
        openSearch,
        showToast,
        isCurrent,
      });
      return;
    }

    navigate('#/');
  } catch (err) {
    if (!isCurrent()) return;
    console.error(err);
    appRoot.innerHTML = `
      <div class="container">
        <div class="empty-state">
          <h2>页面加载失败</h2>
          <p>${err.message || '未知错误'}</p>
          <button type="button" class="btn btn-primary" onclick="location.hash='#/'">返回首页</button>
        </div>
      </div>
    `;
  }
}

window.addEventListener('hashchange', handleRoute);
window.addEventListener('DOMContentLoaded', handleRoute);
