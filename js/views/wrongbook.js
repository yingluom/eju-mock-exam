/**
 * Wrongbook, Bookmarks, History & Backup Hub View (with Inline Search)
 */

import { formatDuration, getJapaneseQuestions } from '../exam-engine.js';
import { icon } from '../icons.js';
import {
  deleteAttempt,
  exportBackup,
  getBookmarks,
  getHistory,
  getWrongbook,
  importBackup,
  removeWrongEntry,
  setWrongMastered,
  toggleBookmark,
} from '../store.js';
import { formatMathStemHtml } from './exam.js';

export function renderWrongbookView(
  root,
  { initialTab = 'wrong', manifest, loadExam, navigate, renderMathIn, openSearch, showToast }
) {
  let activeTab = initialTab;
  let showMastered = false;
  let hubSearch = '';
  let inlineItemKey = null;
  let inlineAnswer = null;
  let inlineChecked = false;

  const examTitleMap = {};
  for (const ex of manifest.exams || []) {
    examTitleMap[ex.id] = ex.title;
  }

  const findQuestionInExam = (exam, qid) => {
    if (exam.subject === 'math1') {
      const prob = (exam.problems || []).find((p) => p.id === qid);
      return prob ? { type: 'math1', item: prob } : null;
    }
    for (const sec of getJapaneseQuestions(exam)) {
      const q = sec.items.find((x) => x.id === qid);
      if (q) {
        const passage = q.passageId
          ? (exam.sections?.[sec.key]?.passages || []).find((p) => p.id === q.passageId)
          : null;
        return { type: 'japanese', sectionKey: sec.key, sectionLabel: sec.label, item: q, passage };
      }
    }
    return null;
  };

  const matchesHubSearch = (entry) => {
    const q = hubSearch.trim().toLowerCase();
    if (!q) return true;
    const text = `${examTitleMap[entry.examId] || entry.examId} ${entry.label || ''} ${entry.questionId || ''}`.toLowerCase();
    return text.includes(q);
  };

  const render = async () => {
    const wrongList = Object.values(getWrongbook()).sort(
      (a, b) => new Date(b.lastWrongAt || 0) - new Date(a.lastWrongAt || 0)
    );
    const activeWrong = wrongList.filter((w) => (showMastered || !w.mastered) && matchesHubSearch(w));
    const bookmarkList = Object.values(getBookmarks())
      .sort((a, b) => new Date(b.savedAt || 0) - new Date(a.savedAt || 0))
      .filter(matchesHubSearch);
    const historyList = getHistory();

    let inlineData = null;
    if (inlineItemKey) {
      const [examId, qid] = inlineItemKey.split('::');
      try {
        const exam = await loadExam(examId);
        inlineData = { exam, found: findQuestionInExam(exam, qid), key: inlineItemKey };
      } catch {
        inlineData = null;
      }
    }

    root.innerHTML = `
      <header class="top-nav">
        <div class="top-nav-inner">
          <div class="brand" id="hub-brand">
            <div class="brand-mark">EJU</div>
            <div>
              <div class="brand-title">错题本 · 收藏夹 · 模考记录</div>
              <div class="brand-sub">本地持久化保存，支持导出/恢复学习档案</div>
            </div>
          </div>
          <div class="nav-actions">
            <button type="button" class="btn btn-sm" id="hub-global-search">${icon('search', 14)} 全库搜索</button>
            <button type="button" class="btn btn-sm" id="hub-home">返回试卷大厅</button>
          </div>
        </div>
      </header>

      <main class="container">
        <div class="filter-bar">
          <div class="pill-tabs">
            <button type="button" class="pill-tab ${activeTab === 'wrong' ? 'active' : ''}" data-tab="wrong">
              错题本 (${wrongList.filter((w) => !w.mastered).length})
            </button>
            <button type="button" class="pill-tab ${activeTab === 'bookmarks' ? 'active' : ''}" data-tab="bookmarks">
              收藏夹 (${Object.keys(getBookmarks()).length})
            </button>
            <button type="button" class="pill-tab ${activeTab === 'history' ? 'active' : ''}" data-tab="history">
              模考记录 (${historyList.length})
            </button>
            <button type="button" class="pill-tab ${activeTab === 'backup' ? 'active' : ''}" data-tab="backup">
              数据备份
            </button>
          </div>

          <div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap;">
            ${
              activeTab === 'wrong' || activeTab === 'bookmarks'
                ? `<div class="hub-inline-search">
                     <span style="color:var(--text-muted); display:grid; place-items:center;">${icon('search', 14)}</span>
                     <input type="text" id="hub-filter-input" placeholder="筛选年份、题号或板块…" value="${hubSearch.replace(/"/g, '&quot;')}" />
                   </div>`
                : ''
            }
            ${
              activeTab === 'wrong'
                ? `<label style="display:flex; align-items:center; gap:6px; font-size:13.5px; cursor:pointer;">
                     <input type="checkbox" id="toggle-mastered" ${showMastered ? 'checked' : ''} />
                     显示已掌握错题
                   </label>`
                : ''
            }
          </div>
        </div>

        <section id="hub-content"></section>
      </main>
    `;

    root.querySelector('#hub-brand')?.addEventListener('click', () => navigate('#/'));
    root.querySelector('#hub-home')?.addEventListener('click', () => navigate('#/'));
    root.querySelector('#hub-global-search')?.addEventListener('click', () => openSearch(''));
    root.querySelectorAll('[data-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        activeTab = b.dataset.tab;
        inlineItemKey = null;
        render();
      });
    });
    root.querySelector('#toggle-mastered')?.addEventListener('change', (e) => {
      showMastered = e.target.checked;
      render();
    });

    const filterInp = root.querySelector('#hub-filter-input');
    filterInp?.addEventListener('input', (e) => {
      hubSearch = e.target.value;
      const pos = filterInp.selectionStart;
      render().then(() => {
        const nextInp = root.querySelector('#hub-filter-input');
        if (nextInp) {
          nextInp.focus();
          nextInp.setSelectionRange(pos, pos);
        }
      });
    });

    const content = root.querySelector('#hub-content');

    if (activeTab === 'wrong') {
      if (activeWrong.length === 0) {
        content.innerHTML = `<div class="empty-state"><p>${hubSearch ? '没有匹配的错题记录。' : '暂无待攻克错题，继续保持！'}</p></div>`;
        return;
      }
      content.innerHTML = `
        <div class="review-list">
          ${activeWrong
            .map(
              (w) => `
              <div class="review-card">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
                  <div>
                    <span class="badge badge-primary">${examTitleMap[w.examId] || w.examId}</span>
                    <strong style="margin-left:6px;">${w.label || w.questionId}</strong>
                    <span class="badge badge-danger" style="margin-left:6px;">错 ${w.wrongCount} 次</span>
                    ${w.mastered ? `<span class="badge badge-success" style="margin-left:4px;">已掌握</span>` : ''}
                  </div>
                  <div style="display:flex; gap:6px; flex-wrap:wrap;">
                    <button type="button" class="btn btn-sm btn-primary inline-practice-btn" data-key="${w.key}">
                      ${inlineItemKey === w.key ? '收起重做' : '原地重做'}
                    </button>
                    <button type="button" class="btn btn-sm toggle-mastered-btn" data-key="${w.key}" data-mastered="${w.mastered ? '1' : '0'}">
                      ${w.mastered ? '标为未掌握' : `${icon('check', 13)} 标为已掌握`}
                    </button>
                    <button type="button" class="btn btn-sm btn-ghost remove-wrong-btn" data-key="${w.key}">${icon('trash', 13)} 移除</button>
                  </div>
                </div>
                ${inlineItemKey === w.key ? `<div class="inline-practice-mount" style="margin-top:14px; border-top:1px solid var(--border); padding-top:14px;"></div>` : ''}
              </div>
            `
            )
            .join('')}
        </div>
      `;

      content.querySelectorAll('.inline-practice-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          inlineItemKey = inlineItemKey === btn.dataset.key ? null : btn.dataset.key;
          inlineAnswer = null;
          inlineChecked = false;
          render();
        });
      });

      content.querySelectorAll('.toggle-mastered-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const next = btn.dataset.mastered !== '1';
          setWrongMastered(btn.dataset.key, next);
          showToast(next ? '已标为掌握' : '已恢复到错题本');
          render();
        });
      });

      content.querySelectorAll('.remove-wrong-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          removeWrongEntry(btn.dataset.key);
          showToast('已从错题本移除');
          render();
        });
      });

      if (inlineData && inlineData.found) {
        const mount = content.querySelector('.inline-practice-mount');
        if (mount) {
          mountInlineQuestion(mount, inlineData, {
            inlineAnswer,
            inlineChecked,
            setAnswer: (v) => { inlineAnswer = v; },
            setChecked: (v) => { inlineChecked = v; render(); },
            navigate,
            renderMathIn,
          });
        }
      }
    } else if (activeTab === 'bookmarks') {
      if (bookmarkList.length === 0) {
        content.innerHTML = `<div class="empty-state"><p>${hubSearch ? '没有匹配的收藏题目。' : '暂无收藏题目。在做题时点击「收藏」即可保存到这里。'}</p></div>`;
        return;
      }
      content.innerHTML = `
        <div class="review-list">
          ${bookmarkList
            .map(
              (b) => `
              <div class="review-card" style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
                <div>
                  <span class="badge badge-primary">${examTitleMap[b.examId] || b.examId}</span>
                  <strong style="margin-left:6px;">${b.label || b.questionId}</strong>
                </div>
                <div style="display:flex; gap:6px;">
                  <button type="button" class="btn btn-sm btn-primary goto-q-btn" data-exam="${b.examId}" data-sec="${b.sectionKey || ''}" data-qid="${b.questionId}">
                    前往查看 ${icon('arrowRight', 13)}
                  </button>
                  <button type="button" class="btn btn-sm remove-bm-btn" data-exam="${b.examId}" data-qid="${b.questionId}">
                    取消收藏
                  </button>
                </div>
              </div>
            `
            )
            .join('')}
        </div>
      `;

      content.querySelectorAll('.goto-q-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          navigate(`#/exam/${btn.dataset.exam}?mode=practice&section=${encodeURIComponent(btn.dataset.sec)}&qid=${encodeURIComponent(btn.dataset.qid)}`);
        });
      });

      content.querySelectorAll('.remove-bm-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          toggleBookmark(btn.dataset.exam, btn.dataset.qid);
          showToast('已取消收藏');
          render();
        });
      });
    } else if (activeTab === 'history') {
      if (historyList.length === 0) {
        content.innerHTML = `<div class="empty-state"><p>还没有提交过模考。去试卷大厅选择一套真题开始吧！</p></div>`;
        return;
      }
      content.innerHTML = `
        <div class="review-list">
          ${historyList
            .map(
              (h) => `
              <div class="review-card" style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">
                <div>
                  <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                    <strong>${examTitleMap[h.examId] || h.examId}</strong>
                    <span class="badge badge-primary">${h.scaledScore} / ${h.scaledMax} 分</span>
                    <span class="badge badge-success">${h.rawCorrect}/${h.rawTotal} (${h.accuracy}%)</span>
                    <span class="badge">${icon('clock', 12)} ${formatDuration(h.elapsedSeconds || 0)}</span>
                  </div>
                  <div style="font-size:12.5px; color:var(--text-muted); margin-top:4px;">
                    提交时间：${new Date(h.submittedAt).toLocaleString()}
                  </div>
                </div>
                <div style="display:flex; gap:6px;">
                  <button type="button" class="btn btn-sm btn-primary view-result-btn" data-id="${h.attemptId}">查看报告</button>
                  <button type="button" class="btn btn-sm btn-ghost del-history-btn" data-id="${h.attemptId}">${icon('trash', 13)} 删除</button>
                </div>
              </div>
            `
            )
            .join('')}
        </div>
      `;

      content.querySelectorAll('.view-result-btn').forEach((btn) => {
        btn.addEventListener('click', () => navigate(`#/result/${encodeURIComponent(btn.dataset.id)}`));
      });
      content.querySelectorAll('.del-history-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          deleteAttempt(btn.dataset.id);
          showToast('已删除记录');
          render();
        });
      });
    } else if (activeTab === 'backup') {
      content.innerHTML = `
        <div class="pane-card" style="max-width:680px;">
          <h3 style="margin-top:0;">导出 / 导入学习数据</h3>
          <p style="color:var(--text-secondary); font-size:14px;">
            本网站无需注册登录，所有模考成绩、未交卷进度、错题本和收藏均保存在当前浏览器的本地存储中。你可以随时导出 JSON 备份文件，或在其他设备上导入恢复。
          </p>
          <div style="display:flex; gap:12px; flex-wrap:wrap; margin-top:16px;">
            <button type="button" class="btn btn-primary" id="export-json-btn">${icon('download', 14)} 导出学习档案 (.json)</button>
            <label class="btn" style="cursor:pointer;">
              ${icon('upload', 14)} 导入备份恢复
              <input type="file" id="import-json-input" accept="application/json,.json" hidden />
            </label>
          </div>
        </div>
      `;

      content.querySelector('#export-json-btn')?.addEventListener('click', () => {
        const blob = new Blob([exportBackup()], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `eju-mock-backup-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
        showToast('备份已下载');
      });

      content.querySelector('#import-json-input')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const text = await file.text();
          importBackup(text);
          showToast('导入成功，数据已恢复');
          render();
        } catch (err) {
          showToast(`导入失败：${err.message}`);
        }
      });
    }
  };

  render();
}

function mountInlineQuestion(mount, { exam, found }, { inlineAnswer, inlineChecked, setAnswer, setChecked, navigate, renderMathIn }) {
  if (found.type === 'math1') {
    const prob = found.item;
    mount.innerHTML = `
      <div class="math-stem">${formatMathStemHtml(prob.stem || '', {})}</div>
      ${prob.figure ? `<div class="figure-box"><img src="${prob.figure}" alt="题目附图" /></div>` : ''}
      <div style="margin-top:10px; display:flex; gap:8px;">
        <button type="button" class="btn btn-sm btn-primary" id="open-math-practice">进入大题互动答题板 ${icon('arrowRight', 13)}</button>
      </div>
    `;
    mount.querySelector('#open-math-practice')?.addEventListener('click', () => {
      navigate(`#/exam/${exam.id}?mode=practice&section=${encodeURIComponent(prob.id)}&qid=${encodeURIComponent(prob.id)}`);
    });
    renderMathIn(mount);
    return;
  }

  const q = found.item;
  const passage = found.passage;
  const correctAns = q.correctAnswer ?? q.referenceAnswer;
  mount.innerHTML = `
    ${passage ? `<div class="jp-passage" style="max-height:220px; overflow-y:auto; padding:12px; background:var(--bg-canvas); border:1px solid var(--border); border-radius:var(--radius-sm); margin-bottom:12px;">${passage.body.split('\n\n').map((p) => `<p>${p}</p>`).join('')}${passage.figure ? `<div class="figure-box"><img src="${passage.figure}" alt="文章附图" /></div>` : ''}</div>` : ''}
    ${q.figure ? `<div class="figure-box"><img src="${q.figure}" alt="题目图表" /></div>` : ''}
    <div class="q-stem">${q.stem}</div>
    <div class="options-list">
      ${(q.options || [])
        .map((opt, idx) => {
          const n = idx + 1;
          let cls = '';
          if (inlineChecked) {
            if (n === correctAns) cls = 'correct';
            else if (n === inlineAnswer) cls = 'wrong';
          } else if (n === inlineAnswer) {
            cls = 'selected';
          }
          return `
            <button type="button" class="option-btn inline-opt ${cls}" data-val="${n}" ${inlineChecked ? 'disabled' : ''}>
              <span class="option-num">${n}</span>
              <span class="option-text">${opt}</span>
            </button>
          `;
        })
        .join('')}
    </div>
    <div style="margin-top:12px; display:flex; gap:8px; flex-wrap:wrap;">
      ${!inlineChecked ? `<button type="button" class="btn btn-sm btn-primary" id="inline-check-btn">核对答案</button>` : ''}
      <button type="button" class="btn btn-sm" id="inline-goto-exam">在完整试卷中打开 ${icon('arrowRight', 13)}</button>
    </div>
    ${
      inlineChecked && q.explanation
        ? `<div class="explanation-card">
             <div class="explanation-title">答案与解析（正解：${correctAns ?? '※未公布'}）</div>
             <p class="explanation-summary">${q.explanation.summary || ''}</p>
             <ul class="option-analysis-list">
               ${(q.explanation.optionAnalysis || []).map((a) => `<li>${a}</li>`).join('')}
             </ul>
           </div>`
        : ''
    }
  `;

  mount.querySelectorAll('.inline-opt').forEach((btn) => {
    btn.addEventListener('click', () => {
      setAnswer(Number(btn.dataset.val));
      mount.querySelectorAll('.inline-opt').forEach((b) => b.classList.remove('selected'));
      btn.classList.add('selected');
    });
  });

  mount.querySelector('#inline-check-btn')?.addEventListener('click', () => {
    setChecked(true);
  });

  mount.querySelector('#inline-goto-exam')?.addEventListener('click', () => {
    navigate(`#/exam/${exam.id}?mode=practice&section=${encodeURIComponent(found.sectionKey)}&qid=${encodeURIComponent(q.id)}`);
  });
}
