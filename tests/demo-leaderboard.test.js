import { test } from "node:test";
import assert from "node:assert/strict";
import { demoLeaderboard } from "../src/demo-leaderboard.js";

test("demo rankings include only fictional players and the current completed attempt", () => {
  const own = { id: "visitor", name: "My name", score: 8, completed: true };
  const board = demoLeaderboard(10, own);
  assert.equal(board.rows.length, 7);
  assert.equal(board.rows.find((row) => row.id === own.id).rank, 2);
  assert.deepEqual(
    board.rows.map((row) => row.rank),
    [1, 2, 2, 2, 5, 6, 7],
  );
  assert.equal(demoLeaderboard(10, { ...own, score: 10 }).rows[0].id, own.id);
  assert.equal(demoLeaderboard(10, { ...own, score: 0 }).rows.at(-1).rank, 7);
  assert.equal(
    demoLeaderboard(10, { ...own, completed: false }).rows.length,
    6,
  );
  assert.equal(
    demoLeaderboard(10).rows.some((row) => row.id === own.id),
    false,
  );
  assert.ok(demoLeaderboard(2).rows.every((row) => row.score <= 2));
});
