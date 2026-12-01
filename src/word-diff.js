// Word marks inside a diff block: a - line and the + line it pairs with are compared word by word, so the reader sees which
// few words changed in a long line. src/diff.js pairs the lines and draws the marks.

// A word, a run of spaces, or one other character. Han and kana text has no spaces, so each of those characters is a word.
const CJK = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}';
const TOKEN = new RegExp(`[${CJK}]|(?:(?![${CJK}])[\\p{L}\\p{M}\\p{N}_])+|\\s+|[^\\s\\p{L}\\p{M}\\p{N}_]`, 'gu');
// Above this many token pairs the lines are not compared and stay whole. A 400-character line has about 150 tokens.
const MAX_TOKEN_PAIRS = 250_000;
// Two lines that share less than this part of their text (spaces not counted) are a rewrite, not an edit, and stay whole.
const MIN_SHARED = 0.5;

const nonSpaceLength = (text) => text.replace(/\s+/g, '').length;

// The longest common subsequence of two token lists, walked from the start: [['same' | 'del' | 'ins', token]].
function tokenSteps(a, b) {
  const width = b.length + 1;
  const common = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      common[i * width + j] = a[i] === b[j] ? common[(i + 1) * width + j + 1] + 1 : Math.max(common[(i + 1) * width + j], common[i * width + j + 1]);
    }
  }
  const steps = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      steps.push(['same', a[i]]);
      i++;
      j++;
    } else if (j < b.length && (i === a.length || common[i * width + j + 1] >= common[(i + 1) * width + j])) steps.push(['ins', b[j++]]);
    else steps.push(['del', a[i++]]);
  }
  return steps;
}

// Groups the steps into parts: { text } for shared text, { del, ins } for a change. Spaces alone between two changes join them,
// so "Undo on save" → "UNDO in SETTINGS" is one change, not three.
function partsOf(steps) {
  const runs = [];
  for (const [kind, token] of steps) {
    const last = runs[runs.length - 1];
    const same = kind === 'same';
    if (last && (last.text !== undefined) === same) {
      runs[runs.length - 1] = same ? { text: last.text + token } : { ...last, [kind]: last[kind] + token };
    } else {
      runs.push(same ? { text: token } : { del: '', ins: '', [kind]: token });
    }
  }
  return runs.reduce((parts, run, k) => {
    const prev = parts[parts.length - 1];
    const joinsNext = prev?.del !== undefined && run.text !== undefined && /^\s+$/.test(run.text) && runs[k + 1]?.del !== undefined;
    if (joinsNext) return [...parts.slice(0, -1), { del: prev.del + run.text, ins: prev.ins + run.text }];
    if (prev?.del !== undefined && run.del !== undefined) return [...parts.slice(0, -1), { del: prev.del + run.del, ins: prev.ins + run.ins }];
    return [...parts, run];
  }, []);
}

// The word changes from one line to the other (diff markers cut off), or null when the lines are too different or too long to
// compare. Returns parts in line order: { text } for shared text and { del, ins } for a change (either side can be '').
export function wordDiff(before, after) {
  const a = before.match(TOKEN) ?? [];
  const b = after.match(TOKEN) ?? [];
  if (a.length * b.length > MAX_TOKEN_PAIRS) return null;
  const parts = partsOf(tokenSteps(a, b));
  const shared = parts.reduce((n, p) => n + (p.text === undefined ? 0 : nonSpaceLength(p.text)), 0);
  const total = nonSpaceLength(before) + nonSpaceLength(after);
  return total > 0 && (2 * shared) / total < MIN_SHARED ? null : parts;
}
