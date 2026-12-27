const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const folder = path.join(__dirname, '../public');
const read = (file) => fs.readFileSync(path.join(folder, file), 'utf8');
const files = fs.readdirSync(folder);

test('every icon the pages ask for has been drawn', () => {
  const drawn = fs.readdirSync(path.join(folder, 'icons')).map((f) => path.basename(f, '.svg'));
  for (const file of files.filter((f) => f.endsWith('.html'))) {
    for (const [, name] of read(file).matchAll(/icons\/(\w+)\.svg/g)) assert.ok(drawn.includes(name), `${file}: ${name}`);
  }
  for (const file of files.filter((f) => f.endsWith('.js'))) {
    for (const [, name] of read(file).matchAll(/\bicon\('(\w+)'\)/g)) assert.ok(drawn.includes(name), `${file}: ${name}`);
    for (const [, list] of read(file).matchAll(/const ICONS = \{([^}]*)\}/g)) {
      for (const [, name] of list.matchAll(/: '(\w+)'/g)) assert.ok(drawn.includes(name), `${file}: ${name}`);
    }
  }
});
