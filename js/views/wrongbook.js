/**
 * Personal study archive: wrong answers, bookmarks, vocabulary notebook, attempts, and backups.
 */

import { formatDuration, getJapaneseQuestions } from '../exam-engine.js';
import { icon } from '../icons.js';
import {
  deleteAttempt,
  exportBackup,
  getBookmarks,
  getHistory,
  getVocab,
  getWrongbook,
  importBackup,
  removeVocab,
  removeWrongEntry,
  setWrongMastered,
  toggleBookmark,
} from '../store.js';
import { speakJapaneseText } from '../tts-player.js';
import { formatMathStemHtml } from './exam.js';

const escape = (value = '') => String(value)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const formatUnderlinedText = (value = '') => escape(value)
  .replace(/&lt;u&gt;/g, '<u>').replace(/&lt;\/u&gt;/g, '</u>');

const passageHtml = (value = '') => String(value).split(/\n{2,}/)
  .map((paragraph) => `<p>${formatUnderlinedText(paragraph).replace(/\n/g, '<br>')}</p>`).join('');

const formatDate = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '日期未记录' : date.toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
};

function escapeCsvField(val = '') {
  const s = String(val ?? '');
  return `"${s.replace(/"/g, '""')}"`;
}

export function renderWrongbookView(
  root,
  { initialTab = 'wrong', manifest, loadExam, navigate, renderMathIn, openSearch, showToast, isCurrent = () => true }
) {
  let activeTab = ['wrong', 'bookmarks', 'vocab', 'history', 'backup'].includes(initialTab) ? initialTab : 'wrong';
  let showMastered = false;
  let maskMeanings = false;
  let revealedWords = new Set();
  let hubSearch = '';
  let inlineItemKey = null;
  let inlineAnswer = null;
  let inlineChecked = false;
  let contentVersion = 0;
  let isComposing = false;

  const examTitleMap = {};
  for (const exam of manifest.exams || []) examTitleMap[exam.id] = exam.title;

  const findQuestionInExam = (exam, qid) => {
    if (exam.subject === 'math1') {
      const problem = (exam.problems || []).find((item) => item.id === qid);
      return problem ? { type: 'math1', item: problem } : null;
    }
    for (const section of getJapaneseQuestions(exam)) {
      const question = section.items.find((item) => item.id === qid);
      if (question) {
        const passage = question.passageId
          ? (exam.sections?.[section.key]?.passages || []).find((item) => item.id === question.passageId)
          : null;
        return { type: 'japanese', sectionKey: section.key, sectionLabel: section.label, item: question, passage };
      }
    }
    return null;
  };

  const matchesHubSearch = (entry) => {
    const query = hubSearch.trim().toLowerCase();
    if (!query) return true;
    const text = `${examTitleMap[entry.examId] || entry.examId} ${entry.label || ''} ${entry.questionId || ''} ${entry.word || ''} ${entry.reading || ''} ${entry.meaning || ''}`.toLowerCase();
    return text.includes(query);
  };

  const renderEmpty = (title, detail) => `<div class="empty-state"><h2>${title}</h2><p>${detail}</p><a class="btn btn-primary" href="#/">去选一份试卷 ${icon('arrowRight', 14)}</a></div>`;

  const updateTabCounts = () => {
    const wrongCount = Object.values(getWrongbook()).filter((item) => !item.mastered).length;
    const bookmarkCount = Object.keys(getBookmarks()).length;
    const vocabCount = Object.keys(getVocab()).length;
    const historyCount = getHistory().length;
    const setCount = (tab, n) => {
      const el = root.querySelector(`[data-tab="${tab}"] .tab-count`);
      if (el) el.textContent = String(n);
    };
    setCount('wrong', wrongCount);
    setCount('bookmarks', bookmarkCount);
    setCount('vocab', vocabCount);
    setCount('history', historyCount);
  };

  const renderContent = async () => {
    if (!isCurrent()) return;
    const version = ++contentVersion;
    updateTabCounts();

    const wrongList = Object.values(getWrongbook()).sort((a, b) => new Date(b.lastWrongAt || 0) - new Date(a.lastWrongAt || 0));
    const activeWrong = wrongList.filter((item) => (showMastered || !item.mastered) && matchesHubSearch(item));
    const allBookmarks = Object.values(getBookmarks());
    const bookmarkList = allBookmarks.sort((a, b) => new Date(b.savedAt || 0) - new Date(a.savedAt || 0)).filter(matchesHubSearch);
    const vocabList = Object.values(getVocab())
      .sort((a, b) => new Date(b.savedAt || 0) - new Date(a.savedAt || 0))
      .filter(matchesHubSearch);
    const historyList = getHistory();

    let inlineData = null;
    let inlineLoadFailed = false;
    if (activeTab === 'wrong' && inlineItemKey) {
      const [examId, qid] = inlineItemKey.split('::');
      try {
        const exam = await loadExam(examId);
        if (!isCurrent() || version !== contentVersion) return;
        inlineData = { exam, found: findQuestionInExam(exam, qid), key: inlineItemKey };
        inlineLoadFailed = !inlineData.found;
      } catch {
        inlineLoadFailed = true;
      }
    }
    if (version !== contentVersion || !isCurrent()) return;

    const content = root.querySelector('#hub-content');
    if (!content) return;

    if (activeTab === 'wrong') {
      if (activeWrong.length === 0) {
        content.innerHTML = hubSearch ? '<div class="empty-state"><h2>没有匹配的错题</h2><p>换个年份、题号或板块试试。</p></div>' : renderEmpty('暂时没有待复习的错题', '完成作答后，错题会保存在这里，方便逐题重做。');
        return;
      }
      content.innerHTML = `
        <p class="hub-summary" aria-live="polite">${activeWrong.length} 道${showMastered ? '已记录的' : '待复习的'}错题 · 按最近作答排列</p>
        <div class="review-list">
          ${activeWrong.map((entry) => `
            <article class="review-entry ${inlineItemKey === entry.key ? 'is-open' : ''}">
              <div class="review-row">
                <span class="review-row-number" aria-hidden="true">${escape(entry.questionId)}</span>
                <div class="review-row-main">
                  <div class="review-source" lang="ja">${escape(examTitleMap[entry.examId] || entry.examId)}</div>
                  <h2 class="review-row-title"><span>${escape(entry.label || entry.questionId)}</span>${entry.mastered ? '<span class="badge badge-success">已掌握</span>' : ''}</h2>
                  <p class="review-row-detail">错 ${escape(entry.wrongCount ?? 0)} 次 · ${escape(formatDate(entry.lastWrongAt))}</p>
                </div>
                <div class="review-row-actions">
                  <button type="button" class="btn btn-sm inline-practice-btn" data-key="${escape(entry.key)}" aria-expanded="${inlineItemKey === entry.key}">${inlineItemKey === entry.key ? '收起题目' : '重做这道题'} ${icon(inlineItemKey === entry.key ? 'x' : 'arrowRight', 13)}</button>
                  <button type="button" class="btn btn-sm btn-ghost toggle-mastered-btn" data-key="${escape(entry.key)}" data-mastered="${entry.mastered ? '1' : '0'}">${entry.mastered ? '恢复待复习' : '标为已掌握'}</button>
                  <button type="button" class="btn btn-sm btn-ghost remove-wrong-btn" data-key="${escape(entry.key)}" aria-label="移除${escape(entry.label || entry.questionId)}错题">${icon('trash', 13)} 移除</button>
                </div>
              </div>
              ${inlineItemKey === entry.key ? '<div class="inline-practice-mount"></div>' : ''}
            </article>`).join('')}
        </div>`;

      content.querySelectorAll('.inline-practice-btn').forEach((button) => {
        button.addEventListener('click', () => {
          inlineItemKey = inlineItemKey === button.dataset.key ? null : button.dataset.key;
          inlineAnswer = null;
          inlineChecked = false;
          renderContent();
        });
      });
      content.querySelectorAll('.toggle-mastered-btn').forEach((button) => {
        button.addEventListener('click', () => {
          const next = button.dataset.mastered !== '1';
          setWrongMastered(button.dataset.key, next);
          showToast(next ? '已标为掌握' : '已恢复到错题本');
          renderContent();
        });
      });
      content.querySelectorAll('.remove-wrong-btn').forEach((button) => {
        button.addEventListener('click', () => {
          removeWrongEntry(button.dataset.key);
          if (inlineItemKey === button.dataset.key) inlineItemKey = null;
          showToast('已从错题本移除');
          renderContent();
        });
      });
      const mount = content.querySelector('.inline-practice-mount');
      if (mount && inlineData?.found) {
        mountInlineQuestion(mount, inlineData, {
          inlineAnswer,
          inlineChecked,
          setAnswer: (value) => { inlineAnswer = value; },
          setChecked: (value) => { inlineChecked = value; renderContent(); },
          navigate,
          renderMathIn,
        });
      } else if (mount && inlineLoadFailed) {
        mount.innerHTML = '<p class="inline-feedback" role="status">暂时无法加载这道题，请检查网络后重试。</p><button type="button" class="btn btn-sm" id="retry-inline-btn">重新加载</button>';
        mount.querySelector('#retry-inline-btn')?.addEventListener('click', renderContent);
      }
    } else if (activeTab === 'bookmarks') {
      if (bookmarkList.length === 0) {
        content.innerHTML = hubSearch ? '<div class="empty-state"><h2>没有匹配的收藏</h2><p>换个年份、题号或板块试试。</p></div>' : renderEmpty('把想再看的题目留在这里', '在做题时点击“收藏”，下次就能直接回到原题。');
        return;
      }
      content.innerHTML = `
        <p class="hub-summary" aria-live="polite">${bookmarkList.length} 道收藏题目 · 按收藏时间排列</p>
        <div class="review-list">
          ${bookmarkList.map((entry) => `
            <article class="review-entry"><div class="review-row">
              <span class="review-row-number" aria-hidden="true">${escape(entry.questionId)}</span>
              <div class="review-row-main">
                <div class="review-source" lang="ja">${escape(examTitleMap[entry.examId] || entry.examId)}</div>
                <h2 class="review-row-title">${escape(entry.label || entry.questionId)}</h2>
                <p class="review-row-detail">收藏于 ${escape(formatDate(entry.savedAt))}</p>
              </div>
              <div class="review-row-actions">
                <button type="button" class="btn btn-sm goto-q-btn" data-exam="${escape(entry.examId)}" data-sec="${escape(entry.sectionKey || '')}" data-qid="${escape(entry.questionId)}">打开原题 ${icon('arrowRight', 13)}</button>
                <button type="button" class="btn btn-sm btn-ghost remove-bm-btn" data-exam="${escape(entry.examId)}" data-qid="${escape(entry.questionId)}">取消收藏</button>
              </div>
            </div></article>`).join('')}
        </div>`;
      content.querySelectorAll('.goto-q-btn').forEach((button) => {
        button.addEventListener('click', () => navigate(`#/exam/${encodeURIComponent(button.dataset.exam)}?mode=practice&section=${encodeURIComponent(button.dataset.sec)}&qid=${encodeURIComponent(button.dataset.qid)}`));
      });
      content.querySelectorAll('.remove-bm-btn').forEach((button) => {
        button.addEventListener('click', () => {
          toggleBookmark(button.dataset.exam, button.dataset.qid);
          showToast('已取消收藏');
          renderContent();
        });
      });
    } else if (activeTab === 'vocab') {
      if (vocabList.length === 0) {
        content.innerHTML = hubSearch
          ? '<div class="empty-state"><h2>没有匹配的生词</h2><p>换个假名、汉字或释义关键词试试。</p></div>'
          : renderEmpty('还没有收录生词', '在解析卡片中点击词汇旁的「+ 生词本」，即可积累重点日语表达并支持发音和 CSV 导出。');
        return;
      }
      content.innerHTML = `
        <div class="vocab-hub-bar">
          <p class="hub-summary" aria-live="polite" style="margin:0;">已收录 ${vocabList.length} 个日语词汇</p>
          <button type="button" class="btn btn-sm" id="export-vocab-csv-btn">${icon('download', 14)} 导出 CSV / Anki 词卡</button>
        </div>
        <div class="review-list">
          ${vocabList.map((v, idx) => {
            const isMasked = maskMeanings && !revealedWords.has(v.word);
            return `
              <article class="review-entry">
                <div class="review-row vocab-item-row">
                  <span class="review-row-number" aria-hidden="true">${String(idx + 1).padStart(2, '0')}</span>
                  <div class="review-row-main">
                    <div class="review-source">${escape(v.examTitle || v.examId || '历年真题')} ${v.label ? `· ${escape(v.label)}` : ''}</div>
                    <h2 class="review-row-title" lang="ja">
                      <span>${escape(v.word)}</span>
                      ${v.reading ? `<span class="vocab-reading">（${escape(v.reading)}）</span>` : ''}
                    </h2>
                    <p class="vocab-meaning ${isMasked ? 'is-masked' : ''}" data-reveal-word="${escape(v.word)}" ${isMasked ? 'title="点击显示释义" tabindex="0" role="button"' : ''}>
                      ${escape(v.meaning || '暂无释义')}
                    </p>
                  </div>
                  <div class="review-row-actions">
                    <button type="button" class="btn btn-sm vocab-hub-speak" data-word="${escape(v.word)}" aria-label="朗读 ${escape(v.word)}">${icon('volume', 14)} 朗读</button>
                    <button type="button" class="btn btn-sm btn-ghost vocab-hub-remove" data-word="${escape(v.word)}" aria-label="移除 ${escape(v.word)}">${icon('trash', 13)} 移除</button>
                  </div>
                </div>
              </article>`;
          }).join('')}
        </div>`;

      content.querySelector('#export-vocab-csv-btn')?.addEventListener('click', () => {
        const header = 'Word,Reading,Meaning,Source\n';
        const rows = vocabList
          .map((v) => [
            escapeCsvField(v.word),
            escapeCsvField(v.reading),
            escapeCsvField(v.meaning),
            escapeCsvField(`${v.examTitle || ''} ${v.label || ''}`.trim()),
          ].join(','))
          .join('\n');
        const blob = new Blob(['\ufeff' + header + rows], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `eju-vocab-${new Date().toISOString().slice(0, 10)}.csv`;
        anchor.click();
        URL.revokeObjectURL(url);
        showToast('生词本 CSV 已导出（可直接导入 Anki）');
      });

      content.querySelectorAll('.vocab-hub-speak').forEach((btn) => {
        btn.addEventListener('click', () => {
          const ok = speakJapaneseText(btn.dataset.word || '');
          if (!ok) showToast('当前浏览器未提供日语朗读引擎');
        });
      });

      content.querySelectorAll('.vocab-meaning.is-masked').forEach((el) => {
        const reveal = () => {
          revealedWords.add(el.dataset.revealWord);
          el.classList.remove('is-masked');
        };
        el.addEventListener('click', reveal);
        el.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            reveal();
          }
        });
      });

      content.querySelectorAll('.vocab-hub-remove').forEach((btn) => {
        btn.addEventListener('click', () => {
          removeVocab(btn.dataset.word);
          showToast('已从生词本移除');
          renderContent();
        });
      });
    } else if (activeTab === 'history') {
      if (historyList.length === 0) {
        content.innerHTML = renderEmpty('还没有已提交的作答记录', '模考或练习交卷后，可在这里查看成绩和逐题复盘。');
        return;
      }
      content.innerHTML = `
        <p class="hub-summary">${historyList.length} 次作答 · 模考与刷题练习分别标注</p>
        <div class="review-list">
          ${historyList.map((entry, index) => {
            const acc = Math.max(0, Math.min(100, Number(entry.accuracy) || 0));
            return `
              <article class="review-entry"><div class="review-row">
                <span class="review-row-number" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span>
                <div class="review-row-main">
                  <div class="review-source">${entry.mode === 'exam' ? '模拟考试' : '刷题练习'} · ${escape(formatDate(entry.submittedAt))}</div>
                  <h2 class="review-row-title" lang="ja">${escape(examTitleMap[entry.examId] || entry.examId)}</h2>
                  <p class="history-metrics"><span>正确 <strong>${escape(entry.rawCorrect ?? 0)} / ${escape(entry.rawTotal ?? 0)}</strong></span><span>正确率 <strong>${acc}%</strong></span><span>用时 ${formatDuration(entry.elapsedSeconds || 0)}</span><span>估算 ${escape(entry.scaledScore ?? '—')} / ${escape(entry.scaledMax ?? '—')} 分</span></p>
                  <div class="history-bar-track" aria-hidden="true"><div class="history-bar-fill" style="width:${acc}%"></div></div>
                </div>
                <div class="review-row-actions">
                  <button type="button" class="btn btn-sm view-result-btn" data-id="${escape(entry.attemptId)}">查看报告 ${icon('arrowRight', 13)}</button>
                  <button type="button" class="btn btn-sm btn-ghost del-history-btn" data-id="${escape(entry.attemptId)}" aria-label="删除${escape(examTitleMap[entry.examId] || entry.examId)}的这次作答记录">${icon('trash', 13)} 删除</button>
                </div>
              </div></article>`;
          }).join('')}
        </div>`;
      content.querySelectorAll('.view-result-btn').forEach((button) => {
        button.addEventListener('click', () => navigate(`#/result/${encodeURIComponent(button.dataset.id)}`));
      });
      content.querySelectorAll('.del-history-btn').forEach((button) => {
        button.addEventListener('click', () => {
          deleteAttempt(button.dataset.id);
          showToast('已删除记录');
          renderContent();
        });
      });
    } else if (activeTab === 'backup') {
      content.innerHTML = `
        <section class="backup-panel" aria-labelledby="backup-title">
          <p class="page-kicker">保留你的学习进度</p>
          <h2 id="backup-title">导出与恢复学习档案</h2>
          <p>作答进度、成绩、错题、收藏和生词本保存在当前浏览器中。导出一份备份，就可以在其他设备或浏览器上继续学习。</p>
          <div class="backup-actions">
            <button type="button" class="btn btn-primary" id="export-json-btn">${icon('download', 14)} 导出学习档案</button>
            <button type="button" class="btn" id="import-json-btn">${icon('upload', 14)} 导入已有备份</button>
            <input type="file" id="import-json-input" accept="application/json,.json" hidden />
          </div>
          <p class="report-score-note">备份格式为 JSON。导入会替换备份中对应的本地数据，建议先导出当前档案。</p>
        </section>`;
      content.querySelector('#export-json-btn')?.addEventListener('click', () => {
        const blob = new Blob([exportBackup()], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `eju-mock-backup-${new Date().toISOString().slice(0, 10)}.json`;
        anchor.click();
        URL.revokeObjectURL(url);
        showToast('备份已下载');
      });
      content.querySelector('#import-json-btn')?.addEventListener('click', () => content.querySelector('#import-json-input')?.click());
      content.querySelector('#import-json-input')?.addEventListener('change', async (event) => {
        const file = event.target.files?.[0];
        if (!file) return;
        try {
          importBackup(await file.text());
          showToast('导入成功，数据已恢复');
          renderContent();
        } catch (error) {
          showToast(`导入失败：${error.message}`);
        }
      });
    }
  };

  const renderShell = (focusSelector = null) => {
    if (!isCurrent()) return;
    const wrongCount = Object.values(getWrongbook()).filter((item) => !item.mastered).length;
    const bookmarkCount = Object.keys(getBookmarks()).length;
    const vocabCount = Object.keys(getVocab()).length;
    const historyCount = getHistory().length;

    const searchPlaceholder =
      activeTab === 'vocab' ? '筛选生词、假名或释义' : '筛选年份、题号或板块';

    root.innerHTML = `
      <header class="top-nav">
        <div class="top-nav-inner">
          <a class="brand" href="#/" aria-label="EJU，返回试卷目录">
            <span class="brand-mark">EJU</span>
            <span><span class="brand-title">日本留学試験</span><span class="brand-sub">真题资料室 · 学习档案</span></span>
          </a>
          <nav class="nav-actions" aria-label="学习档案导航">
            <button type="button" class="btn btn-ghost btn-sm" id="hub-global-search">${icon('search', 14)} 搜索真题</button>
            <button type="button" class="btn btn-sm" id="hub-home">试卷目录 ${icon('arrowRight', 14)}</button>
          </nav>
        </div>
      </header>

      <main class="container hub-page">
        <header class="hub-heading">
          <p class="page-kicker">复习与记录</p>
          <h1>学习档案</h1>
          <p class="report-meta">重做错题、回看收藏、复习生词，查看每一次作答。</p>
        </header>
        <div class="hub-toolbar">
          <div class="pill-tabs" role="group" aria-label="学习档案分类">
            <button type="button" class="pill-tab ${activeTab === 'wrong' ? 'active' : ''}" aria-pressed="${activeTab === 'wrong'}" data-tab="wrong">错题本 <span class="tab-count">${wrongCount}</span></button>
            <button type="button" class="pill-tab ${activeTab === 'bookmarks' ? 'active' : ''}" aria-pressed="${activeTab === 'bookmarks'}" data-tab="bookmarks">收藏 <span class="tab-count">${bookmarkCount}</span></button>
            <button type="button" class="pill-tab ${activeTab === 'vocab' ? 'active' : ''}" aria-pressed="${activeTab === 'vocab'}" data-tab="vocab">生词本 <span class="tab-count">${vocabCount}</span></button>
            <button type="button" class="pill-tab ${activeTab === 'history' ? 'active' : ''}" aria-pressed="${activeTab === 'history'}" data-tab="history">作答记录 <span class="tab-count">${historyCount}</span></button>
            <button type="button" class="pill-tab ${activeTab === 'backup' ? 'active' : ''}" aria-pressed="${activeTab === 'backup'}" data-tab="backup">数据备份</button>
          </div>
          <div class="hub-filter-tools">
            ${activeTab === 'wrong' || activeTab === 'bookmarks' || activeTab === 'vocab' ? `
              <label class="hub-inline-search">
                ${icon('search', 14)}
                <input type="search" id="hub-filter-input" aria-label="${searchPlaceholder}" placeholder="${searchPlaceholder}" value="${escape(hubSearch)}" />
              </label>` : ''}
            ${activeTab === 'wrong' ? `<label class="mastered-toggle"><input type="checkbox" id="toggle-mastered" ${showMastered ? 'checked' : ''} /> 包含已掌握</label>` : ''}
            ${activeTab === 'vocab' ? `<label class="mastered-toggle"><input type="checkbox" id="toggle-mask-meanings" ${maskMeanings ? 'checked' : ''} /> 遮盖释义（自测）</label>` : ''}
          </div>
        </div>
        <section id="hub-content" aria-label="档案内容"></section>
      </main>`;

    root.querySelector('#hub-home')?.addEventListener('click', () => navigate('#/'));
    root.querySelector('#hub-global-search')?.addEventListener('click', () => openSearch(''));
    root.querySelectorAll('[data-tab]').forEach((button) => {
      button.addEventListener('click', () => {
        activeTab = button.dataset.tab;
        inlineItemKey = null;
        renderShell(`[data-tab="${activeTab}"]`);
      });
    });
    root.querySelector('#toggle-mastered')?.addEventListener('change', (event) => {
      showMastered = event.target.checked;
      renderContent();
    });
    root.querySelector('#toggle-mask-meanings')?.addEventListener('change', (event) => {
      maskMeanings = event.target.checked;
      revealedWords = new Set();
      renderContent();
    });

    const filterInput = root.querySelector('#hub-filter-input');
    filterInput?.addEventListener('compositionstart', () => {
      isComposing = true;
    });
    filterInput?.addEventListener('compositionend', (event) => {
      isComposing = false;
      hubSearch = event.target.value;
      renderContent();
    });
    filterInput?.addEventListener('input', (event) => {
      if (isComposing || event.isComposing) return;
      hubSearch = event.target.value;
      renderContent();
    });

    renderContent();
    if (focusSelector) root.querySelector(focusSelector)?.focus({ preventScroll: true });
  };

  renderShell();
}

