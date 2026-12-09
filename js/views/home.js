/**
 * Home Lobby Dashboard View (Modern Tokyo Editorial + Integrated Search)
 */

import { icon } from '../icons.js';
import {
  getAllInProgress,
  getBookmarks,
  getHistory,
  getPrefs,
  getWrongbook,
  savePrefs,
} from '../store.js';

const HOT_KEYWORDS = ['心理学', '環境', '行動経済学', 'ロボット', '記述'];

export function renderHomeView(root, { manifest, navigate, applyPrefs, openSearch }) {
  const history = getHistory();
  const inProgress = getAllInProgress();
  const wrongbook = getWrongbook();
  const bookmarks = getBookmarks();
  const activeWrongCount = Object.values(wrongbook).filter((w) => !w.mastered).length;
  const bookmarkCount = Object.keys(bookmarks).length;

  let subjectFilter = 'all';
  let yearFilter = 'all';

  const allYears = Array.from(new Set((manifest.exams || []).map((e) => e.year))).sort((a, b) => b - a);

  const render = () => {
    const prefs = getPrefs();
    const exams = (manifest.exams || []).filter((ex) => {
      if (subjectFilter !== 'all' && ex.subject !== subjectFilter) return false;
      if (yearFilter !== 'all' && String(ex.year) !== yearFilter) return false;
      return true;
    });

    const bestScoreByExam = {};
    for (const h of history) {
      if (bestScoreByExam[h.examId] == null || h.scaledScore > bestScoreByExam[h.examId]) {
        bestScoreByExam[h.examId] = h.scaledScore;
      }
    }

    root.innerHTML = `
      <header class="top-nav">
        <div class="top-nav-inner">
          <div class="brand" id="brand-home">
            <div class="brand-mark">EJU</div>
            <div>
              <div class="brand-title">日本留学試験 · 在线模拟考试</div>
              <div class="brand-sub">真题机考 · 听力朗读 · 逐题精讲解析</div>
            </div>
          </div>

          <div class="nav-actions">
            <button type="button" class="nav-search-trigger" id="nav-open-search">
              <span class="nav-search-trigger-left">${icon('search', 15)} <span>搜索真题、词汇、考点…</span></span>
              <kbd class="kbd-tag">Ctrl K</kbd>
            </button>
            <button type="button" class="btn btn-sm" id="nav-wrongbook">
              ${icon('book', 15)} 错题本 ${activeWrongCount > 0 ? `<span class="badge badge-danger">${activeWrongCount}</span>` : ''}
            </button>
            <button type="button" class="btn btn-sm" id="nav-bookmarks">
              ${icon('bookmark', 15)} 收藏与记录 ${bookmarkCount > 0 ? `<span class="badge badge-primary">${bookmarkCount}</span>` : ''}
            </button>
            <button type="button" class="btn btn-sm" id="toggle-theme-btn" title="切换深色/浅色主题">
              ${prefs.theme === 'dark' ? `${icon('sun', 15)} 浅色` : `${icon('moon', 15)} 深色`}
            </button>
          </div>
        </div>
      </header>

      <main class="container">
        <section class="hero-banner">
          <div class="hero-text">
            <span class="hero-eyebrow">${icon('sparkles', 13)} 2019–2023 真题已校对官方正解表</span>
            <h1>EJU 历年真题全真模拟考场</h1>
            <p>
              收录 ${manifest.exams?.length || 0} 套真题试卷（聚焦日本語全科机考 + 文科数学 Beta），支持「模拟考试」与「逐题刷题」双模式、日语听力语音朗读及中文精细解析。
            </p>

            <form class="hero-search-form" id="hero-search-form">
              <span style="color:var(--text-muted); display:grid; place-items:center;">${icon('search', 17)}</span>
              <input type="text" id="hero-search-input" placeholder="输入日文原文、中文考点、词汇或年份直达对应真题…" autocomplete="off" />
              <button type="submit" class="btn btn-primary btn-sm">全库检索</button>
            </form>

            <div class="hero-hot-row">
              <span>热门词条：</span>
              ${HOT_KEYWORDS.map((kw) => `<button type="button" class="hot-chip" data-hot="${kw}">${kw}</button>`).join('')}
            </div>
          </div>

          <div class="stats-strip">
            <div class="stat-pill">
              <div class="stat-icon">${icon('layers', 16)}</div>
              <span class="val">${manifest.exams?.length || 0}</span>
              <span class="lbl">套真题试卷</span>
            </div>
            <div class="stat-pill">
              <div class="stat-icon">${icon('award', 16)}</div>
              <span class="val">${history.length}</span>
              <span class="lbl">已完成模考</span>
            </div>
            <div class="stat-pill">
              <div class="stat-icon">${icon('flag', 16)}</div>
              <span class="val">${activeWrongCount}</span>
              <span class="lbl">待攻克错题</span>
            </div>
          </div>
        </section>

        <div class="filter-bar">
          <div class="filter-left">
            <div class="pill-tabs" role="tablist" aria-label="科目筛选">
              <button type="button" class="pill-tab ${subjectFilter === 'all' ? 'active' : ''}" data-filter="all">全部试卷</button>
              <button type="button" class="pill-tab ${subjectFilter === 'japanese' ? 'active' : ''}" data-filter="japanese">日本語</button>
              <button type="button" class="pill-tab ${subjectFilter === 'math1' ? 'active' : ''}" data-filter="math1">文科数学 (Beta)</button>
            </div>

            <div class="year-pills" aria-label="年份筛选">
              <button type="button" class="year-pill ${yearFilter === 'all' ? 'active' : ''}" data-year="all">全部年份</button>
              ${allYears
                .map(
                  (y) =>
                    `<button type="button" class="year-pill ${yearFilter === String(y) ? 'active' : ''}" data-year="${y}">${y}</button>`
                )
                .join('')}
            </div>
          </div>

          <span class="badge">${icon('check', 13)} 本地自动保存作答与错题</span>
        </div>

        <section class="exam-grid">
          ${
            exams.length === 0
              ? `<div class="empty-state" style="grid-column:1/-1;"><p>当前筛选条件下没有试卷。</p></div>`
              : exams
                  .map((ex) => {
                    const examProgress = inProgress[`${ex.id}::exam`];
                    const practiceProgress = inProgress[`${ex.id}::practice`];
                    const resumeTarget = examProgress || practiceProgress;
                    const bestScore = bestScoreByExam[ex.id];
                    const isMath = ex.subject === 'math1';
                    const isReadingOnly = !isMath && ex.hasListening === false;
                    const maxScore = isMath || isReadingOnly ? 200 : 400;
                    const scorePct = bestScore != null ? Math.min(100, Math.round((bestScore / maxScore) * 100)) : 0;
                    const cardTone = isMath ? 'is-beta-math' : isReadingOnly ? 'is-reading-jp' : 'is-full-jp';

                    return `
                      <article class="exam-card ${cardTone}">
                        <div class="card-year-watermark">${ex.year}</div>
                        <div class="exam-card-head">
                          <div>
                            <div class="exam-card-badges">
                              <span class="badge ${isMath ? 'badge-accent' : isReadingOnly ? 'badge-teal' : 'badge-primary'}">
                                ${isMath ? `${icon('calculator', 12)} 文科数学 · コース1` : `${icon('book', 12)} 日本語`}
                              </span>
                              ${ex.beta ? `<span class="badge badge-warning">Beta 测试版</span>` : ''}
                              ${isReadingOnly ? `<span class="badge">不含听力</span>` : ''}
                            </div>
                            <h2 class="exam-card-title">${ex.title}</h2>
                          </div>
                          <span class="badge">${icon('clock', 12)} ${ex.durationMinutes} 分钟</span>
                        </div>

                        <div class="exam-card-meta">
                          ${(ex.summaryBadges || []).map((b) => `<span class="meta-chip">${b}</span>`).join('')}
                        </div>

                        <div class="exam-card-stats">
                          <div class="exam-card-stats-row">
                            <span style="color:var(--text-secondary);">最高模考换算分</span>
                            <strong>${bestScore != null ? `${bestScore} / ${maxScore}` : '尚未完成模考'}</strong>
                          </div>
                          <div class="exam-card-bar">
                            <div class="exam-card-bar-fill" style="width:${scorePct}%"></div>
                          </div>
                        </div>

                        <div class="exam-card-actions">
                          ${
                            resumeTarget
                              ? `<button type="button" class="btn btn-accent resume-btn" data-exam="${ex.id}" data-mode="${resumeTarget.mode}">
                                   ${icon('play', 14)} 继续上次${resumeTarget.mode === 'exam' ? '模考' : '刷题'}
                                 </button>`
                              : ''
                          }
                          <button type="button" class="btn btn-primary start-exam-btn" data-exam="${ex.id}" data-mode="exam">
                            开始模考
                          </button>
                          <button type="button" class="btn start-practice-btn" data-exam="${ex.id}" data-mode="practice">
                            刷题练习
                          </button>
                        </div>
                      </article>
                    `;
                  })
                  .join('')
          }
        </section>

        <section class="roadmap-section" aria-label="未来更新计划">
          <div class="roadmap-header">
            <div>
              <h2>${icon('sparkles', 18)} 未来更新计划 · Roadmap</h2>
              <p>当前版本优先打磨「日本語」全真模考体验，数学保持 Beta 测试，后续将持续迭代以下内容：</p>
            </div>
            <span class="badge badge-primary">持续开源更新</span>
          </div>

          <div class="roadmap-grid">
            <article class="roadmap-card">
              <div class="roadmap-card-top">
                <div class="roadmap-icon">${icon('book', 16)}</div>
                <span class="badge badge-success">进行中</span>
              </div>
              <h3>扩充更多日语历年真题</h3>
              <p>继续收录 2015–2018、2024 及最新回次 EJU 日本语过去问，并逐步补齐部分年份缺失的听力原文脚本与官方解答例。</p>
            </article>

            <article class="roadmap-card">
              <div class="roadmap-card-top">
                <div class="roadmap-icon">${icon('layers', 16)}</div>
                <span class="badge badge-primary">计划中</span>
              </div>
              <h3>按考点专项组卷 & 生词本</h3>
              <p>支持按「内容一致」「主張・要旨」「行動経済学」等标签随机抽取专项练习卷，并一键将解析重点词收入个人日语生词本。</p>
            </article>

            <article class="roadmap-card">
              <div class="roadmap-card-top">
                <div class="roadmap-icon">${icon('calculator', 16)}</div>
                <span class="badge badge-warning">计划中</span>
              </div>
              <h3>拓展数学 / 文综 / 理综题库</h3>
              <p>待日语题库稳定后，将文科数学从 Beta 升级为多套真题，并陆续加入総合科目（文综）与理科数学（コース2）/ 物理化学生物。</p>
            </article>

            <article class="roadmap-card">
              <div class="roadmap-card-top">
                <div class="roadmap-icon">${icon('award', 16)}</div>
                <span class="badge">探索中</span>
              </div>
              <h3>成绩趋势曲线与模考复盘统计</h3>
              <p>基于多次模考记录绘制読解、聴読解、聴解各分项正确率趋势图，直观追踪薄弱题型与提分进度。</p>
            </article>
          </div>
        </section>

        <footer class="site-footer">
          <span>EJU 日本留学試験 · 历年真题在线模拟考试系统</span>
          <span>·</span>
          <a href="https://github.com/yingluom/eju-mock-exam" target="_blank" rel="noopener noreferrer">GitHub 开源仓库</a>
        </footer>
      </main>
    `;

    root.querySelector('#brand-home')?.addEventListener('click', () => navigate('#/'));
    root.querySelector('#nav-open-search')?.addEventListener('click', () => openSearch(''));
    root.querySelector('#nav-wrongbook')?.addEventListener('click', () => navigate('#/wrongbook?tab=wrong'));
    root.querySelector('#nav-bookmarks')?.addEventListener('click', () => navigate('#/wrongbook?tab=history'));
    root.querySelector('#toggle-theme-btn')?.addEventListener('click', () => {
      const nextTheme = getPrefs().theme === 'dark' ? 'light' : 'dark';
      savePrefs({ theme: nextTheme });
      applyPrefs();
      render();
    });

    root.querySelector('#hero-search-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = root.querySelector('#hero-search-input')?.value || '';
      openSearch(val);
    });

    root.querySelectorAll('[data-hot]').forEach((btn) => {
      btn.addEventListener('click', () => openSearch(btn.dataset.hot));
    });

    root.querySelectorAll('[data-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        subjectFilter = btn.dataset.filter;
        render();
      });
    });

    root.querySelectorAll('[data-year]').forEach((btn) => {
      btn.addEventListener('click', () => {
        yearFilter = btn.dataset.year;
        render();
      });
    });

    root.querySelectorAll('.start-exam-btn, .start-practice-btn, .resume-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const examId = btn.dataset.exam;
        const mode = btn.dataset.mode;
        navigate(`#/exam/${examId}?mode=${mode}`);
      });
    });
  };

  render();
}
