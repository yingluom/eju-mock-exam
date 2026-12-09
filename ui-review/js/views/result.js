/**
 * Post-exam report: an ordered record of answers, results, and next steps.
 */

import { formatDuration, getJapaneseQuestions } from '../exam-engine.js';
import { icon } from '../icons.js';
import { getAttemptById } from '../store.js';

const escape = (value = '') => String(value)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export function renderResultView(root, { attemptId, loadExam, navigate, openSearch, isCurrent = () => true }) {
  const attempt = getAttemptById(attemptId);
  const renderUnavailable = (message) => {
    if (!isCurrent()) return;
    root.innerHTML = `
      <main class="container"><div class="empty-state">
        <h1>暂时无法打开这份报告</h1>
        <p>${escape(message)}</p>
        <button type="button" class="btn btn-primary" id="back-home">返回试卷目录</button>
      </div></main>`;
    root.querySelector('#back-home')?.addEventListener('click', () => navigate('#/'));
  };
  if (!attempt) {
    renderUnavailable('没有找到本次作答记录。记录可能已从当前浏览器移除。');
    return;
  }

  let filter = 'all';

  const init = async () => {
    const exam = await loadExam(attempt.examId);
    if (!isCurrent()) return;
    const isMath = exam.subject === 'math1';
    const flatItems = [];

    if (isMath) {
      for (const prob of exam.problems || []) {
        const res = attempt.itemResults?.[prob.id];
        const answered = Object.values(attempt.answers?.[prob.id] || {}).some((v) => String(v ?? '').trim() !== '');
        flatItems.push({
          id: prob.id,
          number: prob.id,
          sectionKey: prob.id,
          label: prob.title || prob.id,
          source: prob.topic || '文科数学 · コース1',
          status: !answered ? 'unanswered' : res?.isCorrect ? 'correct' : 'wrong',
          answered,
          flagged: Boolean(attempt.flags?.[prob.id]),
          detailText: `${res?.correctCount ?? 0} / ${res?.totalSlots ?? prob.slots.length} 个填空正确`,
        });
      }
    } else {
      for (const sec of getJapaneseQuestions(exam)) {
        for (const q of sec.items) {
          const res = attempt.itemResults?.[q.id] || {};
          const userAnswer = attempt.answers?.[q.id] ?? null;
          const referenceOnly = Boolean(res.omittedKey || q.omittedKey || q.correctAnswer == null);
          const correctAnswer = res.correctAnswer ?? q.correctAnswer;
          const referenceAnswer = res.referenceAnswer ?? q.referenceAnswer;
          const status = userAnswer == null ? 'unanswered' : referenceOnly ? 'omitted' : res.isCorrect ? 'correct' : 'wrong';
          flatItems.push({
            id: q.id,
            number: String(q.answerNo ?? flatItems.length + 1).padStart(2, '0'),
            sectionKey: sec.key,
            label: `${sec.label} · ${q.label || `問${q.answerNo}`}`,
            source: referenceOnly ? '※ 官方未公布正解 · 不计入成绩' : sec.label,
            status,
            answered: userAnswer != null,
            flagged: Boolean(attempt.flags?.[q.id]),
            detailText: referenceOnly
              ? `我的答案 ${userAnswer ?? '未作答'}　／　参考答案 ${referenceAnswer ?? '未提供'}`
              : `我的答案 ${userAnswer ?? '未作答'}　／　正确答案 ${correctAnswer ?? '未提供'}`,
          });
        }
      }
    }

    const submittedAt = new Date(attempt.submittedAt);
    const submittedLabel = Number.isNaN(submittedAt.getTime()) ? '提交时间未记录' : submittedAt.toLocaleString('zh-CN');
    const breakdown = Object.values(attempt.breakdown || {}).filter((item) => item.total > 0);
    const needsReview = flatItems.filter((item) => item.status === 'wrong' || item.status === 'unanswered').length;

    const render = () => {
      if (!isCurrent()) return;
      const filtered = flatItems.filter((item) => {
        if (filter === 'wrong') return item.status === 'wrong' || item.status === 'unanswered';
        if (filter === 'flagged') return item.flagged;
        if (filter === 'unanswered') return !item.answered;
        return true;
      });

      root.innerHTML = `
        <header class="top-nav">
          <div class="top-nav-inner">
            <a class="brand" href="#/" aria-label="EJU，返回试卷目录">
              <span class="brand-mark">EJU</span>
              <span><span class="brand-title">日本留学試験</span><span class="brand-sub">真题资料室 · 学习报告</span></span>
            </a>
            <nav class="nav-actions" aria-label="报告页导航">
              <button type="button" class="btn btn-ghost btn-sm" id="res-search-btn">${icon('search', 14)} 搜索真题</button>
              <button type="button" class="btn btn-sm" id="home-btn">试卷目录 ${icon('arrowRight', 14)}</button>
            </nav>
          </div>
        </header>

        <main class="container report-page">
          <header class="report-heading">
            <p class="page-kicker">学习报告 <span aria-hidden="true">/</span> ${attempt.mode === 'exam' ? '模拟考试' : '刷题练习'}</p>
            <h1 lang="ja">${escape(exam.title)}</h1>
            <p class="report-meta">${escape(submittedLabel)} 提交 · 记录保存在当前浏览器</p>
          </header>

          <section class="report-summary" aria-label="本次作答结果">
            <div class="report-score">
              <span class="report-score-label">本次正确率</span>
              <div class="report-score-value">${escape(attempt.accuracy ?? 0)}<span class="report-score-denominator">%</span></div>
              <p class="report-score-note">${escape(attempt.rawCorrect ?? 0)} / ${escape(attempt.rawTotal ?? 0)} ${isMath ? '个填空正确' : '道计分题正确'}</p>
            </div>
            <div class="report-detail">
              <dl class="report-facts">
                <div class="report-fact"><dt>作答用时</dt><dd>${formatDuration(attempt.elapsedSeconds || 0)}</dd></div>
                <div class="report-fact"><dt>估算换算分</dt><dd>${escape(attempt.scaledScore ?? '—')}<span> / ${escape(attempt.scaledMax ?? '—')}</span></dd></div>
                <div class="report-fact"><dt>待复盘${isMath ? '大题' : '题目'}</dt><dd>${needsReview}<span> ${isMath ? '道' : '题'}</span></dd></div>
              </dl>
              <p class="report-score-note">换算分按各计分板块的正确率等比例估算，仅供练习参考，并非官方成绩。${!isMath ? '作文不计入客观题成绩。' : ''}</p>
              ${!isMath && attempt.scaledDetails ? `
                <p class="report-score-note">分项估算：<span lang="ja">読解</span> ${escape(attempt.scaledDetails.reading)} / 200${attempt.scaledDetails.listeningCombined == null ? ' · 本卷不含听力' : ` · <span lang="ja">聴解＋聴読解</span> ${escape(attempt.scaledDetails.listeningCombined)} / 200`}</p>` : ''}
              ${attempt.referenceCheck?.total > 0 ? `<p class="report-score-note">※ 不计分参考题：${escape(attempt.referenceCheck.correct)} / ${escape(attempt.referenceCheck.total)} 题与参考答案一致。</p>` : ''}
              <div class="report-breakdown" aria-label="各板块正确情况">
                ${breakdown.map((item) => `
                  <div class="breakdown-row">
                    <div class="breakdown-row-head"><span lang="ja">${escape(item.label)}</span><span>${escape(item.correct)} / ${escape(item.total)} <strong>${escape(item.accuracy)}%</strong></span></div>
                    <div class="progress-track" aria-hidden="true"><div class="progress-fill" style="width:${Math.max(0, Math.min(100, Number(item.accuracy) || 0))}%"></div></div>
                  </div>`).join('')}
              </div>
            </div>
          </section>

          <div class="report-actions">
            <button type="button" class="btn btn-primary" id="review-all-btn">逐题复盘 ${icon('arrowRight', 14)}</button>
            <button type="button" class="btn btn-ghost" id="goto-wrongbook">${icon('book', 14)} 打开错题本</button>
            ${attempt.wrongIds?.length > 0 ? '<span class="report-score-note">本次错题已归入错题本</span>' : ''}
          </div>

          <section aria-labelledby="report-review-title">
            <div class="review-section-heading"><h2 id="report-review-title">作答明细</h2><span>${flatItems.length} ${isMath ? '道大题' : '道题目'}</span></div>
            <div class="filter-bar">
              <div class="pill-tabs" role="group" aria-label="筛选作答明细">
                ${[['all', '全部'], ['wrong', '错题与未答'], ['flagged', '已标记'], ['unanswered', '未作答']].map(([value, label]) => `<button type="button" class="pill-tab ${filter === value ? 'active' : ''}" aria-pressed="${filter === value}" data-filter="${value}">${label}</button>`).join('')}
              </div>
              <span class="hub-summary" aria-live="polite">显示 ${filtered.length} 项</span>
            </div>
            <div class="review-list">
              ${filtered.length === 0 ? '<div class="empty-state"><h3>这里没有符合条件的题目</h3><p>切换到“全部”，查看本次完整作答。</p></div>' : filtered.map((item) => {
                const statusClass = item.status === 'correct' ? 'badge-success' : item.status === 'wrong' ? 'badge-danger' : item.status === 'omitted' ? 'badge-warning' : '';
                const statusText = item.status === 'correct' ? '正确' : item.status === 'wrong' ? '错误' : item.status === 'omitted' ? '参考题 ※' : '未作答';
                return `
                  <article class="review-entry">
                    <div class="review-row">
                      <span class="review-row-number" aria-hidden="true">${escape(item.number)}</span>
                      <div class="review-row-main">
                        <div class="review-source" lang="ja">${escape(item.source)}</div>
                        <h3 class="review-row-title"><span lang="ja">${escape(item.label)}</span><span class="badge ${statusClass}">${statusText}</span>${item.flagged ? `<span class="review-flag">${icon('flag', 12)} 已标记</span>` : ''}</h3>
                        <p class="review-row-detail">${escape(item.detailText)}</p>
                      </div>
                      <div class="review-row-actions"><button type="button" class="btn btn-sm jump-review-btn" data-sec="${escape(item.sectionKey)}" data-qid="${escape(item.id)}" aria-label="查看${escape(item.label)}原题与解析">查看解析 ${icon('arrowRight', 13)}</button></div>
                    </div>
                  </article>`;
              }).join('')}
            </div>
          </section>
        </main>`;

      root.querySelector('#home-btn')?.addEventListener('click', () => navigate('#/'));
      root.querySelector('#res-search-btn')?.addEventListener('click', () => openSearch(''));
      root.querySelector('#goto-wrongbook')?.addEventListener('click', () => navigate('#/wrongbook?tab=wrong'));
      root.querySelector('#review-all-btn')?.addEventListener('click', () => {
        navigate(`#/exam/${attempt.examId}?mode=review&attemptId=${encodeURIComponent(attempt.attemptId)}`);
      });
      root.querySelectorAll('[data-filter]').forEach((button) => {
        button.addEventListener('click', () => {
          filter = button.dataset.filter;
          render();
          root.querySelector(`[data-filter="${filter}"]`)?.focus({ preventScroll: true });
        });
      });
      root.querySelectorAll('.jump-review-btn').forEach((button) => {
        button.addEventListener('click', () => navigate(
          `#/exam/${attempt.examId}?mode=review&attemptId=${encodeURIComponent(attempt.attemptId)}&section=${encodeURIComponent(button.dataset.sec)}&qid=${encodeURIComponent(button.dataset.qid)}`
        ));
      });
    };

    render();
  };

  init().catch((error) => {
    if (isCurrent()) renderUnavailable(error.message || '试卷资料加载失败，请稍后重试。');
  });
}
