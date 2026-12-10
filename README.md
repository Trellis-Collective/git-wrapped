# Rate my GitHub

Type a GitHub username and watch their 2026 play back as a Wrapped-style story, one square per day. It ends in a score out of 100, a detailed report and a share card.

Live at https://gitwrap.pages.dev.

## Run it locally

Needs Node 22 or later and a signed-in [GitHub CLI](https://cli.github.com). No packages to install.

```bash
npm start
```

Then open http://localhost:3026. Run the tests with `npm test`.

## Deploy to Cloudflare

The hosted site needs its own GitHub token. Create a [classic token](https://github.com/settings/tokens/new?description=git-wrapped) with **no scopes ticked**, so it can read only public data. Paste it when this asks:

```bash
npx wrangler@4 secret put GITHUB_TOKEN
```

```bash
npm run deploy
```

## What's where

| File | What it does |
| --- | --- |
| `public/index.html` | The page: story, report and share card |
| `analyze.js` | Turns GitHub data into numbers, titles and the score |
| `github.js` | Fetches the data from GitHub |
| `pages/` | Puts the page at gitwrap.pages.dev |
| `worker.js` | Answers lookups on Cloudflare, with a limit per visitor |
| `server.js` | Runs it locally |
