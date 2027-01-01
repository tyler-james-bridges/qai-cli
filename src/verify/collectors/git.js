const { runGit } = require('../utils');
const { makeEvidence, sourceError } = require('./common');

async function collectGit(check, context) {
  try {
    const head = runGit(['rev-parse', 'HEAD'], context.repoPath).trim();
    const branch = runGit(['branch', '--show-current'], context.repoPath).trim() || null;
    const status = runGit(['status', '--porcelain'], context.repoPath).trim();
    const matches = head.toLowerCase() === context.contract.revision.toLowerCase();
    const dirty = Boolean(status);
    const passed = matches && !dirty;

    return makeEvidence(check, 'git.local', {
      source: 'git',
      locator: `git:${head}`,
      observedAt: context.now.toISOString(),
      subject: { repository: context.repoPath, revision: head },
      status: passed ? 'pass' : 'fail',
      expected: { revision: context.contract.revision, dirty: false },
      observed: { revision: head, dirty },
      reason: passed
        ? `Local HEAD matches target revision ${head} and the worktree is clean.`
        : !matches
          ? `Local HEAD ${head} does not match target revision ${context.contract.revision}.`
          : 'Local worktree has uncommitted changes and does not exactly match the target revision.',
      facts: { head, branch, dirty },
    });
  } catch (error) {
    return sourceError(
      check,
      'git.local',
      `Could not inspect Git repository: ${error.message}`,
      null,
      {
        code: 'GIT_ERROR',
        humanAction: 'Verify --repo points to an accessible Git worktree.',
      },
    );
  }
}

module.exports = collectGit;
