import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { header, tagLine } from '../node/terminal/theme.js';

export function scaffold() {
  console.log(header('scaffold', 'https://github.com/rnd-pro/jsda-template'));
  try {
    execSync('npx -y degit rnd-pro/jsda-template .', { stdio: 'inherit' });
  } catch (e) {
    throw new Error('Failed to scaffold project from template: ' + e.message, {
      cause: e,
    });
  }

  if (fs.existsSync('./package.json')) {
    let folderName = path.basename(process.cwd());
    let pkgStr = fs.readFileSync('./package.json', 'utf8');
    let pkg = JSON.parse(pkgStr);
    pkg.name = folderName;
    pkg.version = '0.0.1';
    fs.writeFileSync('./package.json', JSON.stringify(pkg, null, 2) + '\n', 'utf8');
  }

  if (fs.existsSync('./package-lock.json')) {
    fs.unlinkSync('./package-lock.json');
  }

  let secretsDir = path.join(process.cwd(), 'secrets');
  if (!fs.existsSync(secretsDir)) {
    fs.mkdirSync(secretsDir, { recursive: true });
  }
  fs.writeFileSync(path.join(secretsDir, 'access.js'), 'export default \'\';\n', 'utf8');

  console.log(tagLine('DONE', 'green', `Project "${path.basename(process.cwd())}" is ready. Next: npm install`));
}
