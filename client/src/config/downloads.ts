/**
 * Pinned download URLs for the latest CI-built releases.
 * Update these when a new build is promoted (CI run number → new tag).
 *
 * Files live on GitHub Releases — direct CDN URLs, no intermediate page.
 * GitHub serves them with Content-Disposition: attachment so browsers
 * download immediately.  The `download` attribute on <a> provides a
 * friendly filename hint (ignored for cross-origin by spec, but the
 * Content-Disposition header on GitHub's CDN handles it correctly).
 *
 * HOW TO UPDATE:
 *   1. Push to master → CI builds and creates a new GitHub Release tag.
 *   2. Copy the browser_download_url from the release assets.
 *   3. Update the entry below and bump version/build/built.
 */

export interface PlatformDownload {
  version: string   // semver from package.json  e.g. "1.0.0"
  build: string     // CI run tag                e.g. "v36"
  size: string      // human-readable size       e.g. "5.6 MB"
  built: string     // display date              e.g. "23 Dec 2026"
  url: string       // direct download URL
  filename: string  // suggested save-as filename
}

const REPO = 'MoshayM/ProqrIQ'
const BASE = `https://github.com/${REPO}/releases/download`

export const DOWNLOADS: Record<'android' | 'ios' | 'windows', PlatformDownload> = {
  android: {
    version: '1.0.0',
    build:   'v36',
    size:    '5.6 MB',
    built:   '23 Dec 2026',
    url:      `${BASE}/android-v36/ProqrIQ-1.0.0-debug.apk`,
    filename: 'ProqrIQ-v36.apk',
  },
  ios: {
    version: '1.0.0',
    build:   'v32',
    size:    '2.8 MB',
    built:   '23 Dec 2026',
    url:      `${BASE}/ios-v32/ProqrIQ.ipa`,
    filename: 'ProqrIQ-v32.ipa',
  },
  windows: {
    version: '1.0.0',
    build:   'v8',
    size:    '1.8 MB',
    built:   '23 Dec 2026',
    url:      `${BASE}/windows-v8/ProqrIQ-1.0.0-windows-setup.exe`,
    filename: 'ProqrIQ-v8-setup.exe',
  },
}

export const GH_RELEASES_PAGE = `https://github.com/${REPO}/releases`
export const GH_API_RELEASES  = `https://api.github.com/repos/${REPO}/releases?per_page=20`
