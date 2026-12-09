/**
 * Interactive EJU Math Slot Input & Mark-Sheet Bubble Pad.
 * Supports multi-letter labels (e.g. "AB", "DEFG") with direct keyboard input
 * and clickable EJU OMR bubbles (-, 0..9).
 */

const BUBBLE_CHOICES = ['-', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

export function renderMathPad(container, { slots, values = {}, locked = false, slotResults = null, onChange }) {
  container.innerHTML = '';

  const currentValues = { ...values };

  const wrapper = document.createElement('div');
  wrapper.className = 'math-pad-wrapper';

  const quickInputsList = document.createElement('div');
  quickInputsList.className = 'math-slots-grid';

  const omrTable = document.createElement('div');
  omrTable.className = 'math-omr-sheet';

  const cellRefs = []; // Flat ordered list of single-char inputs for auto-advance

  const notify = () => {
    if (onChange) onChange({ ...currentValues });
    // Sync inline [[LABEL]] badges if present in stem
    document.querySelectorAll('[data-inline-slot]').forEach((el) => {
      const label = el.getAttribute('data-inline-slot');
      const val = currentValues[label] || '';
      el.textContent = val || label;
      el.classList.toggle('filled', Boolean(val));
    });
  };

  slots.forEach((slot) => {
    const label = slot.label;
    const len = label.length;
    const existing = String(currentValues[label] || '');
    const chars = Array.from({ length: len }, (_, i) => existing[i] || '');

    const resInfo = slotResults?.[label] || null;

    // 1. Slot card with per-letter boxed input
    const slotCard = document.createElement('div');
    slotCard.className = 'math-slot-card';
    if (resInfo) {
      slotCard.classList.add(resInfo.isCorrect ? 'is-correct' : 'is-wrong');
    }

    const head = document.createElement('div');
    head.className = 'math-slot-head';
    head.innerHTML = `<span class="math-slot-label">${label}</span>`;
    if (resInfo && !resInfo.isCorrect) {
      head.innerHTML += `<span class="math-slot-expected">正解: ${resInfo.expected}</span>`;
    } else if (resInfo && resInfo.isCorrect) {
      head.innerHTML += `<span class="math-slot-expected ok">✓</span>`;
    }
    slotCard.appendChild(head);

    const boxRow = document.createElement('div');
    boxRow.className = 'math-cell-row';

    const localInputs = [];
    const bubbleRows = [];

    const syncSlotValue = () => {
      const joined = chars.join('');
      currentValues[label] = joined;
      // Update bubble highlights
      chars.forEach((ch, idx) => {
        const row = bubbleRows[idx];
        if (!row) return;
        row.querySelectorAll('.omr-bubble').forEach((btn) => {
          btn.classList.toggle('selected', btn.dataset.val === ch);
        });
      });
      notify();
    };

    for (let i = 0; i < len; i++) {
      const letter = label[i];
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.maxLength = 1;
      inp.className = 'math-cell-input';
      inp.value = chars[i];
      inp.placeholder = letter;
      inp.disabled = locked;
      inp.setAttribute('aria-label', `${label} 第${i + 1}格 (${letter})`);
      inp.inputMode = 'text';

      const globalIdx = cellRefs.length;
      cellRefs.push(inp);
      localInputs.push(inp);

      inp.addEventListener('focus', () => inp.select());

      inp.addEventListener('keydown', (e) => {
        if (locked) return;
        if (e.key === 'Backspace') {
          if (inp.value === '' && globalIdx > 0) {
            e.preventDefault();
            cellRefs[globalIdx - 1].focus();
          } else {
            chars[i] = '';
            inp.value = '';
            syncSlotValue();
            e.preventDefault();
          }
          return;
        }
        if (e.key === 'ArrowLeft' && globalIdx > 0) {
          e.preventDefault();
          cellRefs[globalIdx - 1].focus();
          return;
        }
        if (e.key === 'ArrowRight' && globalIdx < cellRefs.length - 1) {
          e.preventDefault();
          cellRefs[globalIdx + 1].focus();
          return;
        }
      });

      inp.addEventListener('input', () => {
        if (locked) return;
        let v = inp.value
          .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
          .replace(/[－−―ー]/g, '-')
          .trim();
        if (!/^[0-9-]$/.test(v)) {
          inp.value = chars[i];
          return;
        }
        chars[i] = v;
        inp.value = v;
        syncSlotValue();
        if (globalIdx < cellRefs.length - 1) {
          cellRefs[globalIdx + 1].focus();
        }
      });

      boxRow.appendChild(inp);

      // 2. OMR Mark Sheet Row for this letter
      const omrRow = document.createElement('div');
      omrRow.className = 'omr-row';
      const letterBadge = document.createElement('span');
      letterBadge.className = 'omr-row-letter';
      letterBadge.textContent = letter;
      omrRow.appendChild(letterBadge);

      const bubblesWrap = document.createElement('div');
      bubblesWrap.className = 'omr-bubbles-wrap';

      BUBBLE_CHOICES.forEach((choice) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'omr-bubble';
        b.dataset.val = choice;
        b.textContent = choice === '-' ? '−' : choice;
        if (chars[i] === choice) b.classList.add('selected');
        b.disabled = locked;
        b.addEventListener('click', () => {
          if (locked) return;
          chars[i] = chars[i] === choice ? '' : choice;
          localInputs[i].value = chars[i];
          syncSlotValue();
        });
        bubblesWrap.appendChild(b);
      });

      omrRow.appendChild(bubblesWrap);
      bubbleRows.push(omrRow);
      omrTable.appendChild(omrRow);
    }

    slotCard.appendChild(boxRow);
    quickInputsList.appendChild(slotCard);
  });

  // Toggle between compact slot boxes & full OMR bubble sheet
  const modeBar = document.createElement('div');
  modeBar.className = 'math-pad-toolbar';
  modeBar.innerHTML = `
    <span class="math-pad-title">解答記入欄 (支持直接键盘输入 <code>0-9</code> / <code>-</code> 或点击涂卡)</span>
    <button type="button" class="btn btn-ghost btn-xs toggle-omr-btn">展开/收起涂卡面板</button>
  `;
  const toggleBtn = modeBar.querySelector('.toggle-omr-btn');
  let omrOpen = true;
  toggleBtn.addEventListener('click', () => {
    omrOpen = !omrOpen;
    omrTable.hidden = !omrOpen;
  });

  wrapper.appendChild(modeBar);
  wrapper.appendChild(quickInputsList);
  wrapper.appendChild(omrTable);
  container.appendChild(wrapper);
}
