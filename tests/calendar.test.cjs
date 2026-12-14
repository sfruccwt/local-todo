const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../src/assets/calendar.js'), 'utf8');
const context = vm.createContext({ Date });
vm.runInContext(source, context);
const { calendarEntry } = context;
const day = value => new Date(2026, 11, value).getTime();
const current = day(6);
const tomorrow = day(7);
const task = {
  due: { day: tomorrow, minuteOfDay: 900 },
  reminder: { day: current, minuteOfDay: 960 },
  daily: false
};

assert.equal(calendarEntry(task, current, current).slots[0].kind, '提醒');
assert.equal(calendarEntry(task, current, current).slots[0].minuteOfDay, 960);
assert.equal(calendarEntry(task, tomorrow, current).slots[0].kind, '事项');
assert.equal(calendarEntry(task, tomorrow, current).slots[0].minuteOfDay, 900);
assert.equal(calendarEntry(task, day(8), current), null);
assert.equal(calendarEntry({}, current, current), null);

const daily = { reminder: { day: current, minuteOfDay: 540 }, daily: true, done: true };
assert.equal(calendarEntry(daily, current, current).preview, false);
assert.equal(calendarEntry(daily, tomorrow, current).preview, true);
assert.equal(calendarEntry(daily, tomorrow, current).slots[0].minuteOfDay, 540);
assert.equal(calendarEntry(daily, day(5), current), null);
assert.equal(calendarEntry({ ...daily, reminder: { day: tomorrow } }, current, current), null);
assert.equal(calendarEntry({ ...daily, reminder: { day: tomorrow } }, tomorrow, current).preview, true);
const splitDaily = calendarEntry({ ...task, daily: true }, tomorrow, current);
assert.equal(splitDaily.slots.length, 2);
assert.equal(splitDaily.preview, true);
assert.equal(daily.done, true);
const weekly = { weekly: true, due: {day: tomorrow, minuteOfDay: 1020}, reminder: {day: tomorrow, minuteOfDay: 1020} };
assert.equal(calendarEntry(weekly, current, current), null);
assert.equal(calendarEntry(weekly, tomorrow, current).slots.length, 2);
assert.equal(calendarEntry(weekly, day(8), current), null);
assert.equal(calendarEntry(weekly, day(14), current).preview, true);
assert.equal(calendarEntry(weekly, day(14), day(7)).slots[0].minuteOfDay, 1020);
console.log('Calendar date and recurrence cases passed.');
