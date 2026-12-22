const field = document.querySelector('#text');
const completed = document.querySelector('#completed');
const feedback = document.querySelector('#feedback');
const reminderSwitch = document.querySelector('#reminders');
const trialSwitch = document.querySelector('#input-trial');
const clearTrial = document.querySelector('#clear-input-trial');
const preview = document.querySelector('#preview-reminder');
const notification = document.querySelector('#notification');
const reminderAccess = document.querySelector('#reminder-access');
const editor = document.querySelector('#content-editor');
const editorText = document.querySelector('#editor-text');
const schedule = document.querySelector('#task-schedule');
const editorRepeat = document.querySelector('#editor-repeat');
const deleteTask = document.querySelector('#delete-task');
const options = document.querySelector('#options');
const reader = document.querySelector('#reader');
function closeReader() {
  if (!reader.open) return false;
  reader.close();
  return true;
}
document.querySelector('#close-reader').addEventListener('click', closeReader);
document.querySelector('#show-options').addEventListener('click', () => options.showModal());
document.querySelector('#close-options').addEventListener('click', () => options.close());
options.addEventListener('close', () => {
  notification.hidden = true;
  if (options.contains(feedback)) document.querySelector('.dock').prepend(feedback);
});
document.querySelector('.view-switch').addEventListener('click', event => {
  if (event.target.closest('button')) document.querySelector('.pages').scrollTop = 0;
});

function sizeComposer() {
  field.style.height = 'auto';
  field.style.height = field.scrollHeight + 2 + 'px';
}

field.addEventListener('input', sizeComposer);
window.addEventListener('resize', sizeComposer);

let state = { tasks: [], enabled: true };
let editing;
let renderedDay;
const views = createTodoViews({
  list: document.querySelector('#list-view'),
  calendar: document.querySelector('#calendar-view'),
  buildCard: cardFor
});

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content) node.textContent = content;
  return node;
}

function today() {
  return new Date().setHours(0, 0, 0, 0);
}

function clockText(minutes) {
  const hours = String(Math.floor(minutes / 60)).padStart(2, '0');
  return hours + ':' + String(minutes % 60).padStart(2, '0');
}

function dateKey(day) {
  const date = new Date(day);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return date.getFullYear() + '-' + month + '-' + String(date.getDate()).padStart(2, '0');
}

function packWhen(when) {
  if (!when) return null;
  const date = dateKey(when.day);
  return when.minuteOfDay == null ? date : date + 'T' + clockText(when.minuteOfDay);
}

function unpackWhen(stored) {
  if (!stored) return null;
  const [date, time] = stored.split('T');
  const minutes = time == null ? null : Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  return { day: new Date(date + 'T00:00:00').getTime(), minuteOfDay: minutes };
}

function timeText(when, task) {
  const date = new Date(when.day);
  const nowDay = today();
  const tomorrow = new Date(nowDay);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const day = when.day === nowDay ? '今天' :
    when.day === tomorrow.getTime() ? '明天' : shortDate.format(date);
  const rule = task.weekly ? '每周' + '日一二三四五六'[date.getDay()] : '每天';
  const label = task.daily || task.weekly ? (when.day > nowDay ? day + '起' + rule : rule) : day;
  return when.minuteOfDay == null ? label : label + ' ' + clockText(when.minuteOfDay);
}

function showFeedback(text, undoId) {
  if (options.open) options.append(feedback);
  feedback.hidden = false;
  feedback.textContent = text;
  if (undoId) {
    const undo = element('button', 'quiet-action', '撤销');
    undo.type = 'button';
    undo.addEventListener('click', () => {
      if (applyState(LocalTodo.remove(undoId))) showFeedback('已撤销添加');
    });
    feedback.append(' ', undo);
  }
}

function applyState(json) {
  const received = JSON.parse(json);
  if (received.error) {
    showFeedback(received.error);
    return null;
  }
  state = received;
  state.tasks = received.tasks.map(task => ({
    ...task,
    due: unpackWhen(task.due),
    reminder: unpackWhen(task.reminder)
  })).reverse();
  render();
  return received;
}

window.refreshTasks = () => applyState(LocalTodo.read());
document.querySelector('#import-tasks').addEventListener('click', () => { options.close(); LocalTodo.openImport(); });
trialSwitch.addEventListener('click', () => applyState(LocalTodo.setInputTrial(!state.inputTrialEnabled)));
clearTrial.addEventListener('click', () => {
  if (confirm('清空本机试用记录？已有待办会保留。') && applyState(LocalTodo.clearInputTrial())) {
    showFeedback('已清空试用记录');
  }
});

function checkbox(name, checked, onChange) {
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = checked;
  input.setAttribute('aria-label', name);
  input.addEventListener('change', () => onChange(input.checked));
  return input;
}

