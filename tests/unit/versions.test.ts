import { describe, expect, it } from 'vitest'
import { createDemoProject, createEmptyProject } from '@core/demoProject'
import {
  countVersionNotes,
  createDuplicatedVersion,
  DEFAULT_VERSION_ID,
  deleteProjectVersion,
  ensureProjectVersions,
  getActiveVersion,
  getNextVersionName,
  projectFromVersion,
  renameProjectVersion,
  switchProjectVersion,
  syncActiveVersion
} from '@core/versions'

describe('core/versions', () => {
  it('initializes a legacy project without versions into version 1', () => {
    const empty = createEmptyProject()
    const normalized = ensureProjectVersions(empty, 1_700_000_000_000)

    expect(normalized.activeVersionId).toBe(DEFAULT_VERSION_ID)
    expect(normalized.versions).toHaveLength(1)
    expect(normalized.versions[0]).toMatchObject({
      id: DEFAULT_VERSION_ID,
      name: 'バージョン 1',
      updatedAtMs: 1_700_000_000_000,
      bpm: empty.bpm,
      bars: empty.bars,
      loopEnabled: empty.loopEnabled
    })
    expect(getActiveVersion(normalized).id).toBe(DEFAULT_VERSION_ID)
  })

  it('syncs edits on the active version and updates its timestamp without mutating other versions', () => {
    const base = ensureProjectVersions(createEmptyProject(), 1_000)
    const branched = createDuplicatedVersion(base, {
      id: 'ver-2',
      name: 'バージョン 2',
      nowMs: 2_000
    })!
    expect(branched.activeVersionId).toBe('ver-2')
    expect(branched.versions).toHaveLength(2)

    const edited = syncActiveVersion({ ...branched, bpm: 145, bars: 8 }, 3_500)
    expect(edited.bpm).toBe(145)
    expect(edited.bars).toBe(8)
    expect(edited.versions.find((v) => v.id === 'ver-2')).toMatchObject({
      bpm: 145,
      bars: 8,
      updatedAtMs: 3_500
    })
    // Version 1 remains untouched
    expect(edited.versions.find((v) => v.id === DEFAULT_VERSION_ID)).toMatchObject({
      bpm: 120,
      bars: 4,
      updatedAtMs: 1_000
    })
  })

  it('computes sequential next version names without collisions', () => {
    const base = ensureProjectVersions(createEmptyProject(), 1_000)
    expect(getNextVersionName(base.versions)).toBe('バージョン 2')

    const v2 = createDuplicatedVersion(base, { id: 'ver-2', name: 'バージョン 2', nowMs: 2_000 })!
    expect(getNextVersionName(v2.versions)).toBe('バージョン 3')

    // Even if version 2 is renamed or deleted after creating version 4, next name stays monotonic
    const v4 = createDuplicatedVersion(v2, { id: 'ver-4', name: 'バージョン 4', nowMs: 3_000 })!
    expect(getNextVersionName(v4.versions)).toBe('バージョン 5')
  })

  it('switches between versions cleanly with isolated cloned tracks and notes', () => {
    const demo = ensureProjectVersions(createDemoProject(), 1_000)
    const v2 = createDuplicatedVersion(demo, { id: 'ver-2', name: 'サビ案', nowMs: 2_000 })!

    // Mutate v2 heavily
    const editedV2 = syncActiveVersion(
      {
        ...v2,
        bpm: 160,
        tracks: v2.tracks.slice(0, 1)
      },
      2_500
    )

    const backToV1 = switchProjectVersion(editedV2, DEFAULT_VERSION_ID)!
    expect(backToV1.activeVersionId).toBe(DEFAULT_VERSION_ID)
    expect(backToV1.bpm).toBe(112)
    expect(backToV1.tracks).toHaveLength(3)

    // Switching to already active or unknown id returns null
    expect(switchProjectVersion(backToV1, DEFAULT_VERSION_ID)).toBeNull()
    expect(switchProjectVersion(backToV1, 'missing-id')).toBeNull()

    // Switching back to v2 restores v2 edits
    const backToV2 = switchProjectVersion(backToV1, 'ver-2')!
    expect(backToV2.bpm).toBe(160)
    expect(backToV2.tracks).toHaveLength(1)
  })

  it('renames versions without changing updatedAtMs and rejects blank names', () => {
    const base = ensureProjectVersions(createEmptyProject(), 1_000)
    expect(renameProjectVersion(base, DEFAULT_VERSION_ID, '   ')).toBeNull()
    expect(renameProjectVersion(base, DEFAULT_VERSION_ID, 'バージョン 1')).toBeNull()

    const renamed = renameProjectVersion(base, DEFAULT_VERSION_ID, '  サビ前  ')!
    expect(renamed.versions[0].name).toBe('サビ前')
    expect(renamed.versions[0].updatedAtMs).toBe(1_000)
  })

  it('prevents deleting the active version or the last remaining version, and deletes inactive ones', () => {
    const base = ensureProjectVersions(createEmptyProject(), 1_000)
    expect(deleteProjectVersion(base, DEFAULT_VERSION_ID)).toBeNull()

    const withV2 = createDuplicatedVersion(base, {
      id: 'ver-2',
      name: 'バージョン 2',
      nowMs: 2_000
    })!
    // Cannot delete active version (ver-2)
    expect(deleteProjectVersion(withV2, 'ver-2')).toBeNull()

    // Can delete inactive version (version-1)
    const afterDelete = deleteProjectVersion(withV2, DEFAULT_VERSION_ID)!
    expect(afterDelete.versions).toHaveLength(1)
    expect(afterDelete.versions[0].id).toBe('ver-2')
    expect(afterDelete.activeVersionId).toBe('ver-2')
  })

  it('builds a non-looping preview project and counts total notes across tracks', () => {
    const demo = ensureProjectVersions(createDemoProject(), 1_000)
    const v1 = getActiveVersion(demo)
    const preview = projectFromVersion(demo.title, v1)

    expect(preview.title).toBe(demo.title)
    expect(preview.bpm).toBe(v1.bpm)
    expect(preview.loopEnabled).toBe(false)
    expect(preview.tracks).toEqual(v1.tracks)
    expect(countVersionNotes(v1)).toBeGreaterThan(0)
  })

  it('uses structural sharing in ensureProjectVersions, syncActiveVersion, and getActiveVersion without deep cloning notes', () => {
    const demo = ensureProjectVersions(createDemoProject(), 1_000)

    // Already-normalized project is returned as-is
    expect(ensureProjectVersions(demo)).toBe(demo)
    expect(getActiveVersion(demo)).toBe(demo.versions[0])

    // Syncing an edit reuses untouched track and note references
    const edited = syncActiveVersion({ ...demo, bpm: 130 }, 2_000)
    expect(edited.tracks).toBe(demo.tracks)
    expect(edited.versions[0].tracks).toBe(demo.tracks)
    expect(edited.versions[0].tracks[0].notes).toBe(demo.tracks[0].notes)
  })
})
