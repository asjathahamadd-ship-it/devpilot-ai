import js from '@eslint/js';
import hooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'dist-server', '.data', '.netlify', 'playwright-report', 'test-results'] },
  js.configs.recommended,
  tseslint.configs.recommended,
  { files: ['src/web/**/*.{ts,tsx}'], ...hooks.configs.flat.recommended },
  {
    rules: {
      'no-control-regex': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
);
