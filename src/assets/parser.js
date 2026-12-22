const digits = '零一二三四五六七八九';
const dateWords = '今天|今早|今晚|明天|明早|明晚|大后天|后天|' +
  '(?:本周|下周|周|星期)[一二三四五六日天]|(?:\\d{4}年)?\\d{1,2}月\\d{1,2}[日号]|\\d{4}-\\d{2}-\\d{2}';
const dayParts = '凌晨|早上|上午|中午|下午|傍晚|晚上|夜里|晚';
const clockPattern = new RegExp(
  '^(?:(' + dateWords + ')\\s*)?(?:(' + dayParts + ')\\s*)?' +
  '(?:(\\d{1,2})[:：](\\d{2})|([零一二两三四五六七八九十\\d]{1,3})\\s*(?:点|时)' +
  '\\s*(?:(半)|([零一二两三四五六七八九十\\d]{1,3})\\s*分?)?)'
);
const datePattern = new RegExp('^(' + dateWords + ')\\s*');
const reminderWords = '提醒(?:我(?:一下)?)?|(?:叫我|通知我)(?!们|方|司|爸|妈)';
const remindVerb = new RegExp('^(?:' + reminderWords + ')\\s*');
const trailingReminder = new RegExp('[，,；;]([^，,；;]+(?:' + reminderWords + '))[。！!]?$');
const longDate = new Intl.DateTimeFormat('zh-CN', {
  month: 'long', day: 'numeric', weekday: 'long'
});
const shortDate = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric' });

function numeral(word) {
  if (/^\d+$/.test(word)) return Number(word);
  const value = word.replaceAll('两', '二');
  if (value.length === 2 && value[0] === '零') return digits.indexOf(value[1]);
  if (value.includes('十')) {
    const [tens, units] = value.split('十');
    return (tens ? digits.indexOf(tens) : 1) * 10 + (units ? digits.indexOf(units) : 0);
  }
  return digits.indexOf(value);
}

function dateFor(word, base) {
  const date = new Date(base);
  date.setHours(0, 0, 0, 0);
  const today = date.getTime();
  if (!word) return date;
  const weekdays = '日一二三四五六';
  const week = word.match(/^(本周|下周|周|星期)([一二三四五六日天])$/);
  if (week) {
    const target = weekdays.indexOf(week[2].replace('天', '日'));
    const fromMonday = day => (day + 6) % 7;
    const difference = fromMonday(target) - fromMonday(date.getDay());
    date.setDate(date.getDate() + difference +
      (week[1] === '下周' || (week[1] !== '本周' && difference < 0) ? 7 : 0));
    return date;
  }
  const absolute = word.match(/^(?:(\d{4})年)?(\d{1,2})月(\d{1,2})[日号]$/) ||
    word.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (absolute) {
    const year = Number(absolute[1] || date.getFullYear());
    const month = Number(absolute[2]) - 1;
    const day = Number(absolute[3]);
    date.setFullYear(year, month, day);
    if (date.getMonth() !== month || date.getDate() !== day) return null;
    if (!absolute[1] && date.getTime() < today) {
      date.setFullYear(year + 1);
      if (date.getMonth() !== month || date.getDate() !== day) return null;
    }
    return date;
  }
  const offset = word === '大后天' ? 3 : word === '后天' ? 2 : /^明/.test(word) ? 1 : 0;
  date.setDate(date.getDate() + offset);
  return date;
}

// Midnight at the end of a named evening carries into the next calendar day.
function clockMinutes(hour, minutes, period, nowMinute = null) {
  if (hour < 0 || hour > 23 || minutes < 0 || minutes > 59) return NaN;
  if (hour === 12 && /晚上|夜里|^晚$/.test(period)) hour = 24;
  else if (hour === 12 && period === '凌晨') hour = 0;
  else if (hour > 0 && hour < 12 &&
    (/下午|晚|夜里/.test(period) || (period === '中午' && hour < 6))) hour += 12;

  const time = hour * 60 + minutes;
  if (!period && hour >= 1 && hour <= 11 && nowMinute != null &&
      time < nowMinute && nowMinute <= time + 720) return time + 720;
  return time;
}

function readWhen(value, base, allowReminderGuess = false) {
  const clock = value.match(clockPattern);
  const day = clock ? clock[1] : value.match(datePattern)?.[1];
  if (!day && !clock) return { when: null, rest: value };

  const date = dateFor(day, base);
  if (!date) return { when: null, rest: value };
  const prefix = clock?.[0] || value.match(datePattern)[0];
  const rest = value.slice(prefix.length).trim();
  let minuteOfDay = null;
  if (clock) {
    const hour = numeral(clock[3] || clock[5]);
    const minutes = clock[4] ? Number(clock[4]) : clock[6] ? 30 : clock[7] ? numeral(clock[7]) : 0;
    const period = clock[2] || day?.match(/[早晚]$/)?.[0];
    const guess = allowReminderGuess && !clock[3] && remindVerb.test(trimClause(rest)) &&
      date.getTime() === new Date(base).setHours(0, 0, 0, 0);
    minuteOfDay = clockMinutes(hour, minutes, period, guess ? base.getHours()*60 + base.getMinutes() : null);
    if (!Number.isFinite(minuteOfDay)) return { when: null, rest: value };
    if (minuteOfDay >= 1440) {
      date.setDate(date.getDate() + 1);
      minuteOfDay -= 1440;
    }
  }
  return { when: { day: date.getTime(), minuteOfDay }, rest };
}

function trimClause(value) {
  return value.replace(/^[，,、；;。:：\s]+|[，,、；;。:：\s]+$/g, '');
}

function readItems(body) {
  const parts = body.split(/[，,；;]\s*(?:也|再|还要|并且|以及)\s*|(?:也|再|还要)\s*(?=看一下|看一眼|看看|查看)/)
    .map(trimClause).filter(Boolean);
  if (parts.length < 2) return { title: body, items: [] };
  const views = parts.map(part => part.match(/^(?:看一下|看一眼|看看|查看)\s*(.+)$/)?.[1]);
  const allViews = views.every(Boolean);
  const labels = allViews ? views : parts;
  const title = allViews ? '查看 ' + labels.join(' 和 ') : '一起处理';
  return { title, items: labels.map(label => ({ label, done: false })) };
}

function parseTask(value, base = new Date()) {
  const raw = value.trim();
  const repeat = /^(?:每天|每日)\s*/;
  const daily = repeat.test(raw);
  const source = raw.replace(repeat, '');
  const first = readWhen(source, base, !daily);
  let reminder = null;
  let due = null;
  let body = source;
  const actionText = trimClause(first.rest);
  if (first.when && remindVerb.test(actionText)) {
    reminder = first.when;
    body = trimClause(actionText.replace(remindVerb, ''));
    const action = readWhen(body, base);
    if (action.when?.minuteOfDay != null) {
      due = action.when;
      body = action.rest;
    }
  } else {
    due = first.when;
    body = first.rest;
    const suffix = body.match(trailingReminder);
    if (suffix) {
      const last = readWhen(suffix[1].trim(), base, !daily);
      if (last.when && remindVerb.test(last.rest)) {
        reminder = last.when;
        body = body.slice(0, suffix.index);
      }
    }
  }
  if (daily && due?.minuteOfDay != null && !reminder) reminder = due;
  return { raw, due, reminder, daily, done: false, ...readItems(trimClause(body) || raw) };
}
