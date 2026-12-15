#!/usr/bin/env node
/**
 * Content validation for the blog:
 *  - coherence: front matter, slugs, tree lineage (DAG), glossary counts/links
 *  - anonymization: private denylist (env or local ignored file), emails, documents, phone
 *  - secrets: common token patterns in content and source
 *
 * Private terms never appear in this repository's output: matches are reported
 * only by file, line and rule.
 */
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT = path.join(ROOT, 'content');
const PUBLIC = path.join(ROOT, 'public');

const errors = [];
const warnings = [];
const notes = [];
let unpublishedLinkCount = 0;
const unpublishedLinkFiles = new Set();

const rel = (file) => path.relative(ROOT, file) || file;
const addError = (file, line, msg) => errors.push({ file: rel(file), line, msg });
const addWarning = (file, line, msg) => warnings.push({ file: rel(file), line, msg });

const normalizeText = (value) =>
  String(value).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function walk(dir, filter, out = []) {
  if (!existsSync(dir)) return out;
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await walk(full, filter, out);
    } else if (!filter || filter(full)) {
      out.push(full);
    }
  }
  return out;
}

const SECRET_RULES = [
  { name: 'GitHub token', re: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/ },
  { name: 'GitLab token', re: /\bglpat-[A-Za-z0-9_-]{10,}\b/ },
  { name: 'AWS access key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'Private key block', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: 'OAuth2 URL credential', re: /oauth2:[A-Za-z0-9_-]{10,}@/ },
  { name: 'Google API key', re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
];

const ALLOWED_EMAILS = new Set(['dev.gcarvalho@gmail.com']);
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const CPF_RE = /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/;
const CNPJ_RE = /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/;
const PHONE_RE = /(?:\+55\s?)?(?:\(\d{2}\)\s?9?\d{4}[-\s]?\d{4}|\+55\s?\d{2}\s?9?\d{4}[-\s]?\d{4})/;

async function loadDenyRules() {
  let lines = (process.env.CONTENT_DENYLIST || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const localFile = path.join(ROOT, '.validation', 'denylist.txt');
  if (!lines.length && existsSync(localFile)) {
    lines = (await readFile(localFile, 'utf8'))
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'));
  }

  if (!lines.length) {
    addWarning(localFile, 0, 'CONTENT_DENYLIST not set; only generic patterns were checked');
  }

  return lines
    .map((term) => {
      const parts = normalizeText(term)
        .split(/[\s\-_]+/)
        .filter(Boolean)
        .map(escapeRegExp);
      if (!parts.length) return null;
      return new RegExp(`(^|[^a-z0-9])${parts.join('[\\s\\-_]*')}([^a-z0-9]|$)`);
    })
    .filter(Boolean);
}

async function scanText(file, denyRules, options = {}) {
  const raw = await readFile(file, 'utf8');
  const text = raw.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  const lines = text.split(/\r?\n/);

  lines.forEach((line, index) => {
    const lineNo = index + 1;
    const normalized = normalizeText(line);

    denyRules.forEach((rule, ruleIndex) => {
      if (rule.test(normalized)) {
        addError(file, lineNo, `private term match (denylist #${ruleIndex + 1})`);
      }
    });

    for (const secret of SECRET_RULES) {
      if (secret.re.test(line)) {
        addError(file, lineNo, `possible secret: ${secret.name}`);
      }
    }

    for (const match of line.matchAll(EMAIL_RE)) {
      if (!ALLOWED_EMAILS.has(match[0].toLowerCase())) {
        addError(file, lineNo, 'unexpected email address (redacted)');
      }
    }

    if (options.piiFormat !== false) {
      if (CPF_RE.test(line)) addError(file, lineNo, 'possible CPF (redacted)');
      if (CNPJ_RE.test(line)) addError(file, lineNo, 'possible CNPJ (redacted)');
      if (PHONE_RE.test(line)) addError(file, lineNo, 'possible phone number (redacted)');
    }
  });
}

function parseFrontMatter(file, text) {
  if (!text.startsWith('---')) return { data: {}, body: text, startLine: 0 };
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) {
    addError(file, 1, 'unterminated front matter block');
    return { data: {}, body: text, startLine: 0 };
  }
  let data = {};
  try {
    const parsed = yaml.load(match[1]);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = parsed;
  } catch (error) {
    addError(file, 1, `invalid YAML front matter: ${String(error.message).split('\n')[0]}`);
  }
  return { data, body: text.slice(match[0].length), startLine: match[0].split(/\r?\n/).length };
}

function stripCode(body) {
  return body
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`\n]+`/g, '');
}

function checkMarkdown(file, body, startLine) {
  const lines = body.split(/\r?\n/);
  let inFence = false;
  let fenceCount = 0;
  let lastHeading = 0;

  lines.forEach((line, index) => {
    if (/^```/.test(line.trim())) {
      inFence = !inFence;
      fenceCount += 1;
      return;
    }
    if (inFence) return;

    const heading = /^(#{1,6})\s+/.exec(line);
    if (heading) {
      const level = heading[1].length;
      if (lastHeading && level > lastHeading + 1) {
        addWarning(file, startLine + index, `heading jump from h${lastHeading} to h${level}`);
      }
      lastHeading = level;
    }
  });

  if (inFence || fenceCount % 2 !== 0) {
    addError(file, startLine, 'unbalanced code fences');
  }
}

const TREE_KEYS = new Set(['label', 'parents', 'revision', 'revisions']);
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function validateTree(post) {
  const { file, data } = post;
  const tree = data.tree;
  if (tree === undefined) return;

  if (!tree || typeof tree !== 'object' || Array.isArray(tree)) {
    addError(file, 1, 'tree must be a mapping');
    return;
  }

  for (const key of Object.keys(tree)) {
    if (!TREE_KEYS.has(key)) addError(file, 1, `unknown tree key: ${key}`);
  }

  if (tree.label !== undefined && (typeof tree.label !== 'string' || !tree.label.trim())) {
    addError(file, 1, 'tree.label must be a non-empty string');
  }

  if (tree.parents !== undefined) {
    if (!Array.isArray(tree.parents) || tree.parents.some((item) => typeof item !== 'string')) {
      addError(file, 1, 'tree.parents must be a list of post slugs');
    } else if (new Set(tree.parents).size !== tree.parents.length) {
      addError(file, 1, 'tree.parents has duplicate entries');
    }
  }

  if (tree.revision !== undefined) {
    if (!Number.isInteger(tree.revision) || tree.revision < 1) {
      addError(file, 1, 'tree.revision must be an integer >= 1');
    }
  }

  if (tree.revisions !== undefined) {
    if (!Array.isArray(tree.revisions)) {
      addError(file, 1, 'tree.revisions must be a list');
    } else {
      tree.revisions.forEach((rev, index) => {
        if (!rev || typeof rev !== 'object') {
          addError(file, 1, `tree.revisions[${index}] must be a mapping`);
          return;
        }
        if (rev.n !== undefined && !Number.isInteger(rev.n)) {
          addError(file, 1, `tree.revisions[${index}].n must be an integer`);
        }
        if (rev.date !== undefined && typeof rev.date !== 'string') {
          addError(file, 1, `tree.revisions[${index}].date must be a string`);
        }
        if (rev.by !== undefined && typeof rev.by !== 'string') {
          addError(file, 1, `tree.revisions[${index}].by must be a string`);
        }
        if (rev.note !== undefined && typeof rev.note !== 'string') {
          addError(file, 1, `tree.revisions[${index}].note must be a string`);
        }
      });
    }
  }

  if (Number(tree.revision) > 1 && !(Array.isArray(tree.revisions) && tree.revisions.length)) {
    addWarning(file, 1, 'tree.revision > 1 without tree.revisions history');
  }
}

function linkTargets(body) {
  const plain = stripCode(body);
  const targets = [];
  const linkRe = /\]\((\/posts\/([a-z0-9-]+)\/?)\)/g;
  let match;
  while ((match = linkRe.exec(plain)) !== null) {
    targets.push(match[2]);
  }
  return targets;
}

function checkCycle(startId, postsByLang) {
  const state = {};
  const stack = [];

  function visit(id) {
    if (state[id] === 2) return null;
    if (state[id] === 1) {
      const index = stack.indexOf(id);
      return stack.slice(index).concat(id);
    }
    state[id] = 1;
    stack.push(id);
    const post = postsByLang.get(id);
    const parents = post && Array.isArray(post.data.tree?.parents) ? post.data.tree.parents : [];
    for (const parentId of parents) {
      const cycle = visit(parentId);
      if (cycle) return cycle;
    }
    stack.pop();
    state[id] = 2;
    return null;
  }

  return visit(startId);
}

function validateGlossary(glossaryText, postAliases) {
  const { body } = parseFrontMatter(path.join(CONTENT, 'pt', 'termos-tecnicos.md'), glossaryText);
  const tableSlugs = [];
  const tableDuplicates = new Set();

  for (const line of body.split(/\r?\n/)) {
    const row = /^\|\s*[^|]+\|\s*\[[^\]]+\]\(\/posts\/([a-z0-9-]+)\/\)\s*\|/.exec(line);
    if (!row) continue;
    if (tableSlugs.includes(row[1])) tableDuplicates.add(row[1]);
    tableSlugs.push(row[1]);
  }

  const uniqueSlugs = Array.from(new Set(tableSlugs));
  for (const slug of tableDuplicates) {
    addError(path.join(CONTENT, 'pt', 'termos-tecnicos.md'), 0, `glossary lists "${slug}" more than once`);
  }

  // The glossary intro must declare the term count and it must match the tables.
  const declared = /\*\*(\d+)\s+termos\*\*/.exec(body);
  if (!declared) {
    addError(path.join(CONTENT, 'pt', 'termos-tecnicos.md'), 0, 'glossary intro must declare the term count (e.g. **N termos**)');
  } else if (Number(declared[1]) !== uniqueSlugs.length) {
    addError(
      path.join(CONTENT, 'pt', 'termos-tecnicos.md'),
      0,
      `glossary says ${declared[1]} terms but has ${uniqueSlugs.length} unique entries`
    );
  }

  const trailSlugs = [];
  for (const line of body.split(/\r?\n/)) {
    const trail = /^\d+\.\s+\[[^\]]+\]\(\/posts\/([a-z0-9-]+)\/\)\s*$/.exec(line);
    if (trail) trailSlugs.push(trail[1]);
  }
  for (const slug of trailSlugs) {
    if (!uniqueSlugs.includes(slug)) {
      addError(path.join(CONTENT, 'pt', 'termos-tecnicos.md'), 0, `trail references a slug not in the glossary tables: ${slug}`);
    }
  }

  const aliases = postAliases.pt;
  const published = uniqueSlugs.filter((slug) => aliases.has(slug)).length;
  const comingSoon = uniqueSlugs.length - published;
  notes.push(`glossary: ${uniqueSlugs.length} terms, ${published} published, ${comingSoon} coming soon`);

  return { uniqueSlugs, aliases };
}

async function main() {
  if (!existsSync(CONTENT) || !existsSync(path.join(CONTENT, 'pt'))) {
    console.error('content/ directory not found. Clone with --recurse-submodules or initialize the content submodule.');
    process.exit(2);
  }

  const denyRules = await loadDenyRules();

  // 1. Anonymization / secrets scan: content + site source (+ built output if present)
  const contentFiles = await walk(CONTENT, (file) => file.endsWith('.md'));
  const commentsFiles = await walk(CONTENT, (file) => path.basename(file) === 'comments.json');
  for (const file of contentFiles) {
    await scanText(file, denyRules);
  }
  for (const file of commentsFiles) {
    await scanText(file, denyRules);
    let comments;
    try {
      comments = JSON.parse(await readFile(file, 'utf8'));
    } catch (error) {
      addError(file, 1, `invalid JSON: ${String(error.message).split('\n')[0]}`);
      continue;
    }
    if (!Array.isArray(comments)) {
      addError(file, 1, 'comments.json must be a JSON array');
      continue;
    }
    comments.forEach((comment, index) => {
      if (!comment || typeof comment !== 'object' || Array.isArray(comment)) {
        addError(file, 1, `comment #${index + 1} must be an object`);
        return;
      }
      for (const key of Object.keys(comment)) {
        if (!['date', 'body'].includes(key)) {
          addError(file, 1, `comment #${index + 1} has unexpected key "${key}" (only date and body are public)`);
        }
      }
      if (
        typeof comment.date !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(comment.date) ||
        Number.isNaN(new Date(comment.date).getTime())
      ) {
        addError(file, 1, `comment #${index + 1} has an invalid date`);
      }
      if (typeof comment.body !== 'string' || !comment.body.trim() || comment.body.length > 2000) {
        addError(file, 1, `comment #${index + 1} has an invalid body`);
      }
    });
    if (!existsSync(path.join(path.dirname(file), 'index.md'))) {
      addError(file, 1, 'comments.json must live inside a post page bundle');
    }
  }
  if (commentsFiles.length) notes.push(`comment files validated: ${commentsFiles.length}`);

  const sourceFiles = [];
  const sourceCandidates = [
    path.join(ROOT, 'hugo.toml'),
    path.join(ROOT, 'README.md'),
    path.join(ROOT, 'package.json'),
    path.join(ROOT, '.cspell.json'),
  ];
  for (const file of sourceCandidates) {
    if (existsSync(file)) sourceFiles.push(file);
  }
  sourceFiles.push(
    ...(await walk(path.join(ROOT, 'layouts'), null)).filter((file) => /\.(html|json|xml)$/.test(file)),
    ...(await walk(path.join(ROOT, 'assets'), (file) => /\.(js|css)$/.test(file) && !file.includes(`${path.sep}vendor${path.sep}`))),
    ...(await walk(path.join(ROOT, '.github'), (file) => /\.(ya?ml)$/.test(file)))
  );
  for (const file of sourceFiles) {
    await scanText(file, denyRules);
  }

  if (existsSync(PUBLIC)) {
    const draftFiles = await walk(PUBLIC, (file) => file.includes(`${path.sep}drafts${path.sep}`));
    if (draftFiles.length) {
      addError(PUBLIC, 0, `draft content found in build output (${draftFiles.length} files)`);
    }
    const builtFiles = await walk(PUBLIC, (file) => /\.(html|xml|json|txt)$/.test(file));
    for (const file of builtFiles) {
      await scanText(file, denyRules, { piiFormat: false });
    }
    notes.push(`built output scanned: ${builtFiles.length} files`);
  }

  // 2. Coherence: front matter, posts, pages, glossary, lineage
  const postsByLang = { pt: new Map(), en: new Map() };
  const postAliases = { pt: new Map(), en: new Map() };
  const posts = [];

  for (const lang of ['pt', 'en']) {
    const postsDir = path.join(CONTENT, lang, 'posts');
    const files = await walk(postsDir, (file) => file.endsWith('.md') && path.basename(file) !== '_index.md');
    for (const file of files) {
      const text = await readFile(file, 'utf8');
      const { data, body, startLine } = parseFrontMatter(file, text);
      const base = path.basename(file) === 'index.md' ? path.basename(path.dirname(file)) : path.basename(file, '.md');

      if (!data.title || typeof data.title !== 'string') addError(file, 1, 'post is missing a title');
      if (!data.date) addError(file, 1, 'post is missing a date');
      if (data.date && Number.isNaN(new Date(data.date).getTime())) addError(file, 1, 'post date is invalid');
      if (!data.description && !data.summary) addError(file, 1, 'post needs description or summary');
      if (data.slug !== undefined && (typeof data.slug !== 'string' || !SLUG_RE.test(data.slug))) {
        addError(file, 1, 'post slug must be kebab-case');
      }
      if (data.tags !== undefined && (!Array.isArray(data.tags) || data.tags.some((tag) => typeof tag !== 'string'))) {
        addError(file, 1, 'tags must be a list of strings');
      }

      const id = typeof data.slug === 'string' && data.slug ? data.slug : base;
      const post = { file, lang, id, base, data, body, startLine };

      if (postsByLang[lang].has(id)) {
        addError(file, 1, `duplicate post slug "${id}" (also used by ${rel(postsByLang[lang].get(id).file)})`);
      }
      postsByLang[lang].set(id, post);
      postAliases[lang].set(id, post);
      postAliases[lang].set(base, post);
      posts.push(post);

      validateTree(post);
      checkMarkdown(file, body, startLine);
    }
  }

  // cross-post lineage checks
  for (const post of posts) {
    const parents = Array.isArray(post.data.tree?.parents) ? post.data.tree.parents : [];
    for (const parentId of parents) {
      if (parentId === post.id || parentId === post.base) {
        addError(post.file, 1, 'tree.parents cannot reference the post itself');
        continue;
      }
      if (!postAliases[post.lang].has(parentId)) {
        addError(post.file, 1, `tree.parents references unknown post "${parentId}"`);
      }
    }

    const cycle = checkCycle(post.id, postAliases[post.lang]);
    if (cycle) {
      addError(post.file, 1, `tree.parents contains a cycle: ${cycle.join(' -> ')}`);
    }
  }

  // internal post links in every markdown file
  for (const file of contentFiles) {
    const text = await readFile(file, 'utf8');
    const { body, startLine } = parseFrontMatter(file, text);
    const lang = file.includes(`${path.sep}content${path.sep}pt${path.sep}`) ? 'pt' : 'en';
    const missing = new Set();
    const existing = new Set();

    for (const slug of linkTargets(body)) {
      if (postAliases[lang].has(slug)) existing.add(slug);
      else missing.add(slug);
    }

    const isGlossary = rel(file) === path.join('content', 'pt', 'termos-tecnicos.md');
    if (missing.size && !isGlossary) {
      unpublishedLinkCount += missing.size;
      unpublishedLinkFiles.add(rel(file));
    }
    if (isGlossary) {
      notes.push(`glossary links: ${existing.size} published, ${missing.size} coming soon`);
    }
  }
  if (unpublishedLinkCount) {
    notes.push(
      `unpublished post links (rendered as coming soon): ${unpublishedLinkCount} in ${unpublishedLinkFiles.size} file(s)`
    );
  }

  // glossary consistency
  const glossaryFile = path.join(CONTENT, 'pt', 'termos-tecnicos.md');
  if (existsSync(glossaryFile)) {
    validateGlossary(await readFile(glossaryFile, 'utf8'), postAliases);
  } else {
    addWarning(glossaryFile, 0, 'glossary page not found');
  }

  // 3. Report
  for (const warning of warnings) {
    console.warn(`warning ${warning.file}${warning.line ? `:${warning.line}` : ''} - ${warning.msg}`);
  }
  for (const error of errors) {
    console.error(`error ${error.file}${error.line ? `:${error.line}` : ''} - ${error.msg}`);
  }
  for (const note of notes) {
    console.log(`info: ${note}`);
  }

  console.log(
    `validate-content: ${contentFiles.length} content files, ${posts.length} posts, ${errors.length} error(s), ${warnings.length} warning(s)`
  );

  if (errors.length) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
