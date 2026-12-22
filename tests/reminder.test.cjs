const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const read = name => fs.readFileSync(__dirname+'/../src/assets/'+name+'.js','utf8');
const app = read('app');
const ctx = vm.createContext({Date});
vm.runInContext(read('parser')+'\n'+read('reminder')+'\n'+app.slice(app.indexOf('function clockText'), app.indexOf('function timeText')),ctx);
const {cases,recordedAt}=require('./reminder-public-cases.json');
const parse = text => ctx.parseEntry(text,new Date(recordedAt.slice(0,16)));
for (const row of cases) {
  const task = parse(row.text);
  assert.equal(ctx.packWhen(task.reminder),row.reminder.slice(0,16),row.id);
  assert.equal(task.title,row.content,row.id);
  assert.equal(task.raw,row.text);
}
const cross = parse('  后天早上八点半去剧院看话剧，前一天18:00提醒我  ');
assert.equal(ctx.packWhen(cross.reminder),'2026-12-15T18:00');
assert.equal(cross.title,'后天早上八点半去剧院看话剧');
assert.equal(parse('每天早上九点提醒我看表').daily,true);
assert.equal(parse('今天七点提醒我看一下A，也看一下B').items.length,2);
assert.equal(parse('明天去银行').reminder,null);
assert.equal(parse('今天下午三点叫我妈回来').reminder,null);
assert.equal(parse('今晚七点通知我们组开会').reminder,null);
assert.equal(ctx.packWhen(parse('明天下午三点去银行，提前半小时提醒我').due),'2026-12-15T15:00');
console.log('60 public examples and integration cases passed');

const boundaries = [
  ['2026年12月31日晚上12点提醒我。', '2027-01-01T00:00'],
  ['今晚12点提醒我关灯', '2026-12-23T00:00'],
  ['提醒我今晚十二点半关灯', '2026-12-23T00:30'],
  ['关灯，2027年1月31日夜里12点提醒我', '2027-02-01T00:00'],
  ['2028年2月29日晚上12:15提醒我关灯', '2028-03-01T00:15'],
  ['2026-12-31 晚上12点提醒我关灯', '2027-01-01T00:00'],
  ['明天凌晨零点提醒我关灯', '2026-12-23T00:00'],
  ['明天凌晨十二点提醒我关灯', '2026-12-23T00:00'],
  ['今天中午12点提醒我吃饭', '2026-12-22T12:00'],
  ['今晚12点关灯，提前半小时提醒我', '2026-12-22T23:30'],
  ['明早八点出门，前一天晚上十二点提醒我', '2026-12-23T00:00'],
  ['今天10点提醒我交材料', '2026-12-22T22:00'],
  ['今天10点提醒我。', '2026-12-22T22:00'],
  ['交材料，今天十点半提醒我', '2026-12-22T22:30'],
  ['提醒我今天十点一刻交材料', '2026-12-22T22:15'],
  ['今天10点提醒交材料', '2026-12-22T22:00'],
  ['今天上午10点提醒我交材料', '2026-12-22T10:00'],
  ['今天10:00提醒我交材料', '2026-12-22T10:00'],
  ['每天10点提醒我交材料', '2026-12-22T10:00'],
  ['明天10点提醒我交材料', '2026-12-23T10:00'],
  ['今天10点开会，提前半小时提醒我', '2026-12-22T09:30'],
  ['今天10点提醒我交材料', '2026-12-22T10:00', '09:00'],
  ['今天10点提醒我交材料', '2026-12-22T10:00', '10:00'],
  ['今天10点提醒我交材料', '2026-12-22T22:00', '10:01'],
  ['今天10点提醒我交材料', '2026-12-22T10:00', '23:00']
];
for (const [text, expected, at = '17:00'] of boundaries) {
  const task = ctx.parseEntry(text, new Date('2026-12-22T' + at));
  assert.equal(ctx.packWhen(task.reminder), expected, at + ' ' + text);
}
assert.equal(ctx.packWhen(parse('今晚十二点关灯').due), '2026-12-15T00:00');
assert.equal(ctx.packWhen(parse('今天十点开会').due), '2026-12-14T10:00');
assert.equal(ctx.packWhen(parse('今晚十二点半提醒我明早八点开会').due), '2026-12-15T08:00');
assert.equal(parse('今天24点提醒我关灯').reminder, null);

// Exercise the submit handler with a fixed local time and a recording storage bridge.
let submit, answer, at;
const writes = [], dialogs = [];
const field = { focus() {}, blur() {} };
Object.assign(ctx, {
  Date: class extends Date {
    constructor(...args) { super(...(args.length ? args : ['2026-12-22T' + at])); }
  },
  field,
  document: { querySelector: () => ({ addEventListener: (_, fn) => { submit = fn; } }) },
  confirm: message => { dialogs.push(message); return answer; },
  LocalTodo: { add: raw => { writes.push(JSON.parse(raw)); } },
  applyState: () => null
});
vm.runInContext(app.slice(app.indexOf('function confirmReminder'), app.indexOf('editorText.addEventListener')), ctx);
function add(text, time, ok = false) {
  at = time;
  answer = ok;
  field.value = text;
  submit({ preventDefault() {} });
}
add('今天10点提醒我交材料', '23:00');
assert.match(dialogs[0], /2026-12-22 10:00 已过/);
assert.equal(field.value, '今天10点提醒我交材料');
add('今天上午10点提醒我交材料', '17:00');
assert.equal(writes.length, 0);
add('今天上午10点提醒我交材料', '17:00', true);
assert.equal(writes[0].reminder, '2026-12-22T10:00');
add('今天10点提醒我交材料', '17:00');
add('每天10点提醒我交材料', '17:00');
add('今天10点开会', '17:00');
add('今天10点提醒我交材料', '10:00');
assert.equal(dialogs.length, 3);
assert.equal(writes.length, 5);
console.log(boundaries.length + ' reminder boundaries and submit confirmation passed');
