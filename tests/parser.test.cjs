const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const parser = fs.readFileSync(path.join(__dirname, '../src/assets/parser.js'), 'utf8');
const context = vm.createContext({ Date });
vm.runInContext(parser, context);
const base = new Date(2026, 11, 6, 14, 25);
const parse = text => JSON.parse(JSON.stringify(context.parseTask(text, base)));
const day = date => new Date(2026, 11, date).getTime();

const twoTimes = parse('今天下午四点，提醒我明天下午三点交材料');
assert.equal(twoTimes.title, '交材料');
assert.deepEqual(twoTimes.due, { day: day(7), minuteOfDay: 900 });
assert.deepEqual(twoTimes.reminder, { day: day(6), minuteOfDay: 960 });

const reversed = parse('明天下午三点交材料，今天下午四点提醒我');
assert.deepEqual(reversed.due, twoTimes.due);
assert.deepEqual(reversed.reminder, twoTimes.reminder);

for (const phrase of ['今天下午四点叫我明天下午三点交材料', '今天下午四点通知我明天下午三点交材料',
  '明天下午三点交材料，今天下午四点通知我']) {
  const parsed = parse(phrase);
  assert.equal(parsed.title, twoTimes.title);
  assert.deepEqual(parsed.due, twoTimes.due);
  assert.deepEqual(parsed.reminder, twoTimes.reminder);
}

for (const phrase of ['今晚七点看一下 A', '今晚七点记得看一下 A', '今晚七点通知我们组开会', '今晚七点叫我妈回来']) {
  const parsed = parse(phrase);
  assert.deepEqual(parsed.due, { day: day(6), minuteOfDay: 1140 });
  assert.equal(parsed.reminder, null);
}

const contextDate = parse('今天下午四点整理明天看房要用的材料');
assert.equal(contextDate.title, '整理明天看房要用的材料');
assert.deepEqual(contextDate.due, { day: day(6), minuteOfDay: 960 });
assert.equal(contextDate.reminder, null);

for (const phrase of ['今晚 7 点提醒我看一下 A，也看一下 B', '今晚7点提醒我看一下A也看一下B']) {
  const grouped = parse(phrase);
  assert.deepEqual(grouped.items.map(item => item.label), ['A', 'B']);
  assert.deepEqual(grouped.reminder, { day: day(6), minuteOfDay: 1140 });
}

const daily = parse('每天早上九点提醒我扫一眼待办');
assert.equal(daily.daily, true);
assert.equal(daily.title, '扫一眼待办');
assert.deepEqual(daily.reminder, { day: day(6), minuteOfDay: 540 });
assert.equal(parse('买个插座').due, null);
assert.equal(parse('明天交材料').due.minuteOfDay, null);
assert.deepEqual(parse('12月8日上午十点交材料').due, { day: day(8), minuteOfDay: 600 });
assert.deepEqual(parse('下周二下午三点交材料').due, { day: day(8), minuteOfDay: 900 });

const trialCases = require('./reminder-first-role-cases.json').test;
for (const entry of trialCases) {
  const parsed = parse(entry.text);
  const expectedDue = entry.due ? parse(entry.due + '办事').due : null;
  assert.deepEqual(parsed.due, expectedDue, entry.id + ' 事项时间');
  assert.deepEqual(parsed.reminder, parse(entry.reminder + '办事').due, entry.id + ' 提醒时间');
  assert.ok(parsed.reminder?.minuteOfDay != null, entry.id + ' 定点提醒');
  assert.equal(parsed.title, entry.content, entry.id + ' 正文');
}

const timeWithZero = parse('今天下午七点零五分提醒我一下：明天下午四点二十分交报名费');
assert.deepEqual(timeWithZero.reminder, { day: day(6), minuteOfDay: 1145 });
assert.deepEqual(timeWithZero.due, { day: day(7), minuteOfDay: 980 });
assert.equal(parse('今天中午十一点半提醒我明天下午两点交材料').reminder.minuteOfDay, 690);
assert.equal(parse('今天中午一点提醒我整理照片').reminder.minuteOfDay, 780);

const background = parse('今天下午四点提醒我明天看房要用的材料');
assert.equal(background.due, null);
assert.equal(background.title, '明天看房要用的材料');
assert.equal(base.getHours(), 14);
console.log('Natural-language input cases passed.');
