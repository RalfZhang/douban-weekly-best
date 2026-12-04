#!/usr/bin/env node
// Build the static site into dist/.
// Env: SITE_URL (e.g. https://example.com) for canonical links, sitemap and feed.
//      REPO_URL for the GitHub link (in GitHub Actions it is found automatically).

import { fileURLToPath } from 'node:url';
import { DATA_DIR, loadWeeks } from '../src/db.js';
import { buildSite } from '../src/site/build.js';

const outDir = fileURLToPath(new URL('../dist/', import.meta.url));
const env = process.env;
const siteUrl = env.SITE_URL ?? '';
const repoUrl =
  env.REPO_URL ?? (env.GITHUB_REPOSITORY ? `${env.GITHUB_SERVER_URL ?? 'https://github.com'}/${env.GITHUB_REPOSITORY}` : '');

const weeks = await loadWeeks();
const stats = await buildSite({ weeks, outDir, siteUrl, repoUrl, dataDir: DATA_DIR });
console.log(`Built ${stats.pages} pages (${stats.weeks} weeks, ${stats.years} years) into dist/.`);
if (!siteUrl) console.log('SITE_URL is not set, so there are no canonical links, sitemap or feed.');
