/**
 * Lightweight repetition detection for streamed model output (thinking + answer).
 * Bounded memory; safe to call on every chunk.
 */

const MIN_LINE_LEN = 14;
/** Same trimmed line repeated this many times in a row → stuck. */
const SAME_LINE_STREAK = 5;
const MAX_LINE_BUFFER = 96;
const CYCLE_MIN_LINES = 2;
const CYCLE_MAX_LINES = 10;
const CYCLE_REPEATS = 3;

const TAIL_UNIT_MIN = 48;
const TAIL_UNIT_MAX = 560;
const TAIL_STRIDE = 24;

export class StreamRepetitionDetector {
  private partial = "";
  private lineBuf: string[] = [];
  private sameRunKey: string | null = null;
  private sameRunCount = 0;

  /** Append a raw delta fragment; returns true if a repetition loop is detected. */
  feed(fragment: string): boolean {
    if (!fragment) return false;
    this.partial += fragment;
    const parts = this.partial.split(/\r?\n/);
    this.partial = parts.pop() ?? "";
    for (const raw of parts) {
      if (this.onCompleteLine(raw)) return true;
    }
    return false;
  }

  private onCompleteLine(raw: string): boolean {
    const line = raw.trim();
    if (line.length < MIN_LINE_LEN) {
      this.sameRunKey = null;
      this.sameRunCount = 0;
      return false;
    }
    if (line === this.sameRunKey) {
      this.sameRunCount += 1;
      if (this.sameRunCount >= SAME_LINE_STREAK) return true;
    } else {
      this.sameRunKey = line;
      this.sameRunCount = 1;
    }
    this.lineBuf.push(line);
    if (this.lineBuf.length > MAX_LINE_BUFFER) this.lineBuf.shift();
    return this.detectLineCycle();
  }

  private detectLineCycle(): boolean {
    const n = this.lineBuf.length;
    const maxLen = Math.min(CYCLE_MAX_LINES, Math.floor(n / CYCLE_REPEATS));
    if (maxLen < CYCLE_MIN_LINES) return false;
    for (let len = CYCLE_MIN_LINES; len <= maxLen; len++) {
      const start = n - len * CYCLE_REPEATS;
      if (start < 0) continue;
      let ok = true;
      for (let rep = 0; rep < CYCLE_REPEATS - 1; rep++) {
        for (let i = 0; i < len; i++) {
          if (this.lineBuf[start + rep * len + i] !== this.lineBuf[start + (rep + 1) * len + i]) {
            ok = false;
            break;
          }
        }
        if (!ok) break;
      }
      if (ok) return true;
    }
    return false;
  }
}

/**
 * Detect `XXX` tail pattern when the model streams long spans without newlines.
 * O(stride × range); call only occasionally (e.g. every ~500 chars).
 */
export function detectTailTripletRepeat(s: string): boolean {
  if (s.length < TAIL_UNIT_MIN * CYCLE_REPEATS) return false;
  const maxScan = Math.min(s.length, TAIL_UNIT_MAX * CYCLE_REPEATS + 400);
  const tail = s.slice(-maxScan);
  for (let len = Math.min(TAIL_UNIT_MAX, Math.floor(tail.length / CYCLE_REPEATS)); len >= TAIL_UNIT_MIN; len -= TAIL_STRIDE) {
    const a = tail.slice(-len);
    const b = tail.slice(-2 * len, -len);
    const c = tail.slice(-3 * len, -2 * len);
    if (a.length !== len || b.length !== len || c.length !== len) continue;
    if (a === b && b === c && a.trim().length > 12) return true;
  }
  return false;
}

export const REPETITION_TAIL_CHECK_INTERVAL = 480;
