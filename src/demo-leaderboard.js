const samplePlayers = [
  ["Maya R.", 0.9],
  ["Uncle Ben", 0.8],
  ["Sophie L.", 0.8],
  ["Alex & Sam", 0.7],
  ["Nina K.", 0.6],
  ["Table Seven", 0.4],
];

export function demoLeaderboard(total, attempt) {
  const rows = samplePlayers.map(([name, fraction], index) => ({
    id: `sample-player-${index}`,
    name,
    score: Math.round(total * fraction),
  }));
  if (attempt?.completed)
    rows.push({ id: attempt.id, name: attempt.name, score: attempt.score });
  rows.sort((a, b) => b.score - a.score);
  let rank = 0;
  return {
    sample: true,
    total,
    players: rows.length,
    finished: rows.length,
    rows: rows.map((row, index) => {
      if (!index || row.score !== rows[index - 1].score) rank = index + 1;
      return { ...row, rank };
    }),
  };
}
