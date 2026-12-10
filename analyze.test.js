// Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, famousRepos, parseAchievement, score } from './analyze.js';

const repo = (name, isPrivate, commits) => ({
  contributions: { totalCount: commits },
  repository: { nameWithOwner: name, url: '', isPrivate, stargazerCount: 0, languages: { totalSize: 10, edges: [{ size: 10, node: { name: isPrivate ? 'Secret' : 'Go' } }] } },
});

function raw(counts = {}, repos = []) {
  const contributionDays = Object.entries(counts).map(([date, contributionCount]) => ({ date, contributionCount, contributionLevel: contributionCount ? 'FOURTH_QUARTILE' : 'NONE' }));
  const totalContributions = Object.values(counts).reduce((a, b) => a + b, 0);
  return {
    opened: 0, merged: 0, outside: 0,
    user: {
      login: 'x', name: null, avatarUrl: '', url: '', bio: null, createdAt: '2020-05-01T00:00:00Z',
      followers: { totalCount: 0 }, pinnedItems: { totalCount: 0 }, socialAccounts: { totalCount: 0 }, repository: null,
      owned: { nodes: [] }, recent: { nodes: [] },
      now: {
        contributionCalendar: { totalContributions, weeks: [{ contributionDays }] }, commitContributionsByRepository: repos,
        totalCommitContributions: 0, totalPullRequestContributions: 0, totalPullRequestReviewContributions: 0, totalIssueContributions: 0, totalRepositoryContributions: 0,
      },
    },
  };
}

test('finds the longest streak, the longest gap and the best day, ignoring future days', () => {
  const d = analyze(raw({ '2026-01-02': 1, '2026-01-03': 9, '2026-01-04': 1, '2026-01-07': 2 }), [], '2026-01-10');
  assert.deepEqual(d.streak, { n: 3, start: '2026-01-02', end: '2026-01-04' });
  assert.deepEqual(d.gap, { n: 3, start: '2026-01-08', end: '2026-01-10' });
  assert.equal(d.best.date, '2026-01-03');
  assert.equal(d.elapsed, 10);
  assert.equal(d.days.length, 365);
});

test('never names private repos or their languages', () => {
  const d = analyze(raw({ '2026-01-02': 5 }, [repo('x/secret', true, 90), repo('x/open', false, 10)]), [], '2026-06-01');
  assert.deepEqual(d.repos.map(r => r.name), ['x/open']);
  assert.deepEqual(d.langs, [{ name: 'Go', share: 1 }]);
  assert.ok(!JSON.stringify(d).toLowerCase().includes('secret'));
});

test('an empty account scores low without breaking', () => {
  const d = analyze(raw(), null, '2026-01-10');
  assert.equal(d.score.total, 0);
  assert.equal(d.persona.name, 'Ghost');
  assert.ok(!/NaN|Infinity/.test(JSON.stringify(d)));
  assert.ok(d.suggestions.every(s => s.gain > 0));
});

test('hours use the author’s own timezone', () => {
  const commits = Array(20).fill({ messageHeadline: 'fix: x', author: { date: '2026-03-01T23:30:00+05:30' } });
  const d = analyze(raw({ '2026-03-01': 40 }), commits, '2026-06-01');
  assert.equal(d.hours[23], 20);
  assert.deepEqual(d.words, [['fix', 20]]);
});

test('maxed-out input scores exactly 100', () => {
  const yes = { readme: true, license: true, description: true, topics: true, tests: true };
  const s = score({
    activeDays: 365, elapsed: 365, streak: 365, total: 9e4, reviews: 900, prs: 900, outside: 90, stars: 9e5, followers: 9e5,
    repos: [yes], profile: { readme: true, bio: true, pins: true, name: true, link: true, place: true },
  });
  assert.equal(s.total, 100);
});

test('compares each year over the same dates', () => {
  const past = { year: 2025, ...raw({ '2025-01-02': 3, '2025-01-03': 1, '2025-11-30': 50 }).user.now };
  past.contributionCalendar.totalContributions = 4; // GitHub already stops the total at the end date
  const d = analyze({ ...raw({ '2026-01-02': 12 }), past: [past] }, [], '2026-06-01');
  assert.deepEqual(d.years.map(y => [y.year, y.total, y.activeDays, y.streak]), [[2025, 4, 2, 2], [2026, 12, 1, 1]]);
  assert.equal(d.prevTotal, 4);
  assert.equal(d.titles.year, 'Breakout Star');
});

test('everyone gets a title for every score area', () => {
  for (const input of [raw(), raw({ '2026-01-02': 5 }, [repo('x/open', false, 10)])]) {
    const d = analyze(input, null, '2026-06-01');
    assert.ok(d.score.parts.every(p => p.title));
    assert.ok(['score', 'year', 'active', 'streak', 'gap', 'prs', 'best'].every(k => d.titles[k]));
  }
});

test('famous repos are public, outside, and hold landed work', () => {
  const at = (nameWithOwner, stargazerCount, isPrivate = false) => ({ nameWithOwner, url: '', isPrivate, stargazerCount, owner: { login: nameWithOwner.split('/')[0] } });
  const pr = (repository, ...merged) => ({ repository, contributions: { nodes: merged.map(m => ({ pullRequest: { merged: m } })) } });
  const list = famousRepos({ login: 'x', now: {
    commitContributionsByRepository: [{ repository: at('x/mine', 900), contributions: { totalCount: 9 } }, { repository: at('b/small', 5), contributions: { totalCount: 2 } }],
    pullRequestContributionsByRepository: [pr(at('a/big', 800), true, false), pr(at('c/closed', 999), false), pr(at('d/hidden', 999, true), true)],
  } });
  assert.deepEqual(list.map(r => [r.name, r.commits, r.prs]), [['a/big', 0, 1], ['b/small', 2, 0]]);
});

test('reads an achievement page and keeps only this year’s', () => {
  const page = date => `<img src="https://github.githubassets.com/assets/a.png"><img src="https://github.githubassets.com/assets/b.png"><h3>Pull Shark</h3><span class="Label achievement-tier-label x">x2</span>
    <div class="mt-1">It&#39;s <b>merged</b>.</div><div class="achievement-history-unlocked-at">First <relative-time datetime="${date}T01:00:00Z"></div>`;
  const a = parseAchievement(page('2026-02-09'));
  assert.deepEqual(a, { name: 'Pull Shark', date: '2026-02-09', tier: 'x2', about: 'It’s merged.', image: 'https://github.githubassets.com/assets/b.png' });
  const d = analyze({ ...raw(), badges: [a, parseAchievement(page('2024-02-09'))] }, null, '2026-06-01');
  assert.equal(d.achievements.length, 1);
  assert.throws(() => parseAchievement('<html>something else</html>'));
});
