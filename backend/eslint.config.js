import js from '@eslint/js';
import globals from 'globals';
import promisePlugin from 'eslint-plugin-promise';
import prettier from 'eslint-config-prettier';

export default [
  { ignores: ['node_modules/', 'dist/'] },
  js.configs.recommended,
  promisePlugin.configs['flat/recommended'],
  {
    files: ['**/*.js'],
    languageOptions: {
      sourceType: 'module',
      globals: globals.node,
    },
    rules: {
      eqeqeq: 'error',
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
    },
  },
  prettier, // keep last so Prettier owns formatting rules
];
