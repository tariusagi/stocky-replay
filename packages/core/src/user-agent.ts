export type DeviceKind = 'mobile' | 'tablet' | 'desktop' | 'unknown';

export interface UserAgentInfo {
  device: DeviceKind;
  browser: string | null;
  os: string | null;
}

/**
 * What a browser's `User-Agent` text says about the device, the browser and the system. Approximate: it is meant for counting
 * (an administrator's statistics), not for choosing what to send. An empty or missing text is `unknown`.
 */
export function parseUserAgent(ua: string | null | undefined): UserAgentInfo {
  const s = (ua ?? '').trim();
  if (!s) return { device: 'unknown', browser: null, os: null };

  // Tablets first: an iPad or an Android without "Mobile" is a tablet, and both would otherwise pass for a phone or a computer.
  const tablet = /iPad|Tablet|PlayBook|Silk\/|Kindle/i.test(s) || (/Android/i.test(s) && !/Mobile/i.test(s));
  const mobile = /iPhone|iPod|Mobi|Windows Phone/i.test(s);
  const device: DeviceKind = tablet ? 'tablet' : mobile ? 'mobile' : 'desktop';

  // Order matters: Edge, Opera and Samsung Internet also say Chrome, and all of them say Safari.
  const browser = /Edg(e|A|iOS)?\//.test(s)
    ? 'Edge'
    : /OPR\/|Opera|OPiOS\//.test(s)
      ? 'Opera'
      : /SamsungBrowser\//.test(s)
        ? 'Samsung Internet'
        : /Firefox\/|FxiOS\//.test(s)
          ? 'Firefox'
          : /Chrome\/|CriOS\//.test(s)
            ? 'Chrome'
            : /Safari\//.test(s)
              ? 'Safari'
              : null;

  const os = /Windows/.test(s)
    ? 'Windows'
    : /Android/.test(s)
      ? 'Android'
      : /iPhone|iPad|iPod/.test(s)
        ? 'iOS'
        : /Mac OS X|Macintosh/.test(s)
          ? 'macOS'
          : /CrOS/.test(s)
            ? 'ChromeOS'
            : /Linux|X11/.test(s)
              ? 'Linux'
              : null;

  return { device, browser, os };
}
