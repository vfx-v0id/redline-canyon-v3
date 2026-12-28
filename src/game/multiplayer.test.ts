import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanRoomCode, CODE_CHARSET, generateRoomCode } from './multiplayer';

test('generates a 5-character room code from valid charset', () => {
  for (let i = 0; i < 20; i++) {
    const code = generateRoomCode();
    assert.equal(code.length, 5);
    for (const char of code) {
      assert.ok(CODE_CHARSET.includes(char));
    }
  }
});

test('cleanses and uppercases user input room codes', () => {
  assert.equal(cleanRoomCode('abc23'), 'ABC23');
  assert.equal(cleanRoomCode('  ab-cd-ef  '), 'ABCDE');
  // Characters like 0, 1, I, O are excluded to prevent ambiguity
  assert.equal(cleanRoomCode('01IO99'), '99');
});
