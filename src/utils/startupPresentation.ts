export interface StartupIssue {
  stage: string;
  message: string;
}
export interface StartupSnapshot {
  status: 'loading' | 'ready' | 'error';
  showPreparing: boolean;
  error: StartupIssue | null;
  issues: StartupIssue[];
}

const issueFrom = (stage: string, error: unknown): StartupIssue => ({
  stage,
  message: error instanceof Error ? error.message : String(error),
});

/** Presentation only: it never marks the underlying store/database initialized. */
export class StartupPresentation {
  private startedAt = Date.now();
  private status: StartupSnapshot['status'] = 'loading';
  private error: StartupIssue | null = null;
  private issues: StartupIssue[] = [];

  begin(now: number): void {
    this.startedAt = now;
    this.status = 'loading';
    this.error = null;
    this.issues = [];
  }
  complete(): void {
    this.status = 'ready';
  }
  fail(stage: string, error: unknown): void {
    this.status = 'error';
    this.error = issueFrom(stage, error);
  }
  addIssue(stage: string, error: unknown): void {
    this.issues = [...this.issues, issueFrom(stage, error)];
  }
  clearIssues(): void {
    this.issues = [];
  }
  snapshot(now: number): StartupSnapshot {
    return {
      status: this.status,
      showPreparing: this.status === 'loading' && now - this.startedAt >= 600,
      error: this.error,
      issues: [...this.issues],
    };
  }
}

interface StartupStep {
  label: string;
  critical: boolean;
  run: () => Promise<unknown>;
}
interface StartupCallbacks {
  optionalOnly?: boolean;
  now?: () => number;
  isActive?: () => boolean;
  onReady: () => void;
  onIssue?: (issue: StartupIssue) => void;
  onTiming?: (timing: { stage: string; durationMs: number; ok: boolean }) => void;
}

/** Keeps the original task order, while optional failures cannot hide a usable ledger. */
export async function runStartupSequence(
  steps: StartupStep[],
  callbacks: StartupCallbacks
): Promise<void> {
  if (callbacks.optionalOnly) steps = steps.filter((step) => !step.critical);
  const now = callbacks.now ?? Date.now;
  const lastCore = steps.reduce((last, step, index) => (step.critical ? index : last), -1);
  for (let index = 0; index < steps.length; index++) {
    if (callbacks.isActive?.() === false) return;
    const step = steps[index];
    const startedAt = now();
    try {
      await step.run();
      callbacks.onTiming?.({
        stage: step.label,
        durationMs: Math.max(0, now() - startedAt),
        ok: true,
      });
    } catch (error) {
      callbacks.onTiming?.({
        stage: step.label,
        durationMs: Math.max(0, now() - startedAt),
        ok: false,
      });
      const issue = issueFrom(step.label, error);
      if (step.critical) throw Object.assign(new Error(issue.message), { stage: issue.stage });
      callbacks.onIssue?.(issue);
    }
    if (callbacks.isActive?.() === false) return;
    if (index === lastCore) callbacks.onReady();
  }
  if (lastCore === -1) callbacks.onReady();
}