function editButton(label, task, itemIndex) {
  const button = element('button', 'edit-content', label);
  button.type = 'button';
  button.setAttribute('aria-label', '编辑 ' + label);
  button.addEventListener('click', () => {
    const isTask = itemIndex < 0;
    editing = { id: task.id, itemIndex };
    document.querySelector('#editor-title').textContent = isTask ? '编辑待办' : '编辑检查项';
    editorText.value = label;
    editorText.setCustomValidity('');
    schedule.hidden = !isTask;
    deleteTask.hidden = !isTask;
    if (isTask) {
      fillSchedule('due', task.due);
      fillSchedule('reminder', task.reminder);
      editorRepeat.value = task.weekly ? 'weekly' : task.daily ? 'daily' : 'once';
    }
    editor.showModal();
    editorText.select();
  });
  return button;
}

function fillSchedule(name, when) {
  document.querySelector('#editor-' + name + '-date').value = when ? dateKey(when.day) : '';
  document.querySelector('#editor-' + name + '-time').value =
    when?.minuteOfDay == null ? '' : clockText(when.minuteOfDay);
}

function readSchedule(name) {
  const date = document.querySelector('#editor-' + name + '-date').value;
  const time = document.querySelector('#editor-' + name + '-time').value;
  return time ? (date || dateKey(today())) + 'T' + time : date || null;
}

function noteFor(task) {
  const note = element('div', 'note');
  const paragraphs = task.note.trim().split(/\r?\n(?:[ \t]*\r?\n)+/);
  const preview = element('p', 'note-preview', paragraphs.join('\n'));
  const more = element('button', 'note-more', '查看全文');
  more.type = 'button';
  more.hidden = true;
  more.setAttribute('aria-haspopup', 'dialog');
  more.addEventListener('click', () => {
    document.querySelector('#reader-title').textContent = task.title;
    const body = document.querySelector('#reader-body');
    body.replaceChildren(...paragraphs.map(text => element('p', '', text)));
    reader.showModal();
    body.scrollTop = 0;
  });
  note.append(preview, more);
  new ResizeObserver(() => {
    more.hidden = preview.scrollHeight <= preview.clientHeight;
  }).observe(preview);
  return note;
}

function cardFor(task, calendar) {
  const isPreview = Boolean(calendar?.preview);
  const hasItems = task.items.length > 0;
  const checked = isPreview ? 0 : task.items.filter(item => item.done).length;
  const done = !isPreview && task.done;
  const card = element('article', 'card' + (hasItems ? ' with-items' : '') + (done ? ' done' : ''));
  const top = element('div', 'card-top');
  const title = element('div', 'title');
  const all = checkbox(task.title, done, checked => applyState(LocalTodo.setDone(task.id, -1, checked)));
  all.disabled = isPreview;
  all.indeterminate = checked > 0 && checked < task.items.length;
  title.append(all, editButton(task.title, task, -1));
  const meta = element('div', 'meta');
  if (calendar) {
    calendarMeta(meta, calendar);
  } else {
    if (task.due) meta.append(element('span', 'time', timeText(task.due, task) + (task.reminder ? ' 事项' : '')));
    if (task.reminder) meta.append(element('span', 'time reminder', timeText(task.reminder, task) + ' 提醒'));
    if ((task.daily || task.weekly) && !task.due && !task.reminder) {
      meta.append(element('span', '', task.weekly ? '每周' : '每天'));
    }
    if (!done && (task.due ?? task.reminder)?.day < today()) meta.append(element('span', 'overdue', '逾期'));
  }
  if (hasItems && !isPreview) meta.append(element('span', 'progress', checked + ' / ' + task.items.length + ' 完成'));
  top.append(title);
  if (task.note?.trim()) top.append(noteFor(task));
  top.append(meta);
  card.append(top);
  if (hasItems) {
    const list = element('div', 'subtasks');
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', task.title + '的检查项');
    task.items.forEach((item, index) => {
      const row = element('div', 'subtask');
      const box = checkbox(item.label, !isPreview && item.done, checked =>
        applyState(LocalTodo.setDone(task.id, index, checked)));
      box.disabled = isPreview;
      row.append(box, editButton(item.label, task, index));
      list.append(row);
    });
    card.append(list);
  }
  return card;
}

function sectionFor(label, entries, kind = '') {
  const section = element('section', ('section ' + kind).trim());
  const cards = element('div', 'cards');
  cards.append(...entries.map(task => cardFor(task)));
  const heading = element('h2', '', label);
  heading.append(element('span', 'count', String(entries.length)));
  section.append(heading, cards);
  return section;
}

function compareSchedule(a, b) {
  return a.day - b.day || (a.minuteOfDay ?? 1440) - (b.minuteOfDay ?? 1440);
}

