// Everything that talks to GitHub. Shared by server.js (local) and worker.js (Cloudflare).
import { analyze, famousRepos, parseAchievement, YEAR } from './analyze.js';

const COUNTS = 'totalCommitContributions totalPullRequestContributions totalPullRequestReviewContributions totalIssueContributions totalRepositoryContributions';

const QUERY = `query($login:String!,$from:DateTime!,$to:DateTime!,$opened:String!,$merged:String!,$outside:String!){
  user(login:$login){
    id login name bio company location websiteUrl twitterUsername url createdAt avatarUrl(size:240)
    followers{totalCount} pinnedItems{totalCount} socialAccounts{totalCount}
    repository(name:$login){isPrivate object(expression:"HEAD:README.md"){id}}
    now:contributionsCollection(from:$from,to:$to){
      ${COUNTS} restrictedContributionsCount
      contributionCalendar{totalContributions weeks{contributionDays{date contributionCount contributionLevel}}}
      commitContributionsByRepository(maxRepositories:100){
        contributions{totalCount}
        repository{id nameWithOwner url isPrivate stargazerCount owner{login} languages(first:8,orderBy:{field:SIZE,direction:DESC}){totalSize edges{size node{name}}}}
      }
      pullRequestContributionsByRepository(maxRepositories:100){
        contributions(first:30){nodes{pullRequest{merged}}}
        repository{nameWithOwner url isPrivate stargazerCount owner{login}}
      }
    }
    owned:repositories(first:100,ownerAffiliations:OWNER,isFork:false,privacy:PUBLIC,orderBy:{field:STARGAZERS,direction:DESC}){nodes{stargazerCount}}
    recent:repositories(first:12,ownerAffiliations:OWNER,isFork:false,privacy:PUBLIC,orderBy:{field:PUSHED_AT,direction:DESC}){
      nodes{name url description licenseInfo{spdxId} repositoryTopics(first:1){totalCount} object(expression:"HEAD:"){... on Tree{entries{name}}}}
    }
  }
  opened:search(type:ISSUE,query:$opened){issueCount}
  merged:search(type:ISSUE,query:$merged){issueCount}
  outside:search(type:ISSUE,query:$outside){issueCount}
}`;

const HISTORY = `query($ids:[ID!]!,$uid:ID!,$from:GitTimestamp!){nodes(ids:$ids){... on Repository{defaultBranchRef{target{... on Commit{
  history(first:100,author:{id:$uid},since:$from){nodes{messageHeadline author{date}}}
}}}}}}`;

const fail = (status, message) => Object.assign(new Error(message), { status });

async function github(query, variables) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw fail(503, 'This site isn’t connected to GitHub yet.');
  let res;
  try {
    res = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { authorization: `bearer ${token}`, 'user-agent': 'rate-my-github' },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(25_000),
    });
  } catch {
    throw fail(502, 'Could not reach GitHub. Check your connection and try again.');
  }
  if (res.status === 401) throw fail(502, 'This site’s GitHub access has expired.');
  if (res.status === 403 || res.status === 429) throw fail(429, 'GitHub is limiting requests. Wait a minute and try again.');
  const body = await res.json().catch(() => ({}));
  if (!body.data) throw fail(502, body.errors?.[0]?.message ?? `GitHub returned an error (${res.status}).`);
  if (body.errors) console.warn('GitHub partial errors:', body.errors.map(e => `${e.path?.join('.')}: ${e.message}`).join('; '));
  return body.data;
}

// Every earlier year up to the same date, so the years compare fairly.
async function pastYears({ login, createdAt }, end) {
  const years = [];
  for (let y = Math.max(+createdAt.slice(0, 4), YEAR - 9); y < YEAR; y++) years.push(y);
  if (!years.length) return [];
  const { user } = await github(`query($login:String!){user(login:$login){
    ${years.map(y => `y${y}:contributionsCollection(from:"${y}-01-01T00:00:00Z",to:"${end.toISOString().replace(/^\d+/, y)}"){...Counts}`).join('\n')}
  }} fragment Counts on ContributionsCollection{${COUNTS} contributionCalendar{totalContributions weeks{contributionDays{date contributionCount}}}}`, { login });
  return years.filter(y => user[`y${y}`]).map(year => ({ year, ...user[`y${year}`] }));
}

