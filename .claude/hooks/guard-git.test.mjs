// Safe tests for guard-git.mjs: commands are only given to the hook as text and never run.
// Branches exist only in a temporary repository that is removed afterwards.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const hook = fileURLToPath(new URL('./guard-git.mjs', import.meta.url));
let repo;
const git = (...args) =>
  execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: 'pipe', input: '' }).trim();

before(() => {
  repo = mkdtempSync(join(tmpdir(), 'guard-git-'));
  git('init', '-q', '-b', 'main');
  const tree = git('hash-object', '-t', 'tree', '-w', '--stdin');
  const who = ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid'];
  const commit = git(...who, 'commit-tree', tree, '-m', 'test');
  for (const name of ['main', 'feature/x']) git('update-ref', `refs/heads/${name}`, commit);
});
after(() => rmSync(repo, { recursive: true, force: true }));

function run(event) {
  const out = spawnSync(process.execPath, [hook], { input: event, encoding: 'utf8' });
  assert.equal(out.status, 0, out.stderr);
  return out.stdout ? JSON.parse(out.stdout).hookSpecificOutput.permissionDecision : 'allow';
}
const decide = (branch, command) => {
  git('symbolic-ref', 'HEAD', `refs/heads/${branch}`);
  return run(JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: repo }));
};

const cases = [
  // Protected branches
  ['deny', 'main', 'git push'],
  ['deny', 'main', 'git push origin'],
  ['deny', 'main', 'git push -u origin HEAD'],
  ['deny', 'feature/x', 'git push origin main'],
  ['deny', 'feature/x', 'git push origin HEAD:main'],
  ['deny', 'feature/x', 'git push origin feature/x:refs/heads/production'],
  ['deny', 'feature/x', 'git push origin --delete master'],
  ['deny', 'feature/x', 'git push origin :main'],
  ['deny', 'feature/x', 'git push --all origin'],
  ['deny', 'feature/x', 'git -c color.ui=never push origin "main"'],
  ['deny', 'feature/x', 'pnpm check && git push origin main 2>&1 | tail -3'],
  ['deny', 'feature/x', 'git checkout main && git push'],
  ['deny', 'feature/x', 'bash -c "git push origin main"'],
  ['deny', 'feature/x', 'GIT_TRACE=1 git push origin main'],
  ['deny', 'main', 'git push -u origin "$(git branch --show-current)"'],
  // Force pushes
  ['deny', 'feature/x', 'git push --force origin feature/x'],
  ['deny', 'feature/x', 'git push --force-with-lease'],
  ['deny', 'feature/x', 'git push -uf origin feature/x'],
  ['deny', 'feature/x', 'git push origin +feature/x'],
  // Owner decisions
  ['ask', 'feature/x', 'gh pr merge 3 --merge'],
  ['ask', 'feature/x', 'gh api -X PUT repos/o/r/pulls/3/merge'],
  ['ask', 'feature/x', 'git push origin "$TARGET"'],
  ['deny', 'feature/x', 'gh repo edit --visibility private'],
  ['deny', 'feature/x', 'gh api -X PATCH repos/o/r/git/refs/heads/main -f sha=abc'],
  // Normal work
  ['allow', 'feature/x', 'git push'],
  ['allow', 'feature/x', 'git push -u origin feature/x'],
  ['allow', 'feature/x', 'git push -u origin $(git branch --show-current)'],
  ['allow', 'feature/x', 'git push origin fix/main-menu'],
  ['allow', 'main', 'git switch -c fix/cart && git push -u origin HEAD'],
  ['allow', 'main', 'git checkout feature/x && git push'],
  ['allow', 'main', 'git pull origin main'],
  ['allow', 'main', 'git status # git push origin main'],
  ['allow', 'feature/x', 'git commit -m "docs: never git push origin main"'],
  ['allow', 'feature/x', "git commit -F - <<'MSG'\ngit push origin main\nMSG"],
  ['allow', 'feature/x', 'gh pr view 3'],
  ['allow', 'feature/x', 'pnpm check'],
];
for (const [expected, branch, command] of cases) {
  test(`${expected} on ${branch}: ${command}`, () => {
    assert.equal(decide(branch, command), expected);
  });
}

test('GitHub connector tools follow the same rules', () => {
  const tool = (name, input) => run(JSON.stringify({ tool_name: name, tool_input: input }));
  assert.equal(tool('mcp__github__push_files', { branch: 'main' }), 'deny');
  assert.equal(tool('mcp__github__create_or_update_file', {}), 'deny');
  assert.equal(tool('mcp__github__push_files', { branch: 'feature/x' }), 'allow');
  assert.equal(tool('mcp__github__merge_pull_request', { pullNumber: 3 }), 'ask');
});

test('asks instead of allowing when the input cannot be read', () => {
  assert.equal(run('not json'), 'ask');
});
