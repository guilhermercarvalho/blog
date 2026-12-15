#!/usr/bin/env node
/**
 * Adds an approved public comment (already anonymized) to a post bundle.
 *
 *   npm run comment:add -- <slug> "texto do comentário" [--date 2026-12-14] [--lang pt]
 *
 * The comment file only stores `{ date, body }`; emails, names and any other
 * identifier are intentionally not accepted here.
 */
import { existsSync } from 'node:fs';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT = path.join(ROOT, 'content');
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const MAX_LENGTH = 2000;

function parseArgs(argv) {
  const options = { lang: 'pt', date: new Date().toISOString().slice(0, 10), positional: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--lang' || arg === '--date') {
      options[arg.slice(2)] = argv[i + 1] || '';
      i += 1;
    } else if (arg.startsWith('--lang=') || arg.startsWith('--date=')) {
      const [key, value] = arg.slice(2).split('=');
      options[key] = value;
    } else if (arg.startsWith('--')) {
      throw new Error(`unknown option: ${arg}`);
    } else {
      options.positional.push(arg);
    }
  }
  return options;
}

async function findBundle(lang, slug) {
  const postsDir = path.join(CONTENT, lang, 'posts');
  const direct = path.join(postsDir, slug, 'index.md');
  if (existsSync(direct)) return { dir: path.dirname(direct), file: direct };

  const entries = await readdir(postsDir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const file = path.join(postsDir, entry.name, 'index.md');
    if (!existsSync(file)) continue;
    const text = await readFile(file, 'utf8');
    const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
    if (!match) continue;
    const data = yaml.load(match[1]) || {};
    if (data.slug === slug) return { dir: path.dirname(file), file };
  }
  return null;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const [slug, ...rest] = options.positional;
  let body = rest.join(' ').trim();

  if (!slug || !SLUG_RE.test(slug)) {
    throw new Error('usage: npm run comment:add -- <slug> "comment body" [--date YYYY-MM-DD] [--lang pt]');
  }
  if (!body && !process.stdin.isTTY) {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    body = Buffer.concat(chunks).toString('utf8').trim();
  }
  if (!body) throw new Error('comment body is required');
  if (body.length > MAX_LENGTH) throw new Error(`comment exceeds ${MAX_LENGTH} characters`);
  if (EMAIL_RE.test(body)) throw new Error('comment contains an email address; keep public comments anonymized');
  if (!DATE_RE.test(options.date) || Number.isNaN(new Date(options.date).getTime())) {
    throw new Error('--date must be YYYY-MM-DD');
  }
  if (!['pt', 'en'].includes(options.lang)) throw new Error('--lang must be pt or en');

  const bundle = await findBundle(options.lang, slug);
  if (!bundle) throw new Error(`post bundle not found for slug "${slug}" (${options.lang})`);

  const commentsFile = path.join(bundle.dir, 'comments.json');
  let comments = [];
  if (existsSync(commentsFile)) {
    const parsed = JSON.parse(await readFile(commentsFile, 'utf8'));
    if (!Array.isArray(parsed)) throw new Error(`${commentsFile} is not a JSON array`);
    comments = parsed;
  }

  comments.push({ date: options.date, body });
  await writeFile(commentsFile, `${JSON.stringify(comments, null, 2)}\n`);
  console.log(`saved ${comments.length} comment(s) to ${path.relative(ROOT, commentsFile)}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
