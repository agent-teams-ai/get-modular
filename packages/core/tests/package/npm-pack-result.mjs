import assert from 'node:assert/strict';

// npm 11 reports an array; npm 12 reports a map keyed by package name. This
// fixture still admits exactly one named/versioned artifact in either format.
export function readNpmPackResult(stdout, expected) {
  const inventory = JSON.parse(stdout);
  // JSON.parse alone silently accepts repeated members. Tokenize only strings
  // and object punctuation after syntax validation, including escaped key names.
  const tokens = [...stdout.matchAll(/"(?:\\.|[^"\\])*"|[{}:]/gu)].map(match => match[0]);
  const objects = [];
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (token === '{') objects.push(new Set());
    else if (token === '}') objects.pop();
    else if (token.startsWith('"') && tokens[index + 1] === ':') {
      const name = JSON.parse(token);
      const keys = objects.at(-1);
      assert(!keys.has(name), 'npm pack JSON must not contain duplicate members');
      keys.add(name);
    }
  }
  let packed;
  if (Array.isArray(inventory)) {
    assert.equal(inventory.length, 1, 'npm pack must report exactly one artifact');
    [packed] = inventory;
  } else {
    assert(inventory !== null && typeof inventory === 'object', 'npm pack must report an array or package map');
    assert.deepEqual(Object.keys(inventory), [expected.name], 'npm pack must report only the expected package');
    packed = inventory[expected.name];
  }
  assert(packed !== null && typeof packed === 'object' && !Array.isArray(packed), 'npm pack artifact must be an object');
  assert.equal(packed.name, expected.name, 'npm pack artifact name');
  assert.equal(packed.version, expected.version, 'npm pack artifact version');
  assert.equal(packed.id, `${expected.name}@${expected.version}`, 'npm pack artifact id');
  assert.equal(packed.filename, `${expected.name.replace(/^@/u, '').replace('/', '-')}-${expected.version}.tgz`,
    'npm pack artifact filename');
  assert(Array.isArray(packed.files) && packed.files.length > 0, 'npm pack must report the artifact file inventory');
  return packed;
}
