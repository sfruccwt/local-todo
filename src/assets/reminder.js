'use strict';

const parseReminder = (() => {
  const digits = '零一二三四五六七八九';
  const N = '[0-9零〇一二两三四五六七八九十]+';
  function number(s) {
    if (!s) return 0;
    s = s.replace(/两/g,'二').replace(/〇/g,'零');
    const value = x => Number(x.replace(/[零一二三四五六七八九]/g, c => digits.indexOf(c)));
    const [a,b] = s.split('十');
    return b === undefined ? value(a) : (value(a) || 1)*10 + value(b);
  }

  // All arithmetic uses the recorded local calendar on a UTC axis.
  const minute = 60000, day = 1440*minute;
  const date = '(?:\\d{4}-\\d{2}-\\d{2}|(?:'+N+'年)?(?:'+N+'月)?'+N+'[日号]|大后天|后天|明天|今天|明日|今日|今|明|后|(?:这|本|下下?)?个?(?:周|星期|礼拜)[一二三四五六日天1-7])';
  const period = '早上|早晨|上午|中午|下午|傍晚|晚上|夜里|凌晨|早|晚';
  const clock = new RegExp('('+date+')?('+period+')?('+N+')(?:[:：]([0-9]{1,2})|[点时](半|一刻|三刻|'+N+'分(?!钟)|[0-9]{2}|[二三四五]?十[一二三四五六七八九]?|零[一二三四五六七八九])?整?)','g');
  const duration = '(?:('+N+')?个?(半)?个?(?:小时|钟头)(?:('+N+')(?:分钟|分))?|('+N+'|半)(分钟|刻钟|天))';
  const after = new RegExp('(?:再过|过|再等)?'+duration+'(?:以|之)?后','g');
  const before = new RegExp('(?:提前|提早)'+duration);
  const previous = new RegExp('(?:前('+N+')天|提前('+N+')天|前)(?=(?:'+period+'|'+N+'[:：点时]))');
  const intent = /(?:请|帮我|麻烦|记得|到时候|别忘了|再|要|给我|请你)*(?:提醒|通知|告诉|喊|叫)(?:一下|一声)?我(?!们|方|司|爸|妈)(?:一下子|一下|一声|一遍|一次)?/;
  function minutes([,hours,half,extra,count,unit]) {
    return number(hours)*60 + (half ? 30 : 0) + number(extra)
      + (count === '半' ? .5 : number(count)) * ({分钟:1,刻钟:15,天:1440}[unit] || 0);
  }

  function absolute([,d='',p,h,m,part=''],now,direct) {
    const dt = new Date(now);
    dt.setUTCHours(0,0,0,0);
    if (/周|星期|礼拜/.test(d)) {
      const last = d.slice(-1);
      const weekday = /天|日/.test(last) ? 7 : number(last);
      let delta = weekday - (dt.getUTCDay() || 7);
      if (d.startsWith('下')) delta += d.startsWith('下下') ? 14 : 7;
      else if (delta < 0 && !/^[本这]/.test(d)) delta += 7;
      dt.setUTCDate(dt.getUTCDate()+delta);
    } else if ((/[号日]$/.test(d) && !/^[今明]/.test(d)) || d.includes('-')) {
      const [dd,mm,yy] = d.match(new RegExp(N,'g')).reverse().map(number);
      const start = dt.getTime();
      dt.setUTCFullYear(yy || dt.getUTCFullYear(),mm ? mm-1 : dt.getUTCMonth(),dd);
      if (dt.getUTCDate() !== dd || (mm && dt.getUTCMonth() !== mm-1)) return NaN;
      if (!yy && dt < start) {
        if (mm) dt.setUTCFullYear(dt.getUTCFullYear()+1);
        else dt.setUTCMonth(dt.getUTCMonth()+1);
      }
    } else {
      dt.setUTCDate(dt.getUTCDate() + (d.startsWith('大后') ? 3 : d.startsWith('后') ? 2 : d.startsWith('明') ? 1 : 0));
    }
    const min = ({半:30,一刻:15,三刻:45})[part] ?? number(m || part.replace('分',''));
    const sameDay = dt.getTime() === Math.floor(now/day)*day;
    const current = direct && !m && sameDay ? (now-dt.getTime())/minute : null;
    return dt.getTime() + clockMinutes(number(h),min,p,current)*minute;
  }

  function times(s,now,direct = true) {
    const hits = [];
    for (const hit of s.matchAll(clock)) {
      hits.push({start:hit.index,end:hit.index+hit[0].length,time:absolute(hit,now,direct),clock:hit});
    }
    for (const hit of s.matchAll(after)) {
      hits.push({start:hit.index,end:hit.index+hit[0].length,time:now+minutes(hit)*minute});
    }
    return hits.sort((a,b) => a.start-b.start);
  }

  const trim = s => s.replace(/^[\s，,、。！？！!？?：:；;]+|[\s，,、。！？!？?：:；;]+$/g,'');
  function parse(text,recordedAt) {
    const zone = recordedAt.slice(-6);
    const now = Date.parse(recordedAt.slice(0,16)+'Z');
    // Map compact offsets back to original UTF-16 positions for verbatim display.
    const pos = [];
    const s = text.replace(/\S/g,(c,i) => { pos.push(i); return c; }).replace(/\s/g,'');
    pos.push(text.length);
    const command = intent.exec(s);
    const result = (time,content) => ({
      original:text, reminder:Number.isFinite(time) ? new Date(time).toISOString().slice(0,16)+zone : null,
      content:trim(content)
    });
    if (!command) return result(null,text);
    const left = s.slice(0,command.index);
    const right = command.index + command[0].length;
    const prefix = i => text.slice(0,pos[i]);
    const suffix = i => text.slice(pos[i]);
    if (!trim(left)) {
      const t = times(s.slice(right),now)[0];
      return t ? result(t.time,suffix(right+t.end)) : result(null,suffix(right));
    }
    const hasContent = !!trim(s.slice(right));
    const prev = !hasContent && previous.exec(left);
    const lead = !hasContent && before.exec(left);
    const hits = times(left,now,!prev && !lead);
    const last = hits[hits.length-1];
    if (hasContent) return result(last?.time,suffix(right));

    if (prev && last?.clock && last.start >= prev.index) {
      const event = hits[0];
      const days = number(prev[1] || prev[2]) || 1;
      const midnight = Math.floor(event.time/day)*day;
      return result(absolute(last.clock,midnight-days*day,false),prefix(prev.index));
    }
    if (lead && last) return result(last.time-minutes(lead)*minute,prefix(lead.index));
    return last ? result(last.time,prefix(last.start)) : result(null,prefix(command.index));
  }
  return parse;
})();

function parseEntry(value, base = new Date()) {
  const task = parseTask(value, base);
  if (task.daily) return task;
  // Calendar arithmetic uses local wall-clock components, without a timezone conversion.
  const wallTime = dateKey(base.getTime()) + 'T' + clockText(base.getHours()*60 + base.getMinutes());
  const parsed = parseReminder(value, wallTime + '+00:00');
  if (!parsed.reminder) return task;
  const reminder = unpackWhen(parsed.reminder.slice(0,16));
  if (!parsed.content) return { ...task, reminder };
  const due = readWhen(parsed.content, base).when;
  return {
    raw: value, daily: false, done: false, reminder,
    due: due?.minuteOfDay != null ? due : null,
    ...readItems(parsed.content)
  };
}
