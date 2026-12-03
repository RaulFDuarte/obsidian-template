import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRows, inlineHost, matchesQuery, mergeSources, normalizeUrl, resolveInput, type Sources, type Suggestion } from '../src/address.ts';

const url = (u: string) => ({ kind: 'url', url: u });
const search = (text: string) => ({ kind: 'search', text });
const row = (kind: Suggestion['kind'], title: string, u: string): Suggestion => ({ kind, title, url: u });
const none: Sources = { tabs: [], bookmarks: [], history: [], top: [] };

test('resolveInput: addresses', () => {
  assert.deepEqual(resolveInput('https://a.com/x'), url('https://a.com/x'));
  assert.deepEqual(resolveInput('example.com'), url('https://example.com'));
  assert.deepEqual(resolveInput('www.example.com.br/a?b=1'), url('https://www.example.com.br/a?b=1'));
  assert.deepEqual(resolveInput('localhost'), url('http://localhost'));
  assert.deepEqual(resolveInput('localhost:3000/x'), url('http://localhost:3000/x'));
  assert.deepEqual(resolveInput('127.0.0.1:47291'), url('http://127.0.0.1:47291'));
  assert.deepEqual(resolveInput('[::1]:8080'), url('http://[::1]:8080'));
  assert.deepEqual(resolveInput('meuservidor:8080'), url('http://meuservidor:8080'));
  assert.deepEqual(resolveInput('brave://settings'), url('brave://settings'));
  assert.deepEqual(resolveInput('brave:settings'), url('brave://settings'));
  assert.deepEqual(resolveInput('about:blank'), url('about:blank'));
});

test('resolveInput: searches', () => {
  assert.deepEqual(resolveInput('  receita de pão '), search('receita de pão'));
  assert.deepEqual(resolveInput('react'), search('react'));
  assert.deepEqual(resolveInput('readme.md'), search('readme.md'));
  assert.deepEqual(resolveInput('node.js'), search('node.js'));
  assert.deepEqual(resolveInput('c++'), search('c++'));
  assert.deepEqual(resolveInput('javascript:alert(1)'), search('javascript:alert(1)'));
  assert.deepEqual(resolveInput('data:text/html,x'), search('data:text/html,x'));
  assert.deepEqual(resolveInput('javascript://x'), search('javascript://x'));
  assert.equal(resolveInput('   '), undefined);
});

test('normalizeUrl and matchesQuery', () => {
  assert.equal(normalizeUrl('HTTPS://www.Example.com/'), 'example.com');
  assert.ok(matchesQuery('pao receita', 'Receita de Pão', 'https://x.com'));
  assert.ok(!matchesQuery('pizza', 'Receita de Pão', 'https://x.com'));
});

test('mergeSources: priority, dedupe, own pages and filtering', () => {
  const sources: Sources = {
    tabs: [{ ...row('tab', 'GitHub', 'https://github.com/'), tabId: 3 }],
    bookmarks: [row('bookmark', 'GitHub', 'https://www.github.com'), row('bookmark', 'Outro', 'https://o.com')],
    history: [row('history', 'GitHub home', 'https://github.com/home'), row('history', 'ext', 'chrome-extension://abc/quests/index.html')],
    top: [row('top', 'GitHub Top', 'https://github.com/')],
  };
  const merged = mergeSources('github', sources);
  assert.deepEqual(merged.map((r) => r.kind), ['tab', 'history']);
});

test('inlineHost completes only a host prefix', () => {
  const list = [row('history', 'x', 'https://www.github.com/RaulFDuarte')];
  assert.deepEqual(inlineHost('git', list), { host: 'github.com', url: 'https://www.github.com/' });
  assert.equal(inlineHost('github.com', list), undefined);
  assert.equal(inlineHost('hub', list), undefined);
  assert.equal(inlineHost('git hub', list), undefined);
  assert.equal(inlineHost('', list), undefined);
});

test('buildRows: the search comes first for plain text', () => {
  const rows = buildRows('receita', none);
  assert.deepEqual(rows.map((r) => [r.kind, r.title]), [['search', 'Pesquisar receita']]);
  assert.deepEqual(buildRows('', none), []);
});

test('buildRows: an address leads, then the search; inline host leads over both', () => {
  assert.deepEqual(buildRows('example.com', none).map((r) => r.kind), ['url', 'search']);
  const sources: Sources = { ...none, history: [row('history', 'GH', 'https://github.com/a')] };
  const rows = buildRows('git', sources);
  assert.deepEqual(rows.map((r) => r.kind), ['url', 'search', 'history']);
  assert.equal(rows[0]!.title, 'github.com');
});

test('buildRows: no duplicate of the lead row', () => {
  const sources: Sources = { ...none, history: [row('history', 'Ex', 'https://example.com/')] };
  assert.deepEqual(buildRows('example.com', sources).map((r) => r.kind), ['url', 'search']);
});
