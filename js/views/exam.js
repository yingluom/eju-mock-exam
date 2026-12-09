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
  recordWrongQuestion,
  saveAttempt,
  saveInProgress,
  savePrefs,
  toggleBookmark,
} from '../store.js';
import { JapaneseTTSPlayer } from '../tts-player.js';

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatInlineCode(escapedHtml) {
  return escapedHtml.replace(/`([^`\n]+)`/g, '<code>$1</code>');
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
  }
) {
  root.innerHTML = `<div class="loading-screen"><div class="spinner"></div><p>正在加载试卷数据…</p></div>`;
  const exam = await loadExam(examId);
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
      elapsedSeconds = saved.elapsedSeconds || 0;
    }
  }

  // UI state
  const passageHighlights = {};
  let showScriptMap = {};
  let showWritingSample = mode === 'review';
  let activeWritingIdx = 0;
  let omrOpen = false;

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
        timerEl.innerHTML = `${info.paused ? icon('pause', 14) : icon('clock', 14)} ${info.formatted}`;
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

  const render = () => {
    const prefs = getPrefs();
    const sec = getCurrentSection();
    const item = sec.items[currentQIndex] || sec.items[0];
    const counts = getProgressCounts();

    // Load TTS script if listening / listeningReading
    if (!isMath && (sec.key === 'listeningReading' || sec.key === 'listening')) {
      tts.loadScript(item?.script || []);
    } else {
      tts.stop();
    }

    const modeBadge =
      mode === 'exam' ? '模拟考试' : mode === 'review' ? '逐题复盘' : '刷题练习';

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
            <button type="button" class="btn btn-sm" id="exit-exam-btn">${icon('chevronLeft', 14)} 返回</button>
            <span class="badge ${mode === 'exam' ? 'badge-accent' : 'badge-primary'}">${modeBadge}</span>
            <span class="exam-title-text">${exam.title}</span>
          </div>

          <div class="exam-controls-group">
            <div class="timer-box ${timer.isWarning() ? 'warning' : ''}" id="exam-timer-box">
              ${icon('clock', 14)} ${mode === 'review' ? formatDuration(elapsedSeconds) : formatDuration(timer.getDisplaySeconds())}
            </div>
            ${
              mode !== 'review'
                ? `<button type="button" class="btn btn-sm" id="pause-timer-btn">${timer.paused ? `${icon('play', 13)} 继续` : `${icon('pause', 13)} 暂停`}</button>`
                : ''
            }
            <button type="button" class="btn btn-sm" id="exam-search-btn" title="全库搜索真题">${icon('search', 14)}</button>
            <button type="button" class="btn btn-sm" id="font-cycle-btn" title="切换字号">字号: ${prefs.fontSize.toUpperCase()}</button>
            <button type="button" class="btn btn-sm" id="exam-theme-btn" title="切换主题">${prefs.theme === 'dark' ? icon('sun', 14) : icon('moon', 14)}</button>
            <button type="button" class="btn btn-sm" id="open-omr-btn">${icon('grid', 14)} 答题卡 (${counts.answered}/${counts.total})</button>
            ${
              mode !== 'review'
                ? `<button type="button" class="btn btn-sm btn-accent" id="submit-exam-btn">交卷评分</button>`
                : ''
            }
          </div>
        </div>
      </header>

      <div class="section-bar">
        <div class="section-bar-inner">
          <div class="section-tabs">
            ${sections
              .map(
                (s) => `
              <button type="button" class="section-tab ${s.key === sec.key ? 'active' : ''}" data-sec="${s.key}">
                <span>${s.label}</span>
                <span class="section-tab-count">${getSectionBadgeCount(s)}</span>
              </button>`
              )
              .join('')}
          </div>
          <div class="section-progress-text" id="sec-progress-text"></div>
        </div>
      </div>

      <main id="exam-workspace-main"></main>

      <!-- OMR Answer Sheet Drawer -->
      <div class="drawer-backdrop" id="omr-drawer" ${omrOpen ? '' : 'hidden'}>
        <div class="drawer-panel">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <h3 style="margin:0;">答题卡导航</h3>
            <button type="button" class="btn btn-sm" id="close-omr-btn">关闭</button>
          </div>
          <div id="omr-drawer-body"></div>
        </div>
      </div>
    `;

    // Wire topbar & section controls
    root.querySelector('#exit-exam-btn')?.addEventListener('click', () => {
      persistProgress();
      navigate('#/');
    });
    root.querySelector('#exam-search-btn')?.addEventListener('click', () => openSearch?.(''));
    root.querySelector('#pause-timer-btn')?.addEventListener('click', () => {
      timer.togglePause();
      render();
    });
    root.querySelector('#font-cycle-btn')?.addEventListener('click', () => {
      const order = ['sm', 'md', 'lg'];
      const next = order[(order.indexOf(getPrefs().fontSize) + 1) % order.length];
      savePrefs({ fontSize: next });
      applyPrefs();
      render();
    });
    root.querySelector('#exam-theme-btn')?.addEventListener('click', () => {
      savePrefs({ theme: getPrefs().theme === 'dark' ? 'light' : 'dark' });
      applyPrefs();
      render();
    });
    root.querySelector('#open-omr-btn')?.addEventListener('click', () => {
      omrOpen = true;
      root.querySelector('#omr-drawer').hidden = false;
      renderOMRDrawer();
    });
    root.querySelector('#close-omr-btn')?.addEventListener('click', () => {
      omrOpen = false;
      root.querySelector('#omr-drawer').hidden = true;
    });
    root.querySelector('#omr-drawer')?.addEventListener('click', (e) => {
      if (e.target.id === 'omr-drawer') {
        omrOpen = false;
        e.target.hidden = true;
      }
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

    if (omrOpen) renderOMRDrawer();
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
          return `
            <button type="button" class="btn omr-math-jump ${cls}" data-sec="${prob.id}" style="width:100%; justify-content:space-between; margin-bottom:8px;">
              <span>${prob.title || prob.id}</span>
              <span>${filledCount}/${prob.slots.length} 空</span>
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
                return `<button type="button" class="omr-item-btn ${cls}" data-sec="${s.key}" data-idx="${idx}">${q.answerNo}</button>`;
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

    root.querySelector('#sec-progress-text').textContent = `記述問題 (2題任選1題作答，参考字数 400〜500字)`;

    workspace.className = 'exam-workspace';
    workspace.innerHTML = `
      <section class="pane-card left-pane">
        <div class="pane-toolbar">
          <div class="pill-tabs">
            ${prompts
              .map(
                (p, i) => `
              <button type="button" class="pill-tab ${i === activeWritingIdx ? 'active' : ''}" data-widx="${i}">
                ${p.title || `問題 ${i + 1}`}
              </button>`
              )
              .join('')}
          </div>
          <span class="badge badge-primary">記述 · 不计入客观分</span>
        </div>

        <div class="jp-passage">${formatPassageHtml(prompt.prompt || '')}</div>

        ${
          writingData.rubricSummary
            ? `<div class="passage-notes">
                 <strong>公式採点基準（满分 50 点）：</strong><br/>
                 ${escapeHtml(writingData.rubricSummary).replace(/\n/g, '<br/>')}
               </div>`
            : ''
        }
      </section>

      <section class="pane-card">
        <div class="q-header">
          <strong>我的作文草稿（${prompt.title || `問題 ${activeWritingIdx + 1}`}）</strong>
          <button type="button" class="btn btn-sm ${showWritingSample ? 'btn-primary' : ''}" id="toggle-sample-btn">
            ${showWritingSample ? '隐藏官方解答例与解析' : '查看官方解答例与高分解析'}
          </button>
        </div>

        <textarea class="writing-textarea" id="writing-textarea" placeholder="在此输入日语小论文（建议 400〜500 字）…" ${mode === 'review' ? 'readonly' : ''}>${escapeHtml(draft)}</textarea>

        <div class="char-meter">
          <div class="char-bar-track">
            <div class="char-bar-fill ${inTarget ? 'in-target' : ''}" id="char-bar-fill" style="width:${pct}%"></div>
          </div>
          <span id="char-count-label"><strong>${charCount}</strong> 字（目标 400〜500字）</span>
        </div>

        ${
          showWritingSample
            ? `<div class="explanation-card">
                 <div class="explanation-head">
                   <span class="explanation-title">官方解答例（500字原稿范文）</span>
                 </div>
                 <div class="jp-passage" style="background:var(--bg-card); padding:14px; border-radius:var(--radius-sm); border:1px solid var(--border); margin-bottom:12px;">
                   ${formatPassageHtml(prompt.sampleEssay || '暂无官方范文')}
                 </div>
                 ${
                   prompt.chineseGuide
                     ? `<div class="explanation-summary">
                          <strong>中文审题思路与范文解析：</strong><br/>
                          ${escapeHtml(prompt.chineseGuide).replace(/\n/g, '<br/>')}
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

    root.querySelector('#sec-progress-text').textContent = `${sec.label} · 第 ${currentQIndex + 1} / ${items.length} 题`;

    const hasLeftPane = Boolean(passage || q.figure || isListeningType);
    workspace.className = hasLeftPane ? 'exam-workspace' : 'exam-workspace single-column';

    const leftPaneHtml = hasLeftPane
      ? `<section class="pane-card left-pane">
          ${
            passage
              ? `<div class="pane-toolbar">
                   <strong>${escapeHtml(passage.title || '読解本文')}</strong>
                   <div style="display:flex; gap:6px;">
                     <button type="button" class="btn btn-xs" id="highlight-sel-btn">${icon('highlight', 13)} 高亮选中文字</button>
                     ${passageHighlights[passage.id] ? `<button type="button" class="btn btn-xs btn-ghost" id="clear-hl-btn">清除高亮</button>` : ''}
                   </div>
                 </div>
                 <div class="jp-passage" id="passage-body">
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
                     <button type="button" class="tts-play-circle" id="tts-play-btn" title="播放/暂停听力语音">${icon('play', 18)}</button>
                     <div class="tts-deck-info">
                       <div class="tts-status-row">
                         <span style="display:inline-flex; align-items:center; gap:6px;">
                           <span class="tts-eq" id="tts-eq"><span></span><span></span><span></span><span></span></span>
                           <span id="tts-status-text">共 ${q.script?.length || 0} 段语音，点击播放</span>
                         </span>
                       </div>
                       <div class="tts-progress-track">
                         <div class="tts-progress-fill" id="tts-progress-fill"></div>
                       </div>
                     </div>
                     <div class="tts-controls-right">
                       <button type="button" class="btn btn-xs" id="tts-restart-btn" title="重听">${icon('rotateCcw', 13)} 重听</button>
                       <div class="speed-pills" role="group" aria-label="语速">
                         ${[0.85, 1, 1.15]
                           .map(
                             (sp) =>
                               `<button type="button" class="speed-pill ${tts.rate === sp ? 'active' : ''}" data-rate="${sp}">${sp}x</button>`
                           )
                           .join('')}
                       </div>
                       ${
                         mode !== 'exam' || showResult
                           ? `<button type="button" class="btn btn-xs" id="toggle-script-btn">
                                ${showScriptMap[q.id] ? `${icon('eyeOff', 13)} 收起原文` : `${icon('eye', 13)} 查看听力原文`}
                              </button>`
                           : `<span class="badge">模考中隐藏原文</span>`
                       }
                     </div>
                   </div>
                   ${
                     !tts.hasJapaneseVoice()
                       ? `<div class="tts-warning">当前浏览器未检测到日语语音引擎（ja-JP），请尝试使用 Edge / Chrome，或直接点击「查看听力原文」阅读文本作答。</div>`
                       : ''
                   }
                   ${
                     showScriptMap[q.id] && (mode !== 'exam' || showResult)
                       ? `<div class="script-panel">
                            ${(q.script || [])
                              .map(
                                (turn, ti) => `
                              <div class="script-turn" data-tidx="${ti}">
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
                   <label style="display:block; font-size:13px; font-weight:600; margin-bottom:6px; color:var(--text-secondary);">メモ（听力笔记草稿区）</label>
                   <textarea id="memo-textarea" placeholder="听音频时可在此快速记录关键词、数字、人物关系…">${escapeHtml(memos[q.id] || '')}</textarea>
                 </div>`
              : ''
          }
        </section>`
      : '';

    const rightPaneHtml = `
      <section class="pane-card">
        <div class="q-header">
          <div class="q-badge-group">
            <span class="badge badge-primary">${sec.label}</span>
            <strong>${escapeHtml(q.label || `問${q.answerNo}`)}</strong>
            <span class="badge">解答番号 [ ${q.answerNo} ]</span>
            ${isOmitted ? `<span class="badge badge-warning">官方正解表※未公布</span>` : ''}
          </div>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn btn-xs ${flagged ? 'btn-accent' : ''}" id="flag-q-btn">
              ${icon('flag', 12)} ${flagged ? '已标记待查' : '标记'}
            </button>
            <button type="button" class="btn btn-xs ${starred ? 'btn-primary' : ''}" id="star-q-btn">
              ${starred ? icon('starFill', 12) : icon('star', 12)} ${starred ? '已收藏' : '收藏'}
            </button>
          </div>
        </div>

        <div class="q-stem">${formatPassageHtml(q.stem || '')}</div>

        <div class="options-list">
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
                  <button type="button" class="option-btn ${cls}" data-choice="${n}" ${mode === 'review' ? 'disabled' : ''}>
                    <span class="option-num">${n}</span>
                    <span class="option-text">${escapeHtml(opt)}</span>
                  </button>
                  <button type="button" class="elim-btn ${elimSet.has(n) ? 'active' : ''}" data-elim="${n}" title="划除干扰选项">${icon('x', 14)}</button>
                </div>
              `;
            })
            .join('')}
        </div>

        <div class="q-nav-footer">
          <div style="display:flex; gap:8px;">
            <button type="button" class="btn btn-sm" id="prev-q-btn" ${currentQIndex === 0 ? 'disabled' : ''}>${icon('chevronLeft', 14)} 上一题</button>
            <button type="button" class="btn btn-sm" id="next-q-btn" ${currentQIndex >= items.length - 1 ? 'disabled' : ''}>下一题 ${icon('chevronRight', 14)}</button>
          </div>
          ${
            mode === 'practice'
              ? `<button type="button" class="btn btn-sm btn-primary" id="check-q-btn">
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
                            .map(
                              (v) =>
                                `<span class="vocab-chip"><strong>${escapeHtml(v.word)}</strong>（${escapeHtml(v.reading || '')}）：${escapeHtml(v.meaning || '')}</span>`
                            )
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
        render();
      } catch {
        showToast('跨段落选区暂不支持一次高亮，请分段选中');
      }
    });

    workspace.querySelector('#clear-hl-btn')?.addEventListener('click', () => {
      delete passageHighlights[passage.id];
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
          st.state === 'idle'
            ? `共 ${st.totalTurns} 段语音，点击播放`
            : `正在朗读第 ${st.currentIndex + 1}/${st.totalTurns} 段（${st.currentSpeaker || '音声'}）`;
      }
      workspace.querySelectorAll('.script-turn').forEach((el) => {
        el.classList.toggle('active', st.state !== 'idle' && Number(el.dataset.tidx) === st.currentIndex);
      });
    };

    workspace.querySelector('#tts-play-btn')?.addEventListener('click', () => {
      if (tts.state === 'playing') tts.pause();
      else tts.play();
    });
    workspace.querySelector('#tts-restart-btn')?.addEventListener('click', () => tts.restart());
    workspace.querySelectorAll('[data-rate]').forEach((btn) => {
      btn.addEventListener('click', () => {
        tts.setRate(Number(btn.dataset.rate));
        workspace.querySelectorAll('[data-rate]').forEach((b) => b.classList.toggle('active', b === btn));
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

    // Nav & Check
    workspace.querySelector('#prev-q-btn')?.addEventListener('click', () => {
      if (currentQIndex > 0) {
        currentQIndex -= 1;
        render();
      }
    });
    workspace.querySelector('#next-q-btn')?.addEventListener('click', () => {
      if (currentQIndex < items.length - 1) {
        currentQIndex += 1;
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
      <section class="pane-card left-pane">
        <div class="pane-toolbar">
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <strong>${escapeHtml(prob.title || prob.id)}</strong>
            ${prob.topic ? `<span class="badge badge-primary">${escapeHtml(prob.topic)}</span>` : ''}
          </div>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn btn-xs ${flagged ? 'btn-accent' : ''}" id="math-flag-btn">${icon('flag', 12)} ${flagged ? '已标记' : '标记'}</button>
            <button type="button" class="btn btn-xs ${starred ? 'btn-primary' : ''}" id="math-star-btn">${starred ? icon('starFill', 12) : icon('star', 12)} ${starred ? '已收藏' : '收藏'}</button>
          </div>
        </div>

        <div class="math-stem" id="math-stem-el">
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

      <section class="pane-card">
        <div id="math-pad-mount"></div>

        <div class="q-nav-footer">
          <div style="display:flex; gap:8px;">
            <button type="button" class="btn btn-sm" id="math-prev-btn" ${secIdx <= 0 ? 'disabled' : ''}>${icon('chevronLeft', 14)} 上一大题</button>
            <button type="button" class="btn btn-sm" id="math-next-btn" ${secIdx >= sections.length - 1 ? 'disabled' : ''}>下一大题 ${icon('chevronRight', 14)}</button>
          </div>
          ${
            mode === 'practice'
              ? `<button type="button" class="btn btn-sm btn-primary" id="math-check-btn">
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
        if (omrBtn) omrBtn.innerHTML = `${icon('grid', 14)} 答题卡 (${cnt.answered}/${cnt.total})`;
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
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (omrOpen) return;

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
