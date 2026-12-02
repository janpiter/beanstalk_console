import metadata from '../package.json' with { type: 'json' };

const currentVersion = metadata.version;
const repository = 'janpiter/beanstalk_console';
const latestRelease = 'https://api.github.com/repos/' + repository + '/releases/latest';
const cacheDuration = 6 * 60 * 60 * 1000;
const retryDelay = 15 * 60 * 1000;
const versionPattern = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[\w.-]+)?(?:\+[\w.-]+)?$/;

function releaseUpdate(release) {
  const tag = release?.tag_name;
  if (release?.draft || release?.prerelease || typeof tag !== 'string') return null;
  const latest = versionPattern.exec(tag);
  const installed = versionPattern.exec(currentVersion);
  if (!latest || !installed || latest[4]) return null;

  let comparison = 0;
  for (let part = 1; part <= 3; part++) {
    const next = BigInt(latest[part]);
    const prior = BigInt(installed[part]);
    if (next === prior) continue;
    comparison = next > prior ? 1 : -1;
    break;
  }
  if (comparison < 0 || (comparison === 0 && !installed[4])) return null;
  return {
    version: latest.slice(1, 4).join('.'),
    releaseUrl: 'https://github.com/' + repository + '/releases/tag/' + encodeURIComponent(tag),
  };
}

export function createUpdateChecker({ fetchRelease = fetch, now = Date.now } = {}) {
  let result = { currentVersion, update: null };
  let expires = 0;
  let pending;

  async function refresh() {
    try {
      const response = await fetchRelease(latestRelease, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Beanstalk-Console' },
        signal: AbortSignal.timeout(3000),
      });
      if (!response.ok && response.status !== 404) throw new Error('GitHub release check failed');
      const update = response.status === 404 ? null : releaseUpdate(await response.json());
      result = { currentVersion, update };
      expires = now() + cacheDuration;
    } catch {
      // Release lookup is optional. Keep the last result through temporary outages.
      expires = now() + retryDelay;
    }
    return result;
  }

  return function checkForUpdate() {
    if (now() < expires) return result;
    pending ??= refresh().finally(() => { pending = undefined; });
    return pending;
  };
}
