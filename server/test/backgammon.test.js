import assert from 'node:assert/strict';
import test from 'node:test';
import { backgammon } from '../src/ludo/backgammon.js';

test('the opponent can take a double and becomes cube owner', () => {
  const state = backgammon.setup({ match: 3 });
  const offerer = state.turn;
  const receiver = 1 - offerer;

  backgammon.act(state, offerer, 'double');
  assert.deepEqual(state.cubeOffer, { by: offerer });
  assert.equal(backgammon.current(state), receiver);
  assert.equal(backgammon.botWants(state, offerer), false);
  assert.equal(backgammon.botFree(state, receiver), true);
  assert.throws(() => backgammon.act(state, offerer, 'take'), /accepter ou refuser/);

  backgammon.act(state, receiver, 'take');
  assert.equal(state.cubeValue, 2);
  assert.equal(state.cubeOwner, receiver);
  assert.equal(state.turn, offerer);
  assert.equal(backgammon.current(state), offerer);
  assert.throws(() => backgammon.act(state, offerer, 'double'), /propriétaire/);
});

test('the cube multiplies gammon and backgammon points', () => {
  const state = backgammon.setup({ match: 15 });
  const winner = state.turn;
  const loser = 1 - winner;
  state.cubeValue = 4;
  state.pos = [Array(26).fill(0), Array(26).fill(0)];
  state.pos[winner][0] = 14;
  state.pos[winner][1] = 1;
  state.pos[loser][24] = 15;
  state.rolled = true;
  state.dice = [1];
  state.rolledDice = [1];
  state.firsts = [{ from: 1, to: 0, die: 1 }];

  backgammon.act(state, winner, 'move', { from: winner === 0 ? 1 : 24, die: 1 });

  assert.equal(state.score[winner], 12);
  assert.deepEqual(state.lastGame, { winner, pts: 12, kind: 'backgammon' });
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
