/**
 * The queue row that plays after the one playing now (`queueRow`): the row after its place,
 * wrapping round to the top; nothing from the queue playing → the top row.
 * Same rule as the player (PlayerProvider playNext) and the "Next" badge in the queue.
 * @returns the row, or null when nothing is waiting
 */
export function nextRow(rows, queueRow) {
  const playing = queueRow ? rows.find((r) => r.id === queueRow.id) : null;
  const from = playing?.position ?? queueRow?.position;
  const others = rows.filter((r) => r.id !== queueRow?.id);
  return (from == null ? null : others.find((r) => r.position > from)) ?? others[0] ?? null;
}
