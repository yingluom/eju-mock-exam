/**
 * Exam grading, EJU score scaling, and timer utilities.
 */

export function normalizeMathSlot(val) {
  if (val == null) return '';
  // Convert full-width ASCII digits/minus to half-width and trim
  return String(val)
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[－−―ー]/g, '-')
    .replace(/\s+/g, '')
    .trim();
}

/**
 * Flatten all scorable Japanese questions from an exam object.
 */
export function getJapaneseQuestions(exam) {
  const sections = [
    { key: 'reading', label: '読解', items: exam.sections?.reading?.questions || [] },
    { key: 'listeningReading', label: '聴読解', items: exam.sections?.listeningReading?.questions || [] },
    { key: 'listening', label: '聴解', items: exam.sections?.listening?.questions || [] },
  ];
  return sections;
}

/**
 * Grade a Japanese exam attempt.
 * Items with `omittedKey: true` (correctAnswer === null) are excluded from the official
 * denominator and tracked separately as reference checks.
 */
export function gradeJapaneseExam(exam, userAnswers) {
  const sections = getJapaneseQuestions(exam);
  const breakdown = {};
  let totalCorrect = 0;
  let totalGradable = 0;
  let refCorrect = 0;
  let refTotal = 0;
  const wrongIds = [];
  const itemResults = {};

  for (const sec of sections) {
    let secCorrect = 0;
    let secGradable = 0;
    for (const q of sec.items) {
      const userVal = userAnswers[q.id] ?? null;
      const isOmitted = Boolean(q.omittedKey || q.correctAnswer == null);
      if (isOmitted) {
        refTotal += 1;
        const isRefRight = userVal != null && q.referenceAnswer != null && Number(userVal) === Number(q.referenceAnswer);
        if (isRefRight) refCorrect += 1;
        itemResults[q.id] = {
          section: sec.key,
          omittedKey: true,
          userAnswer: userVal,
          correctAnswer: null,
          referenceAnswer: q.referenceAnswer ?? null,
          isCorrect: null,
          isRefRight,
        };
      } else {
        secGradable += 1;
        totalGradable += 1;
        const isCorrect = userVal != null && Number(userVal) === Number(q.correctAnswer);
        if (isCorrect) {
          secCorrect += 1;
          totalCorrect += 1;
        } else {
          wrongIds.push(q.id);
        }
        itemResults[q.id] = {
          section: sec.key,
          omittedKey: false,
          userAnswer: userVal,
          correctAnswer: Number(q.correctAnswer),
          isCorrect,
        };
      }
    }
    breakdown[sec.key] = {
      label: sec.label,
      correct: secCorrect,
      total: secGradable,
      accuracy: secGradable > 0 ? Math.round((secCorrect / secGradable) * 100) : 0,
    };
  }

  // EJU Japanese scaled estimate: Reading 0-200, Listening+ListeningReading 0-200, Total 0-400
  // For reading-only booklets (no listening transcripts), grade out of 200.
  const rAcc = breakdown.reading.total > 0 ? breakdown.reading.correct / breakdown.reading.total : 0;
  const lrCorrect = breakdown.listeningReading.correct + breakdown.listening.correct;
  const lrTotal = breakdown.listeningReading.total + breakdown.listening.total;
  const scaledReading = Math.round(rAcc * 200);
  const hasListening = lrTotal > 0;
  const scaledListening = hasListening ? Math.round((lrCorrect / lrTotal) * 200) : null;
  const scaledTotal = hasListening ? scaledReading + scaledListening : scaledReading;
  const scaledMax = hasListening ? 400 : 200;

  return {
    subject: 'japanese',
    rawCorrect: totalCorrect,
    rawTotal: totalGradable,
    accuracy: totalGradable > 0 ? Math.round((totalCorrect / totalGradable) * 100) : 0,
    scaledScore: scaledTotal,
    scaledMax,
    scaledDetails: {
      reading: scaledReading,
      listeningCombined: scaledListening,
    },
    referenceCheck: {
      correct: refCorrect,
      total: refTotal,
    },
    breakdown,
    wrongIds,
    itemResults,
  };
}

