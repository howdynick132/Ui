/** ~English / code-ish text: rough chars per token for rate hints (not exact). */
const CHARS_PER_TOKEN_EST = 3.6;
/** Allow high-speed models (e.g. 230+ t/s) through to the UI; was 220 and hid real peaks. */
const MAX_TPS = 512;

/**
 * Rolling estimate of reasoning-token rate from streamed thinking text and optional Ollama `eval_count`.
 */
export class ThinkingRateEstimator {
  private lastEmitLen = 0;
  private lastEmitAt = Date.now();
  private prevEval: number | null = null;
  private prevEvalAt = Date.now();
  private smoothed = 0;

  onEmit(accumLen: number, now: number, evalCount?: number | null): number {
    const dLen = accumLen - this.lastEmitLen;
    const dt = (now - this.lastEmitAt) / 1000;
    if (dt >= 0.045 && dLen > 0) {
      const cps = dLen / dt;
      const estTps = Math.min(cps / CHARS_PER_TOKEN_EST, MAX_TPS);
      const alpha = Math.min(0.78, 0.3 + estTps / 420);
      this.smoothed =
        this.smoothed <= 0 ? estTps : this.smoothed * (1 - alpha) + estTps * alpha;
    }
    this.lastEmitLen = accumLen;
    this.lastEmitAt = now;

    if (typeof evalCount === "number" && Number.isFinite(evalCount) && evalCount >= 0) {
      if (this.prevEval !== null && evalCount > this.prevEval) {
        const edt = (now - this.prevEvalAt) / 1000;
        if (edt >= 0.025) {
          const tps = Math.min((evalCount - this.prevEval) / edt, MAX_TPS);
          const alpha = Math.min(0.82, 0.38 + tps / 400);
          this.smoothed =
            this.smoothed <= 0 ? tps : this.smoothed * (1 - alpha) + tps * alpha;
        }
      }
      this.prevEval = evalCount;
      this.prevEvalAt = now;
    }

    return Math.max(0, this.smoothed);
  }
}