function mountInlineQuestion(mount, { exam, found }, { inlineAnswer, inlineChecked, setAnswer, setChecked, navigate, renderMathIn }) {
  if (found.type === 'math1') {
    const problem = found.item;
    mount.innerHTML = `
      <div class="math-stem" lang="ja">${formatMathStemHtml(problem.stem || '', {})}</div>
      ${problem.figure ? `<div class="figure-box"><img src="${escape(problem.figure)}" alt="题目附图" /></div>` : ''}
      <div class="inline-practice-actions"><button type="button" class="btn btn-sm btn-primary" id="open-math-practice">打开大题答题板 ${icon('arrowRight', 13)}</button></div>`;
    mount.querySelector('#open-math-practice')?.addEventListener('click', () => {
      navigate(`#/exam/${encodeURIComponent(exam.id)}?mode=practice&section=${encodeURIComponent(problem.id)}&qid=${encodeURIComponent(problem.id)}`);
    });
    renderMathIn(mount);
    return;
  }

  const question = found.item;
  const passage = found.passage;
  const correctAnswer = question.correctAnswer ?? question.referenceAnswer;
  const referenceOnly = Boolean(question.omittedKey || question.correctAnswer == null);
  const isCorrect = inlineAnswer != null && Number(inlineAnswer) === Number(correctAnswer);
  mount.innerHTML = `
    ${passage ? `<div class="jp-passage inline-passage" lang="ja">${passageHtml(passage.body || '')}${passage.figure ? `<div class="figure-box"><img src="${escape(passage.figure)}" alt="文章附图" /></div>` : ''}</div>` : ''}
    ${question.figure ? `<div class="figure-box"><img src="${escape(question.figure)}" alt="题目图表" /></div>` : ''}
    <div class="q-stem" lang="ja">${passageHtml(question.stem || '')}</div>
    ${referenceOnly ? '<p class="report-score-note">※ 官方未公布正解，本题按参考答案核对。</p>' : ''}
    <div class="options-list" role="group" aria-label="选择重做答案">
      ${(question.options || []).map((option, index) => {
        const number = index + 1;
        const selected = number === inlineAnswer;
        let state = selected ? 'selected' : '';
        if (inlineChecked) state = number === Number(correctAnswer) ? 'correct' : selected ? 'wrong' : '';
        return `
          <button type="button" class="option-btn inline-opt ${state}" data-val="${number}" aria-pressed="${selected}" ${inlineChecked ? 'disabled' : ''}>
            <span class="option-num">${number}</span><span class="option-text" lang="ja">${escape(option)}</span>
          </button>`;
      }).join('')}
    </div>
    <div class="inline-practice-actions">
      ${!inlineChecked ? `<button type="button" class="btn btn-sm btn-primary" id="inline-check-btn" ${inlineAnswer == null ? 'disabled' : ''}>核对答案</button>` : ''}
      <button type="button" class="btn btn-sm btn-ghost" id="inline-goto-exam">在完整试卷中打开 ${icon('arrowRight', 13)}</button>
    </div>
    ${inlineChecked ? `
      <div class="inline-feedback ${isCorrect ? 'is-correct' : 'is-wrong'}" role="status">${correctAnswer == null ? '本题暂无可核对的答案。' : `${isCorrect ? '回答正确' : '需要再想一想'} · 我的答案 ${escape(inlineAnswer ?? '未作答')} ／ ${referenceOnly ? '参考答案' : '正确答案'} ${escape(correctAnswer)}`}</div>
      ${question.explanation ? `
        <section class="explanation-card" aria-label="本题解析">
          <h3 class="explanation-title">理解这道题</h3>
          ${question.explanation.summary ? `<p class="explanation-summary">${escape(question.explanation.summary)}</p>` : ''}
          ${(question.explanation.optionAnalysis || []).length ? `<ul class="option-analysis-list">${question.explanation.optionAnalysis.map((analysis) => `<li>${formatUnderlinedText(analysis)}</li>`).join('')}</ul>` : ''}
        </section>` : ''}` : ''}`;

  mount.querySelectorAll('.inline-opt').forEach((button) => {
    button.addEventListener('click', () => {
      setAnswer(Number(button.dataset.val));
      mount.querySelectorAll('.inline-opt').forEach((option) => {
        option.classList.toggle('selected', option === button);
        option.setAttribute('aria-pressed', String(option === button));
      });
      const checkButton = mount.querySelector('#inline-check-btn');
      if (checkButton) checkButton.disabled = false;
    });
  });
  mount.querySelector('#inline-check-btn')?.addEventListener('click', () => setChecked(true));
  mount.querySelector('#inline-goto-exam')?.addEventListener('click', () => {
    navigate(`#/exam/${encodeURIComponent(exam.id)}?mode=practice&section=${encodeURIComponent(found.sectionKey)}&qid=${encodeURIComponent(question.id)}`);
  });
}
