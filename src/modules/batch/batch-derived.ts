// The rows the derived values need; the repository selects exactly these.
export interface BatchDerivedEvent {
  id: string;
  type: string;
  occurredAt: Date;
  createdAt: Date;
  payload: unknown;
}

export interface BatchDerivedValues {
  currentStage: string;
  currentCount: number;
  soldCount: number;
  survivalPercent: number;
}

// Latest event of a kind: occurredAt, ties by createdAt, then id so the
// answer is deterministic.
function byRecency(a: BatchDerivedEvent, b: BatchDerivedEvent): number {
  return (
    a.occurredAt.getTime() - b.occurredAt.getTime() ||
    a.createdAt.getTime() - b.createdAt.getTime() ||
    a.id.localeCompare(b.id)
  );
}

function payloadCount(payload: unknown): number {
  const count = (payload as { count?: unknown } | null)?.count;
  return typeof count === 'number' ? count : 0;
}

function payloadStage(payload: unknown): string | null {
  const stage = (payload as { stage?: unknown } | null)?.stage;
  return typeof stage === 'string' ? stage : null;
}

// progress.md → Production batches → Derived values. Only live (non-deleted)
// events reach this function; the caller filters them out.
export function deriveBatchValues(
  initial: { initialCount: number; initialStage: string },
  events: BatchDerivedEvent[],
): BatchDerivedValues {
  const latestStageChange = events
    .filter((event) => event.type === 'stage_change')
    .sort(byRecency)
    .at(-1);
  const latestCountUpdate = events
    .filter((event) => event.type === 'count_update')
    .sort(byRecency)
    .at(-1);
  const sales = events.filter((event) => event.type === 'sale');

  const soldCount = sales.reduce(
    (total, event) => total + payloadCount(event.payload),
    0,
  );

  let currentCount: number;
  if (latestCountUpdate) {
    const soldAfter = sales
      .filter(
        (event) =>
          event.occurredAt.getTime() > latestCountUpdate.occurredAt.getTime(),
      )
      .reduce((total, event) => total + payloadCount(event.payload), 0);
    currentCount = Math.max(
      0,
      payloadCount(latestCountUpdate.payload) - soldAfter,
    );
  } else {
    currentCount = Math.max(0, initial.initialCount - soldCount);
  }

  const survivalPercent =
    Math.round(
      ((currentCount + soldCount) / initial.initialCount) * 1000,
    ) / 10;

  return {
    currentStage:
      (latestStageChange && payloadStage(latestStageChange.payload)) ||
      initial.initialStage,
    currentCount,
    soldCount,
    survivalPercent,
  };
}
