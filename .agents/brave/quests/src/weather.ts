/**
 * Today's weather as one line under the date on the top bar:
 * "⛅ 18–27° · 🌧 60% à tarde". The rain part only shows when some part of
 * what is left of the day goes above 30%, and names that part of the day.
 * Pure: the forecast comes from flowBrave.fetchWeather (Open-Meteo).
 */

import type { Forecast } from './flowBrave.ts';

/** Rain chance (%) above which the line mentions it. */
export const RAIN_THRESHOLD = 30;

/** An icon for a WMO weather code (Open-Meteo's `weather_code`). */
export function weatherIcon(code: number | null): string {
  if (code === null) return '🌡';
  if (code === 0) return '☀️';
  if (code === 1) return '🌤';
  if (code === 2) return '⛅';
  if (code === 3) return '☁️';
  if (code === 45 || code === 48) return '🌫';
  if ((code >= 51 && code <= 57) || (code >= 80 && code <= 82)) return '🌦';
  if (code >= 61 && code <= 67) return '🌧';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return '🌨';
  if (code >= 95) return '⛈';
  return '🌡';
}

const PERIODS = [
  { from: 0, label: 'de madrugada' },
  { from: 6, label: 'de manhã' },
  { from: 12, label: 'à tarde' },
  { from: 18, label: 'à noite' },
] as const;

/**
 * The rainiest part of what is left of today (from `hour` on), when it goes
 * above the threshold: its highest hourly chance and its name. Ties go to the
 * earlier part: that is the one to plan around.
 */
export function rainSummary(rain: readonly (number | null)[], hour: number): { chance: number; when: string } | undefined {
  let best: { chance: number; when: string } | undefined;
  PERIODS.forEach((period, index) => {
    const to = PERIODS[index + 1]?.from ?? 24;
    const chances = rain.slice(Math.max(period.from, hour), to).filter((chance): chance is number => chance !== null);
    const chance = Math.max(-1, ...chances);
    if (chance > RAIN_THRESHOLD && (!best || chance > best.chance)) best = { chance, when: period.label };
  });
  return best;
}

/** "⛅ 18–27° · 🌧 60% à tarde" (the rain part only when it matters). */
export function weatherLine(forecast: Forecast, now: Date): string {
  const base = `${weatherIcon(forecast.code)} ${forecast.min}–${forecast.max}°`;
  const rain = rainSummary(forecast.rain, now.getHours());
  return rain ? `${base} · 🌧 ${rain.chance}% ${rain.when}` : base;
}
