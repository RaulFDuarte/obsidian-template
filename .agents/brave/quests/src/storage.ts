/**
 * View state kept in the browser's localStorage: which rotation turn of the
 * backlog this new tab is, and which cards were already compared today.
 * Nothing here is data: the routine, the backlog and the config live in the
 * vault, through the flow-brave service (flowBrave.ts). Every read and write
 * is best-effort; a blocked localStorage only degrades the rotation.
 */

const TURN_KEY = 'quests-app:backlog-turn:v1';

/**
 * How many home views were already shown today, then counts this one —
 * feeds backlog.pickBacklogCards' rotation. Resets on a new local day. If
 * storage is unavailable every view is turn 0 (stalest cards first), which
 * is a fine degradation.
 */
export function takeBacklogTurn(today: string): number {
  try {
    const saved = JSON.parse(localStorage.getItem(TURN_KEY) ?? 'null') as { date: string; turn: number } | null;
    const turn = saved?.date === today ? saved.turn : 0;
    localStorage.setItem(TURN_KEY, JSON.stringify({ date: today, turn: turn + 1 }));
    return turn;
  } catch {
    return 0;
  }
}

const RANKED_KEY = 'quests-app:backlog-ranked:v1';

/** Cards already compared in the box today: they leave today's screen (and
 * come back tomorrow), so one comparison doesn't keep resurfacing the same
 * cards. A view of the backlog, not data — nothing is written to the notes. */
export function loadRankedToday(today: string): Set<string> {
  try {
    const saved = JSON.parse(localStorage.getItem(RANKED_KEY) ?? 'null') as { date: string; ids: string[] } | null;
    return new Set(saved?.date === today ? saved.ids : []);
  } catch {
    return new Set();
  }
}

export function saveRankedToday(today: string, ids: ReadonlySet<string>): void {
  try {
    localStorage.setItem(RANKED_KEY, JSON.stringify({ date: today, ids: [...ids] }));
  } catch {
    // ignore: they just may show up again today
  }
}

const CALENDAR_VIEW_KEY = 'quests-app:calendar-view:v1';

/** Hoje's view (dia, semana, mês) as last left: the next new tab opens in it. */
export function loadCalendarView<T extends string>(views: readonly T[], fallback: T): T {
  try {
    const saved = localStorage.getItem(CALENDAR_VIEW_KEY) as T | null;
    return saved !== null && views.includes(saved) ? saved : fallback;
  } catch {
    return fallback;
  }
}

export function saveCalendarView(view: string): void {
  try {
    localStorage.setItem(CALENDAR_VIEW_KEY, view);
  } catch {
    // ignore: the next tab opens in the day view
  }
}

const DAILY_TURN_KEY = 'quests-app:daily-turn:v1';

/** Which of the day's reads opens expanded on this new tab: each new tab
 * takes the next one, in a fixed order. Without storage, always the first. */
export function takeDailyTurn(): number {
  try {
    const turn = Number(localStorage.getItem(DAILY_TURN_KEY)) || 0;
    localStorage.setItem(DAILY_TURN_KEY, String(turn + 1));
    return turn;
  } catch {
    return 0;
  }
}