function render() {
  const nowDay = today();
  renderedDay = nowDay;
  document.querySelector('#today-date').textContent = longDate.format(new Date(nowDay)).replace('星期', ' · 星期');
  const available = state.tasks.filter(task => !task.done);
  const reminded = available.filter(task => task.reminder)
    .sort((a, b) => compareSchedule(a.reminder, b.reminder));
  const past = reminded.filter(task => task.reminder.day < nowDay);
  const current = reminded.filter(task => task.reminder.day === nowDay);
  const later = reminded.filter(task => task.reminder.day > nowDay);
  const withoutReminder = available.filter(task => !task.reminder && (task.due || task.occurrence));
  const dueSchedule = task => task.due ?? unpackWhen(task.occurrence);
  withoutReminder.sort((a, b) => compareSchedule(dueSchedule(a), dueSchedule(b)));
  const unscheduled = available.filter(task => !task.reminder && !task.due && !task.occurrence);
  const active = document.querySelector('#active');
  active.replaceChildren();
  if (past.length) active.append(sectionFor('过去的提醒', past, 'past'));
  if (current.length) active.append(sectionFor('今天', current, 'today'));
  if (later.length) active.append(sectionFor('以后', later));
  if (withoutReminder.length) active.append(sectionFor('无提醒', withoutReminder));
  if (unscheduled.length) active.append(sectionFor('未安排', unscheduled));
  if (!available.length) active.append(element('p', 'message', '暂无待办'));
  const done = state.tasks.filter(task => task.done);
  completed.hidden = !done.length;
  document.querySelector('#completed-label').textContent = '已完成 · ' + done.length;
  document.querySelector('#completed-cards').replaceChildren(...done.map(task => cardFor(task)));

  reminderSwitch.setAttribute('aria-checked', String(state.enabled));
  preview.disabled = !state.enabled;
  if (!state.enabled) notification.hidden = true;
  reminderAccess.hidden = !state.enabled || !available.some(task => task.reminder?.minuteOfDay != null) ||
    (state.notificationAccess && state.exactAlarmAccess);
  reminderAccess.textContent = state.notificationAccess ? '设置准时提醒' : '允许通知';
  views.update(state.tasks);
  trialSwitch.setAttribute('aria-pressed', String(state.inputTrialEnabled));
  clearTrial.hidden = !state.hasInputTrialRecords;
}

function confirmReminder(task, now) {
  const when = task.reminder;
  if (task.daily || task.weekly || when?.minuteOfDay == null) return true;
  const day = new Date(now).setHours(0, 0, 0, 0);
  if (when.day > day || (when.day === day && when.minuteOfDay >= now.getHours()*60 + now.getMinutes())) {
    return true;
  }
  return confirm('提醒时间 ' + packWhen(when).replace('T', ' ') + ' 已过。仍按这个时间添加吗？\n取消可返回修改。');
}

document.querySelector('#composer').addEventListener('submit', event => {
  event.preventDefault();
  if (!field.value.trim()) return;
  const now = new Date();
  const task = parseEntry(field.value, now);
  if (!confirmReminder(task, now)) {
    field.focus();
    return;
  }
  const result = applyState(LocalTodo.add(JSON.stringify({
    raw: field.value, title: task.title, daily: task.daily,
    due: packWhen(task.due), reminder: packWhen(task.reminder),
    items: task.items.map(item => item.label)
  })));
  if (result) {
    field.value = '';
    sizeComposer();
    field.blur();
    showFeedback('已添加', result.addedId);
    views.showAdded(state.tasks.find(task => task.id === result.addedId));
  }
});

editorText.addEventListener('input', () => editorText.setCustomValidity(''));
document.querySelector('#cancel-edit').addEventListener('click', () => editor.close());
document.querySelector('#editor-form').addEventListener('submit', event => {
  event.preventDefault();
  const value = editorText.value.trim();
  if (!value) {
    editorText.setCustomValidity('请输入内容');
    editorText.reportValidity();
    return;
  }
  const result = editing.itemIndex < 0 ? LocalTodo.update(editing.id, JSON.stringify({
    title: value, due: readSchedule('due'), reminder: readSchedule('reminder'), daily: editorRepeat.value === 'daily',
    weekly: editorRepeat.value === 'weekly'
  })) : LocalTodo.editItem(editing.id, editing.itemIndex, value);
  if (applyState(result)) {
    editor.close();
    showFeedback('已保存');
  }
});
deleteTask.addEventListener('click', () => {
  if (confirm('删除这条待办？') && applyState(LocalTodo.remove(editing.id))) {
    editor.close();
    showFeedback('已删除');
  }
});
reminderSwitch.addEventListener('click', () => applyState(LocalTodo.setEnabled(!state.enabled)));
reminderAccess.addEventListener('click', () => {
  if (state.notificationAccess) LocalTodo.openExactAccess();
  else LocalTodo.openNotificationAccess();
});
preview.addEventListener('click', () => {
  const task = state.tasks.find(entry => entry.reminder && !entry.done);
  document.querySelector('#notification-time').textContent = task ? timeText(task.reminder, task) : '';
  document.querySelector('#notification-title').textContent = task?.title || '当前没有待提醒的事项';
  notification.hidden = false;
});
document.querySelector('#dismiss-reminder').addEventListener('click', () => {
  notification.hidden = true;
  preview.focus();
});
setInterval(() => { if (today() !== renderedDay) refreshTasks(); }, 60000);
refreshTasks();
