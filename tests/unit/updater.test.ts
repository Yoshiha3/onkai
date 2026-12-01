import { describe, expect, it } from 'vitest'
import {
  canDownloadUpdate,
  compareSemver,
  createInitialUpdateState,
  findSha256SumsAsset,
  getApplyUpdateLabel,
  hasActiveUpdate,
  isAllowedReleasePageUrl,
  isAllowedUpdateUrl,
  isNewerVersion,
  isSafeAssetFileName,
  parseSha256Sums,
  resolveUpdateMode,
  selectReleaseAsset,
  SHA256_SUMS_ASSET_NAME,
  UPDATE_LATEST_RELEASE_API_URL,
  UPDATE_RELEASES_PAGE_URL,
  type GitHubReleaseAssetDto
} from '@platform/updater'

describe('updater pure utilities', () => {
  describe('compareSemver & isNewerVersion', () => {
    it('compares major, minor, patch, and v-prefixed versions', () => {
      expect(compareSemver('0.2.0', '0.3.0')).toBe(-1)
      expect(compareSemver('v0.3.0', '0.2.9')).toBe(1)
      expect(compareSemver('v1.0.0', '1.0.0')).toBe(0)
      expect(compareSemver('1.10.0', '1.2.0')).toBe(1)
    })

    it('treats stable releases as newer than prereleases of the same version', () => {
      expect(compareSemver('0.3.0-beta.1', '0.3.0')).toBe(-1)
      expect(compareSemver('0.3.0', '0.3.0-rc.1')).toBe(1)
      expect(compareSemver('0.3.0-beta.2', '0.3.0-beta.10')).toBe(-1)
      expect(compareSemver('0.3.0-alpha', '0.3.0-beta')).toBe(-1)
    })

    it('rejects malformed versions in isNewerVersion', () => {
      expect(isNewerVersion('0.2.0', 'v0.2.1')).toBe(true)
      expect(isNewerVersion('0.2.0', '0.2.0')).toBe(false)
      expect(isNewerVersion('0.2.0', '0.1.9')).toBe(false)
      expect(isNewerVersion('0.2.0', 'not-a-version')).toBe(false)
      expect(isNewerVersion('invalid', '0.3.0')).toBe(false)
    })
  })

  describe('resolveUpdateMode', () => {
    it('returns unsupported for unpackaged development builds', () => {
      expect(
        resolveUpdateMode({
          isPackaged: false,
          platform: 'darwin',
          arch: 'arm64'
        })
      ).toBe('unsupported')
    })

    it('resolves hybrid modes across macOS, Windows, and Linux', () => {
      expect(resolveUpdateMode({ isPackaged: true, platform: 'darwin', arch: 'arm64' })).toBe(
        'assisted'
      )
      expect(
        resolveUpdateMode({
          isPackaged: true,
          platform: 'darwin',
          arch: 'arm64',
          isMacAutoUpdateEnabled: true
        })
      ).toBe('auto')
      expect(
        resolveUpdateMode({
          isPackaged: true,
          platform: 'win32',
          arch: 'x64',
          isPortableWindows: false
        })
      ).toBe('auto')
      expect(
        resolveUpdateMode({
          isPackaged: true,
          platform: 'win32',
          arch: 'x64',
          isPortableWindows: true
        })
      ).toBe('assisted')
      expect(
        resolveUpdateMode({
          isPackaged: true,
          platform: 'linux',
          arch: 'x64',
          isAppImage: true
        })
      ).toBe('auto')
      expect(
        resolveUpdateMode({
          isPackaged: true,
          platform: 'linux',
          arch: 'x64',
          isAppImage: false
        })
      ).toBe('manual')
    })

    it('creates normalized initial update state', () => {
      const state = createInitialUpdateState('v0.2.0', {
        isPackaged: true,
        platform: 'darwin',
        arch: 'arm64'
      })
      expect(state).toEqual({
        currentVersion: '0.2.0',
        mode: 'assisted',
        platform: 'darwin',
        arch: 'arm64',
        status: 'idle'
      })
    })
  })

  describe('URL and filename security validation', () => {
    it('allows only HTTPS GitHub repository and release asset CDN URLs', () => {
      expect(isAllowedUpdateUrl(UPDATE_LATEST_RELEASE_API_URL)).toBe(true)
      expect(
        isAllowedUpdateUrl(
          'https://github.com/Yoshiha3/onkai/releases/download/v0.3.0/Onkai-0.3.0-mac-arm64.dmg'
        )
      ).toBe(true)
      expect(
        isAllowedUpdateUrl(
          'https://objects.githubusercontent.com/github-production-release-asset/1'
        )
      ).toBe(true)
      expect(isAllowedUpdateUrl('https://release-assets.githubusercontent.com/assets/123')).toBe(
        true
      )

      expect(isAllowedUpdateUrl('http://github.com/Yoshiha3/onkai/releases')).toBe(false)
      expect(isAllowedUpdateUrl('https://github.com/evil/repo/releases/download/v1/a.dmg')).toBe(
        false
      )
      expect(isAllowedUpdateUrl('https://api.github.com/repos/evil/onkai/releases/latest')).toBe(
        false
      )
      expect(isAllowedUpdateUrl('https://evil.example.com/Onkai.dmg')).toBe(false)
      expect(isAllowedUpdateUrl('https://user:pass@github.com/Yoshiha3/onkai/releases')).toBe(false)
      expect(isAllowedUpdateUrl('file:///Applications/Onkai.app')).toBe(false)
    })

    it('restricts release page URLs strictly to Onkai GitHub releases', () => {
      expect(isAllowedReleasePageUrl(UPDATE_RELEASES_PAGE_URL)).toBe(true)
      expect(isAllowedReleasePageUrl('https://github.com/Yoshiha3/onkai/releases/tag/v0.3.0')).toBe(
        true
      )
      expect(isAllowedReleasePageUrl('https://github.com/Yoshiha3/onkai/issues')).toBe(false)
      expect(isAllowedReleasePageUrl('https://github.com/other/onkai/releases')).toBe(false)
      expect(isAllowedReleasePageUrl('javascript:alert(1)')).toBe(false)
    })

    it('validates safe release asset filenames', () => {
      expect(isSafeAssetFileName('Onkai-0.3.0-mac-arm64.dmg')).toBe(true)
      expect(isSafeAssetFileName('Onkai-0.3.0-win-x64-portable.exe')).toBe(true)
      expect(isSafeAssetFileName('Onkai-0.3.0-linux-x64.AppImage')).toBe(true)
      expect(isSafeAssetFileName('../Onkai-0.3.0-mac-arm64.dmg')).toBe(false)
      expect(isSafeAssetFileName('dir/Onkai-0.3.0-mac-arm64.dmg')).toBe(false)
      expect(isSafeAssetFileName('Onkai-0.3.0-mac-arm64.sh')).toBe(false)
      expect(isSafeAssetFileName('evil.dmg')).toBe(false)
    })
  })

  describe('selectReleaseAsset & SHA256SUMS parsing', () => {
    const sampleAssets: GitHubReleaseAssetDto[] = [
      {
        name: 'Onkai-0.3.0-mac-arm64.dmg',
        browser_download_url:
          'https://github.com/Yoshiha3/onkai/releases/download/v0.3.0/Onkai-0.3.0-mac-arm64.dmg',
        size: 100_000_000
      },
      {
        name: 'Onkai-0.3.0-mac-x64.dmg',
        browser_download_url:
          'https://github.com/Yoshiha3/onkai/releases/download/v0.3.0/Onkai-0.3.0-mac-x64.dmg',
        size: 105_000_000
      },
      {
        name: 'Onkai-0.3.0-win-x64-setup.exe',
        browser_download_url:
          'https://github.com/Yoshiha3/onkai/releases/download/v0.3.0/Onkai-0.3.0-win-x64-setup.exe',
        size: 90_000_000
      },
      {
        name: 'Onkai-0.3.0-win-x64-portable.exe',
        browser_download_url:
          'https://github.com/Yoshiha3/onkai/releases/download/v0.3.0/Onkai-0.3.0-win-x64-portable.exe',
        size: 88_000_000
      },
      {
        name: 'Onkai-0.3.0-linux-x64.AppImage',
        browser_download_url:
          'https://github.com/Yoshiha3/onkai/releases/download/v0.3.0/Onkai-0.3.0-linux-x64.AppImage',
        size: 95_000_000
      },
      {
        name: SHA256_SUMS_ASSET_NAME,
        browser_download_url:
          'https://github.com/Yoshiha3/onkai/releases/download/v0.3.0/SHA256SUMS.txt',
        size: 512
      }
    ]

    it('selects the matching asset for each platform and architecture', () => {
      expect(selectReleaseAsset(sampleAssets, { platform: 'darwin', arch: 'arm64' })?.name).toBe(
        'Onkai-0.3.0-mac-arm64.dmg'
      )
      expect(selectReleaseAsset(sampleAssets, { platform: 'darwin', arch: 'x64' })?.name).toBe(
        'Onkai-0.3.0-mac-x64.dmg'
      )
      expect(
        selectReleaseAsset(sampleAssets, {
          platform: 'win32',
          arch: 'x64',
          isPortableWindows: true
        })?.name
      ).toBe('Onkai-0.3.0-win-x64-portable.exe')
      expect(
        selectReleaseAsset(sampleAssets, {
          platform: 'win32',
          arch: 'x64',
          isPortableWindows: false
        })?.name
      ).toBe('Onkai-0.3.0-win-x64-setup.exe')
      expect(selectReleaseAsset(sampleAssets, { platform: 'linux', arch: 'x64' })?.name).toBe(
        'Onkai-0.3.0-linux-x64.AppImage'
      )
      expect(selectReleaseAsset(sampleAssets, { platform: 'linux', arch: 'arm64' })).toBeNull()
    })

    it('ignores assets with untrusted download URLs', () => {
      const spoofed: GitHubReleaseAssetDto[] = [
        {
          name: 'Onkai-0.3.0-mac-arm64.dmg',
          browser_download_url: 'https://evil.example.com/Onkai-0.3.0-mac-arm64.dmg'
        }
      ]
      expect(selectReleaseAsset(spoofed, { platform: 'darwin', arch: 'arm64' })).toBeNull()
    })

    it('finds SHA256SUMS.txt asset and parses checksum lines', () => {
      expect(findSha256SumsAsset(sampleAssets)?.name).toBe(SHA256_SUMS_ASSET_NAME)

      const hashA = 'a'.repeat(64)
      const hashB = 'B'.repeat(64)
      const parsed = parseSha256Sums(
        `${hashA}  Onkai-0.3.0-mac-arm64.dmg\n${hashB} *./Onkai-0.3.0-win-x64-portable.exe\ninvalid line\n`
      )
      expect(parsed.get('Onkai-0.3.0-mac-arm64.dmg')).toBe(hashA)
      expect(parsed.get('Onkai-0.3.0-win-x64-portable.exe')).toBe('b'.repeat(64))
      expect(parsed.size).toBe(2)
    })

    it('derives shared UI update flags, labels, uppercase V semver, and rejects explicit URL ports', () => {
      expect(compareSemver('V0.3.0', '0.2.9')).toBe(1)
      expect(isAllowedUpdateUrl('https://github.com:8443/Yoshiha3/onkai/releases')).toBe(false)
      expect(hasActiveUpdate({ status: 'downloading' })).toBe(true)
      expect(hasActiveUpdate({ status: 'up-to-date' })).toBe(false)
      expect(canDownloadUpdate({ mode: 'assisted', assetName: 'Onkai.dmg' })).toBe(true)
      expect(canDownloadUpdate({ mode: 'assisted' })).toBe(false)
      expect(getApplyUpdateLabel({ mode: 'assisted', platform: 'win32' }, { compact: true })).toBe(
        'フォルダを開く'
      )
      expect(getApplyUpdateLabel({ mode: 'assisted', platform: 'darwin' })).toContain('.dmg')
    })
  })
})
