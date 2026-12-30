const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path').posix;

test('browser imports respect layer boundaries and have no cycles', () => {
  const visited = new Set();
  function visit(file, stack = []) {
    assert(!stack.includes(file), [...stack, file].join(' -> '));
    if (visited.has(file) || file.startsWith('assets/')) return;
    const source = fs.readFileSync('frontend/' + file, 'utf8');
    const [layer, feature] = file.split('/');
    for (const [,specifier] of source.matchAll(/(?:from\s+|import\s*\(?\s*)['"](\.[^'"]+)['"]/g)) {
      const target = path.join(path.dirname(file), specifier);
      const edge = file + ' -> ' + target;
      if (layer === 'core') assert.match(target, /^(core|assets)\//, edge);
      if (layer === 'components') assert.match(target, /^(components|core|i18n)\//, edge);
      if (layer === 'features' && target.startsWith('features/')) assert.equal(target.split('/')[1], feature, edge);
      visit(target, [...stack, file]);
    }
    visited.add(file);
  }
  visit('app.js');
  visit('features/trainer/trainer.js');
  for (const file of fs.readdirSync('frontend', {recursive:true})) {
    if (!file.startsWith('assets/') && /\.m?js$/.test(file) && file !== 'core/input/capture.js')
      assert(visited.has(file), 'Unreachable module: ' + file);
  }
});