/**
 * Grade a Math Course 1 exam attempt (slot-by-slot and problem-by-problem).
 */
export function gradeMathExam(exam, userAnswers) {
  const problems = exam.problems || [];
  let totalSlots = 0;
  let correctSlots = 0;
  const wrongIds = [];
  const breakdown = {};
  const itemResults = {};

  for (const prob of problems) {
    const userSlots = userAnswers[prob.id] || {};
    let probCorrect = 0;
    const probTotal = prob.slots.length;
    const slotResults = {};

    for (const slot of prob.slots) {
      totalSlots += 1;
      const expected = normalizeMathSlot(slot.answer);
      const actual = normalizeMathSlot(userSlots[slot.label]);
      const isCorrect = actual !== '' && actual === expected;
      if (isCorrect) {
        correctSlots += 1;
        probCorrect += 1;
      }
      slotResults[slot.label] = {
        expected,
        actual,
        isCorrect,
      };
    }

    const allRight = probCorrect === probTotal;
    if (!allRight) {
      wrongIds.push(prob.id);
    }

    breakdown[prob.id] = {
      label: prob.title || prob.id,
      correct: probCorrect,
      total: probTotal,
      accuracy: probTotal > 0 ? Math.round((probCorrect / probTotal) * 100) : 0,
    };

    itemResults[prob.id] = {
      correctCount: probCorrect,
      totalSlots: probTotal,
      isCorrect: allRight,
      slotResults,
    };
  }

  const accuracy = totalSlots > 0 ? Math.round((correctSlots / totalSlots) * 100) : 0;
  const scaledScore = totalSlots > 0 ? Math.round((correctSlots / totalSlots) * 200) : 0;

  return {
    subject: 'math1',
    rawCorrect: correctSlots,
    rawTotal: totalSlots,
    accuracy,
    scaledScore,
    scaledMax: 200,
    breakdown,
    wrongIds,
    itemResults,
  };
}

export function gradeExam(exam, userAnswers) {
  if (exam.subject === 'math1') {
    return gradeMathExam(exam, userAnswers);
  }
  return gradeJapaneseExam(exam, userAnswers);
}

/**
 * Format seconds as HH:MM:SS or MM:SS.
 */
export function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

/**
 * Timer controller supporting countdown (exam mode) and count-up (practice mode).
 */
export class ExamTimer {
  constructor({ mode, durationSeconds, initialElapsed = 0, onTick, onTimeUp }) {
    this.mode = mode;
    this.durationSeconds = durationSeconds;
    this.elapsedSeconds = initialElapsed;
    this.onTick = onTick;
    this.onTimeUp = onTimeUp;
    this.paused = false;
    this._interval = null;
  }

  start() {
    this.stop();
    this._tickEmit();
    this._interval = setInterval(() => {
      if (this.paused) return;
      this.elapsedSeconds += 1;
      this._tickEmit();
      if (this.mode === 'exam' && this.elapsedSeconds >= this.durationSeconds) {
        this.stop();
        if (this.onTimeUp) this.onTimeUp();
      }
    }, 1000);
  }

  stop() {
    if (this._interval) {
      clearInterval(this._interval);
      this._interval = null;
    }
  }

  togglePause() {
    this.paused = !this.paused;
    this._tickEmit();
    return this.paused;
  }

  getDisplaySeconds() {
    if (this.mode === 'exam') {
      return Math.max(0, this.durationSeconds - this.elapsedSeconds);
    }
    return this.elapsedSeconds;
  }

  isWarning() {
    return this.mode === 'exam' && this.getDisplaySeconds() <= 300;
  }

  _tickEmit() {
    if (this.onTick) {
      this.onTick({
        elapsedSeconds: this.elapsedSeconds,
        displaySeconds: this.getDisplaySeconds(),
        formatted: formatDuration(this.getDisplaySeconds()),
        paused: this.paused,
        warning: this.isWarning(),
      });
    }
  }
}
