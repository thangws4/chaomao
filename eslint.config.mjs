import ts from 'typescript-eslint'

export default [
  { ignores: ['dist/**', 'out/**', '.vscode-test/**'] },
  ...ts.configs.recommended,
  { files: ['**/*.cjs'], rules: { '@typescript-eslint/no-require-imports': 'off' } }
]
