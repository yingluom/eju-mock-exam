/**
 * Home Lobby Dashboard View
 */

import {
  getAllInProgress,
  getBookmarks,
  getHistory,
  getWrongbook,
  getPrefs,
  savePrefs,
} from '../store.js';

export function renderHomeView(root, { manifest, navigate, applyPrefs }) {
  const history = getHistory();
  const inProgress = getAllInProgress();
  const wrongbook = getWrongbook();
  const bookmarks = getBookmarks();
  const activeWrongCount = Object.values(wrongbook).filter((w) => !w.mastered).length;
  const bookmarkCount = Object.keys(bookmarks).length;

  let subjectFilter = 'all';

  const render = () => {
    const prefs = getPrefs();
    const exams = (manifest.exams || []).filter(
      (ex) => subjectFilter === 'all' || ex.subject === subjectFilter
    );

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
            <button type="button" class="btn btn-sm" id="nav-wrongbook">
              错题本 ${activeWrongCount > 0 ? `<span class="badge badge-danger">${activeWrongCount}</span>` : ''}
            </button>
            <button type="button" class="btn btn-sm" id="nav-bookmarks">
              收藏与记录 ${bookmarkCount > 0 ? `<span class="badge badge-primary">${bookmarkCount}</span>` : ''}
            </button>
            <button type="button" class="btn btn-sm" id="toggle-theme-btn" title="切换深色/浅色主题">
              ${prefs.theme === 'dark' ? '☀️ 浅色' : '🌙 深色'}
            </button>
          </div>
        </div>
      </header>

      <main class="container">
        <section class="hero-banner">
          <div class="hero-text">
            <h1>EJU 历年真题全真模拟考场</h1>
            <p>
              收录 ${manifest.exams?.length || 0} 套完整 EJU 过去问真题，严格对齐官方正解表，提供「模拟考试」与「逐题刷题」双模式、日语听力语音朗读及中文详细解析。
            </p>
          </div>
          <div class="stats-strip">
            <div class="stat-pill">
              <span class="val">${manifest.exams?.length || 0}</span>
              <span class="lbl">套真题试卷</span>
            </div>
            <div class="stat-pill">
              <span class="val">${history.length}</span>
              <span class="lbl">已完成模考</span>
            </div>
            <div class="stat-pill">
              <span class="val">${activeWrongCount}</span>
              <span class="lbl">待攻克错题</span>
            </div>
          </div>
        </section>

        <div class="filter-bar">
          <div class="pill-tabs" role="tablist" aria-label="科目筛选">
            <button type="button" class="pill-tab ${subjectFilter === 'all' ? 'active' : ''}" data-filter="all">全部试卷</button>
            <button type="button" class="pill-tab ${subjectFilter === 'japanese' ? 'active' : ''}" data-filter="japanese">日本語</button>
            <button type="button" class="pill-tab ${subjectFilter === 'math1' ? 'active' : ''}" data-filter="math1">文科数学 (Beta)</button>
          </div>
          <span class="badge">所有作答与错题自动保存在本地浏览器</span>
        </div>

        <section class="exam-grid">
          ${exams
            .map((ex) => {
              const examProgress = inProgress[`${ex.id}::exam`];
              const practiceProgress = inProgress[`${ex.id}::practice`];
              const resumeTarget = examProgress || practiceProgress;
              const bestScore = bestScoreByExam[ex.id];
              const isMath = ex.subject === 'math1';
              const maxScore = isMath || ex.hasListening === false ? 200 : 400;

              return `
                <article class="exam-card">
                  <div class="exam-card-head">
                    <div>
                      <span class="badge ${isMath ? 'badge-accent' : 'badge-primary'}">
                        ${isMath ? '文科数学 · コース1' : '日本語'}
                      </span>
                      ${ex.beta ? `<span class="badge badge-warning" style="margin-left:4px;">Beta 测试版</span>` : ''}
                      <h2 class="exam-card-title">${ex.title}</h2>
                    </div>
                    <span class="badge">${ex.durationMinutes} 分钟</span>
                  </div>

                  <div class="exam-card-meta">
                    ${(ex.summaryBadges || []).map((b) => `<span>• ${b}</span>`).join('')}
                  </div>

                  <div class="exam-card-stats">
                    <span>最高模考换算分</span>
                    <strong>${bestScore != null ? `${bestScore} / ${maxScore}` : '尚未完成模考'}</strong>
                  </div>

                  <div class="exam-card-actions">
                    ${
                      resumeTarget
                        ? `<button type="button" class="btn btn-accent resume-btn" data-exam="${ex.id}" data-mode="${resumeTarget.mode}">
                             继续上次${resumeTarget.mode === 'exam' ? '模考' : '刷题'}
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
            .join('')}
        </section>
      </main>
    `;

    root.querySelector('#brand-home')?.addEventListener('click', () => navigate('#/'));
    root.querySelector('#nav-wrongbook')?.addEventListener('click', () => navigate('#/wrongbook?tab=wrong'));
    root.querySelector('#nav-bookmarks')?.addEventListener('click', () => navigate('#/wrongbook?tab=history'));
    root.querySelector('#toggle-theme-btn')?.addEventListener('click', () => {
      const nextTheme = getPrefs().theme === 'dark' ? 'light' : 'dark';
      savePrefs({ theme: nextTheme });
      applyPrefs();
      render();
    });

    root.querySelectorAll('[data-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        subjectFilter = btn.dataset.filter;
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
