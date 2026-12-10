/**
 * Full-Text Global Search Command Palette Modal (Ctrl+K / Cmd+K)
 */

import { icon } from './icons.js';
import { focusWithinDialog, restoreDialogFocus } from './dialog-focus.js';

const QUICK_CHIPS = ['心理学', '環境', '行動経済学', 'ロボット', '2023', '内容一致', '記述', '正四面体'];

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function highlightMatches(text, tokens) {
  let safe = escapeHtml(text || '');
  if (!tokens || tokens.length === 0) return safe;
  const sorted = [...tokens].sort((a, b) => b.length - a.length);
  const pattern = sorted.map(escapeRegExp).filter(Boolean).join('|');
  if (!pattern) return safe;
  return safe.replace(new RegExp(`(${pattern})`, 'gi'), '<mark class="search-hl">$1</mark>');
}

export function initSearchModal({ navigate }) {
  const modal = document.getElementById('search-modal');
  let indexCache = null;
  let loadingPromise = null;

  let query = '';
  let sectionFilter = 'all';
  let yearFilter = 'all';
  let activeIdx = 0;
  let returnFocus = null;
  let previousOverflow = '';

  const loadIndex = async () => {
    if (indexCache) return indexCache;
    if (!loadingPromise) {
      loadingPromise = fetch('./data/search-index.json')
        .then((res) => {
          if (!res.ok) throw new Error('搜索索引加载失败');
          return res.json();
        })
        .then((data) => {
          indexCache = data;
          return data;
        }).catch((error) => {
          loadingPromise = null;
          throw error;
        });
    }
    return loadingPromise;
  };

  const getFilteredResults = () => {
    const allItems = indexCache?.items || [];
    const tokens = query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    const hasFilter = tokens.length > 0 || sectionFilter !== 'all' || yearFilter !== 'all';
    if (!hasFilter) return { matched: [], total: 0, tokens };

    const scored = [];
    for (const item of allItems) {
      if (sectionFilter !== 'all' && item.sectionKey !== sectionFilter) {
        if (!(sectionFilter === 'math1' && item.subject === 'math1')) continue;
      }
      if (yearFilter !== 'all' && String(item.year) !== yearFilter) continue;

      const haystack = (item.searchText || '').toLowerCase();
      let allMatch = true;
      for (const tok of tokens) {
        if (!haystack.includes(tok)) {
          allMatch = false;
          break;
        }
      }
      if (!allMatch) continue;

      // Relevance score
      let score = 0;
      const titleLow = (item.title || '').toLowerCase();
      const labelLow = (item.label || '').toLowerCase();
      const tagsLow = (item.tags || []).join(' ').toLowerCase();
      const vocabLow = (item.vocab || []).join(' ').toLowerCase();
      const snippetLow = (item.snippet || '').toLowerCase();
      for (const tok of tokens) {
        if (titleLow.includes(tok)) score += 12;
        if (labelLow.includes(tok)) score += 8;
        if (tagsLow.includes(tok)) score += 10;
        if (vocabLow.includes(tok)) score += 9;
        if (snippetLow.includes(tok)) score += 5;
        score += 1;
      }
      scored.push({ item, score });
    }

    scored.sort((a, b) => b.score - a.score || b.item.year - a.item.year);
    return {
      matched: scored.slice(0, 40).map((s) => s.item),
      total: scored.length,
      tokens,
    };
  };

  const renderBody = () => {
    if (!modal || modal.hidden) return;
    const bodyEl = modal.querySelector('#search-results-body');
    const countEl = modal.querySelector('#search-result-count');
    if (!bodyEl) return;

    if (!indexCache) {
      bodyEl.innerHTML = `<div class="search-empty"><div class="spinner"></div><p>正在加载全站真题索引…</p></div>`;
      return;
    }

    const { matched, total, tokens } = getFilteredResults();

    if (tokens.length === 0 && sectionFilter === 'all' && yearFilter === 'all') {
      if (countEl) countEl.textContent = `已索引 ${indexCache.count} 道真题与解析`;
      bodyEl.innerHTML = `
        <div class="search-welcome">
          <div class="search-welcome-title">从一个词，找到一道题</div>
          <div class="search-chips-row">
            ${QUICK_CHIPS.map(
              (c) => `<button type="button" class="search-chip" data-chip="${escapeHtml(c)}">${escapeHtml(c)}</button>`
            ).join('')}
          </div>
          <p class="search-tip">
            支持输入<strong>日语原文</strong>、<strong>中文考点/关键词</strong>、<strong>核心词汇</strong>或<strong>年份</strong>（例如：<code>2023 心理学</code>、<code>環境</code>、<code>機会費用</code>），用空格分隔多个词可精准组合过滤。
          </p>
        </div>
      `;
      bodyEl.querySelectorAll('[data-chip]').forEach((btn) => {
        btn.addEventListener('click', () => {
          query = btn.dataset.chip;
          const inp = modal.querySelector('#global-search-input');
          if (inp) {
            inp.value = query;
            inp.focus();
          }
          activeIdx = 0;
          renderBody();
        });
      });
      return;
    }

    if (countEl) {
      countEl.textContent = total > matched.length ? `共找到 ${total} 条匹配（展示前 ${matched.length} 条）` : `共找到 ${total} 条匹配`;
    }

    if (matched.length === 0) {
      bodyEl.innerHTML = `
        <div class="search-empty">
          <p>没有找到与当前条件匹配的真题。</p>
          <p class="search-tip">可尝试缩短关键词，或切换板块/年份筛选条件。</p>
        </div>
      `;
      return;
    }

    if (activeIdx >= matched.length) activeIdx = 0;

    bodyEl.innerHTML = matched
      .map((item, idx) => {
        const badgeCls =
          item.subject === 'math1'
            ? 'badge-warning'
            : item.sectionKey === 'reading'
            ? 'badge-primary'
            : item.sectionKey === 'writing'
            ? 'badge-accent'
            : 'badge-success';
        return `
          <button type="button" class="search-result-item ${idx === activeIdx ? 'active' : ''}" data-ridx="${idx}">
            <div class="search-result-top">
              <div class="search-result-badges">
                <span class="badge ${badgeCls}">${escapeHtml(item.sectionLabel)}</span>
                <span class="badge">${escapeHtml(item.examTitle)}</span>
                <span class="search-result-qlabel">${escapeHtml(item.label)}</span>
              </div>
              <span class="search-jump-hint">跳转练习 ${icon('arrowRight', 13)}</span>
            </div>
            <div class="search-result-title">${highlightMatches(item.title, tokens)}</div>
            <div class="search-result-snippet">${highlightMatches(item.snippet, tokens)}</div>
            ${
              (item.tags?.length || item.vocab?.length)
                ? `<div class="search-result-meta">
                     ${(item.tags || []).map((t) => `<span class="search-meta-tag"># ${highlightMatches(t, tokens)}</span>`).join('')}
                     ${(item.vocab || []).slice(0, 2).map((v) => `<span class="search-meta-vocab">${highlightMatches(v, tokens)}</span>`).join('')}
                   </div>`
                : ''
            }
          </button>
        `;
      })
      .join('');

    bodyEl.querySelectorAll('.search-result-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = matched[Number(btn.dataset.ridx)];
        if (item) selectItem(item);
      });
    });
  };

  const selectItem = (item) => {
    close();
    navigate(
      `#/exam/${encodeURIComponent(item.examId)}?mode=practice&section=${encodeURIComponent(item.sectionKey)}&qid=${encodeURIComponent(item.qid)}`
    );
  };

  const renderShell = () => {
    if (!modal) return;
    modal.innerHTML = `
      <div class="search-dialog">
        <div class="search-input-bar">
          <span class="search-input-icon">${icon('search', 18)}</span>
          <input
            type="text"
            id="global-search-input"
            class="search-input"
            placeholder="搜索题目、解析、词汇或年份…"
            aria-label="搜索题目、解析、词汇或年份"
            value="${escapeHtml(query)}"
            autocomplete="off"
          />
          <button type="button" class="btn btn-xs btn-ghost" id="search-clear-btn" aria-label="清空搜索与筛选" title="清空">${icon('x', 14)}</button>
          <button type="button" class="btn btn-xs btn-ghost" id="search-close-btn">关闭</button>
        </div>

        <div class="search-filter-bar">
          <div class="search-sec-pills">
            ${[
              ['all', '全部'],
              ['writing', '記述'],
              ['reading', '読解'],
              ['listeningReading', '聴読解'],
              ['listening', '聴解'],
              ['math1', '数学 Beta'],
            ]
              .map(
                ([k, lbl]) =>
                  `<button type="button" class="search-pill ${sectionFilter === k ? 'active' : ''}" data-ssec="${k}" aria-pressed="${sectionFilter === k}">${lbl}</button>`
              )
              .join('')}
          </div>
          <select id="search-year-select" class="search-year-select" aria-label="年份筛选">
            <option value="all" ${yearFilter === 'all' ? 'selected' : ''}>全部年份</option>
            <option value="2023" ${yearFilter === '2023' ? 'selected' : ''}>2023年</option>
            <option value="2022" ${yearFilter === '2022' ? 'selected' : ''}>2022年</option>
            <option value="2021" ${yearFilter === '2021' ? 'selected' : ''}>2021年</option>
            <option value="2020" ${yearFilter === '2020' ? 'selected' : ''}>2020年</option>
            <option value="2019" ${yearFilter === '2019' ? 'selected' : ''}>2019年</option>
          </select>
        </div>

        <div class="search-results-body" id="search-results-body" aria-label="搜索结果"></div>

        <div class="search-footer">
          <span id="search-result-count" aria-live="polite">正在准备搜索…</span>
          <span class="search-shortcuts-hint">↑↓ 选择 · Enter 跳转 · Esc 关闭</span>
        </div>
      </div>
    `;

    const inp = modal.querySelector('#global-search-input');
    inp?.addEventListener('input', (e) => {
      query = e.target.value;
      activeIdx = 0;
      renderBody();
    });

    inp?.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      const { matched } = getFilteredResults();
      if (e.key === 'ArrowDown' && matched.length > 0) {
        e.preventDefault();
        activeIdx = (activeIdx + 1) % matched.length;
        renderBody();
        modal.querySelector('.search-result-item.active')?.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'ArrowUp' && matched.length > 0) {
        e.preventDefault();
        activeIdx = (activeIdx - 1 + matched.length) % matched.length;
        renderBody();
        modal.querySelector('.search-result-item.active')?.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter' && matched[activeIdx]) {
        e.preventDefault();
        selectItem(matched[activeIdx]);
      }
    });

    modal.querySelector('#search-close-btn')?.addEventListener('click', close);
    modal.querySelector('#search-clear-btn')?.addEventListener('click', () => {
      query = '';
      sectionFilter = 'all';
      yearFilter = 'all';
      activeIdx = 0;
      renderShell();
      modal.querySelector('#global-search-input')?.focus();
      renderBody();
    });

    modal.querySelectorAll('[data-ssec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sectionFilter = btn.dataset.ssec;
        activeIdx = 0;
        modal.querySelectorAll('[data-ssec]').forEach((b) => {
          b.classList.toggle('active', b === btn);
          b.setAttribute('aria-pressed', String(b === btn));
        });
        renderBody();
      });
    });

    modal.querySelector('#search-year-select')?.addEventListener('change', (e) => {
      yearFilter = e.target.value;
      activeIdx = 0;
      renderBody();
    });
  };

  const open = async (initialQuery = '') => {
    if (!modal) return;
    if (modal.hidden) {
      returnFocus = document.activeElement;
      previousOverflow = document.body.style.overflow;
    }
    if (typeof initialQuery === 'string' && initialQuery.trim() !== '') {
      query = initialQuery;
    }
    activeIdx = 0;
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
    renderShell();
    renderBody();
    setTimeout(() => modal.querySelector('#global-search-input')?.focus(), 10);
    try {
      await loadIndex();
      renderBody();
    } catch (err) {
      const bodyEl = modal.querySelector('#search-results-body');
      if (bodyEl) bodyEl.innerHTML = `<div class="search-empty"><p>${escapeHtml(err.message)}</p></div>`;
    }
  };

  const close = () => {
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    document.body.style.overflow = previousOverflow;
    restoreDialogFocus(returnFocus);
  };

  modal?.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });
  modal?.addEventListener('keydown', (event) => focusWithinDialog(modal, event));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal && !modal.hidden) {
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
    }
  });

  return { open, close };
}
