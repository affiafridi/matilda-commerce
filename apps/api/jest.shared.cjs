// Shared transform settings. Some dependencies ship only ES modules: otplib v13 (through
// @scure/@noble) and the HTML parser under sanitize-html. Jest runs CommonJS, so those few packages
// are compiled on the fly (production runs them natively on Node 22.12 and later).
const ESM_ONLY = [
  '@scure',
  '@noble',
  '@otplib',
  'otplib',
  'htmlparser2',
  'entities',
  'domhandler',
  'domutils',
  'dom-serializer',
  'domelementtype',
].join('|');

module.exports = {
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.json', diagnostics: true }],
    '^.+\\.js$': [
      'ts-jest',
      {
        diagnostics: false,
        isolatedModules: true,
        tsconfig: { allowJs: true, module: 'commonjs', target: 'es2022', esModuleInterop: true },
      },
    ],
  },
  transformIgnorePatterns: [
    '/packages/[^/]+/dist/',
    `/node_modules/(?!\\.pnpm/(${ESM_ONLY})|${ESM_ONLY})`,
  ],
};
