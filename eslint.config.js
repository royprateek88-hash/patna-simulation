import globals from 'globals';

const correctness = {
  'no-dupe-args': 'error',
  'no-dupe-class-members': 'error',
  'no-dupe-keys': 'error',
  'no-func-assign': 'error',
  'no-import-assign': 'error',
  'no-const-assign': 'error',
  'no-unreachable': 'error',
  'no-duplicate-imports': 'error',
};

export default [
  { ignores: ['tools/results/**', 'tools/osm/cache/**', '**/node_modules/**'] },
  {
    files: ['src/**/*.js'],
    languageOptions: { globals: { ...globals.browser, ...globals.worker } },
    rules: {
      ...correctness,
      'no-undef': 'error',
      'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
    },
  },
  {
    files: ['src/audio/engine-worklet.js'],
    languageOptions: {
      globals: { sampleRate: 'readonly', AudioWorkletProcessor: 'readonly', registerProcessor: 'readonly' },
    },
  },
  // Browser callbacks inside Playwright tests also refer to globals injected by the game.
  { files: ['tools/**/*.mjs'], rules: correctness },
];
