// A short "Browser on OS" label derived from the User-Agent header, used as
// the session deviceName when the client does not send one.
const BROWSERS: ReadonlyArray<readonly [RegExp, string]> = [
  [/Edg(e|A|iOS)?\//, 'Edge'],
  [/OPR\/|Opera/, 'Opera'],
  [/Firefox\/|FxiOS/, 'Firefox'],
  [/Chrome\/|Chromium\/|CriOS/, 'Chrome'],
  [/Safari\//, 'Safari'],
];

const OSES: ReadonlyArray<readonly [RegExp, string]> = [
  [/Windows/, 'Windows'],
  [/Android/, 'Android'],
  [/iPhone|iPad|iPod/, 'iOS'],
  [/Mac OS X|Macintosh/, 'macOS'],
  [/Linux|X11/, 'Linux'],
];

export function deviceLabelFromUserAgent(
  userAgent: string | null | undefined,
): string {
  if (!userAgent) {
    return 'Unknown device';
  }
  const browser = BROWSERS.find(([pattern]) => pattern.test(userAgent))?.[1];
  const os = OSES.find(([pattern]) => pattern.test(userAgent))?.[1];
  if (!browser && !os) {
    return 'Unknown device';
  }
  return [browser, os].filter(Boolean).join(' on ');
}
