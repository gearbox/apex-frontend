import js from '@eslint/js';
import ts from 'typescript-eslint';
import svelte from 'eslint-plugin-svelte';
import globals from 'globals';

const NO_PRODUCT_BRANCHING = [
  'BinaryExpression[operator=/^[!=]==?$/] > Literal[value=/^(vex|synthara)$/]',
  'SwitchCase > Literal.test[value=/^(vex|synthara)$/]',
].map((selector) => ({
  selector,
  message:
    'Do not branch on a product id. Add a field to ProductProfile (src/lib/product/profiles.ts) instead.',
}));

const APP_PATH =
  '/^\\/(app|admin|artists|billing|cast|create|integrations|jobs|library|profile|projects|sessions)([\\/?#]|$)/';
const NO_HARDCODED_APP_PATHS = [
  // `routeId.endsWith('/profile')` inspects a route id; it is not a link.
  `Literal[value=${APP_PATH}]:not(CallExpression[callee.property.name="endsWith"] > Literal)`,
  `TemplateLiteral > TemplateElement:first-child[value.raw=${APP_PATH}]`,
  `SvelteAttribute[key.name="href"] > SvelteLiteral:first-child[value=${APP_PATH}]`,
].map((selector) => ({
  selector,
  message: 'Do not hardcode an app path. Use ROUTES (src/lib/utils/routes.ts) or a path helper.',
}));

export default ts.config(
  js.configs.recommended,
  ...ts.configs.recommended,
  ...svelte.configs['flat/recommended'],
  {
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
  },
  {
    files: ['**/*.svelte', '**/*.svelte.ts'],
    languageOptions: {
      parserOptions: {
        parser: ts.parser,
      },
    },
  },
  {
    files: ['src/**/*.ts', 'src/**/*.svelte'],
    ignores: ['src/**/*.test.ts', 'src/**/*.test.svelte'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/testing/**'],
              message: 'Testing support modules must only be imported by test files.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/lib/components/**/*.svelte', 'src/lib/components/**/*.ts'],
    ignores: ['src/**/*.test.ts', 'src/**/*.test.svelte'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '$lib/api/client',
              importNames: ['default'],
              message:
                'Components do not call the openapi-fetch client. Add an option factory in src/lib/queries/ (AGENTS.md, Architecture & state).',
            },
          ],
          patterns: [
            {
              group: ['**/testing/**'],
              message: 'Testing support modules must only be imported by test files.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/**/*.ts', 'src/**/*.svelte'],
    ignores: ['src/lib/product/**', 'src/**/*.test.ts', 'src/mocks/**'],
    rules: {
      'no-restricted-syntax': ['error', ...NO_PRODUCT_BRANCHING, ...NO_HARDCODED_APP_PATHS],
    },
  },
  // The one place that spells the paths out. Later blocks replace a rule's options, so the
  // product rule is repeated here.
  {
    files: ['src/lib/utils/routes.ts'],
    rules: { 'no-restricted-syntax': ['error', ...NO_PRODUCT_BRANCHING] },
  },
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'svelte/require-each-key': 'error',
      'svelte/no-navigation-without-resolve': 'off',
    },
  },
  {
    ignores: [
      '**/build/',
      '**/.svelte-kit/',
      '**/node_modules/',
      '**/playwright-report/',
      '**/test-results/',
      'coverage/',
      'src/paraglide/',
    ],
  },
);
