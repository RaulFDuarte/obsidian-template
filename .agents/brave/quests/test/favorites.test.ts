import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appsToMigrate, barMove, clampFavorites, favoritesOf, indexForKey, moved, shortcutLabel, urlKey, type BarNode } from '../src/favorites.ts';

const bar: BarNode[] = [
  { id: 'a', title: 'Agenda', url: 'https://calendar.google.com' },
  { id: 'f', title: 'Pasta' },
  { id: 'b', title: '', url: 'https://www.github.com/x' },
  { id: 'j', title: 'Bookmarklet', url: 'javascript:alert(1)' },
  { id: 'c', title: 'Mail', url: 'https://mail.google.com' },
];

test('favorites: only the bar links, in order, untitled ones by host', () => {
  assert.deepEqual(favoritesOf(bar), [
    { id: 'a', title: 'Agenda', url: 'https://calendar.google.com' },
    { id: 'b', title: 'github.com', url: 'https://www.github.com/x' },
    { id: 'c', title: 'Mail', url: 'https://mail.google.com' },
  ]);
});

test('favorites: keys 1-9, 0, then Shift+1..0 up to the 20th', () => {
  assert.equal(shortcutLabel(0), '1');
  assert.equal(shortcutLabel(8), '9');
  assert.equal(shortcutLabel(9), '0');
  assert.equal(shortcutLabel(10), '⇧1');
  assert.equal(shortcutLabel(19), '⇧0');
  assert.equal(shortcutLabel(20), undefined);
  assert.equal(indexForKey('Digit1', false), 0);
  assert.equal(indexForKey('Digit0', false), 9);
  assert.equal(indexForKey('Digit1', true), 10);
  assert.equal(indexForKey('Digit0', true), 19);
  assert.equal(indexForKey('Numpad3', false), 2);
  assert.equal(indexForKey('KeyA', false), undefined);
});

test('favorites: moving on the bar skips folders and counts indexes as before the move', () => {
  // a -> after b: b is at bar index 2, so index 3 (Chrome removes a first)
  assert.deepEqual(barMove(bar, 0, 1), { id: 'a', index: 3 });
  // c -> before b: index 2
  assert.deepEqual(barMove(bar, 2, 1), { id: 'c', index: 2 });
  assert.deepEqual(barMove(bar, 0, 2), { id: 'a', index: 5 });
  assert.equal(barMove(bar, 1, 1), undefined);
  assert.equal(barMove(bar, 0, 3), undefined);
  assert.deepEqual(moved(['x', 'y', 'z'], 0, 2), ['y', 'z', 'x']);
});

test('favorites: the one-time migration adds each app URL once, skipping what the bar has', () => {
  const apps = [
    { name: 'Agenda', url: 'https://calendar.google.com/' },
    { name: 'GH', url: 'https://github.com/x' },
    { name: 'Docs', url: 'https://docs.google.com' },
    { name: 'Docs 2', url: 'https://docs.google.com/' },
  ];
  assert.deepEqual(appsToMigrate(apps, bar), [{ name: 'Docs', url: 'https://docs.google.com' }]);
  assert.equal(urlKey('https://WWW.Example.com/a/'), 'https://example.com/a');
});

test('favorites: the top bar shows 10 to 20', () => {
  assert.equal(clampFavorites(5), 10);
  assert.equal(clampFavorites(15), 15);
  assert.equal(clampFavorites(30), 20);
});
