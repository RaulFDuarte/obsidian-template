/**
 * "Watch later" column rules: which few videos of a long list (YouTube's
 * Watch Later, 1000+ items) to show in one view. Pure, like backlog.ts —
 * where the list comes from is flowBrave.ts's job.
 *
 * Unlike the backlog, a watch-later list has no useful order to exploit
 * (it's mostly "things I saved once"), so the pick is a shuffle — but a
 * *stable* one: seeded by the day, so the same new-tab view shows the same
 * videos all day, and rotating through windows like the backlog does.
 */

export interface Video {
  id: string;
  title: string;
  channel: string;
  /** As YouTube shows it ("12:34"); empty when unknown (live, premiere). */
  duration: string;
  thumbnail: string;
  /** Where "watch" goes — given by the service, not built here, so a test
   * double of YouTube can stand in for the real one. */
  url: string;
  /** From a followed channel (its newest video), not from Watch Later. */
  followed?: boolean;
}

/** FNV-1a: tiny, deterministic, good enough to shuffle a list by a seed. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** "12:34" or "1:02:03" in seconds; undefined when YouTube gave no length
 * (live, premiere, unavailable). */
export function durationSeconds(duration: string): number | undefined {
  if (!/^\d+(:\d{1,2}){1,2}$/.test(duration.trim())) return undefined;
  return duration
    .trim()
    .split(':')
    .reduce((total, part) => total * 60 + Number(part), 0);
}

/** Upper bounds (inclusive, seconds) of the length buckets: up to 10 min,
 * 10 to 25 min, longer. One view mixes them so there is always something
 * that fits the time at hand. */
const BUCKET_LIMITS = [10 * 60, 25 * 60, Infinity] as const;
const PER_BUCKET = 2;

/** Neighbours to borrow from when a bucket runs short, nearest first. */
const NEIGHBOURS: readonly (readonly number[])[] = [[1, 2], [0, 2], [1, 0]];

/**
 * The videos for view `turn` of `today`: 2 short (≤10 min), 2 medium
 * (10-25 min) and 2 long (>25 min), shortest first. Within a bucket the
 * pick is a per-day shuffle, rotated by `turn` like the backlog, so it's
 * stable during the day and walks the whole list across views. A bucket
 * that runs short borrows from its neighbours; videos without a length are
 * left out.
 */
export function pickVideos(videos: readonly Video[], today: string, turn: number): Video[] {
  const timed = videos.flatMap((video) => {
    const seconds = durationSeconds(video.duration);
    return seconds === undefined ? [] : [{ video, seconds }];
  });
  const queues = BUCKET_LIMITS.map((limit, index) => {
    const floor = index === 0 ? -1 : BUCKET_LIMITS[index - 1]!;
    const bucket = timed
      .filter(({ seconds }) => seconds > floor && seconds <= limit)
      .sort((a, b) => hash(`${today}|${a.video.id}`) - hash(`${today}|${b.video.id}`) || a.video.id.localeCompare(b.video.id));
    // Rotate the whole bucket (not just a window) so borrowed videos are the next ones in line.
    const start = bucket.length === 0 ? 0 : (Math.max(0, turn) * PER_BUCKET) % bucket.length;
    return [...bucket.slice(start), ...bucket.slice(0, start)];
  });
  const picked = queues.map((queue) => queue.splice(0, PER_BUCKET));
  picked.forEach((taken, index) => {
    for (const neighbour of NEIGHBOURS[index]!) {
      while (taken.length < PER_BUCKET && queues[neighbour]!.length > 0) taken.push(queues[neighbour]!.shift()!);
    }
  });
  return picked
    .flat()
    .sort((a, b) => a.seconds - b.seconds || a.video.id.localeCompare(b.video.id))
    .map(({ video }) => video);
}

/** The column never shows more than this many videos, followed ones included. */
export const MAX_VIDEOS = 6;

/**
 * Makes room for the followed channels' videos without growing the list:
 * each one takes the place of the first common video of the pick (the
 * shortest), so the column stays at 6. With 6 or more followed videos,
 * there is no common one left.
 */
export function makeRoomForFollowed(picked: readonly Video[], followedCount: number): Video[] {
  return picked.slice(Math.min(followedCount, MAX_VIDEOS), MAX_VIDEOS);
}
