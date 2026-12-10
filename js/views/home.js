/**
 * Exam catalogue: browse by year, resume a saved session, and search real questions.
 */

import { icon } from '../icons.js';
import { formatDuration } from '../exam-engine.js';
import {
  getAllInProgress,
  getBookmarks,
  getHistory,
  getPrefs,
  getVocab,
  getWrongbook,
  savePrefs,
} from '../store.js';

const HOT_KEYWORDS = ['心理学', '環境', '行動経済学', 'ロボット', '記述'];

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[character]));
}

function savedTimeLabel(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return `${date.toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })} 保存`;
}

export function renderHomeView(root, { manifest, navigate, applyPrefs, openSearch }) {
  const allExams = manifest.exams || [];
  const allYears = Array.from(new Set(allExams.map((exam) => exam.year))).sort((a, b) => b - a);
  let subjectFilter = 'all';
  let yearFilter = 'all';
  let roadmapOpen = false;
  let searchQuery = '';

  const render = (focusSelector) => {
    const prefs = getPrefs();
    const examHistory = getHistory().filter((attempt) => attempt.mode === 'exam');
    const inProgress = getAllInProgress();
    const activeWrongCount = Object.values(getWrongbook()).filter((entry) => !entry.mastered).length;
    const bookmarkCount = Object.keys(getBookmarks()).length;
    const vocabCount = Object.keys(getVocab()).length;
    const exams = allExams.filter((exam) => (
      (subjectFilter === 'all' || exam.subject === subjectFilter)
      && (yearFilter === 'all' || String(exam.year) === yearFilter)
    ));

    const bestAttemptByExam = new Map();
    for (const attempt of examHistory) {
      if (!Number.isFinite(attempt.scaledScore)) continue;
      const current = bestAttemptByExam.get(attempt.examId);
      if (!current || attempt.scaledScore > current.scaledScore) {
        bestAttemptByExam.set(attempt.examId, attempt);
      }
    }

    // Only offer sessions belonging to a current paper and a supported answer mode.
    const savedSessions = allExams.flatMap((exam) => (
      ['exam', 'practice'].flatMap((mode) => {
        const progress = inProgress[`${exam.id}::${mode}`];
        return progress && typeof progress === 'object' ? [{ exam, mode, progress }] : [];
      })
    )).sort((a, b) => (
      (Date.parse(b.progress.updatedAt) || 0) - (Date.parse(a.progress.updatedAt) || 0)
    ));
    const latestSession = savedSessions[0];

    const renderExamRow = (exam) => {
      const examProgress = inProgress[`${exam.id}::exam`];
      const practiceProgress = inProgress[`${exam.id}::practice`];
      const best = bestAttemptByExam.get(exam.id);
      const isMath = exam.subject === 'math1';
      const isReadingOnly = !isMath && exam.hasListening === false;
      const maxScore = best && Number.isFinite(best.scaledMax) && best.scaledMax > 0
        ? best.scaledMax
        : (isMath || isReadingOnly ? 200 : 400);
      const summary = (exam.summaryBadges || []).filter((text) => (
        !(exam.beta && /beta/i.test(text))
        && !(isReadingOnly && /不含听力/.test(text))
      ));

      return `
        <article class="catalog-row" aria-label="${escapeHtml(exam.title)}">
          <div class="catalog-row-main">
            <div class="catalog-row-heading">
              <h3 class="catalog-row-title">
                <span lang="ja">第${escapeHtml(exam.session)}回</span>
                <span class="catalog-subject">${isMath ? '文科数学 <span lang="ja">コース1</span>' : '<span lang="ja">日本語</span>'}</span>
              </h3>
              <div class="catalog-limits">
                ${exam.beta ? '<span class="badge badge-warning">Beta 测试版</span>' : ''}
                ${isReadingOnly ? '<span class="badge">不含听力 · 缺少原文</span>' : ''}
                ${!isMath && exam.hasListening === true ? '<span class="badge">含听力 · 语音朗读</span>' : ''}
              </div>
            </div>
            <div class="catalog-row-meta">
              <span>${escapeHtml(exam.durationMinutes)} 分钟</span>
              ${summary.map((text) => `<span${/[読聴]|記述|大問|コース/.test(text) ? ' lang="ja"' : ''}>${escapeHtml(text)}</span>`).join('')}
            </div>
            <div class="catalog-row-status">
              ${best
                ? `最高模考估算分 <strong>${escapeHtml(best.scaledScore)} <span>/ ${escapeHtml(maxScore)}</span></strong>`
                : '尚未完成模考'}
            </div>
          </div>
          <div class="catalog-row-actions">
            <button type="button" class="btn btn-sm start-exam-btn" data-exam="${escapeHtml(exam.id)}" data-mode="exam" aria-label="${escapeHtml(exam.title)}，${examProgress ? '继续模考' : '开始模考'}">
              ${examProgress ? '继续模考' : '开始模考'} ${icon('arrowRight', 14)}
            </button>
            <button type="button" class="btn btn-sm btn-ghost start-practice-btn" data-exam="${escapeHtml(exam.id)}" data-mode="practice" aria-label="${escapeHtml(exam.title)}，${practiceProgress ? '继续练习' : '刷题练习'}">
              ${practiceProgress ? '继续练习' : '刷题练习'}
            </button>
          </div>
        </article>
      `;
    };

    root.innerHTML = `
      <header class="top-nav">
        <div class="top-nav-inner">
          <a class="brand" id="brand-home" href="#/" aria-label="EJU，返回试卷目录">
            <span class="brand-mark">EJU</span>
            <div>
              <div class="brand-title" lang="ja">日本留学試験</div>
              <div class="brand-sub">真题练习与复盘</div>
            </div>
          </a>
          <nav class="nav-actions" aria-label="学习工具">
            <button type="button" class="nav-search-trigger" id="nav-open-search" title="搜索全部试卷（Ctrl 或 ⌘ + K）">
              <span class="nav-search-trigger-left">${icon('search', 15)} <span>搜索</span></span>
              <kbd class="kbd-tag">⌘ / Ctrl K</kbd>
            </button>
            <button type="button" class="btn btn-sm btn-ghost" id="nav-wrongbook">
              ${icon('book', 15)} 错题本 ${activeWrongCount > 0 ? `<span class="badge badge-danger">${activeWrongCount}</span>` : ''}
            </button>
            <button type="button" class="btn btn-sm btn-ghost" id="nav-bookmarks">
              ${icon('bookmark', 15)} 收藏 ${bookmarkCount > 0 ? `<span class="badge badge-primary">${bookmarkCount}</span>` : ''}
            </button>
            <button type="button" class="btn btn-sm btn-ghost" id="nav-vocab">
              ${icon('layers', 15)} 生词本 ${vocabCount > 0 ? `<span class="badge badge-primary">${vocabCount}</span>` : ''}
            </button>
            <button type="button" class="btn btn-sm btn-ghost" id="toggle-theme-btn" aria-label="切换为${prefs.theme === 'dark' ? '浅色' : '深色'}主题">
              ${prefs.theme === 'dark' ? `${icon('sun', 15)} 浅色` : `${icon('moon', 15)} 深色`}
            </button>
          </nav>
        </div>
      </header>

      <main class="container home-page">
        <section class="home-heading" aria-labelledby="home-title">
          <div class="home-kicker"><span lang="ja">過去問</span> / 试卷目录</div>
          <div class="home-title-row">
            <h1 id="home-title">历年真题</h1>
            <div class="home-summary" aria-label="学习概况">
              <span><strong>${allExams.length}</strong> 套试卷</span>
              <button type="button" class="home-stat-link" id="home-history"><strong>${examHistory.length}</strong> 次模考完成</button>
              <span><strong>${activeWrongCount}</strong> 道待复习错题</span>
            </div>
          </div>
          <p class="home-description">按年份选卷，限时模考或逐题练习。作答与复习记录自动保存在当前设备。</p>
        </section>

        ${latestSession ? `
          <section class="home-resume" aria-labelledby="resume-title">
            <div class="home-resume-copy">
              <span class="home-resume-label">上次学到这里</span>
              <h2 id="resume-title">${escapeHtml(latestSession.exam.year)} · <span lang="ja">第${escapeHtml(latestSession.exam.session)}回</span> · ${latestSession.exam.subject === 'math1' ? '文科数学' : '<span lang="ja">日本語</span>'}</h2>
              <div class="home-resume-meta">
                <span>${latestSession.mode === 'exam' ? '模拟考试' : '刷题练习'}</span>
                <span>已用 ${formatDuration(Number(latestSession.progress.elapsedSeconds) || 0)}</span>
                ${savedTimeLabel(latestSession.progress.updatedAt) ? `<span>${escapeHtml(savedTimeLabel(latestSession.progress.updatedAt))}</span>` : ''}
              </div>
            </div>
            <button type="button" class="btn btn-primary resume-btn" data-exam="${escapeHtml(latestSession.exam.id)}" data-mode="${latestSession.mode}">
              继续${latestSession.mode === 'exam' ? '模考' : '练习'} ${icon('arrowRight', 16)}
            </button>
          </section>
        ` : ''}

        <section class="home-search" aria-label="全库检索">
          <form class="home-search-form" id="home-search-form" role="search">
            ${icon('search', 18)}
            <input type="search" id="home-search-input" value="${escapeHtml(searchQuery)}" aria-label="搜索题目、词汇或考点" placeholder="搜索题目、词汇或考点…" autocomplete="off" />
            <button type="submit" class="btn btn-sm btn-ghost">全库检索 ${icon('arrowRight', 14)}</button>
          </form>
          <div class="home-search-hints">
            <span>试试：</span>
            ${HOT_KEYWORDS.map((keyword) => `<button type="button" class="home-hot-link" data-hot="${escapeHtml(keyword)}" lang="ja">${escapeHtml(keyword)}</button>`).join('')}
          </div>
        </section>

        <div class="home-toolbar">
          <div class="pill-tabs" role="group" aria-label="科目筛选">
            <button type="button" class="pill-tab ${subjectFilter === 'all' ? 'active' : ''}" data-filter="all" aria-pressed="${subjectFilter === 'all'}">全部试卷</button>
            <button type="button" class="pill-tab ${subjectFilter === 'japanese' ? 'active' : ''}" data-filter="japanese" aria-pressed="${subjectFilter === 'japanese'}" lang="ja">日本語</button>
            <button type="button" class="pill-tab ${subjectFilter === 'math1' ? 'active' : ''}" data-filter="math1" aria-pressed="${subjectFilter === 'math1'}">文科数学</button>
          </div>
          <div class="home-year-filter">
            <label for="home-year">年份</label>
            <select id="home-year">
              <option value="all" ${yearFilter === 'all' ? 'selected' : ''}>全部年份</option>
              ${allYears.map((year) => `<option value="${escapeHtml(year)}" ${yearFilter === String(year) ? 'selected' : ''}>${escapeHtml(year)} 年</option>`).join('')}
            </select>
          </div>
          <span class="home-save-note" role="status">${exams.length} 套试卷${subjectFilter !== 'all' || yearFilter !== 'all' ? '符合筛选' : ' · 本地自动保存'}</span>
        </div>

        <section class="home-catalog" aria-label="按年份排列的试卷">
          ${exams.length === 0
            ? '<div class="empty-state"><p>当前科目与年份下没有试卷。请选择其他年份或全部试卷。</p></div>'
            : allYears.map((year) => {
              const yearExams = exams.filter((exam) => exam.year === year).sort((a, b) => (
                b.session - a.session || (a.subject === b.subject ? 0 : a.subject === 'japanese' ? -1 : 1)
              ));
              if (!yearExams.length) return '';
              return `
                <section class="catalog-year" aria-labelledby="catalog-year-${escapeHtml(year)}">
                  <div class="catalog-year-label">
                    <h2 id="catalog-year-${escapeHtml(year)}">${escapeHtml(year)}</h2>
                    <span class="catalog-year-count">${yearExams.length} 套试卷</span>
                  </div>
                  <div class="catalog-year-items">${yearExams.map(renderExamRow).join('')}</div>
                </section>
              `;
            }).join('')}
        </section>

        <details class="home-roadmap" ${roadmapOpen ? 'open' : ''}>
          <summary><span>后续更新</span><span class="home-roadmap-caption">题库与功能计划</span>${icon('chevronRight', 16)}</summary>
          <p class="home-roadmap-intro">当前版本优先打磨「<span lang="ja">日本語</span>」全真模考体验，数学保持 Beta 测试，后续将持续迭代以下内容。项目持续开源更新。</p>
          <div class="home-roadmap-list">
            <article class="home-roadmap-item">
              <span class="badge badge-success">进行中</span>
              <h3>扩充更多日语历年真题</h3>
              <p>继续收录 2015–2018、2024 及最新回次 EJU 日本语过去问，并逐步补齐部分年份缺失的听力原文脚本与官方解答例。</p>
            </article>
            <article class="home-roadmap-item">
              <span class="badge badge-success">生词本已上线 · 组卷计划中</span>
              <h3>按考点专项组卷 &amp; 生词本</h3>
              <p>已支持在解析中一键收录生词、点击朗读与自测导出；后续将支持按「内容一致」「<span lang="ja">主張・要旨</span>」等标签随机抽取专项练习卷。</p>
            </article>
            <article class="home-roadmap-item">
              <span class="badge badge-warning">计划中</span>
              <h3>拓展数学 / 文综 / 理综题库</h3>
              <p>待日语题库稳定后，将文科数学从 Beta 升级为多套真题，并陆续加入<span lang="ja">総合科目</span>（文综）与理科数学（<span lang="ja">コース2</span>）/ 物理化学生物。</p>
            </article>
            <article class="home-roadmap-item">
              <span class="badge">探索中</span>
              <h3>成绩趋势曲线与模考复盘统计</h3>
              <p>基于多次模考记录绘制<span lang="ja">読解、聴読解、聴解</span>各分项正确率趋势图，直观追踪薄弱题型与提分进度。</p>
            </article>
          </div>
        </details>

        <footer class="site-footer">
          <span>EJU <span lang="ja">日本留学試験</span> · 历年真题在线模拟考试系统</span>
          <a href="https://github.com/yingluom/eju-mock-exam" target="_blank" rel="noopener noreferrer">GitHub 开源仓库 ${icon('arrowRight', 12)}</a>
        </footer>
      </main>
    `;

    root.querySelector('#brand-home')?.addEventListener('click', (event) => {
      event.preventDefault();
      navigate('#/');
    });
    root.querySelector('#nav-open-search')?.addEventListener('click', () => openSearch(''));
    root.querySelector('#nav-wrongbook')?.addEventListener('click', () => navigate('#/wrongbook?tab=wrong'));
    root.querySelector('#nav-bookmarks')?.addEventListener('click', () => navigate('#/wrongbook?tab=bookmarks'));
    root.querySelector('#nav-vocab')?.addEventListener('click', () => navigate('#/wrongbook?tab=vocab'));
    root.querySelector('#home-history')?.addEventListener('click', () => navigate('#/wrongbook?tab=history'));
    root.querySelector('#toggle-theme-btn')?.addEventListener('click', () => {
      savePrefs({ theme: getPrefs().theme === 'dark' ? 'light' : 'dark' });
      applyPrefs();
      render('#toggle-theme-btn');
    });

    root.querySelector('#home-search-input')?.addEventListener('input', (event) => {
      searchQuery = event.target.value;
    });
    root.querySelector('#home-search-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      openSearch(searchQuery.trim());
    });
    root.querySelectorAll('[data-hot]').forEach((button) => {
      button.addEventListener('click', () => openSearch(button.dataset.hot));
    });
    root.querySelectorAll('[data-filter]').forEach((button) => {
      button.addEventListener('click', () => {
        subjectFilter = button.dataset.filter;
        render(`[data-filter="${subjectFilter}"]`);
      });
    });
    root.querySelector('#home-year')?.addEventListener('change', (event) => {
      yearFilter = event.target.value;
      render('#home-year');
    });
    root.querySelector('.home-roadmap')?.addEventListener('toggle', (event) => {
      roadmapOpen = event.target.open;
    });

    root.querySelectorAll('.start-exam-btn, .start-practice-btn, .resume-btn').forEach((button) => {
      button.addEventListener('click', () => {
        navigate(`#/exam/${encodeURIComponent(button.dataset.exam)}?mode=${button.dataset.mode}`);
      });
    });
    if (focusSelector) root.querySelector(focusSelector)?.focus({ preventScroll: true });
  };

  render();
}
