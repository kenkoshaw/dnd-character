import { test } from 'node:test';
import assert from 'node:assert/strict';
import { charDataPath, setLegacyCheck } from '../js/paths.js';

test('charDataPath: owned characters live at characters/<id>, legacy ones on the board', () => {
  setLegacyCheck((cid, id) => cid === 'c1' && id === 'old');
  assert.equal(charDataPath('c1', 'a'), 'characters/a');
  assert.equal(charDataPath('c1', 'old'), 'campaigns/c1/characters/old');
  assert.equal(charDataPath('c2', 'old'), 'characters/old');
  assert.equal(charDataPath(null, 'old'), 'characters/old', 'the lobby has no campaign');
  setLegacyCheck(() => false);
});
