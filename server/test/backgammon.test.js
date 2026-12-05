import assert from 'node:assert/strict';
import test from 'node:test';
import { backgammon } from '../src/ludo/backgammon.js';

test('the opponent can take a double and becomes cube owner', () => {
  const state = backgammon.setup({ match: 3 });
  const offerer = state.turn;
  const receiver = 1 - offerer;

  backgammon.act(state, offerer, 'double');
  assert.deepEqual(state.cubeOffer, { by: offerer });
  assert.throws(() => backgammon.act(state, offerer, 'take'), /accepter ou refuser/);

  backgammon.act(state, receiver, 'take');
  assert.equal(state.cubeValue, 2);
  assert.equal(state.cubeOwner, receiver);
  assert.equal(state.turn, offerer);
  assert.throws(() => backgammon.act(state, offerer, 'double'), /propriétaire/);
});

test('refusing a double awards the current cube value and resets it for the next game', () => {
  const state = backgammon.setup({ match: 3 });
  const offerer = state.turn;

  backgammon.act(state, offerer, 'double');
  backgammon.act(state, 1 - offerer, 'drop');

  assert.equal(state.score[offerer], 1);
  assert.equal(state.game, 2);
  assert.equal(state.cubeValue, 1);
  assert.equal(state.cubeOwner, null);
  assert.equal(state.cubeOffer, null);
});

test('refusing a double can finish the match', () => {
  const state = backgammon.setup({ match: 1 });
  const offerer = state.turn;

  backgammon.act(state, offerer, 'double');
  backgammon.act(state, 1 - offerer, 'drop');

  assert.deepEqual(state.result.winners, [offerer]);
  assert.equal(state.score[offerer], 1);
});
