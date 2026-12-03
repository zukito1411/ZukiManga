import assert from 'node:assert/strict';
import test from 'node:test';
import { expiredAndroidReleases } from '../scripts/release-policy.mjs';

test('APK retention keeps five newest releases and protects the private signing vault', () => {
  const releases = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, tag_name: 'android-v1.0.' + (i + 1),
    draft: false, published_at: '2026-12-03T10:00:00Z' }));
  releases.push({ id: 100, tag_name: 'zukimanga-private-signing-vault-v1', draft: true },
    { id: 101, tag_name: 'android-v1.0.99', draft: true, published_at: null },
    { id: 102, tag_name: 'unrelated-release', draft: false, published_at: '2026-12-04T10:00:00Z' });
  assert.deepEqual(expiredAndroidReleases(releases).map(row => row.tag_name), ['android-v1.0.3', 'android-v1.0.2', 'android-v1.0.1']);
  assert.deepEqual(expiredAndroidReleases(releases.slice(0, 5)), []);
});
