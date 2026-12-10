/**
 * Interactive Exam, Practice, and Review Workspace (Japanese & Math Course 1)
 */

import {
  ExamTimer,
  formatDuration,
  getJapaneseQuestions,
  gradeExam,
} from '../exam-engine.js';
import { icon } from '../icons.js';
import { renderMathPad } from '../math-pad.js';
import {
  clearInProgress,
  getAttemptById,
  getInProgress,
  getPrefs,
  isBookmarked,
  isVocabSaved,
  recordWrongQuestion,
  saveAttempt,
  saveInProgress,
  savePrefs,
  toggleBookmark,
  toggleVocab,
} from '../store.js';
import { JapaneseTTSPlayer, speakJapaneseText } from '../tts-player.js';

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatInlineCode(escapedHtml) {
  return escapedHtml.replace(/`([^`\n]+)`/g, '<code>$1</code>');
}

function escapeAttribute(str) {
  return escapeHtml(str).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// The source notes use a small amount of Markdown; format only escaped text.
function formatWritingNotes(text = '') {
  return escapeHtml(text)
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\n/g, '<br/>');
}

/**
 * Safely format passage body paragraphs while preserving intentional <u>...</u> tags.
 */
function formatPassageHtml(body = '') {
  return body
    .split(/\n{2,}/)
    .map((para) => {
      // Allow <u> and </u>, escape everything else
      const safe = escapeHtml(para)
        .replace(/&lt;u&gt;/g, '<u>')
        .replace(/&lt;\/u&gt;/g, '</u>')
        .replace(/\n/g, '<br/>');
      return `<p>${safe}</p>`;
    })
    .join('');
}

/**
 * Replace [[LABEL]] placeholders in Math stems cleanly both inside $...$ and outside math.
 */
export function formatMathStemHtml(stem = '', slotValues = {}) {
  // Split by $$...$$ or $...$ segments so we replace differently inside vs outside math
  const tokens = stem.split(/(\$\$[\s\S]*?\$\$|\$[^$\n]*?\$)/g);
  return tokens
    .map((tok, idx) => {
      if (idx % 2 === 1) {
        // Inside math delimiter
        return tok.replace(/\[\[([A-Z0-9]+)\]\]/g, (_, label) => {
          const v = slotValues[label];
          const display = v ? v : label;
          return `\\boxed{\\text{${display}}}`;
        });
      }
      // Outside math delimiter
      return escapeHtml(tok)
        .replace(/\n/g, '<br/>')
        .replace(/\[\[([A-Z0-9]+)\]\]/g, (_, label) => {
          const v = slotValues[label] || '';
          return `<span class="inline-slot-badge ${v ? 'filled' : ''}" data-inline-slot="${label}">${v || label}</span>`;
        });
    })
    .join('');
}

export async function renderExamView(
  root,
  {
    examId,
    mode = 'practice', // 'exam' | 'practice' | 'review'
    attemptId = null,
    initialSection = null,
    initialQid = null,
    loadExam,
    navigate,
    applyPrefs,
    renderMathIn,
    openLightbox,
    openSearch,
    showToast,
    isCurrent = () => true,
  }
) {
  root.innerHTML = `<div class="loading-screen"><div class="spinner"></div><p>正在加载试卷数据…</p></div>`;
  const exam = await loadExam(examId);
  if (!isCurrent()) return;
  const isMath = exam.subject === 'math1';

  // Restore state depending on mode
  let answers = {};
  let flags = {};
  let eliminated = {};
  let memos = {};
  let writingDrafts = {};
  let checkedMap = {};
  let elapsedSeconds = 0;
  let reviewAttempt = null;

  let passageHighlights = {};
  if (mode === 'review' && attemptId) {
    reviewAttempt = getAttemptById(attemptId);
    if (reviewAttempt) {
      answers = { ...(reviewAttempt.answers || {}) };
      flags = { ...(reviewAttempt.flags || {}) };
      writingDrafts = { ...(reviewAttempt.writingDrafts || {}) };
      elapsedSeconds = reviewAttempt.elapsedSeconds || 0;
    }
  } else if (mode !== 'review') {
    const saved = getInProgress(examId, mode);
    if (saved) {
      answers = saved.answers || {};
      flags = saved.flags || {};
      eliminated = saved.eliminated || {};
      memos = saved.memos || {};
      writingDrafts = saved.writingDrafts || {};
      checkedMap = saved.checkedMap || {};
      passageHighlights = saved.passageHighlights || {};
      elapsedSeconds = saved.elapsedSeconds || 0;
    }
  }

  // UI state
  let showScriptMap = {};
  let showWritingSample = mode === 'review';
  let activeWritingIdx = 0;
  let omrOpen = false;
  let settingsOpen = false;
  let criteriaOpen = false;
  let loadedListeningQuestion = null;
  let renderedQuestionKey = null;

  // Build section list
  let sections = [];
  if (isMath) {
    sections = (exam.problems || []).map((p) => ({
      key: p.id,
      label: p.title || p.id,
      items: [p],
    }));
  } else {
    const hasWriting = (exam.sections?.writing?.prompts || []).length > 0;
    if (hasWriting) {
      sections.push({ key: 'writing', label: '記述 (作文)', items: exam.sections.writing.prompts });
    }
    for (const s of getJapaneseQuestions(exam)) {
      if (s.items.length > 0) sections.push(s);
    }
  }

  let currentSectionKey = initialSection && sections.some((s) => s.key === initialSection)
    ? initialSection
    : sections[0]?.key;

  let currentQIndex = 0;
  if (initialQid) {
    const sec = sections.find((s) => s.key === currentSectionKey);
    const foundIdx = sec?.items.findIndex((it) => it.id === initialQid) ?? -1;
    if (foundIdx >= 0) {
      currentQIndex = foundIdx;
    } else {
      for (const s of sections) {
        const idx = s.items.findIndex((it) => it.id === initialQid);
        if (idx >= 0) {
          currentSectionKey = s.key;
          currentQIndex = idx;
          break;
        }
      }
    }
  }

  const tts = new JapaneseTTSPlayer();

  const persistProgress = () => {
    if (mode === 'review') return;
    saveInProgress(examId, mode, {
      answers,
      flags,
      eliminated,
      memos,
      writingDrafts,
      checkedMap,
      passageHighlights,
      elapsedSeconds,
    });
  };

  const timer = new ExamTimer({
    mode: mode === 'exam' ? 'exam' : 'practice',
    durationSeconds: (exam.durationMinutes || (isMath ? 80 : 125)) * 60,
    initialElapsed: elapsedSeconds,
    onTick: (info) => {
      elapsedSeconds = info.elapsedSeconds;
      const timerEl = root.querySelector('#exam-timer-box');
      if (timerEl) {
        const valEl = timerEl.querySelector('.timer-value');
        const lblEl = timerEl.querySelector('.timer-label');
        if (valEl) valEl.textContent = info.formatted;
        if (lblEl) lblEl.textContent = info.paused ? '已暂停' : mode === 'exam' ? '剩余' : '已用时';
        timerEl.setAttribute('aria-label', `${info.paused ? '已暂停，' : ''}${mode === 'exam' ? '剩余时间' : '已用时间'}`);
        timerEl.classList.toggle('warning', info.warning);
      }
      if (info.elapsedSeconds % 5 === 0) persistProgress();
    },
    onTimeUp: () => {
      showToast('考试时间到，正在自动交卷！');
      submitExam();
    },
  });

  if (mode !== 'review') {
    timer.start();
  }

  const submitExam = () => {
    timer.stop();
    tts.stop();
    const result = gradeExam(exam, answers);
    const attempt = {
      attemptId: `${examId}_${Date.now()}`,
      examId,
      mode,
      submittedAt: new Date().toISOString(),
      elapsedSeconds,
      answers,
      flags,
      writingDrafts,
      ...result,
    };
    saveAttempt(attempt);
    clearInProgress(examId, mode);

    // Record wrong questions into wrongbook
    if (isMath) {
      for (const prob of exam.problems || []) {
        if (result.wrongIds.includes(prob.id)) {
          recordWrongQuestion(examId, prob.id, {
            sectionKey: prob.id,
            label: `${prob.title || prob.id} (${prob.topic || ''})`,
          });
        }
      }
    } else {
      for (const sec of getJapaneseQuestions(exam)) {
        for (const q of sec.items) {
          if (result.wrongIds.includes(q.id)) {
            recordWrongQuestion(examId, q.id, {
              sectionKey: sec.key,
              label: `${sec.label} · ${q.label || `問${q.answerNo}`}`,
            });
          }
        }
      }
    }

    navigate(`#/result/${encodeURIComponent(attempt.attemptId)}`);
  };

  const getCurrentSection = () => sections.find((s) => s.key === currentSectionKey) || sections[0];

  const getProgressCounts = () => {
    let answered = 0;
    let total = 0;
    if (isMath) {
      for (const prob of exam.problems || []) {
        for (const sl of prob.slots) {
          total += 1;
          if (String(answers[prob.id]?.[sl.label] || '').trim() !== '') answered += 1;
        }
      }
    } else {
      for (const sec of getJapaneseQuestions(exam)) {
        for (const q of sec.items) {
          total += 1;
          if (answers[q.id] != null) answered += 1;
        }
      }
    }
    return { answered, total };
  };

  const closeOMRDrawer = () => {
    omrOpen = false;
    const drawer = root.querySelector('#omr-drawer');
    if (drawer) drawer.hidden = true;
    const trigger = root.querySelector('#open-omr-btn');
    trigger?.setAttribute('aria-expanded', 'false');
    trigger?.focus({ preventScroll: true });
  };

  const render = () => {
    const prefs = getPrefs();
    const sec = getCurrentSection();
    const item = sec.items[currentQIndex] || sec.items[0];
    const counts = getProgressCounts();
    const questionKey = `${sec.key}:${sec.key === 'writing' ? activeWritingIdx : item?.id}`;
    const sameQuestion = renderedQuestionKey === questionKey;
    const previousScroll = { x: window.scrollX, y: window.scrollY };
    const materialScroll = root.querySelector('.workspace-material')?.scrollTop || 0;
    const activeControl = root.contains(document.activeElement) ? document.activeElement : null;
    const focusedId = activeControl?.id;
    const focusedChoice = activeControl?.dataset.choice;
    const focusedElimination = activeControl?.dataset.elim;
    settingsOpen = root.querySelector('.exam-settings')?.open ?? settingsOpen;
    criteriaOpen = root.querySelector('.writing-criteria')?.open ?? criteriaOpen;
    renderedQuestionKey = questionKey;

    // Repainting controls must not restart a listening question already playing.
    if (!isMath && (sec.key === 'listeningReading' || sec.key === 'listening')) {
      if (loadedListeningQuestion !== questionKey) {
        tts.loadScript(item?.script || []);
        loadedListeningQuestion = questionKey;
      }
    } else {
      tts.stop();
      loadedListeningQuestion = null;
    }

    const modeBadge =
      mode === 'exam' ? '模拟考试' : mode === 'review' ? '逐题复盘' : '刷题练习';
    const fontLabels = { sm: '紧凑', md: '标准', lg: '大字' };
    const materialLabel = isMath ? '题目材料' : sec.key === 'writing' ? '作文题目' : sec.key === 'reading' ? '阅读材料' : '听力材料';

    const getSectionBadgeCount = (s) => {
      if (isMath) {
        const prob = s.items[0];
        const vals = answers[prob.id] || {};
        const done = prob.slots.filter((sl) => String(vals[sl.label] || '').trim() !== '').length;
        return `${done}/${prob.slots.length}`;
      }
      if (s.key === 'writing') {
        return `${s.items.length}題`;
      }
      const done = s.items.filter((q) => answers[q.id] != null).length;
      return `${done}/${s.items.length}`;
    };

    root.innerHTML = `
      <header class="exam-topbar">
        <div class="exam-topbar-inner">
          <div class="exam-title-group">
            <button type="button" class="btn btn-sm btn-ghost" id="exit-exam-btn" aria-label="返回试卷目录，保留作答进度">${icon('chevronLeft', 14)} 返回</button>
            <div class="exam-context">
              <span class="exam-mode-label">${modeBadge}</span>
              <span class="exam-title-text">${escapeHtml(exam.title)}</span>
            </div>
          </div>

          <div class="exam-controls-group">
            <div class="timer-box exam-timer ${mode === 'exam' && timer.isWarning() ? 'warning' : ''}" id="exam-timer-box" role="timer" aria-live="off" aria-label="${mode === 'exam' ? '剩余时间' : '已用时间'}">
              <span class="timer-label">${mode !== 'review' && timer.paused ? '已暂停' : mode === 'exam' ? '剩余' : '已用时'}</span>
              <span class="timer-value">${mode === 'review' ? formatDuration(elapsedSeconds) : formatDuration(timer.getDisplaySeconds())}</span>
            </div>
            ${
              mode !== 'review'
                ? `<button type="button" class="btn btn-sm btn-ghost" id="pause-timer-btn" aria-label="${timer.paused ? '继续计时' : '暂停计时'}">${timer.paused ? `${icon('play', 13)} 继续` : `${icon('pause', 13)} 暂停`}</button>`
                : ''
            }
            <details class="exam-settings" ${settingsOpen ? 'open' : ''}>
              <summary>阅读设置</summary>
              <div class="exam-settings-panel">
                <button type="button" class="btn btn-sm" id="font-cycle-btn">字号：${fontLabels[prefs.fontSize] || '标准'}</button>
                <button type="button" class="btn btn-sm" id="exam-theme-btn">${prefs.theme === 'dark' ? `${icon('sun', 14)} 浅色外观` : `${icon('moon', 14)} 深色外观`}</button>
                <button type="button" class="btn btn-sm" id="exam-search-btn">${icon('search', 14)} 搜索真题</button>
                <p>${isMath ? '使用答题卡跳转到指定大题' : sec.key === 'writing' ? '字号与外观会为下次保留' : mode === 'review' ? '左右方向键切换题目' : '数字 1–4 选答案 · 方向键切题'}</p>
              </div>
            </details>
            <button type="button" class="btn btn-sm" id="open-omr-btn" aria-haspopup="dialog" aria-expanded="${omrOpen}" aria-controls="omr-drawer">${icon('grid', 14)} 答题卡 <span>${counts.answered}/${counts.total}</span></button>
            ${
              mode !== 'review'
                ? `<button type="button" class="btn btn-sm btn-primary" id="submit-exam-btn">交卷</button>`
                : ''
            }
          </div>
        </div>
      </header>

      <div class="section-bar">
        <div class="section-bar-inner">
          <div class="section-tabs" role="group" aria-label="试卷板块">
            ${sections
              .map(
                (s) => `
              <button type="button" class="section-tab ${s.key === sec.key ? 'active' : ''}" data-sec="${s.key}" aria-pressed="${s.key === sec.key}">
                <span>${s.label}</span>
                <span class="section-tab-count">${getSectionBadgeCount(s)}</span>
              </button>`
              )
              .join('')}
          </div>
          <div class="section-progress-text" id="sec-progress-text"></div>
        </div>
      </div>

      <nav class="workspace-jump-nav" aria-label="材料与作答区导航">
        <button type="button" class="btn btn-ghost btn-sm" data-workspace-jump="material">${materialLabel}</button>
        <button type="button" class="btn btn-ghost btn-sm" data-workspace-jump="answer">${mode === 'review' ? '答案与解析' : '作答区'}</button>
      </nav>
      <main id="exam-workspace-main"></main>

      <!-- OMR Answer Sheet Drawer -->
      <div class="drawer-backdrop" id="omr-drawer" ${omrOpen ? '' : 'hidden'}>
        <div class="drawer-panel" role="dialog" aria-modal="true" aria-labelledby="omr-title" tabindex="-1">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <h3 style="margin:0;" id="omr-title">答题卡</h3>
            <button type="button" class="btn btn-sm" id="close-omr-btn">关闭</button>
          </div>
          <p class="omr-legend">✓ ${mode === 'review' ? '正确' : '已答'} · ${mode === 'review' ? '× 错误 · ※ 参考题 · ' : ''}— 未答 · ${icon('flag', 12)} 已标记</p>
          <div id="omr-drawer-body"></div>
        </div>
      </div>
    `;

    // Wire topbar & section controls
    root.querySelector('#exit-exam-btn')?.addEventListener('click', () => {
      persistProgress();
      navigate('#/');
    });
    root.querySelector('#exam-search-btn')?.addEventListener('click', () => {
      root.querySelector('.exam-settings').open = false;
      settingsOpen = false;
      openSearch?.('');
    });
    root.querySelector('#pause-timer-btn')?.addEventListener('click', () => {
      timer.togglePause();
      render();
    });
    root.querySelector('#font-cycle-btn')?.addEventListener('click', () => {
      const order = ['sm', 'md', 'lg'];
      const next = order[(order.indexOf(getPrefs().fontSize) + 1) % order.length];
      savePrefs({ fontSize: next });
      applyPrefs();
      root.querySelector('#font-cycle-btn').textContent = `字号：${fontLabels[next]}`;
    });
    root.querySelector('#exam-theme-btn')?.addEventListener('click', () => {
      const theme = getPrefs().theme === 'dark' ? 'light' : 'dark';
      savePrefs({ theme });
      applyPrefs();
      root.querySelector('#exam-theme-btn').innerHTML = theme === 'dark'
        ? `${icon('sun', 14)} 浅色外观`
        : `${icon('moon', 14)} 深色外观`;
    });
    root.querySelector('#open-omr-btn')?.addEventListener('click', () => {
      omrOpen = true;
      root.querySelector('#omr-drawer').hidden = false;
      root.querySelector('#open-omr-btn').setAttribute('aria-expanded', 'true');
      renderOMRDrawer();
      root.querySelector('#close-omr-btn').focus();
    });
    root.querySelector('#close-omr-btn')?.addEventListener('click', closeOMRDrawer);
    root.querySelector('#omr-drawer')?.addEventListener('click', (e) => {
      if (e.target.id === 'omr-drawer') closeOMRDrawer();
    });
    root.querySelector('#submit-exam-btn')?.addEventListener('click', () => {
      const { answered, total } = getProgressCounts();
      const unanswered = total - answered;
      if (unanswered > 0 && !window.confirm(`还有 ${unanswered} 道题/空未作答，确定现在交卷评分吗？`)) {
        return;
      }
      submitExam();
    });

    root.querySelectorAll('.section-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        currentSectionKey = btn.dataset.sec;
        currentQIndex = 0;
        render();
      });
    });

    const workspace = root.querySelector('#exam-workspace-main');

    if (isMath) {
      renderMathProblem(workspace, sec, item);
    } else if (sec.key === 'writing') {
      renderWritingSection(workspace, exam.sections.writing);
    } else {
      renderJapaneseQuestion(workspace, sec, item);
    }

    const jumpNav = root.querySelector('.workspace-jump-nav');
    const materialPane = workspace.querySelector('.workspace-material');
    const answerPane = workspace.querySelector('.workspace-answer');
    jumpNav.hidden = !materialPane;
    if (materialPane && answerPane) {
      const returnButton = document.createElement('button');
      returnButton.type = 'button';
      returnButton.className = 'btn btn-ghost btn-sm workspace-return-link';
      returnButton.dataset.workspaceJump = 'material';
      returnButton.textContent = `返回${materialLabel}`;
      answerPane.prepend(returnButton);
    }
    root.querySelectorAll('[data-workspace-jump]').forEach((button) => {
      button.addEventListener('click', () => {
        const target = workspace.querySelector(`.workspace-${button.dataset.workspaceJump}`);
        target?.scrollIntoView({ block: 'start', behavior: 'auto' });
        target?.focus({ preventScroll: true });
      });
    });

    if (omrOpen) renderOMRDrawer();
    if (sameQuestion) {
      const material = workspace.querySelector('.workspace-material');
      if (material) material.scrollTop = materialScroll;
      window.scrollTo(previousScroll.x, previousScroll.y);
    }
    const focusTarget = focusedId
      ? root.querySelector(`#${CSS.escape(focusedId)}`)
      : focusedChoice != null
      ? root.querySelector(`[data-choice="${focusedChoice}"]`)
      : focusedElimination != null
      ? root.querySelector(`[data-elim="${focusedElimination}"]`)
      : null;
    if (focusTarget && !focusTarget.disabled) focusTarget.focus({ preventScroll: true });
  };

  const renderOMRDrawer = () => {
    const body = root.querySelector('#omr-drawer-body');
    if (!body) return;
    if (isMath) {
      body.innerHTML = (exam.problems || [])
        .map((prob) => {
          const vals = answers[prob.id] || {};
          const filledCount = prob.slots.filter((s) => String(vals[s.label] || '').trim() !== '').length;
          const allFilled = filledCount === prob.slots.length;
          const res = reviewAttempt?.itemResults?.[prob.id];
          let cls = allFilled ? 'answered' : '';
          if (mode === 'review' && res) cls = res.isCorrect ? 'correct' : 'wrong';
          if (prob.id === currentSectionKey) cls += ' current';
          if (flags[prob.id]) cls += ' flagged';
          const status = mode === 'review' && res ? (res.isCorrect ? '正确' : '有错题或未答空') : allFilled ? '已答' : filledCount > 0 ? '部分作答' : '未答';
          const label = `${prob.title || prob.id}，${filledCount}/${prob.slots.length} 空，${status}${flags[prob.id] ? '，已标记' : ''}`;
          return `
            <button type="button" class="btn omr-math-jump ${cls}" data-sec="${prob.id}" aria-label="${escapeAttribute(label)}" ${prob.id === currentSectionKey ? 'aria-current="true"' : ''} style="width:100%; justify-content:space-between; margin-bottom:8px;">
              <span>${escapeHtml(prob.title || prob.id)} ${flags[prob.id] ? icon('flag', 12) : ''}</span>
              <span>${filledCount}/${prob.slots.length} 空 · ${status}</span>
            </button>
          `;
        })
        .join('');
      body.querySelectorAll('.omr-math-jump').forEach((b) => {
        b.addEventListener('click', () => {
          currentSectionKey = b.dataset.sec;
          currentQIndex = 0;
          omrOpen = false;
          render();
          root.querySelector('.workspace-answer')?.focus({ preventScroll: true });
        });
      });
      return;
    }

    body.innerHTML = getJapaneseQuestions(exam)
      .map(
        (s) => `
        <div style="margin-bottom:14px;">
          <div style="font-size:13px; font-weight:700; color:var(--text-secondary); margin-bottom:8px;">${s.label} (${s.items.length}题)</div>
          <div class="omr-grid">
            ${s.items
              .map((q, idx) => {
                const u = answers[q.id];
                const res = reviewAttempt?.itemResults?.[q.id];
                let cls = u != null ? 'answered' : '';
                if (mode === 'review' && res && !res.omittedKey) {
                  cls = res.isCorrect ? 'correct' : 'wrong';
                }
                if (s.key === currentSectionKey && idx === currentQIndex) cls += ' current';
                if (flags[q.id]) cls += ' flagged';
                const reviewed = mode === 'review' && res && !res.omittedKey;
                const referenceOnly = mode === 'review' && res?.omittedKey;
                const status = u == null ? '未答' : referenceOnly ? '参考题（未计分）' : reviewed ? (res.isCorrect ? '正确' : '错误') : '已答';
                const stateSymbol = u == null ? '—' : referenceOnly ? '※' : reviewed && !res.isCorrect ? '×' : '✓';
                const current = s.key === currentSectionKey && idx === currentQIndex;
                const label = `${s.label}，第 ${q.answerNo} 题，${status}${flags[q.id] ? '，已标记' : ''}${current ? '，当前题' : ''}`;
                return `<button type="button" class="omr-item-btn ${cls}" data-sec="${s.key}" data-idx="${idx}" aria-label="${escapeAttribute(label)}" ${current ? 'aria-current="true"' : ''}><span class="omr-question-number">${q.answerNo}</span><span class="omr-state-icon" aria-hidden="true">${stateSymbol}${flags[q.id] ? ` ${icon('flag', 10)}` : ''}</span></button>`;
              })
              .join('')}
          </div>
        </div>
      `
      )
      .join('');

    body.querySelectorAll('.omr-item-btn').forEach((b) => {
      b.addEventListener('click', () => {
        currentSectionKey = b.dataset.sec;
        currentQIndex = Number(b.dataset.idx);
        omrOpen = false;
        render();
        root.querySelector('.workspace-answer')?.focus({ preventScroll: true });
      });
    });
  };

  /* ----------------------------------------------------------------------
   * Writing (記述) Section
   * ---------------------------------------------------------------------- */
  const renderWritingSection = (workspace, writingData) => {
    const prompts = writingData.prompts || [];
    const prompt = prompts[activeWritingIdx] || prompts[0];
    const draft = writingDrafts[prompt.id] || '';
    const charCount = draft.replace(/\s/g, '').length;
    const pct = Math.min(100, Math.round((charCount / 500) * 100));
    const inTarget = charCount >= 400 && charCount <= 500;

    root.querySelector('#sec-progress-text').textContent = `${prompts.length} 题任选 1 题 · 400–500 字`;

    workspace.className = 'exam-workspace';
    workspace.innerHTML = `
      <section class="pane-card left-pane workspace-material" aria-label="作文题目" tabindex="-1">
        <div class="pane-toolbar">
          <div class="pill-tabs">
            ${prompts
              .map(
                (p, i) => `
              <button type="button" class="pill-tab ${i === activeWritingIdx ? 'active' : ''}" data-widx="${i}" lang="ja" aria-pressed="${i === activeWritingIdx}">
                ${escapeHtml(p.title || `問題 ${i + 1}`)}
              </button>`
              )
              .join('')}
          </div>
          <span class="badge badge-primary">記述 · 不计入客观分</span>
        </div>

        <div class="jp-passage" lang="ja">${formatPassageHtml(prompt.prompt || '')}</div>

        ${
          writingData.rubricSummary
            ? `<details class="writing-criteria" ${criteriaOpen ? 'open' : ''}>
                 <summary>查看作文评分标准 <span>满分 50 分</span></summary>
                 <div class="writing-criteria-body">${formatWritingNotes(writingData.rubricSummary)}</div>
               </details>`
            : ''
        }
      </section>

      <section class="pane-card workspace-answer" aria-label="作文作答区" tabindex="-1">
        <div class="q-header">
          <label for="writing-textarea"><strong>作文草稿 · ${escapeHtml(prompt.title || `問題 ${activeWritingIdx + 1}`)}</strong></label>
          ${mode !== 'exam' ? `<button type="button" class="btn btn-sm btn-ghost" id="toggle-sample-btn" aria-expanded="${showWritingSample}">
            ${showWritingSample ? '收起范文与解析' : '查看范文与解析'}
          </button>` : '<span class="badge">交卷后可查看范文</span>'}
        </div>

        <textarea class="writing-textarea" id="writing-textarea" lang="ja" aria-describedby="char-count-label" placeholder="在此输入日语小论文（建议 400〜500 字）…" ${mode === 'review' ? 'readonly' : ''}>${escapeHtml(draft)}</textarea>

        <div class="char-meter">
          <div class="char-bar-track">
            <div class="char-bar-fill ${inTarget ? 'in-target' : ''}" id="char-bar-fill" style="width:${pct}%"></div>
          </div>
          <span id="char-count-label"><strong>${charCount}</strong> 字（目标 400〜500字）</span>
        </div>

        ${
          showWritingSample && mode !== 'exam'
            ? `<div class="explanation-card">
                 <div class="explanation-head">
                   <span class="explanation-title">官方解答例（500字原稿范文）</span>
                 </div>
                 <div class="jp-passage writing-sample" lang="ja">
                   ${formatPassageHtml(prompt.sampleEssay || '暂无官方范文')}
                 </div>
                 ${
                   prompt.chineseGuide
                     ? `<div class="explanation-summary">
                          <strong>中文审题思路与范文解析：</strong><br/>
                          ${formatWritingNotes(prompt.chineseGuide)}
                        </div>`
                     : ''
                 }
               </div>`
            : ''
        }
      </section>
    `;

    workspace.querySelectorAll('[data-widx]').forEach((b) => {
      b.addEventListener('click', () => {
        activeWritingIdx = Number(b.dataset.widx);
        render();
      });
    });

    workspace.querySelector('#toggle-sample-btn')?.addEventListener('click', () => {
      showWritingSample = !showWritingSample;
      render();
    });

    const ta = workspace.querySelector('#writing-textarea');
    ta?.addEventListener('input', () => {
      writingDrafts[prompt.id] = ta.value;
      const cnt = ta.value.replace(/\s/g, '').length;
      const fill = workspace.querySelector('#char-bar-fill');
      const lbl = workspace.querySelector('#char-count-label');
      if (fill) {
        fill.style.width = `${Math.min(100, Math.round((cnt / 500) * 100))}%`;
        fill.classList.toggle('in-target', cnt >= 400 && cnt <= 500);
      }
      if (lbl) lbl.innerHTML = `<strong>${cnt}</strong> 字（目标 400〜500字）`;
      persistProgress();
    });
  };

  /* ----------------------------------------------------------------------
   * Japanese Objective Question (読解 / 聴読解 / 聴解)
   * ---------------------------------------------------------------------- */
  const renderJapaneseQuestion = (workspace, sec, q) => {
    const items = sec.items;
    const isReading = sec.key === 'reading';
    const isListeningType = sec.key === 'listeningReading' || sec.key === 'listening';
    const passage = isReading && q.passageId
      ? (exam.sections?.reading?.passages || []).find((p) => p.id === q.passageId)
      : null;

    const userAns = answers[q.id] ?? null;
    const isOmitted = Boolean(q.omittedKey || q.correctAnswer == null);
    const effectiveCorrect = q.correctAnswer ?? q.referenceAnswer ?? null;
    const showResult = mode === 'review' || (mode === 'practice' && Boolean(checkedMap[q.id]));
    const starred = isBookmarked(examId, q.id);
    const flagged = Boolean(flags[q.id]);
    const elimSet = new Set(eliminated[q.id] || []);
    const objSections = sections.filter((s) => s.key !== 'writing');
    const objSecIdx = objSections.findIndex((s) => s.key === sec.key);
    const prevSec = objSecIdx > 0 ? objSections[objSecIdx - 1] : null;
    const nextSec = objSecIdx >= 0 && objSecIdx < objSections.length - 1 ? objSections[objSecIdx + 1] : null;

    root.querySelector('#sec-progress-text').textContent = `${sec.label} · 第 ${currentQIndex + 1} / ${items.length} 题`;

    const hasLeftPane = Boolean(passage || q.figure || isListeningType);
    workspace.className = hasLeftPane ? 'exam-workspace' : 'exam-workspace single-column';

    const leftPaneHtml = hasLeftPane
      ? `<section class="pane-card left-pane workspace-material" aria-label="${isListeningType ? '听力材料' : '阅读材料'}" tabindex="-1">
          ${
            passage
              ? `<div class="pane-toolbar">
                   <strong lang="ja">${escapeHtml(passage.title || '読解本文')}</strong>
                   <div style="display:flex; gap:6px;">
                     <button type="button" class="btn btn-xs" id="highlight-sel-btn">${icon('highlight', 13)} 高亮选中文字</button>
                     ${passageHighlights[passage.id] ? `<button type="button" class="btn btn-xs btn-ghost" id="clear-hl-btn">清除高亮</button>` : ''}
                   </div>
                 </div>
                 <div class="jp-passage" id="passage-body" lang="ja">
                   ${passageHighlights[passage.id] || formatPassageHtml(passage.body || '')}
                 </div>
                 ${
                   passage.figure
                     ? `<div class="figure-box">
                          <img src="${passage.figure}" alt="文章附图" class="zoomable-figure" />
                          <div class="figure-caption">点击图片可放大查看细节</div>
                        </div>`
                     : ''
                 }
                 ${passage.source ? `<div class="passage-source">${escapeHtml(passage.source)}</div>` : ''}
                 ${passage.notes ? `<div class="passage-notes">${escapeHtml(passage.notes).replace(/\n/g, '<br/>')}</div>` : ''}`
              : ''
          }
          ${
            q.figure
              ? `<div class="figure-box">
                   <img src="${q.figure}" alt="题目图表" id="question-figure-img" />
                   <div class="figure-caption">点击图片可放大查看细节</div>
                 </div>`
              : ''
          }
          ${
            isListeningType
              ? `<div class="tts-card">
                   <div class="tts-deck-main">
                     <button type="button" class="tts-play-circle" id="tts-play-btn" aria-label="播放听力朗读" title="播放/暂停听力朗读" ${!tts.supported || !q.script?.length ? 'disabled' : ''}>${icon('play', 18)}</button>
                     <div class="tts-deck-info">
                       <div class="tts-status-row">
                         <span style="display:inline-flex; align-items:center; gap:6px;">
                           <span class="tts-eq" id="tts-eq"><span></span><span></span><span></span><span></span></span>
                           <span id="tts-status-text" aria-live="polite">共 ${q.script?.length || 0} 段语音，点击播放</span>
                         </span>
                       </div>
                       <div class="tts-progress-track">
                         <div class="tts-progress-fill" id="tts-progress-fill"></div>
                       </div>
                     </div>
                     <div class="tts-controls-right">
                       <button type="button" class="btn btn-xs" id="tts-restart-btn" title="重听" ${!tts.supported || !q.script?.length ? 'disabled' : ''}>${icon('rotateCcw', 13)} 重听</button>
                       <div class="speed-pills" role="group" aria-label="语速">
                         ${[0.85, 1, 1.15]
                           .map(
                             (sp) =>
                               `<button type="button" class="speed-pill ${tts.rate === sp ? 'active' : ''}" data-rate="${sp}" aria-pressed="${tts.rate === sp}" aria-label="${sp} 倍速">${sp}x</button>`
                           )
                           .join('')}
                       </div>
                       ${
                         mode !== 'exam' || showResult
                           ? `<button type="button" class="btn btn-xs" id="toggle-script-btn" aria-expanded="${Boolean(showScriptMap[q.id])}">
                                ${showScriptMap[q.id] ? `${icon('eyeOff', 13)} 收起原文` : `${icon('eye', 13)} 查看听力原文`}
                              </button>`
                           : `<span class="badge">模考中隐藏原文</span>`
                       }
                     </div>
                   </div>
                   <p class="tts-source-note">浏览器语音朗读 · 非官方录音</p>
                   ${
                     !tts.hasJapaneseVoice()
                       ? `<div class="tts-warning">当前浏览器未检测到日语语音。请检查设备的日语语音设置，或换一个支持日语朗读的浏览器。${mode !== 'exam' ? '也可以展开听力原文阅读。' : '模考期间不展示听力原文。'}</div>`
                       : ''
                   }
                   ${
                     showScriptMap[q.id] && (mode !== 'exam' || showResult)
                       ? `<div class="script-panel" lang="ja">
                            ${(q.script || [])
                              .map(
                                (turn, ti) => `
                              <div class="script-turn" data-tidx="${ti}" role="button" tabindex="0" aria-label="${escapeAttribute(`从第 ${ti + 1} 段开始朗读`)}">
                                <span class="script-speaker">${escapeHtml(turn.speaker || '')}</span>
                                <span>${escapeHtml(turn.text || '')}</span>
                              </div>`
                              )
                              .join('')}
                          </div>`
                       : ''
                   }
                 </div>
                 <div class="memo-box">
                   <label for="memo-textarea" style="display:block; font-size:13px; font-weight:600; margin-bottom:6px; color:var(--text-secondary);">听力笔记</label>
                   <textarea id="memo-textarea" placeholder="听音频时可在此快速记录关键词、数字、人物关系…">${escapeHtml(memos[q.id] || '')}</textarea>
                 </div>`
              : ''
          }
        </section>`
      : '';

    const rightPaneHtml = `
      <section class="pane-card workspace-answer" aria-label="题目与作答" tabindex="-1">
        <div class="q-header">
          <div class="q-badge-group">
            <span class="badge badge-primary">${sec.label}</span>
            <strong>${escapeHtml(q.label || `問${q.answerNo}`)}</strong>
            <span class="badge">解答番号 [ ${q.answerNo} ]</span>
            ${isOmitted ? `<span class="badge badge-warning">官方正解表※未公布</span>` : ''}
          </div>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn btn-xs ${flagged ? 'btn-accent' : ''}" id="flag-q-btn" aria-pressed="${flagged}">
              ${icon('flag', 12)} ${flagged ? '已标记待查' : '标记'}
            </button>
            <button type="button" class="btn btn-xs ${starred ? 'btn-primary' : ''}" id="star-q-btn" aria-pressed="${starred}">
              ${starred ? icon('starFill', 12) : icon('star', 12)} ${starred ? '已收藏' : '收藏'}
            </button>
          </div>
        </div>

        <div class="q-stem" lang="ja">${formatPassageHtml(q.stem || '')}</div>

        <div class="options-list" role="group" aria-label="选择答案">
          ${(q.options || [])
            .map((opt, idx) => {
              const n = idx + 1;
              let cls = '';
              if (showResult) {
                if (n === effectiveCorrect) cls = 'correct';
                else if (n === userAns) cls = 'wrong';
              } else if (n === userAns) {
                cls = 'selected';
              }
              if (elimSet.has(n)) cls += ' eliminated';
              return `
                <div class="option-row">
                  <button type="button" class="option-btn ${cls}" data-choice="${n}" aria-pressed="${n === userAns}" ${mode === 'review' ? 'disabled' : ''}>
                    <span class="option-num">${n}</span>
                    <span class="option-text" lang="ja">${escapeHtml(opt)}</span>
                    ${showResult && n === effectiveCorrect ? `<span class="option-state-label">${isOmitted ? '参考答案' : '正解'}</span>` : showResult && n === userAns ? '<span class="option-state-label">你的答案</span>' : ''}
                  </button>
                  <button type="button" class="elim-btn ${elimSet.has(n) ? 'active' : ''}" data-elim="${n}" aria-pressed="${elimSet.has(n)}" aria-label="${elimSet.has(n) ? '恢复' : '划除'}选项 ${n}" title="${elimSet.has(n) ? '恢复' : '划除'}选项 ${n}">${icon('x', 14)}</button>
                </div>
              `;
            })
            .join('')}
        </div>

        <div class="q-nav-footer">
          <div style="display:flex; gap:8px;">
            <button type="button" class="btn btn-sm" id="prev-q-btn" ${currentQIndex === 0 && !prevSec ? 'disabled' : ''}>
              ${icon('chevronLeft', 14)} ${currentQIndex === 0 && prevSec ? `返回 ${prevSec.label}` : '上一题'}
            </button>
            <button type="button" class="btn btn-sm" id="next-q-btn" ${currentQIndex >= items.length - 1 && !nextSec ? 'disabled' : ''}>
              ${currentQIndex >= items.length - 1 && nextSec ? `进入 ${nextSec.label}` : '下一题'} ${icon('chevronRight', 14)}
            </button>
          </div>
          ${
            mode === 'practice'
              ? `<button type="button" class="btn btn-sm btn-primary" id="check-q-btn" aria-expanded="${showResult}">
                   ${showResult ? '收起解析' : '核对本题答案'}
                 </button>`
              : ''
          }
        </div>

        ${
          showResult && q.explanation
            ? `<div class="explanation-card">
                 <div class="explanation-head">
                   <span class="explanation-title">
                     ${
                       isOmitted
                         ? `参考答案：${effectiveCorrect ?? '-'}（注：官方正解表标为 ※ 未公布/不计分）`
                         : `官方正解：${q.correctAnswer} ${userAns === q.correctAnswer ? '· 回答正确 ✓' : userAns != null ? `· 你的作答：${userAns} ✗` : '· 未作答'}`
                     }
                   </span>
                   <div style="display:flex; gap:6px; flex-wrap:wrap;">
                     ${(q.tags || []).map((t) => `<span class="badge badge-primary">${escapeHtml(t)}</span>`).join('')}
                   </div>
                 </div>
                 <div class="explanation-summary">${escapeHtml(q.explanation.summary || '').replace(/\n/g, '<br/>')}</div>
                 ${
                   (q.explanation.optionAnalysis || []).length > 0
                     ? `<ul class="option-analysis-list">
                          ${q.explanation.optionAnalysis.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}
                        </ul>`
                     : ''
                 }
                 ${
                   (q.explanation.vocab || []).length > 0
                     ? `<div class="vocab-grid">
                          ${q.explanation.vocab
                            .map((v, vIdx) => {
                              const savedV = isVocabSaved(v.word);
                              return `
                                <div class="vocab-chip">
                                  <div class="vocab-chip-text">
                                    <strong lang="ja">${escapeHtml(v.word)}</strong>${v.reading ? `（${escapeHtml(v.reading)}）` : ''}：${escapeHtml(v.meaning || '')}
                                  </div>
                                  <div class="vocab-chip-actions">
                                    <button type="button" class="btn btn-xs btn-ghost vocab-speak-btn" data-word="${escapeAttribute(v.word)}" title="朗读该词" aria-label="朗读 ${escapeAttribute(v.word)}">
                                      ${icon('volume', 13)}
                                    </button>
                                    <button type="button" class="btn btn-xs ${savedV ? 'btn-primary' : 'btn-ghost'} vocab-save-btn" data-vidx="${vIdx}" aria-pressed="${savedV}">
                                      ${savedV ? `${icon('check', 12)} 已收词` : `${icon('plus', 12)} 生词本`}
                                    </button>
                                  </div>
                                </div>`;
                            })
                            .join('')}
                        </div>`
                     : ''
                 }
               </div>`
            : ''
        }
      </section>
    `;

    workspace.className = hasLeftPane ? 'exam-workspace' : 'exam-workspace single-column';
    workspace.innerHTML = `${leftPaneHtml}${rightPaneHtml}`;

    // Figure zoom (both question figures and passage figures)
    workspace.querySelectorAll('#question-figure-img, .zoomable-figure').forEach((img) => {
      img.addEventListener('click', (e) => {
        openLightbox(e.target.src);
      });
    });

    // Passage highlight
    workspace.querySelector('#highlight-sel-btn')?.addEventListener('click', () => {
      const sel = window.getSelection();
      const bodyEl = workspace.querySelector('#passage-body');
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed || !bodyEl) {
        showToast('请先用鼠标选中阅读文章中的句子');
        return;
      }
      const range = sel.getRangeAt(0);
      if (!bodyEl.contains(range.commonAncestorContainer)) {
        showToast('只能在左侧阅读文章内高亮文本');
        return;
      }
      try {
        const mark = document.createElement('mark');
        mark.className = 'user-hl';
        range.surroundContents(mark);
        sel.removeAllRanges();
        passageHighlights[passage.id] = bodyEl.innerHTML;
        persistProgress();
        render();
      } catch {
        showToast('跨段落选区暂不支持一次高亮，请分段选中');
      }
    });

    workspace.querySelector('#clear-hl-btn')?.addEventListener('click', () => {
      delete passageHighlights[passage.id];
      persistProgress();
      render();
    });

    // Memo
    const memoTa = workspace.querySelector('#memo-textarea');
    memoTa?.addEventListener('input', () => {
      memos[q.id] = memoTa.value;
      persistProgress();
    });

    // TTS Wiring (updates DOM directly without full re-render)
    tts.onStateChange = (st) => {
      const playBtn = workspace.querySelector('#tts-play-btn');
      const statusText = workspace.querySelector('#tts-status-text');
      const eqEl = workspace.querySelector('#tts-eq');
      const progEl = workspace.querySelector('#tts-progress-fill');
      if (playBtn) {
        playBtn.innerHTML = st.state === 'playing' ? icon('pause', 18) : icon('play', 18);
        playBtn.setAttribute('aria-label', st.state === 'playing' ? '暂停听力朗读' : st.state === 'paused' ? '继续听力朗读' : '播放听力朗读');
        playBtn.disabled = !st.supported || st.totalTurns === 0;
      }
      if (eqEl) {
        eqEl.classList.toggle('is-playing', st.state === 'playing');
      }
      if (progEl) {
        const pct = st.totalTurns > 0 && st.state !== 'idle' ? Math.round(((st.currentIndex + 1) / st.totalTurns) * 100) : 0;
        progEl.style.width = `${pct}%`;
      }
      if (statusText) {
        statusText.textContent =
          !st.supported
            ? '当前浏览器不支持语音朗读'
            : st.totalTurns === 0
            ? '本题暂无朗读材料'
            : st.state === 'idle'
            ? `共 ${st.totalTurns} 段 · 点击播放`
            : `${st.state === 'paused' ? '已暂停' : '正在朗读'} · 第 ${st.currentIndex + 1}/${st.totalTurns} 段`;
      }
      workspace.querySelectorAll('.script-turn').forEach((el) => {
        el.classList.toggle('active', st.state !== 'idle' && Number(el.dataset.tidx) === st.currentIndex);
      });
    };
    tts.syncState();

    workspace.querySelector('#tts-play-btn')?.addEventListener('click', () => {
      if (tts.state === 'playing') tts.pause();
      else tts.play();
    });
    workspace.querySelector('#tts-restart-btn')?.addEventListener('click', () => tts.restart());
    workspace.querySelectorAll('[data-rate]').forEach((btn) => {
      btn.addEventListener('click', () => {
        tts.setRate(Number(btn.dataset.rate));
        workspace.querySelectorAll('[data-rate]').forEach((b) => {
          b.classList.toggle('active', b === btn);
          b.setAttribute('aria-pressed', String(b === btn));
        });
      });
    });
    workspace.querySelector('#toggle-script-btn')?.addEventListener('click', () => {
      showScriptMap[q.id] = !showScriptMap[q.id];
      render();
    });
    workspace.querySelectorAll('.script-turn').forEach((el) => {
      el.addEventListener('click', () => {
        tts.jumpTo(Number(el.dataset.tidx));
      });
      el.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          tts.jumpTo(Number(el.dataset.tidx));
        }
      });
    });

    // Flag & Star
    workspace.querySelector('#flag-q-btn')?.addEventListener('click', () => {
      flags[q.id] = !flags[q.id];
      persistProgress();
      render();
    });
    workspace.querySelector('#star-q-btn')?.addEventListener('click', () => {
      const added = toggleBookmark(examId, q.id, {
        sectionKey: sec.key,
        label: `${sec.label} · ${q.label || `問${q.answerNo}`}`,
      });
      showToast(added ? '已加入收藏夹' : '已取消收藏');
      render();
    });

    // Choices & Elimination
    workspace.querySelectorAll('[data-choice]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (mode === 'review') return;
        answers[q.id] = Number(btn.dataset.choice);
        persistProgress();
        render();
      });
    });

    workspace.querySelectorAll('[data-elim]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = Number(btn.dataset.elim);
        if (elimSet.has(val)) elimSet.delete(val);
        else elimSet.add(val);
        eliminated[q.id] = Array.from(elimSet);
        persistProgress();
        render();
      });
    });

    // Vocab speak & save
    workspace.querySelectorAll('.vocab-speak-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ok = speakJapaneseText(btn.dataset.word || '');
        if (!ok) showToast('当前浏览器未提供日语朗读引擎');
      });
    });
    workspace.querySelectorAll('.vocab-save-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const v = (q.explanation?.vocab || [])[Number(btn.dataset.vidx)];
        if (!v) return;
        const added = toggleVocab({
          word: v.word,
          reading: v.reading || '',
          meaning: v.meaning || '',
          examId,
          examTitle: exam.title,
          label: `${sec.label} · ${q.label || `問${q.answerNo}`}`,
        });
        showToast(added ? `已收录「${v.word}」到生词本` : `已从生词本移除「${v.word}」`);
        render();
      });
    });

    // Nav & Check
    workspace.querySelector('#prev-q-btn')?.addEventListener('click', () => {
      if (currentQIndex > 0) {
        currentQIndex -= 1;
        render();
      } else if (prevSec) {
        currentSectionKey = prevSec.key;
        currentQIndex = Math.max(0, prevSec.items.length - 1);
        render();
      }
    });
    workspace.querySelector('#next-q-btn')?.addEventListener('click', () => {
      if (currentQIndex < items.length - 1) {
        currentQIndex += 1;
        render();
      } else if (nextSec) {
        currentSectionKey = nextSec.key;
        currentQIndex = 0;
        render();
      }
    });
    workspace.querySelector('#check-q-btn')?.addEventListener('click', () => {
      checkedMap[q.id] = !checkedMap[q.id];
      if (checkedMap[q.id] && !isOmitted && answers[q.id] != null && Number(answers[q.id]) !== Number(q.correctAnswer)) {
        recordWrongQuestion(examId, q.id, {
          sectionKey: sec.key,
          label: `${sec.label} · ${q.label || `問${q.answerNo}`}`,
        });
      }
      persistProgress();
      render();
    });
  };

  /* ----------------------------------------------------------------------
   * Math Course 1 Problem View (I-1 .. IV)
   * ---------------------------------------------------------------------- */
  const renderMathProblem = (workspace, sec, prob) => {
    const slotValues = answers[prob.id] || {};
    const showResult = mode === 'review' || (mode === 'practice' && Boolean(checkedMap[prob.id]));
    const starred = isBookmarked(examId, prob.id);
    const flagged = Boolean(flags[prob.id]);
    const secIdx = sections.findIndex((s) => s.key === sec.key);

    // Compute per-slot results when showing explanations
    let slotResults = null;
    if (showResult) {
      if (reviewAttempt?.itemResults?.[prob.id]?.slotResults) {
        slotResults = reviewAttempt.itemResults[prob.id].slotResults;
      } else {
        const graded = gradeExam(exam, answers);
        slotResults = graded.itemResults[prob.id]?.slotResults || null;
      }
    }

    root.querySelector('#sec-progress-text').textContent = `${prob.title || prob.id} · ${prob.topic || '数学 コース1'} (${secIdx + 1}/${sections.length})`;

    workspace.className = 'exam-workspace';
    workspace.innerHTML = `
      <section class="pane-card left-pane workspace-material" aria-label="数学题目" tabindex="-1">
        <div class="pane-toolbar">
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <strong lang="ja">${escapeHtml(prob.title || prob.id)}</strong>
            ${prob.topic ? `<span class="badge badge-primary">${escapeHtml(prob.topic)}</span>` : ''}
          </div>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn btn-xs ${flagged ? 'btn-accent' : ''}" id="math-flag-btn" aria-pressed="${flagged}">${icon('flag', 12)} ${flagged ? '已标记' : '标记'}</button>
            <button type="button" class="btn btn-xs ${starred ? 'btn-primary' : ''}" id="math-star-btn" aria-pressed="${starred}">${starred ? icon('starFill', 12) : icon('star', 12)} ${starred ? '已收藏' : '收藏'}</button>
          </div>
        </div>

        <div class="math-stem" id="math-stem-el" lang="ja">
          ${formatMathStemHtml(prob.stem || '', slotValues)}
        </div>

        ${
          prob.figure
            ? `<div class="figure-box">
                 <img src="${prob.figure}" alt="几何图形" id="math-figure-img" />
                 <div class="figure-caption">点击图片放大查看</div>
               </div>`
            : ''
        }
      </section>

      <section class="pane-card workspace-answer" aria-label="数学作答区" tabindex="-1">
        <div id="math-pad-mount"></div>

        <div class="q-nav-footer">
          <div style="display:flex; gap:8px;">
            <button type="button" class="btn btn-sm" id="math-prev-btn" ${secIdx <= 0 ? 'disabled' : ''}>${icon('chevronLeft', 14)} 上一大题</button>
            <button type="button" class="btn btn-sm" id="math-next-btn" ${secIdx >= sections.length - 1 ? 'disabled' : ''}>下一大题 ${icon('chevronRight', 14)}</button>
          </div>
          ${
            mode === 'practice'
              ? `<button type="button" class="btn btn-sm btn-primary" id="math-check-btn" aria-expanded="${showResult}">
                   ${showResult ? '收起解析' : '核对本题答案'}
                 </button>`
              : ''
          }
        </div>

        ${
          showResult && prob.explanation
            ? `<div class="explanation-card" id="math-explanation-el">
                 <div class="explanation-head">
                   <span class="explanation-title">官方正解与分步推导解析</span>
                 </div>
                 <div class="explanation-summary">${formatInlineCode(escapeHtml(prob.explanation.summary || '').replace(/\n/g, '<br/>'))}</div>
                 ${
                   (prob.explanation.steps || []).length > 0
                     ? `<div class="math-steps-list">
                          ${prob.explanation.steps
                            .map((st, si) => `<div class="math-step-item"><strong>步骤 ${si + 1}：</strong>${formatInlineCode(escapeHtml(st).replace(/\n/g, '<br/>'))}</div>`)
                            .join('')}
                        </div>`
                     : ''
                 }
                 ${
                   (prob.explanation.keyFormulas || []).length > 0
                     ? `<div style="margin-top:12px;">
                          <strong style="font-size:13px;">核心公式：</strong>
                          <div style="display:flex; flex-direction:column; gap:6px; margin-top:6px;">
                            ${prob.explanation.keyFormulas.map((f) => `<div class="math-step-item">${escapeHtml(f)}</div>`).join('')}
                          </div>
                        </div>`
                     : ''
                 }
               </div>`
            : ''
        }
      </section>
    `;

    renderMathIn(workspace.querySelector('#math-stem-el'));
    renderMathIn(workspace.querySelector('#math-explanation-el'));

    workspace.querySelector('#math-figure-img')?.addEventListener('click', (e) => {
      openLightbox(e.target.src);
    });

    const padMount = workspace.querySelector('#math-pad-mount');
    renderMathPad(padMount, {
      slots: prob.slots || [],
      values: slotValues,
      locked: mode === 'review',
      slotResults,
      onChange: (nextVals) => {
        answers[prob.id] = nextVals;
        persistProgress();
        const cnt = getProgressCounts();
        const omrBtn = root.querySelector('#open-omr-btn');
        if (omrBtn) omrBtn.innerHTML = `${icon('grid', 14)} 答题卡 <span>${cnt.answered}/${cnt.total}</span>`;
      },
    });

    workspace.querySelector('#math-flag-btn')?.addEventListener('click', () => {
      flags[prob.id] = !flags[prob.id];
      persistProgress();
      render();
    });

    workspace.querySelector('#math-star-btn')?.addEventListener('click', () => {
      const added = toggleBookmark(examId, prob.id, {
        sectionKey: prob.id,
        label: `${prob.title || prob.id} (${prob.topic || ''})`,
      });
      showToast(added ? '已加入收藏夹' : '已取消收藏');
      render();
    });

    workspace.querySelector('#math-prev-btn')?.addEventListener('click', () => {
      if (secIdx > 0) {
        currentSectionKey = sections[secIdx - 1].key;
        currentQIndex = 0;
        render();
      }
    });

    workspace.querySelector('#math-next-btn')?.addEventListener('click', () => {
      if (secIdx < sections.length - 1) {
        currentSectionKey = sections[secIdx + 1].key;
        currentQIndex = 0;
        render();
      }
    });

    workspace.querySelector('#math-check-btn')?.addEventListener('click', () => {
      checkedMap[prob.id] = !checkedMap[prob.id];
      if (checkedMap[prob.id]) {
        const g = gradeExam(exam, answers);
        if (g.wrongIds.includes(prob.id)) {
          recordWrongQuestion(examId, prob.id, {
            sectionKey: prob.id,
            label: `${prob.title || prob.id} (${prob.topic || ''})`,
          });
        }
      }
      persistProgress();
      render();
    });
  };

  // Global keyboard shortcuts (1-4 select choice in Japanese; Left/Right navigate)
  const onKeyDown = (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    // A higher dialog owns keyboard input, including the event that closes it.
    // Checking the original target also works when its listener already hid it.
    if (e.target?.closest?.('#search-modal, #lightbox-modal')) return;
    const upperDialogOpen = ['search-modal', 'lightbox-modal'].some((id) => {
      const modal = document.getElementById(id);
      return modal && !modal.hidden;
    });
    if (upperDialogOpen) return;
    if (omrOpen) {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeOMRDrawer();
      } else if (e.key === 'Tab') {
        const controls = [...root.querySelectorAll('#omr-drawer button:not(:disabled)')];
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (e.shiftKey && (document.activeElement === first || !root.querySelector('#omr-drawer').contains(document.activeElement))) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
      return;
    }
    if (e.key === 'Escape' && root.querySelector('.exam-settings')?.open) {
      root.querySelector('.exam-settings').open = false;
      settingsOpen = false;
      root.querySelector('.exam-settings summary')?.focus();
      return;
    }
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const sec = getCurrentSection();
    if (!isMath && sec.key !== 'writing' && mode !== 'review' && ['1', '2', '3', '4'].includes(e.key)) {
      const q = sec.items[currentQIndex];
      if (q) {
        answers[q.id] = Number(e.key);
        persistProgress();
        render();
      }
    } else if (e.key === 'ArrowLeft' && !isMath && currentQIndex > 0) {
      currentQIndex -= 1;
      render();
    } else if (e.key === 'ArrowRight' && !isMath && currentQIndex < sec.items.length - 1) {
      currentQIndex += 1;
      render();
    }
  };

  document.addEventListener('keydown', onKeyDown);

  render();

  return () => {
    timer.stop();
    tts.stop();
    document.removeEventListener('keydown', onKeyDown);
  };
}
