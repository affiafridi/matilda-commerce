// Claude Code PreToolUse hook (see CLAUDE.md, "Git and GitHub workflow").
// Stops Claude's own shell commands from pushing to a protected branch or force-pushing.
// It only sees commands Claude runs through its Bash and PowerShell tools; your own terminal,
// GitHub Desktop and the GitHub website are not affected. Exit code 2 blocks the command and
// shows the reason to Claude; anything else lets it run.
import { execFileSync } from 'node:child_process';

const PROTECTED = new Set(['main', 'master', 'production']);
const FORCE_FLAGS = new Set(['-f', '--force', '--force-if-includes', '--mirror', '--all']);

function tokenize(segment) {
  const tokens = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(segment))) tokens.push(m[1] ?? m[2] ?? m[3]);
  return tokens;
}

function currentBranch(dir) {
  try {
    return execFileSync('git', ['-C', dir, 'symbolic-ref', '--quiet', '--short', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
    }).trim();
  } catch {
    return '';
  }
}

const branchName = (ref) => ref.replace(/^\+/, '').replace(/^refs\/heads\//, '');

// Returns a reason to block, or null.
function checkPush(tokens, cwd) {
  const gitAt = tokens.findIndex((t) => /(^|[\\/])git(\.exe)?$/i.test(t));
  if (gitAt < 0) return null;
  let i = gitAt + 1;
  let dir = cwd;
  while (i < tokens.length && tokens[i].startsWith('-')) {
    if (tokens[i] === '-C') dir = tokens[++i] ?? dir;
    else if (tokens[i] === '-c') i++;
    i++;
  }
  if (tokens[i] !== 'push') return null;

  const args = tokens.slice(i + 1);
  const flags = args.filter((a) => a.startsWith('-'));
  const positional = args.filter((a) => !a.startsWith('-'));
  for (const f of flags) {
    const shortWithF = !f.startsWith('--') && /^-[a-z]*f/i.test(f);
    if (FORCE_FLAGS.has(f) || f.startsWith('--force-with-lease') || shortWithF) {
      return `force or bulk push (${f}) is not allowed`;
    }
  }
  const deleting = flags.includes('--delete') || flags.includes('-d');
  const refspecs = positional.slice(1);
  if (refspecs.length === 0) {
    const branch = currentBranch(dir);
    if (PROTECTED.has(branch)) return `the current branch is ${branch}`;
    return null;
  }
  for (const spec of refspecs) {
    if (spec.startsWith('+')) return `force refspec ${spec} is not allowed`;
    // "src:dst" pushes src to dst, ":dst" deletes dst, and a bare name pushes to the same name.
    const colon = spec.lastIndexOf(':');
    let target = colon < 0 ? spec : spec.slice(colon + 1);
    if (target === 'HEAD') target = currentBranch(dir);
    target = branchName(target);
    if (PROTECTED.has(target)) {
      const removes = deleting || colon === 0;
      return removes ? `deleting ${target} is not allowed` : `pushing to ${target} is not allowed`;
    }
  }
  return null;
}

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => (input += chunk));
process.stdin.on('end', () => {
  let payload;
  try {
    payload = JSON.parse(input);
  } catch {
    process.exit(0);
  }
  const command = String(payload?.tool_input?.command ?? '');
  if (!/\bgit\b/.test(command) || !/\bpush\b/.test(command)) process.exit(0);
  const cwd = payload?.cwd || process.cwd();
  for (const segment of command.split(/&&|\|\||[;|\n]/)) {
    const reason = checkPush(tokenize(segment), cwd);
    if (reason) {
      process.stderr.write(
        `Blocked by the project's git push guard: ${reason}. main, master and production change ` +
          'only through pull requests the owner merges, and force pushes are never used. Push a ' +
          'task branch and open or update its pull request instead (CLAUDE.md, "Git and GitHub workflow").\n',
      );
      process.exit(2);
    }
  }
  process.exit(0);
});
