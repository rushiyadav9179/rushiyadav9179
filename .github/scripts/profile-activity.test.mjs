import test from 'node:test';
import assert from 'node:assert/strict';
import {loadCalendar, summarize, render} from './profile-activity.mjs';

const DAY = 86400000;
const now = Date.parse('2027-01-02T00:00:00Z');
const calendar = Array.from({length: 85}, (_, i) => ({
  date: new Date(now - (84-i)*DAY).toISOString().slice(0,10),
  contributionCount: i === 84 ? 777 : i % 7
}));

test('uses 12 complete seven-day windows across a year boundary', () => {
  const stats = summarize(calendar, now + DAY/2);
  assert.equal(stats.total, 252);
  assert.equal(stats.active, 72);
  assert.equal(stats.weeks.at(-1).end, '2027-01-01');
  assert.deepEqual(stats.weeks.map(w => w.total), Array(12).fill(21));
  assert.equal((render(stats).match(/class="bar"/g) ?? []).length, 12);
});

test('zero contributions still produce a valid chart', () => {
  const quiet = calendar.map(d=>({...d, contributionCount:0}));
  const stats = summarize(quiet,now);
  assert.equal(stats.total,0);
  assert.equal(stats.active,0);
  assert.doesNotMatch(render(stats), /NaN|Infinity|undefined/);
});

test('incomplete or invalid days abort a refresh', () => {
  assert.throws(() => summarize(calendar.slice(1),now), /Invalid count/);
  for (const value of [-1, '<script>', NaN, null]) {
    const changed = [...calendar];
    changed[0] = {...changed[0], contributionCount:value};
    assert.throws(() => summarize(changed, now), /Invalid count/);
  }
});

test('GitHub errors fail before a replacement file is written', async () => {
  await assert.rejects(loadCalendar('test','',null),/GH_TOKEN/);
  await assert.rejects(loadCalendar('test','stub',async () => ({ok:false,status:403})),/403/);
  const mock = body => async () => ({ok:true,json: async () => body});
  await assert.rejects(loadCalendar('test','stub',mock({errors:[{message:'denied'}]})),/denied/);
  await assert.rejects(loadCalendar('test','stub',mock({})),/Missing/);
  const weeks = [{contributionDays:calendar.slice(0,7)},{contributionDays:calendar.slice(7)}];
  const body = {data:{user:{contributionsCollection:{contributionCalendar:{weeks}}}}};
  assert.deepEqual(await loadCalendar('test','stub',mock(body)),calendar);
});
