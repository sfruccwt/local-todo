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
