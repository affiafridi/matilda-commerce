// Claude Code PreToolUse hook for this repository. Stops accidental pushes to protected branches,
// force pushes and visibility changes, and asks the owner before a merge.
// It is a safety net against mistakes, not a security boundary: it only sees commands Claude runs,
// and unusual shell constructions can get past it. Real enforcement is GitHub branch protection.
// Tests: node --test .claude/hooks/guard-git.test.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const PROTECTED = new Set(['main', 'master', 'production']);
const RANK = { allow: 0, ask: 1, deny: 2 };
const USE_PR = 'Push a feature branch and open a pull request instead (CLAUDE.md, Git workflow).';

const deny = (reason) => ({ decision: 'deny', reason });
const ask = (reason) => ({ decision: 'ask', reason });

function git(cwd, ...args) {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

/** Splits a shell line into simple commands, each a list of words. Heredoc bodies are dropped. */
function parse(source) {
  const text = source
    .replace(/\\\r?\n/g, ' ')
    .replace(/<<-?\s*(['"]?)(\w+)\1([^\n]*)\n[\s\S]*?\n\s*\2(?=\s|\)|$)/g, '$3');
  const commands = [];
  let words = [];
  let word = null;
  let quote = '';
  const endWord = () => {
    if (word !== null) words.push(word);
    word = null;
  };
  const endCommand = () => {
    endWord();
    if (words.length) commands.push(words);
    words = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = '';
      else if (c === '\\' && quote === '"' && /["\\$`]/.test(text[i + 1] ?? '')) word += text[++i];
      else word += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      word ??= '';
    } else if (c === '$' && text[i + 1] === '(') {
      // Keep an unquoted $(...) together as one word.
      let depth = 0;
      word ??= '';
      do {
        if (text[i] === '(') depth++;
        if (text[i] === ')') depth--;
        word += text[i++];
      } while (i < text.length && (depth > 0 || word.endsWith('$')));
      i--;
    } else if (/[;&|()\n]/.test(c)) endCommand();
    else if (/\s/.test(c)) endWord();
    else if (c === '#' && word === null) {
      while (i + 1 < text.length && text[i + 1] !== '\n') i++;
    } else if (c === '\\' && /\s/.test(text[i + 1] ?? '')) word = (word ?? '') + text[++i];
    else word = (word ?? '') + c;
  }
  endCommand();
  return commands;
}

/** Removes `VAR=x`, `env`, `sudo` and similar in front of the real command. */
function unwrap(words) {
  let i = 0;
  while (
    i < words.length &&
    /^(\w+=.*|env|sudo|command|exec|time|nohup|then|do|else|!|\{)$/s.test(words[i])
  ) {
    i++;
  }
  return words.slice(i);
}

function checkPush(args, state) {
  const positional = [];
  let force = false;
  let every = false;
  let remove = false;
  let tagsOnly = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (/^--(force|force-with-lease|force-if-includes)(=|$)/.test(a)) force = true;
    else if (a === '--mirror' || a === '--all' || a === '--branches') every = true;
    else if (a === '--delete') remove = true;
    else if (a === '--tags') tagsOnly = true;
    else if (/^(--push-option|--receive-pack|--exec|--repo|-o)$/.test(a)) i++;
    else if (/^-[a-z0-9]+$/i.test(a)) {
      const flags = a.split('o')[0];
      if (flags.includes('f')) force = true;
      if (flags.includes('d')) remove = true;
    } else if (!a.startsWith('-') && !/^\d*[<>]/.test(a)) positional.push(a);
  }
  const refspecs = positional.slice(1);
  if (force || refspecs.some((r) => r.startsWith('+'))) {
    return deny('Force pushes are not allowed in this project. Push to a new branch instead.');
  }
  if (every) return deny(`This pushes every branch, including protected ones. ${USE_PR}`);

  const targets = [];
  if (refspecs.length === 0) {
    if (tagsOnly) return null;
    targets.push(state.branch);
    if (/^(upstream|tracking)$/.test(git(state.cwd, 'config', 'push.default'))) {
      targets.push(git(state.cwd, 'config', `branch.${state.branch}.merge`));
    }
  }
  for (const spec of refspecs) {
    const target = remove ? spec : spec.slice(spec.lastIndexOf(':') + 1);
    const usesCurrent =
      /^(HEAD|@)$/.test(target) || /branch --show-current|--abbrev-ref HEAD/.test(target);
    if (usesCurrent) targets.push(state.branch);
    else if (/[$`]/.test(target)) {
      return ask(`The push target "${target}" is not known in advance. Is it a feature branch?`);
    } else targets.push(target);
  }
  for (const target of targets) {
    const name = target.replace(/^refs\/heads\//, '');
    if (PROTECTED.has(name)) {
      return deny(`"${name}" is protected; it changes only through pull requests. ${USE_PR}`);
    }
  }
  if (targets.includes('')) return ask('The current branch could not be read. Check it first.');
  return null;
}

function checkGit(words, state) {
  let i = 1;
  let cwd = state.cwd;
  while (words[i]?.startsWith('-')) {
    if (words[i] === '-C') cwd = resolve(cwd, words[++i] ?? '.');
    else if (/^(-c|--git-dir|--work-tree|--namespace)$/.test(words[i])) i++;
    i++;
  }
  const [name, ...args] = words.slice(i);
  const here = cwd === state.cwd ? state : { cwd, branch: currentBranch(cwd) };
  if (name === 'push') return checkPush(args, here);
  if (name === 'checkout' || name === 'switch') {
    // Follow branch changes inside one command line, as in `git switch -c x && git push`.
    const create = args.findIndex((a) => /^(-[bBcC]|--create|--orphan)$/.test(a));
    const names = args.filter((a) => !a.startsWith('-'));
    if (create >= 0) here.branch = args[create + 1] ?? '';
    else if (names.length === 1 && !args.includes('--')) {
      const exists = ['refs/heads/', 'refs/remotes/origin/'].some((prefix) =>
        git(cwd, 'rev-parse', '--verify', '--quiet', prefix + names[0]),
      );
      if (exists || PROTECTED.has(names[0])) here.branch = names[0];
    }
  }
  return null;
}

function checkGh(words) {
  const line = words.join(' ');
  if (/^gh pr merge\b/.test(line)) return ask('Merging needs your explicit approval.');
  if (/^gh repo edit\b.*--visibility/.test(line)) {
    return deny('Repository visibility is changed only by the owner, on GitHub.');
  }
  if (/^gh api\b/.test(line)) {
    if (
      /\/pulls\/\d+\/(merge|ccr\/auto_merge)\b/.test(line) &&
      !/(-X|--method)[ =]?GET/.test(line)
    ) {
      return ask('Merging needs your explicit approval.');
    }
    if (/(visibility|private)=/.test(line) && /(-X|--method)[ =]?PATCH/.test(line)) {
      return deny('Repository visibility is changed only by the owner, on GitHub.');
    }
    const ref = line.match(/\/git\/refs\/heads\/([^\s'"?]+)/)?.[1];
    if (ref && PROTECTED.has(ref) && /(-X|--method)[ =]?(PATCH|DELETE)/.test(line)) {
      return deny(`"${ref}" is protected; it changes only through pull requests. ${USE_PR}`);
    }
  }
  return null;
}

function currentBranch(cwd) {
  return git(cwd, 'symbolic-ref', '--short', '-q', 'HEAD');
}

function checkCommand(command, cwd, depth = 0) {
  const state = { cwd, branch: currentBranch(cwd) };
  let worst = null;
  for (const raw of parse(command)) {
    const words = unwrap(raw);
    const program = (words[0] ?? '').replace(/^.*[\\/]/, '').replace(/\.exe$/, '');
    let result = null;
    if (program === 'cd' && words[1]) {
      state.cwd = resolve(state.cwd, words[1]);
      state.branch = currentBranch(state.cwd);
    } else if (program === 'git') result = checkGit(words, state);
    else if (program === 'gh') result = checkGh(['gh', ...words.slice(1)]);
    else if (/^(ba|z|da)?sh$/.test(program) && depth < 3) {
      const script = words.findIndex((w) => /^-[a-z]*c$/.test(w));
      if (script > 0) result = checkCommand(words[script + 1] ?? '', state.cwd, depth + 1);
    }
    if (result && RANK[result.decision] > RANK[worst?.decision ?? 'allow']) worst = result;
  }
  return worst;
}

function checkGithubTool(tool, input) {
  if (/merge_pull_request|enable_pr_auto_merge/.test(tool)) {
    return ask('Merging needs your explicit approval.');
  }
  if (/push_files|create_or_update_file|delete_file/.test(tool)) {
    const branch = String(input.branch ?? '').replace(/^refs\/heads\//, '');
    if (!branch || PROTECTED.has(branch)) {
      return deny(`This writes to a protected or unnamed branch. ${USE_PR}`);
    }
  }
  return null;
}

let result;
try {
  const event = JSON.parse(readFileSync(0, 'utf8'));
  const input = event.tool_input ?? {};
  result = event.tool_name?.startsWith('mcp__')
    ? checkGithubTool(event.tool_name, input)
    : checkCommand(String(input.command ?? ''), event.cwd ?? process.cwd());
} catch (error) {
  result = ask(`The Git guard could not read this command (${error.message}).`);
}
if (result) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: result.decision,
        permissionDecisionReason: result.reason,
      },
    }),
  );
}
