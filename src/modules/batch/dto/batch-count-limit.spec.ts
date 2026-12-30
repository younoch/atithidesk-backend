import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { toFieldErrors } from '@/common/errors/validation-exception.factory';
import { ErrorCode } from '@/common/errors/error-codes';
import { BATCH_COUNT_MAX } from '../batch.constants';
import { CreateBatchDto } from './create-batch.dto';
import { UpdateBatchDto } from './update-batch.dto';

const createBase = {
  source: 'Vannamei',
  startedAt: '2026-12-01T00:00:00.000Z',
  initialCount: 100,
  initialStage: 'nauplius',
  tankIds: ['6f1c2a1e-0000-4000-8000-0000000000e1'],
};

const updateBase = {
  expectedUpdatedAt: '2026-12-02T00:00:00.000Z',
};

async function fieldErrors(dto: object, Cls: new () => object) {
  const errors = await validate(plainToInstance(Cls, dto));
  return toFieldErrors(errors);
}

describe('batch count limit', () => {
  it.each([
    ['create', CreateBatchDto, createBase],
    ['update', UpdateBatchDto, updateBase],
  ])('%s initialCount above the maximum is out_of_range', async (_n, Cls, base) => {
    const errors = await fieldErrors(
      { ...base, initialCount: BATCH_COUNT_MAX + 1 },
      Cls,
    );
    expect(errors).toContainEqual({
      field: 'initialCount',
      code: ErrorCode.OUT_OF_RANGE,
      params: { max: BATCH_COUNT_MAX },
    });
  });

  it.each([
    ['create', CreateBatchDto, createBase],
    ['update', UpdateBatchDto, updateBase],
  ])('%s initialCount at the maximum passes', async (_n, Cls, base) => {
    const errors = await fieldErrors(
      { ...base, initialCount: BATCH_COUNT_MAX },
      Cls,
    );
    expect(errors.filter((e) => e.field === 'initialCount')).toEqual([]);
  });
});
