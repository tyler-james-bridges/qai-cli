const fs = require('fs');

const MARKER = '<!-- qai-crawl-report -->';
const MAX_BODY = 60000;

function commentBody(markdown) {
  let report = String(markdown || '').trim();
  if (report.length > MAX_BODY) {
    report = `${report.slice(0, MAX_BODY)}\n\nReport truncated for the GitHub comment.`;
  }
  return `${MARKER}\n${report}\n`;
}

async function requestJson(fetchImpl, url, options) {
  const response = await fetchImpl(url, options);
  const text = await response.text();
  let body = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = { message: text.slice(0, 300) };
    }
  }
  if (!response.ok) {
    const detail = (body && (body.message || body.error)) || response.status;
    throw new Error(`GitHub comment request failed (HTTP ${response.status}: ${detail}).`);
  }
  return body;
}

async function findExisting(fetchImpl, apiBase, repo, pr, token) {
  for (let page = 1; page <= 5; page += 1) {
    const comments = await requestJson(
      fetchImpl,
      `${apiBase}/repos/${repo}/issues/${pr}/comments?per_page=100&page=${page}`,
      {
        headers: {
          accept: 'application/vnd.github+json',
          authorization: `Bearer ${token}`,
          'user-agent': 'qai-cli',
        },
      },
    );
    if (!Array.isArray(comments) || comments.length === 0) return null;
    const match = comments.find((comment) => comment.body && comment.body.includes(MARKER));
    if (match) return match;
    if (comments.length < 100) return null;
  }
  return null;
}

async function upsertComment({
  token,
  repo,
  pr,
  markdown,
  fetchImpl = globalThis.fetch,
  apiBase = 'https://api.github.com',
}) {
  if (!token) {
    return { updated: false, reason: 'GITHUB_TOKEN is not set, so no pull request comment was posted.' };
  }
  if (!repo || !pr) {
    return { updated: false, reason: 'No pull request number, so no comment was posted.' };
  }
  const body = commentBody(markdown);
  const headers = {
    accept: 'application/vnd.github+json',
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
    'user-agent': 'qai-cli',
  };
  const existing = await findExisting(fetchImpl, apiBase, repo, pr, token);
  if (existing) {
    await requestJson(fetchImpl, `${apiBase}/repos/${repo}/issues/comments/${existing.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ body }),
    });
    return { updated: true, created: false, id: existing.id };
  }
  const created = await requestJson(fetchImpl, `${apiBase}/repos/${repo}/issues/${pr}/comments`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ body }),
  });
  return { updated: true, created: true, id: created && created.id };
}

async function main() {
  const reportPath = process.env.REPORT_PATH;
  if (!reportPath || !fs.existsSync(reportPath)) {
    console.error('Crawl report was not found, so no pull request comment was posted.');
    return;
  }
  try {
    const result = await upsertComment({
      token: process.env.GITHUB_TOKEN,
      repo: process.env.GITHUB_REPOSITORY,
      pr: process.env.PR_NUMBER,
      markdown: fs.readFileSync(reportPath, 'utf8'),
    });
    if (!result.updated) console.error(result.reason);
  } catch (error) {
    console.error(error.message);
  }
}

if (require.main === module) {
  main();
}

module.exports = {
  MARKER,
  commentBody,
  upsertComment,
};
