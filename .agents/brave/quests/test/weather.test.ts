import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rainSummary, weatherIcon, weatherLine } from '../src/weather.ts';

const hours = (chance: (hour: number) => number | null) => Array.from({ length: 24 }, (_, hour) => chance(hour));
const at = (hour: number) => new Date(2026, 11, 1, hour, 30);

test('weather: one line with icon, min and max, rain only above 30%', () => {
  assert.equal(weatherLine({ code: 2, min: 18, max: 27, rain: hours((h) => (h >= 12 && h < 18 ? 60 : 10)) }, at(8)), '⛅ 18–27° · 🌧 60% à tarde');
  assert.equal(weatherLine({ code: 0, min: 18, max: 27, rain: hours(() => 30) }, at(8)), '☀️ 18–27°');
  assert.equal(weatherLine({ code: null, min: -2, max: 3, rain: [] }, at(8)), '🌡 -2–3°');
});

test('weather: rain from now on only, rainiest part of the day, earlier on a tie', () => {
  const rain = hours((h) => (h < 6 ? 90 : h >= 18 ? 50 : h >= 12 ? 50 : null));
  assert.deepEqual(rainSummary(rain, 3), { chance: 90, when: 'de madrugada' });
  assert.deepEqual(rainSummary(rain, 7), { chance: 50, when: 'à tarde' });
  assert.deepEqual(rainSummary(rain, 19), { chance: 50, when: 'à noite' });
  assert.equal(rainSummary(hours(() => null), 0), undefined);
  // the morning's 80% is gone at 14h
  assert.deepEqual(rainSummary(hours((h) => (h < 12 ? 80 : h === 15 ? 40 : 0)), 14), { chance: 40, when: 'à tarde' });
});

test('weather: WMO codes to icons', () => {
  assert.equal(weatherIcon(3), '☁️');
  assert.equal(weatherIcon(61), '🌧');
  assert.equal(weatherIcon(81), '🌦');
  assert.equal(weatherIcon(95), '⛈');
  assert.equal(weatherIcon(73), '🌨');
  assert.equal(weatherIcon(45), '🌫');
});
