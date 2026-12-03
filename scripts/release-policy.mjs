import { pathToFileURL } from 'node:url';

export function expiredAndroidReleases(releases) {
  return releases.filter(release => !release.draft && /^android-v\d+\.\d+\.\d+$/.test(release.tag_name) && release.published_at)
    .sort((a, b) => b.published_at.localeCompare(a.published_at) || b.id - a.id).slice(5);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  const pages = JSON.parse(input);
  const releases = pages.flat();
  const current = releases.find(release => release.tag_name === process.argv[2] && !release.draft && release.assets?.some(asset => asset.name.endsWith('.apk') && asset.size > 0));
  if (!current) throw new Error('The new APK must be published successfully before pruning releases.');
  for (const release of expiredAndroidReleases(releases)) console.log(release.tag_name);
}