// Where each repo stands among all public repos on GitHub, by stars.
async function starRanks(repos) {
  if (!repos.length) return;
  const found = await github(`{${repos.map((r, i) => `r${i}:search(type:REPOSITORY,query:"stars:>${r.stars}"){repositoryCount}`).join(' ')}}`);
  repos.forEach((r, i) => { r.rank = found[`r${i}`].repositoryCount + 1; });
}

// ponytail: GitHub has no API for achievements, so this reads the public profile page. If that markup changes, the report says they're unavailable.
async function achievements(login) {
  const page = async path => {
    const res = await fetch(`https://github.com/${path}`, { headers: { 'user-agent': 'rate-my-github', 'x-requested-with': 'XMLHttpRequest' }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`GitHub returned ${res.status}`);
    return res.text();
  };
  const slugs = [...(await page(`${login}?tab=achievements`)).matchAll(/data-achievement-slug="([a-z\d-]+)"/g)].map(m => m[1]);
  return Promise.all([...new Set(slugs)].map(async slug => parseAchievement(await page(`users/${login}/achievements/${slug}/detail?hovercard=1`))));
}

async function wrapped(login) {
  const now = new Date();
  const end = new Date(Math.min(now, Date.UTC(YEAR, 11, 31, 23, 59, 59)));
  const pr = `author:${login} is:pr is:public created:${YEAR}-01-01..${YEAR}-12-31`;
  const from = `${YEAR}-01-01T00:00:00Z`;

  const data = await github(QUERY, {
    login, from, to: end.toISOString(),
    opened: pr, merged: `${pr} is:merged`, outside: `${pr} is:merged -user:${login}`,
  });
  if (!data.user) throw fail(404, `No GitHub user called "${login}". Organizations can't be rated.`);

  const top = data.user.now.commitContributionsByRepository
    .filter(r => !r.repository.isPrivate)
    .sort((a, b) => b.contributions.totalCount - a.contributions.totalCount).slice(0, 8);
  const famous = famousRepos(data.user);

  // Extras: the report still works, and says so, when one of these fails (huge repos can time out).
  const extra = (what, promise) => promise.catch(e => { console.warn(`${what} unavailable for ${login}: ${e.message}`); return null; });
  const [history, past, badges] = await Promise.all([
    extra('Commit times', top.length ? github(HISTORY, { ids: top.map(r => r.repository.id), uid: data.user.id, from }) : Promise.resolve({ nodes: [] })),
    extra('Past years', pastYears(data.user, end)),
    extra('Achievements', achievements(data.user.login)),
    extra('Star ranks', starRanks(famous)),
  ]);
  const commits = history?.nodes.flatMap(n => n?.defaultBranchRef?.target?.history?.nodes ?? []) ?? null;

  return analyze({
    user: data.user, opened: data.opened.issueCount, merged: data.merged.issueCount, outside: data.outside.issueCount, past: past ?? [], famous, badges,
  }, commits, end.toLocaleDateString('sv-SE'));
}

// ponytail: per-process cache, so each Cloudflare instance keeps its own. Move to KV if traffic eats the GitHub limit.
const cache = new Map();
async function cached(login) {
  const hit = cache.get(login);
  if (hit && Date.now() - hit.at < 600_000) return hit.data;
  const data = await wrapped(login);
  cache.delete(login);
  cache.set(login, { at: Date.now(), data });
  if (cache.size > 200) cache.delete(cache.keys().next().value); // oldest first
  return data;
}

// Achievement icons come through our own address, because some browsers and networks block GitHub's image domain.
async function icon(file) {
  const res = await fetch(`https://github.githubassets.com/assets/${file}`, { signal: AbortSignal.timeout(10_000) }).catch(() => null);
  if (!res?.ok) return new Response(null, { status: 404 });
  return new Response(res.body, { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=604800' } });
}

// Answers /api/:login and /icon/:file.
export async function respond(pathname) {
  const json = (status, body) => Response.json(body, { status });
  const file = pathname.match(/^\/icon\/([\w-]+\.png)$/)?.[1];
  if (file) return icon(file);
  if (!pathname.startsWith('/api/')) return json(404, { error: 'Not found' });
  const login = pathname.slice(5).toLowerCase();
  if (!/^[a-z\d](?:[a-z\d-]{0,38})$/.test(login)) return json(400, { error: 'That isn’t a valid GitHub username.' });
  try {
    return json(200, await cached(login));
  } catch (e) {
    if (!e.status) console.error(e);
    return json(e.status ?? 500, { error: e.status ? e.message : 'Something broke while reading this profile.' });
  }
}
