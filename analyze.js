// Pure functions: raw GitHub GraphQL data in, Wrapped numbers and score out.
export const YEAR = 2026;

const LEVELS = ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const sum = (list, f = x => x) => list.reduce((n, x) => n + f(x), 0);
const ratio = (a, b) => (b ? a / b : 0);
const root = (x, full) => Math.sqrt(Math.min(1, x / full));
const log = (x, full) => Math.min(1, Math.log1p(x) / Math.log1p(full));
const num = n => n.toLocaleString('en-US');
const plural = (n, word, many = word + 's') => `${num(n)} ${n === 1 ? word : many}`;
const pct = x => `${Math.round(x * 100)}%`;
const list = names => names.length > 3
  ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`
  : names.join(', ').replace(/, ([^,]*)$/, ' and $1');

const CHECKS = { readme: 'a README', license: 'a license', description: 'a description', topics: 'topics', tests: 'tests or CI' };
const PROFILE = {
  readme: [3, 'profile README', 'Create a profile README (a repo named after your username)'],
  bio: [2, 'bio', 'Write a one-line bio'],
  pins: [2, 'pinned repos', 'Pin at least three repos'],
  name: [1, 'name', 'Add your name'],
  link: [1, 'link', 'Add a website or social link'],
  place: [1, 'location', 'Add a location or company'],
};

// Every benchmark in the rating lives here. Full marks need the second number in each call.
export function score(f) {
  const care = ratio(sum(f.repos, r => sum(Object.keys(CHECKS), k => +r[k])), f.repos.length * 5);
  const parts = [
    ['Consistency', 20, 14 * Math.min(1, ratio(f.activeDays, f.elapsed) / 0.7) + 6 * Math.min(1, f.streak / 30)],
    ['Output', 20, 20 * root(f.total, 2000)],
    ['Collaboration', 20, 8 * root(f.reviews, 100) + 7 * root(f.prs, 60) + 5 * root(f.outside, 10)],
    ['Reach', 20, 14 * log(f.stars, 5000) + 6 * log(f.followers, 1000)],
    ['Repo care', 10, 10 * care],
    ['Profile', 10, sum(Object.keys(PROFILE), k => (f.profile[k] ? PROFILE[k][0] : 0))],
  ].map(([name, max, pts]) => ({ name, max, pts: Math.round(pts * 10) / 10, exact: pts }));
  return { parts, total: Math.round(sum(parts, p => p.pts)), exact: sum(parts, p => p.exact) };
}

// Each suggestion is re-scored as a what-if, so the gain shown is the real one.
function suggest(f) {
  const base = score(f).exact;
  const ideas = [];
  const idea = (text, patch) => ideas.push({ text, gain: Math.round((score({ ...f, ...patch }).exact - base) * 10) / 10 });
  for (const k in PROFILE) if (!f.profile[k]) idea(PROFILE[k][2], { profile: { ...f.profile, [k]: true } });
  for (const k in CHECKS) {
    const missing = f.repos.filter(r => !r[k]);
    if (missing.length) idea(`Add ${CHECKS[k]} to ${list(missing.map(r => r.name))}`, { repos: f.repos.map(r => ({ ...r, [k]: true })) });
  }
  idea('Review 25 more pull requests', { reviews: f.reviews + 25 });
  idea('Get 5 pull requests merged into other people’s repos', { outside: f.outside + 5, prs: f.prs + 5 });
  idea('Show up on 40 more days', { activeDays: Math.min(f.elapsed, f.activeDays + 40) });
  if (f.streak < 30) idea('Hold a 30-day streak once', { streak: 30 });
  return ideas.filter(i => i.gain >= 0.3).sort((a, b) => b.gain - a.gain).slice(0, 6);
}

const grade = t => t >= 85 ? 'S' : t >= 70 ? 'A' : t >= 55 ? 'B' : t >= 40 ? 'C' : t >= 25 ? 'D' : 'E';

function longest(days, test) {
  let best = { n: 0 }, n = 0;
  days.forEach((d, i) => {
    n = test(d) ? n + 1 : 0;
    if (n > best.n) best = { n, start: days[i - n + 1].date, end: d.date };
  });
  return best;
}

function tally(names) {
  const m = new Map();
  for (const n of names) m.set(n, (m.get(n) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]);
}

// Strength 1 means "clearly this type". The strongest one wins; nothing clear means Builder.
function pickPersona(s) {
  if (s.total < 25) return { name: 'Ghost', icon: 'ghost', line: 'Rarely seen this year. The squares are waiting for you.' };
  const types = [
    ['Night Owl', 'moon', s.night / 0.35, `${pct(s.night)} of your commits landed between 10pm and 5am.`],
    ['Early Bird', 'sun', s.early / 0.3, `${pct(s.early)} of your commits were in before 9am.`],
    ['Weekend Warrior', 'shades', s.weekend / 0.4, `${pct(s.weekend)} of your year happened on Saturdays and Sundays.`],
    ['Metronome', 'heart', s.rate / 0.65, `You showed up on ${pct(s.rate)} of days. Steady as a pulse.`],
    ['Sprinter', 'bolt', s.burst / 0.7, `Your busiest tenth of days did ${pct(s.burst)} of the work.`],
    ['Gatekeeper', 'shield', s.reviewShare / 0.25, 'Nothing merged without you reading it first.'],
    ['Open Sourcerer', 'hat', s.outside / 15, `${plural(s.outside, 'pull request')} merged into other people’s projects.`],
    ['Headliner', 'star', s.stars / 2000, `${plural(s.stars, 'star')} across your repos. People are watching.`],
    ['Polyglot', 'speech', s.langCount / 5, `${s.langCount} languages got real time from you.`],
    ['Specialist', 'target', s.topLang / 0.9, 'One language, all year, no regrets.'],
    ['Serial Starter', 'rocket', s.newRepos / 15, `${num(s.newRepos)} new repos in one year. Finishing is for later.`],
  ].map(([name, icon, strength, line]) => ({ name, icon, line, strength: Math.min(2, strength) }));
  const top = types.reduce((a, b) => (b.strength > a.strength ? b : a));
  return top.strength >= 1 ? top : { name: 'Builder', icon: 'hammer', line: 'Heads down, hands on, shipping a bit of everything.' };
}

// Outside repos with this person's work in them this year (commits or merged pull requests), most starred first.
export function famousRepos({ login, now }) {
  const found = new Map();
  const add = (r, key, count) => {
    if (r.isPrivate || !count || !r.stargazerCount || r.owner.login === login) return;
    const entry = found.get(r.nameWithOwner) ?? { name: r.nameWithOwner, url: r.url, stars: r.stargazerCount, commits: 0, prs: 0 };
    found.set(r.nameWithOwner, { ...entry, [key]: count });
  };
  for (const { repository, contributions } of now.commitContributionsByRepository) add(repository, 'commits', contributions.totalCount);
  for (const { repository, contributions } of now.pullRequestContributionsByRepository) add(repository, 'prs', contributions.nodes.filter(x => x.pullRequest.merged).length);
  return [...found.values()].sort((a, b) => b.stars - a.stars).slice(0, 5);
}

// Reads one achievement's public detail page. Throws when the page doesn't look as expected.
export function parseAchievement(page) {
  const text = re => page.match(re)?.[1].replace(/<[^>]*>/g, '').replace(/&#39;/g, '’').replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim();
  const name = text(/<h3[^>]*>([^<]+)/), date = text(/achievement-history-unlocked-at[\s\S]*?datetime="(\d{4}-\d\d-\d\d)/);
  if (!name || !date) throw new Error('unrecognized achievement page');
  return {
    name, date, tier: text(/achievement-tier-label[^>]*>\s*(x\d+)/) ?? null, about: text(/<div class="mt-1">([\s\S]*?)<\/div>/) ?? '',
    image: [...page.matchAll(/<img src="https:\/\/github\.githubassets\.com\/assets(\/[\w-]+\.png)"/g)].map(m => '/icon' + m[1]).at(-1) ?? null, // highest tier comes last
  };
}

// Titles. Each list runs from the highest bar down; the first one reached wins.
const reach = (x, steps) => steps.find(([min]) => x >= min)[1];
const PART_TITLES = { // by quarter of the available points
  Consistency: ['Drop-In', 'Part-Timer', 'Regular', 'Fixture'],
  Output: ['Warming Up', 'Contributor', 'Workhorse', 'Factory'],
  Collaboration: ['Lone Wolf', 'Pen Pal', 'Teammate', 'Team Captain'],
  Reach: ['Hidden Gem', 'Local Favorite', 'Rising Star', 'Household Name'],
  'Repo care': ['Fixer-Upper', 'Tidy Enough', 'Good Host', 'Spotless'],
  Profile: ['Mystery Guest', 'Half a Bio', 'Well Introduced', 'Open Book'],
};
const GRADE_TITLES = { S: 'Legend', A: 'Heavyweight', B: 'Contender', C: 'Challenger', D: 'Rookie', E: 'Spectator' };
const DAY_TITLES = ['Sunday Scholar', 'Monday Motivated', 'Tuesday Titan', 'Midweek Machine', 'Thursday Closer', 'Friday Finisher', 'Saturday Scientist'];
const MIX_TITLES = { commits: 'Commit Machine', prs: 'Pull Request Pro', reviews: 'Second Pair of Eyes', issues: 'Bug Spotter' };
const WORD_TITLES = [
  [/^(fix|hotfix|bugfix|resolve|correct)/, 'Firefighter'], [/^(add|feat|create|implement|init|new|build)/, 'Inventor'], [/^(update|improve|upgrade|bump|enhance)/, 'Improver'],
  [/^(refactor|clean|remove|delete|rename|move)/, 'Renovator'], [/^(doc|readme)/, 'Librarian'], [/^test/, 'Skeptic'], [/./, 'Storyteller'],
];

function titlesFor(d) {
  const peak = (items, key = x => x) => items.reduce((best, x, i) => (key(x) > key(items[best]) ? i : best), 0);
  const past = d.years.slice(0, -1), prev = past.at(-1)?.total, growth = ratio(d.total, prev);
  return {
    score: GRADE_TITLES[d.grade],
    year: !d.total ? 'Hibernating'
      : !past.length ? 'Rookie Season'
      : !prev ? (past.some(y => y.total) ? 'Comeback' : 'Debut')
      : reach(growth, [[2, 'Breakout Star'], [1.1, 'Climber'], [0.9, 'Steady Hand'], [0, 'Breather']]),
    month: d.total ? ['Fast Starter', 'Second Wind', 'Midyear Engine', 'Strong Finisher'][Math.floor(peak(d.months, m => m.count) / 3)] : null,
    weekday: d.total ? DAY_TITLES[peak(d.weekdays, w => w.count)] : null,
    hour: d.hours && reach(peak(d.hours), [[22, 'Night Shifter'], [20, 'Prime Time Coder'], [17, 'Golden Hour Hacker'], [14, 'Afternoon Engine'], [12, 'Lunch Break Hacker'], [9, 'Morning Builder'], [5, 'Sunrise Shipper'], [0, 'Midnight Coder']]),
    active: reach(ratio(d.activeDays, d.elapsed), [[0.65, 'Daily Driver'], [0.35, 'Frequent Flyer'], [0.15, 'Weekly Regular'], [0, 'Rare Sighting']]),
    streak: reach(d.streak.n, [[100, 'Eternal Flame'], [30, 'Wildfire'], [14, 'On Fire'], [7, 'Heating Up'], [2, 'First Spark'], [0, 'Cold Start']]),
    gap: reach(d.gap.n, [[60, 'Off the Grid'], [30, 'Sabbatical'], [14, 'Long Vacation'], [5, 'Quick Breather'], [0, 'Never Left']]),
    best: reach(ratio(d.best.count, ratio(d.total, d.elapsed)), [[25, 'All-Nighter'], [10, 'Big Push'], [0, 'Even Keel']]),
    prs: d.opened ? reach(d.merged / d.opened, [[0.8, 'Safe Pair of Hands'], [0.5, 'Good Odds'], [0, 'Long Shot']]) : 'Not Pitching Yet',
    mix: Object.values(d.mix).some(Boolean) ? MIX_TITLES[Object.keys(d.mix)[peak(Object.values(d.mix))]] : null,
    langs: !d.langs.length ? null : d.langs[0].share >= 0.8 ? 'One-Language Loyalist' : d.langs[0].share + (d.langs[1]?.share ?? 0) >= 0.7 ? 'Double Threat' : 'Code Linguist',
    repos: d.repos.length ? reach(ratio(d.repos[0].commits, d.publicCommits), [[0.5, 'One-Track Mind'], [0.25, 'Homebody'], [0, 'Juggler']]) : null,
    words: d.words.length ? WORD_TITLES.find(([re]) => re.test(d.words[0][0]))[1] : null,
    famous: d.famous.length ? reach(d.famous[0].stars, [[5e4, 'Big Leaguer'], [1e4, 'Major Player'], [1e3, 'Crowd Pleaser'], [100, 'Indie Darling'], [0, 'Garage Band']]) : null,
    achievements: d.achievements && reach(d.achievements.length, [[5, 'Trophy Hunter'], [3, 'Badge Collector'], [1, 'On the Board'], [0, 'Empty Shelf']]),
  };
}

export function analyze({ user, opened, merged, outside, past = [], famous = [], badges = null }, commits, today) {
  const c = user.now;
  const joined = user.createdAt.slice(0, 10);
  const byDate = new Map(c.contributionCalendar.weeks.flatMap(w => w.contributionDays).map(d => [d.date, d]));

  const days = [];
  for (let t = Date.UTC(YEAR, 0, 1); t < Date.UTC(YEAR + 1, 0, 1); t += 864e5) {
    const date = new Date(t).toISOString().slice(0, 10);
    const d = byDate.get(date);
    days.push({ date, count: d?.contributionCount ?? 0, level: Math.max(0, LEVELS.indexOf(d?.contributionLevel)), live: date <= today && date >= joined });
  }
  const live = days.filter(d => d.live);
  const elapsed = live.length;
  const total = c.contributionCalendar.totalContributions;
  const activeDays = live.filter(d => d.count).length;
  const streak = longest(live, d => d.count > 0);
  const gap = longest(live, d => d.count === 0);
  const best = live.reduce((a, b) => (b.count > a.count ? b : a), { count: 0 });

  const bucket = (names, key) => names.map((name, i) => {
    const mine = live.filter(d => key(new Date(d.date)) === i);
    return { name, count: sum(mine, d => d.count), active: mine.filter(d => d.count).length };
  });
  const months = bucket(MONTHS, d => d.getUTCMonth());
  const weekdays = bucket(WEEKDAYS, d => d.getUTCDay());
  const weekend = ratio(weekdays[0].count + weekdays[6].count, total);

  // The signed-in viewer can see their own private repos, so drop those before naming anything.
  const worked = c.commitContributionsByRepository.filter(r => !r.repository.isPrivate);
  const publicCommits = sum(worked, r => r.contributions.totalCount);
  const repos = worked
    .map(({ repository: r, contributions }) => ({
      name: r.nameWithOwner, url: r.url, commits: contributions.totalCount, stars: r.stargazerCount, language: r.languages.edges[0]?.node.name ?? null,
    }))
    .sort((a, b) => b.commits - a.commits).slice(0, 8);

  // Language share: each repo's byte mix, weighted by this year's commits to it.
  const weights = new Map();
  for (const { repository: r, contributions } of worked)
    for (const e of r.languages.edges)
      weights.set(e.node.name, (weights.get(e.node.name) ?? 0) + contributions.totalCount * e.size / r.languages.totalSize);
  const langTotal = sum([...weights.values()]);
  const ranked = [...weights].map(([name, w]) => ({ name, share: w / langTotal })).sort((a, b) => b.share - a.share);
  const langs = ranked.slice(0, 5);
  const other = 1 - sum(langs, l => l.share);
  if (ranked.length > 5 && other > 0.005) langs.push({ name: 'Other', share: other });

  // author.date keeps the author's own UTC offset, so characters 11-13 are their local hour.
  const sample = commits?.length ?? 0;
  const hours = sample >= 20 ? Array.from({ length: 24 }, (_, h) => commits.filter(x => +x.author.date.slice(11, 13) === h).length) : null;
  const share = hs => (hours ? sum(hs, h => hours[h]) / sample : 0);
  const words = tally((commits ?? []).map(x => x.messageHeadline.match(/^[a-z]+/i)?.[0].toLowerCase()).filter(w => w && w !== 'merge')).slice(0, 5);

  const audit = user.recent.nodes.filter(r => r.name.toLowerCase() !== user.login.toLowerCase()).map(r => {
    const files = (r.object?.entries ?? []).map(e => e.name.toLowerCase());
    return {
      name: r.name, url: r.url,
      readme: files.some(f => f.startsWith('readme')),
      license: !!r.licenseInfo,
      description: !!r.description,
      topics: r.repositoryTopics.totalCount > 0,
      tests: files.some(f => /^(tests?|__tests__|specs?|\.github|\.circleci|\.gitlab-ci\.yml|\.travis\.yml)$/.test(f) || /[._]test\.\w+$/.test(f)),
    };
  });

  const mix = {
    commits: c.totalCommitContributions, prs: c.totalPullRequestContributions,
    reviews: c.totalPullRequestReviewContributions, issues: c.totalIssueContributions,
  };
  const facts = {
    total, activeDays, elapsed, streak: streak.n, prs: mix.prs, reviews: mix.reviews, outside,
    stars: sum(user.owned.nodes, r => r.stargazerCount), followers: user.followers.totalCount, repos: audit,
    profile: {
      readme: !!user.repository?.object && !user.repository.isPrivate, bio: !!user.bio, pins: user.pinnedItems.totalCount >= 3,
      name: !!user.name, link: !!(user.websiteUrl || user.twitterUsername || user.socialAccounts.totalCount), place: !!(user.location || user.company),
    },
  };

  const { parts, total: points } = score(facts);
  const missing = Object.keys(PROFILE).filter(k => !facts.profile[k]).map(k => PROFILE[k][1]);
  const passed = sum(audit, r => sum(Object.keys(CHECKS), k => +r[k]));
  const why = {
    Consistency: `Active on ${num(activeDays)} of ${plural(elapsed, 'day')}. Longest streak: ${plural(streak.n, 'day')}.`,
    Output: `${plural(total, 'contribution')}. Full marks need 2,000.`,
    Collaboration: `${plural(mix.prs, 'pull request')}, ${plural(mix.reviews, 'review')}, ${num(outside)} merged into other people’s repos.`,
    Reach: `${plural(facts.stars, 'star')} and ${plural(facts.followers, 'follower')}.`,
    'Repo care': audit.length ? `${passed} of ${audit.length * 5} basics in place across ${plural(audit.length, 'recent repo')}.` : 'No public repos of your own to check.',
    Profile: missing.length ? `Missing: ${missing.join(', ')}.` : 'Everything filled in.',
  };
  for (const p of parts) {
    p.why = why[p.name];
    p.title = PART_TITLES[p.name][Math.min(3, Math.floor(p.pts / p.max * 4))];
  }
  const by = [...parts].sort((a, b) => b.pts / b.max - a.pts / a.max);

  const ordered = live.map(d => d.count).sort((a, b) => b - a);
  const persona = pickPersona({
    total, weekend, outside, newRepos: c.totalRepositoryContributions, stars: facts.stars,
    night: share([22, 23, 0, 1, 2, 3, 4]), early: share([5, 6, 7, 8]), rate: ratio(activeDays, elapsed),
    burst: ratio(sum(ordered.slice(0, Math.ceil(elapsed / 10))), total),
    reviewShare: ratio(mix.reviews, sum(Object.values(mix))),
    langCount: langs.filter(l => l.name !== 'Other' && l.share >= 0.08).length, topLang: langs[0]?.share ?? 0,
  });

  const season = (year, x, dates) => ({
    year, total: x.contributionCalendar.totalContributions, activeDays: dates.filter(d => d.count).length, streak: longest(dates, d => d.count > 0).n,
    commits: x.totalCommitContributions, prs: x.totalPullRequestContributions, reviews: x.totalPullRequestReviewContributions,
    issues: x.totalIssueContributions, repos: x.totalRepositoryContributions,
  });
  const years = [
    ...past.map(x => season(x.year, x, x.contributionCalendar.weeks.flatMap(w => w.contributionDays)
      .filter(d => d.date.startsWith(x.year) && d.date.slice(4) <= today.slice(4)).map(d => ({ date: d.date, count: d.contributionCount })))),
    season(YEAR, c, live),
  ];
  const earned = badges && badges.filter(b => b.date.startsWith(YEAR)).sort((a, b) => a.date.localeCompare(b.date));
  const letter = grade(points);

  return {
    year: YEAR, today, years, achievements: earned, famous,
    titles: titlesFor({ total, years, grade: letter, months, weekdays, hours, activeDays, elapsed, streak, gap, best, opened, merged, mix, langs, repos, publicCommits, words, famous, achievements: earned }),
    user: { login: user.login, name: user.name || user.login, avatar: user.avatarUrl, url: user.url, bio: user.bio, since: +joined.slice(0, 4) },
    days, elapsed, total, activeDays, perDay: ratio(total, elapsed), prevTotal: years.find(y => y.year === YEAR - 1)?.total ?? null,
    streak, gap, best, months, weekdays, weekend, mix, hidden: c.restrictedContributionsCount ?? 0, hours, sample, words, langs, repos, publicCommits, audit,
    stars: facts.stars, followers: facts.followers, newRepos: c.totalRepositoryContributions, opened, merged, outside,
    score: { total: points, grade: letter, parts, strongest: by[0].name, weakest: by.at(-1).name },
    suggestions: suggest(facts), persona,
  };
}
