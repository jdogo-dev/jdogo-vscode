// Downloads current stable VS Code into .vscode-test (once) and runs test/suite inside it with this extension.
import { resolve } from 'node:path';
import { runTests } from '@vscode/test-electron';

const root = resolve(__dirname, '../..');
runTests({
  version: process.env.VSCODE_VERSION || 'stable',
  extensionDevelopmentPath: root,
  extensionTestsPath: resolve(root, 'out/test/suite/index.js'),
  launchArgs: [resolve(root, 'test/fixture'), '--disable-extensions', '--skip-welcome', '--skip-release-notes', '--disable-workspace-trust'],
  extensionTestsEnv: { JDOGO_TEST: '1' },
}).catch((e) => { console.error(e); process.exit(1); });
