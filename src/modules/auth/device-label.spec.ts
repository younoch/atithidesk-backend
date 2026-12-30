import { deviceLabelFromUserAgent } from './device-label';

describe('deviceLabelFromUserAgent', () => {
  it('labels a desktop Chrome on Windows', () => {
    expect(
      deviceLabelFromUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
          '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      ),
    ).toBe('Chrome on Windows');
  });

  it('labels Edge before Chrome because Edge UAs contain Chrome', () => {
    expect(
      deviceLabelFromUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
          '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0',
      ),
    ).toBe('Edge on Windows');
  });

  it('labels Firefox on macOS', () => {
    expect(
      deviceLabelFromUserAgent(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:121.0) ' +
          'Gecko/20100101 Firefox/121.0',
      ),
    ).toBe('Firefox on macOS');
  });

  it('labels Safari on iOS', () => {
    expect(
      deviceLabelFromUserAgent(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) ' +
          'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 ' +
          'Mobile/15E148 Safari/604.1',
      ),
    ).toBe('Safari on iOS');
  });

  it('labels Chrome on Android', () => {
    expect(
      deviceLabelFromUserAgent(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 ' +
          '(KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
      ),
    ).toBe('Chrome on Android');
  });

  it('labels a browser alone when the OS does not match', () => {
    expect(
      deviceLabelFromUserAgent('Mozilla/5.0 Firefox/121.0'),
    ).toBe('Firefox');
  });

  it('returns Unknown device for an unrecognized or missing header', () => {
    expect(deviceLabelFromUserAgent('curl/8.5.0')).toBe('Unknown device');
    expect(deviceLabelFromUserAgent('')).toBe('Unknown device');
    expect(deviceLabelFromUserAgent(undefined)).toBe('Unknown device');
    expect(deviceLabelFromUserAgent(null)).toBe('Unknown device');
  });
});
