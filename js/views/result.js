/**
 * Post-Exam Score Report View (with SVG Radial Progress Ring)
 */

import { formatDuration, getJapaneseQuestions } from '../exam-engine.js';
import { icon } from '../icons.js';
import { getAttemptById } from '../store.js';

export function renderResultView(root, { attemptId, loadExam, navigate, openSearch }) {
  const attempt = getAttemptById(attemptId);
  if (!attempt) {
    root.innerHTML = `
      <div class="container">
        <div class="empty-state">
          <h2>未找到该次模考记录</h2>
          <p>记录可能已被清除。</p>
          <button type="button" class="btn btn-primary" id="back-home">返回首页</button>
        </div>
      </div>
    `;
    root.querySelector('#back-home')?.addEventListener('click', () => navigate('#/'));
    return;
  }

  let filter = 'all';

  const init = async () => {
    const exam = await loadExam(attempt.examId);
    const isMath = exam.subject === 'math1';

    const flatItems = [];
    if (isMath) {
      for (const prob of exam.problems || []) {
        const res = attempt.itemResults?.[prob.id];
        flatItems.push({
          id: prob.id,
          sectionKey: prob.id,
          label: `${prob.title || prob.id} (${prob.topic || ''})`,
          status: res?.isCorrect ? 'correct' : 'wrong',
          answered: Object.values(attempt.answers?.[prob.id] || {}).some((v) => String(v || '').trim() !== ''),
          flagged: Boolean(attempt.flags?.[prob.id]),
          detailText: `${res?.correctCount ?? 0} / ${res?.totalSlots ?? prob.slots.length} 空正确`,
        });
      }
    } else {
      for (const sec of getJapaneseQuestions(exam)) {
        for (const q of sec.items) {
          const res = attempt.itemResults?.[q.id] || {};
          const u = attempt.answers?.[q.id] ?? null;
          let status = 'unanswered';
          if (res.omittedKey) {
            status = u == null ? 'unanswered' : 'omitted';
          } else if (u != null) {
            status = res.isCorrect ? 'correct' : 'wrong';
          }
          flatItems.push({
            id: q.id,
            sectionKey: sec.key,
            label: `${sec.label} · ${q.label || `問${q.answerNo}`}`,
            status,
            answered: u != null,
            flagged: Boolean(attempt.flags?.[q.id]),
            detailText: res.omittedKey
              ? `官方标记※未公布正解 | 你的作答: ${u ?? '未作答'} | 参考答案: ${res.referenceAnswer ?? '-'}`
              : `你的作答: ${u ?? '未作答'} | 正解: ${res.correctAnswer}`,
          });
        }
      }
    }

    const r = 64;
    const circ = 2 * Math.PI * r;
    const pct = attempt.scaledMax > 0 ? Math.min(1, attempt.scaledScore / attempt.scaledMax) : 0;
    const dashOffset = circ * (1 - pct);

    const render = () => {
      const filtered = flatItems.filter((it) => {
        if (filter === 'wrong') return it.status === 'wrong' || it.status === 'unanswered';
        if (filter === 'flagged') return it.flagged;
        if (filter === 'unanswered') return !it.answered;
        return true;
      });

      root.innerHTML = `
        <header class="top-nav">
          <div class="top-nav-inner">
            <div class="brand" id="back-home-brand">
              <div class="brand-mark">EJU</div>
              <div>
                <div class="brand-title">${exam.title} · 成绩报告</div>
                <div class="brand-sub">${new Date(attempt.submittedAt).toLocaleString()}</div>
              </div>
            </div>
            <div class="nav-actions">
              <button type="button" class="btn btn-sm" id="res-search-btn">${icon('search', 14)} 搜索真题</button>
              <button type="button" class="btn btn-primary btn-sm" id="review-all-btn">${icon('eye', 14)} 逐题复盘解析</button>
              <button type="button" class="btn btn-sm" id="home-btn">返回首页</button>
            </div>
          </div>
        </header>

        <main class="container">
          <section class="score-hero">
            <div class="score-ring-wrap">
              <svg class="score-ring-svg" width="158" height="158" viewBox="0 0 158 158">
                <defs>
                  <linearGradient id="scoreGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stop-color="var(--primary)" />
                    <stop offset="100%" stop-color="var(--accent)" />
                  </linearGradient>
                </defs>
                <circle class="score-ring-bg" cx="79" cy="79" r="${r}" />
                <circle
                  class="score-ring-fg"
                  cx="79"
                  cy="79"
                  r="${r}"
                  stroke-dasharray="${circ.toFixed(1)}"
                  stroke-dashoffset="${dashOffset.toFixed(1)}"
                />
              </svg>
              <div class="score-ring-center">
                <span class="big">${attempt.scaledScore}</span>
                <span class="sub">/ ${attempt.scaledMax} 换算分</span>
              </div>
            </div>

            <div>
              <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:8px;">
                <span class="badge badge-primary">${attempt.mode === 'exam' ? '模拟考试模式' : '刷题练习模式'}</span>
                <span class="badge badge-success">${icon('check', 12)} 正确率 ${attempt.accuracy}% (${attempt.rawCorrect} / ${attempt.rawTotal})</span>
                <span class="badge">${icon('clock', 12)} 用时 ${formatDuration(attempt.elapsedSeconds || 0)}</span>
              </div>
              ${
                !isMath && attempt.scaledDetails
                  ? `<p style="margin:6px 0; color:var(--text-secondary); font-size:14px;">
                       ${
                         attempt.scaledDetails.listeningCombined == null
                           ? `EJU 日语分项估算：読解 <strong>${attempt.scaledDetails.reading} / 200</strong>（本卷不含听力部分）`
                           : `EJU 日语分项估算：読解 <strong>${attempt.scaledDetails.reading} / 200</strong> · 聴解＋聴読解 <strong>${attempt.scaledDetails.listeningCombined} / 200</strong>`
                       }
                       ${attempt.referenceCheck?.total > 0 ? ` · 官方※未计分参考题：${attempt.referenceCheck.correct}/${attempt.referenceCheck.total}` : ''}
                     </p>`
                  : `<p style="margin:6px 0; color:var(--text-secondary); font-size:14px;">
                       注：换算分按官方得分率等比例估算，仅供参考；错题已自动加入「错题本」。
                     </p>`
              }
              <div class="breakdown-grid">
                ${Object.values(attempt.breakdown || {})
                  .map(
                    (b) => `
                    <div class="breakdown-card">
                      <div style="display:flex; justify-content:space-between; font-size:13.5px; font-weight:600;">
                        <span>${b.label}</span>
                        <span>${b.correct}/${b.total} (${b.accuracy}%)</span>
                      </div>
                      <div class="progress-track">
                        <div class="progress-fill" style="width:${b.accuracy}%"></div>
                      </div>
                    </div>
                  `
                  )
                  .join('')}
              </div>
            </div>
          </section>

          <div class="filter-bar">
            <div class="pill-tabs">
              <button type="button" class="pill-tab ${filter === 'all' ? 'active' : ''}" data-filter="all">全部 (${flatItems.length})</button>
              <button type="button" class="pill-tab ${filter === 'wrong' ? 'active' : ''}" data-filter="wrong">错题/未答</button>
              <button type="button" class="pill-tab ${filter === 'flagged' ? 'active' : ''}" data-filter="flagged">已标记</button>
              <button type="button" class="pill-tab ${filter === 'unanswered' ? 'active' : ''}" data-filter="unanswered">未作答</button>
            </div>
            <button type="button" class="btn btn-sm" id="goto-wrongbook">${icon('book', 14)} 前往错题本</button>
          </div>

          <section class="review-list">
            ${
              filtered.length === 0
                ? `<div class="empty-state"><p>当前筛选条件下没有题目。</p></div>`
                : filtered
                    .map((it) => {
                      const badgeCls =
                        it.status === 'correct'
                          ? 'badge-success'
                          : it.status === 'wrong'
                          ? 'badge-danger'
                          : it.status === 'omitted'
                          ? 'badge-warning'
                          : 'badge';
                      const badgeText =
                        it.status === 'correct'
                          ? '正确'
                          : it.status === 'wrong'
                          ? '错误'
                          : it.status === 'omitted'
                          ? '参考题(※)'
                          : '未作答';
                      return `
                        <div class="review-card" style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">
                          <div>
                            <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px;">
                              <strong>${it.label}</strong>
                              <span class="badge ${badgeCls}">${badgeText}</span>
                              ${it.flagged ? `<span class="badge badge-warning">${icon('flag', 11)} 已标记</span>` : ''}
                            </div>
                            <div style="font-size:13.5px; color:var(--text-secondary);">${it.detailText}</div>
                          </div>
                          <button type="button" class="btn btn-sm jump-review-btn" data-sec="${it.sectionKey}" data-qid="${it.id}">
                            查看原题与解析 ${icon('arrowRight', 13)}
                          </button>
                        </div>
                      `;
                    })
                    .join('')
            }
          </section>
        </main>
      `;

      root.querySelector('#back-home-brand')?.addEventListener('click', () => navigate('#/'));
      root.querySelector('#home-btn')?.addEventListener('click', () => navigate('#/'));
      root.querySelector('#res-search-btn')?.addEventListener('click', () => openSearch(''));
      root.querySelector('#goto-wrongbook')?.addEventListener('click', () => navigate('#/wrongbook?tab=wrong'));
      root.querySelector('#review-all-btn')?.addEventListener('click', () => {
        navigate(`#/exam/${attempt.examId}?mode=review&attemptId=${encodeURIComponent(attempt.attemptId)}`);
      });

      root.querySelectorAll('[data-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          filter = btn.dataset.filter;
          render();
        });
      });

      root.querySelectorAll('.jump-review-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const sec = btn.dataset.sec;
          const qid = btn.dataset.qid;
          navigate(
            `#/exam/${attempt.examId}?mode=review&attemptId=${encodeURIComponent(attempt.attemptId)}&section=${encodeURIComponent(sec)}&qid=${encodeURIComponent(qid)}`
          );
        });
      });
    };

    render();
  };

  init();
}
