/**
 * The order tracks wait for stem splitting (one runs at a time). Background
 * work, like auto-stems for a whole library, waits at the back; a track the
 * user asks for goes to the front, even if it was already waiting.
 */
export function enqueue(queue: readonly string[], trackId: string, urgent: boolean): string[] {
  if (!urgent) return queue.includes(trackId) ? [...queue] : [...queue, trackId]
  return [trackId, ...queue.filter((id) => id !== trackId)]
}
