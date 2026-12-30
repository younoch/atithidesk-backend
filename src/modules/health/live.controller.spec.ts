import { LiveController } from './live.controller';

describe('LiveController', () => {
  it('answers ok and needs no provider at all', () => {
    const controller = new LiveController();
    expect(controller.live()).toEqual({ status: 'ok' });
  });
});
