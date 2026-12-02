import assert from 'node:assert/strict';
import test from 'node:test';
import metadata from '../package.json' with { type: 'json' };
import { createUpdateChecker } from '../server/updates.js';

const [major, minor, patch] = metadata.version.split(/[.+-]/);
const nextVersion = [major, minor, BigInt(patch) + 1n].join('.');

test('shares an in-flight release lookup and caches a newer stable version', async () => {
  let requests = 0;
  let time = 0;
  const check = createUpdateChecker({
    now: () => time,
    fetchRelease: async url => {
      assert.equal(url, 'https://api.github.com/repos/janpiter/beanstalk_console/releases/latest');
      requests++;
      return Response.json({ tag_name: 'v' + nextVersion });
    },
  });

  const [first, second] = await Promise.all([check(), check()]);
  assert.equal(first, second);
  assert.deepEqual(first, {
    currentVersion: metadata.version,
    update: {
      version: nextVersion,
      releaseUrl: 'https://github.com/janpiter/beanstalk_console/releases/tag/v' + nextVersion,
    },
  });
  await check();
  assert.equal(requests, 1);
  time += 6 * 60 * 60 * 1000;
  await check();
  assert.equal(requests, 2);
});

test('ignores missing releases, prereleases, and older stable versions', async () => {
  const responses = [
    new Response(null, { status: 404 }),
    Response.json({ tag_name: 'v' + nextVersion + '-rc.1', prerelease: true }),
    Response.json({ tag_name: 'v0.0.0' }),
    Response.json({ tag_name: 'invalid' }),
  ];
  for (const response of responses) {
    const check = createUpdateChecker({ fetchRelease: async () => response });
    assert.deepEqual(await check(), { currentVersion: metadata.version, update: null });
  }
});

test('keeps the previous result on failure and retries after a cooldown', async () => {
  let time = 0;
  let requests = 0;
  const check = createUpdateChecker({
    now: () => time,
    fetchRelease: async () => {
      requests++;
      if (requests === 2) throw new Error('GitHub unavailable');
      return Response.json({ tag_name: 'v' + nextVersion });
    },
  });
  const first = await check();
  time += 6 * 60 * 60 * 1000;
  assert.equal(await check(), first);
  assert.equal(await check(), first);
  assert.equal(requests, 2);
  time += 15 * 60 * 1000;
  assert.deepEqual(await check(), first);
  assert.equal(requests, 3);
});
