import { deriveBatchValues, type BatchDerivedEvent } from './batch-derived';

const d = (iso: string) => new Date(iso);

let seq = 0;
function event(
  type: string,
  occurredAt: string,
  payload: unknown,
  createdAt = occurredAt,
): BatchDerivedEvent {
  seq += 1;
  return {
    id: `e-${seq}`,
    type,
    occurredAt: d(occurredAt),
    createdAt: d(createdAt),
    payload,
  };
}

const initial = { initialCount: 1000, initialStage: 'nauplius' };

describe('deriveBatchValues', () => {
  it('returns the initial values when there are no events', () => {
    expect(deriveBatchValues(initial, [])).toEqual({
      currentStage: 'nauplius',
      currentCount: 1000,
      soldCount: 0,
      survivalPercent: 100,
    });
  });

  it('takes the latest stage_change by occurredAt', () => {
    const values = deriveBatchValues(initial, [
      event('stage_change', '2026-12-05T00:00:00.000Z', { stage: 'zoea' }),
      event('stage_change', '2026-12-08T00:00:00.000Z', { stage: 'mysis' }),
    ]);
    expect(values.currentStage).toBe('mysis');
  });

  it('breaks occurredAt ties by createdAt', () => {
    const values = deriveBatchValues(initial, [
      event(
        'stage_change',
        '2026-12-05T00:00:00.000Z',
        { stage: 'zoea' },
        '2026-12-05T01:00:00.000Z',
      ),
      event(
        'stage_change',
        '2026-12-05T00:00:00.000Z',
        { stage: 'mysis' },
        '2026-12-05T02:00:00.000Z',
      ),
    ]);
    expect(values.currentStage).toBe('mysis');
  });

  it('subtracts only sales strictly after the latest count_update', () => {
    const values = deriveBatchValues(initial, [
      event('count_update', '2026-12-05T00:00:00.000Z', {
        count: 800,
        method: 'sample',
      }),
      event('sale', '2026-12-06T00:00:00.000Z', { count: 100 }),
      event('sale', '2026-12-04T00:00:00.000Z', { count: 50 }),
    ]);
    // 800 - 100 (the earlier sale predates the count); soldCount counts all.
    expect(values.currentCount).toBe(700);
    expect(values.soldCount).toBe(150);
    expect(values.survivalPercent).toBe(85);
  });

  it('a sale at the same occurredAt as the count_update is not subtracted', () => {
    const values = deriveBatchValues(initial, [
      event('count_update', '2026-12-05T00:00:00.000Z', {
        count: 800,
        method: 'sample',
      }),
      event('sale', '2026-12-05T00:00:00.000Z', { count: 100 }),
    ]);
    expect(values.currentCount).toBe(800);
    expect(values.soldCount).toBe(100);
  });

  it('without a count_update, currentCount is initialCount minus all sales', () => {
    const values = deriveBatchValues(initial, [
      event('sale', '2026-12-06T00:00:00.000Z', { count: 100 }),
      event('sale', '2026-12-07T00:00:00.000Z', { count: 250, buyer: 'X' }),
    ]);
    expect(values.currentCount).toBe(650);
    expect(values.soldCount).toBe(350);
    expect(values.survivalPercent).toBe(100);
  });

  it('never goes below zero', () => {
    const values = deriveBatchValues(initial, [
      event('count_update', '2026-12-05T00:00:00.000Z', {
        count: 10,
        method: 'estimate',
      }),
      event('sale', '2026-12-06T00:00:00.000Z', { count: 500 }),
    ]);
    expect(values.currentCount).toBe(0);
    expect(values.soldCount).toBe(500);
    expect(values.survivalPercent).toBe(50);
  });

  it('survivalPercent may exceed 100 and keeps one decimal', () => {
    const values = deriveBatchValues(
      { initialCount: 300, initialStage: 'zoea' },
      [
        event('count_update', '2026-12-05T00:00:00.000Z', {
          count: 400,
          method: 'harvest',
        }),
      ],
    );
    expect(values.survivalPercent).toBe(133.3);
  });

  it('ignores event types that do not feed the derived values', () => {
    const values = deriveBatchValues(initial, [
      event('note', '2026-12-05T00:00:00.000Z', { text: 'hi' }),
    ]);
    expect(values).toEqual({
      currentStage: 'nauplius',
      currentCount: 1000,
      soldCount: 0,
      survivalPercent: 100,
    });
  });
});
