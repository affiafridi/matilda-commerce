import { startupProblems } from './lib/startup-check';

// In production, missing settings stop the server with a clear message instead of broken pages.
if (process.env.NODE_ENV === 'production' && process.env.NEXT_PHASE !== 'phase-production-build') {
  const problems = startupProblems(process.env);
  if (problems.length > 0) {
    console.error(`Missing or invalid settings:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    process.exit(1);
  }
}
