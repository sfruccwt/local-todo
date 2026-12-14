function calendarStart(date = new Date()) {
  return new Date(date).setHours(0, 0, 0, 0);
}

function calendarEntry(task, day, currentDay) {
  const slots = [
    task.due && { kind: '事项', ...task.due },
    task.reminder && { kind: '提醒', ...task.reminder }
  ].filter(Boolean);
  const actual = slots.filter(slot => slot.day === day);
  if (!task.daily && !task.weekly) return actual.length ? { slots: actual, preview: false } : null;
  const matches = start => day >= start &&
    (!task.weekly || new Date(day).getDay() === new Date(start).getDay());

  if (!slots.length) {
    const occurrence = task.occurrence
      ? calendarStart(task.occurrence + 'T00:00:00') : currentDay;
    return !matches(occurrence) ? null : {
      slots: [{ kind: task.weekly ? '每周重复' : '每天重复', day, minuteOfDay: null }],
      preview: day > currentDay
    };
  }

  const preview = day > currentDay;
  const matching = preview ? slots.filter(slot => matches(slot.day)) : actual;
  return matching.length ? { slots: matching, preview } : null;
}

function calendarMeta(meta, entry) {
  for (const slot of entry.slots) {
    const label = document.createElement('span');
    label.className = slot.kind === '提醒' ? 'time reminder' : 'time';
    if (slot.minuteOfDay == null) {
      label.textContent = slot.kind === '事项' ? '全天事项' : slot.kind;
    } else {
      const hour = String(Math.floor(slot.minuteOfDay / 60)).padStart(2, '0');
      const minute = String(slot.minuteOfDay % 60).padStart(2, '0');
      label.textContent = hour + ':' + minute + ' ' + slot.kind;
    }
    meta.append(label);
  }
  if (entry.preview) {
    const note = document.createElement('span');
    note.textContent = '重复预览';
    meta.append(note);
  }
}

function createTodoViews({ list, calendar, buildCard, startInCalendar = false }) {
  const listButton = document.querySelector('#show-list');
  const calendarButton = document.querySelector('#show-calendar');
  const monthLabel = calendar.querySelector('#calendar-month');
  const grid = calendar.querySelector('#calendar-grid');
  const dayLabel = calendar.querySelector('#calendar-date');
  const agenda = calendar.querySelector('#calendar-items');
  const monthFormat = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long' });
  const dateFormat = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' });
  let tasks = [];
  let selectedDay = calendarStart();
  let mode;

  function dayEntries(day, now) {
    return tasks.flatMap(task => {
      const entry = calendarEntry(task, day, now);
      return entry ? [{ task, entry }] : [];
    });
  }

  function show(modeName) {
    mode = modeName;
    const isCalendar = mode === 'calendar';
    calendar.hidden = !isCalendar;
    list.hidden = isCalendar;
    calendarButton.setAttribute('aria-pressed', String(isCalendar));
    listButton.setAttribute('aria-pressed', String(!isCalendar));
    if (isCalendar) renderCalendar();
  }

  function renderCalendar() {
    const now = calendarStart();
    const date = new Date(selectedDay);
    const year = date.getFullYear();
    const month = date.getMonth();
    const first = new Date(year, month, 1);
    const offset = (first.getDay() + 6) % 7;
    const monthLength = new Date(year, month + 1, 0).getDate();
    monthLabel.textContent = monthFormat.format(date);
    dayLabel.textContent = dateFormat.format(date);
    const days = document.createDocumentFragment();
    for (let cell = 0; cell < Math.ceil((offset + monthLength) / 7) * 7; cell++) {
      const cellDate = new Date(year, month, 1 - offset + cell);
      const day = cellDate.getTime();
      const entries = dayEntries(day, now).filter(({ task, entry }) => entry.preview || !task.done);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'calendar-day' + (cellDate.getMonth() === month ? '' : ' outside');
      button.setAttribute('aria-label', dateFormat.format(day) + '，' + entries.length + ' 条待办');
      button.setAttribute('aria-pressed', String(day === selectedDay));
      if (day === now) button.setAttribute('aria-current', 'date');
      const dot = document.createElement('span');
      dot.className = 'calendar-dot' + (!entries.length ? '' :
        entries.every(({ entry }) => entry.preview) ? ' has-task preview-only' : ' has-task');
      dot.setAttribute('aria-hidden', 'true');
      button.append(String(cellDate.getDate()), dot);
      button.addEventListener('click', () => {
        selectedDay = day;
        renderCalendar();
        grid.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
      });
      days.append(button);
    }
    grid.replaceChildren(days);
    const entries = dayEntries(selectedDay, now);
    entries.sort((a, b) => nextMinute(a.entry) - nextMinute(b.entry));
    agenda.replaceChildren(...entries.map(({ task, entry }) => buildCard(task, entry)));
    if (entries.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'message';
      empty.textContent = '这天没有待办';
      agenda.append(empty);
    }
  }

  function nextMinute(entry) {
    return Math.min(...entry.slots.map(slot => slot.minuteOfDay ?? -1));
  }

  function changeMonth(offset) {
    const date = new Date(selectedDay);
    selectedDay = new Date(date.getFullYear(), date.getMonth() + offset, 1).getTime();
    renderCalendar();
  }

  listButton.addEventListener('click', () => show('list'));
  calendarButton.addEventListener('click', () => show('calendar'));
  calendar.querySelector('#calendar-prev').addEventListener('click', () => changeMonth(-1));
  calendar.querySelector('#calendar-next').addEventListener('click', () => changeMonth(1));
  calendar.querySelector('#calendar-today').addEventListener('click', () => {
    selectedDay = calendarStart();
    renderCalendar();
  });
  show(startInCalendar ? 'calendar' : 'list');

  return {
    update(items) {
      tasks = items;
      if (mode === 'calendar') renderCalendar();
    },
    showAdded(task) {
      if (mode !== 'calendar' || !task) return;
      const day = task.reminder?.day ?? task.due?.day;
      if (day == null) {
        show('list');
      } else {
        selectedDay = day;
        renderCalendar();
      }
    }
  };
}
