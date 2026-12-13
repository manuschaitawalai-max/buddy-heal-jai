import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', 'design/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
