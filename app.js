(function () {
  'use strict';

  const STORAGE_KEY = 'english-tutor-workbench-v1';
  const WEEKDAY_LABELS = { 0: '周日', 1: '周一', 2: '周二', 3: '周三', 4: '周四', 5: '周五', 6: '周六' };
  const RELEVANT_DAYS = [0, 2, 3, 4, 5];
  const TYPE_LABELS = { oral: '口测', correction: '日常纠音', consult1: '第一次咨询', consult2: '第二次咨询' };
  const TYPE_SHORT = { oral: '口测', correction: '纠音', consult1: '咨询一', consult2: '咨询二' };
  const REGISTRATION_STATUSES = ['了解中', '准备报名', '已报名', '未报名'];
  const PRIORITY_LABELS = { normal: '普通', key: '重点' };
  const LEVELS = ['零基础', '初级', '中级', '中高级', '高级'];
  const WILLINGNESS = ['低', '中', '高'];
  const ECONOMIC = ['低', '中', '高'];

  const DEFAULT_SETTINGS = {
    workStart: '13:00',
    workEnd: '20:00',
    slotMinutes: 30,
    correctionPerWeek: 4,
    consultGapDays: 1,
    consultTarget: 2,
    ai: {
      apiKey: '',
      baseUrl: 'https://api.deepseek.com/chat/completions',
      model: 'deepseek-chat'
    }
  };

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const pad = (value) => String(value).padStart(2, '0');

  function defaultState() {
    return {
      version: 1,
      meta: { demoCleared: false },
      settings: { ...DEFAULT_SETTINGS },
      students: [],
      schedule: [],
      records: []
    };
  }

  function normalizeState(data) {
    const state = defaultState();
    if (data && typeof data === 'object') {
      state.settings = Object.assign({}, DEFAULT_SETTINGS, data.settings || {});
      state.settings.ai = Object.assign({}, DEFAULT_SETTINGS.ai, (data.settings && data.settings.ai) || {});
      state.students = Array.isArray(data.students) ? data.students : [];
      state.schedule = Array.isArray(data.schedule) ? data.schedule : [];
      state.records = Array.isArray(data.records) ? data.records : [];
      state.meta = Object.assign({ demoCleared: false }, data.meta || {});
    }
    return state;
  }


  const LEGACY_DEMO_MARKERS = [
    { name: '李明', wechat: 'liming_2026' },
    { name: '王雨', wechat: 'wangyu_0720' }
  ];

  function cleanLegacyDemoData(cleanState) {
    if (cleanState.meta && cleanState.meta.demoCleared) return cleanState;
    const removedIds = new Set();
    cleanState.students.forEach((student) => {
      const isDemo = LEGACY_DEMO_MARKERS.some((marker) => (
        student.name === marker.name && student.wechat === marker.wechat
      ));
      if (isDemo) removedIds.add(student.id);
    });
    if (removedIds.size) {
      cleanState.students = cleanState.students.filter((student) => !removedIds.has(student.id));
      cleanState.schedule = cleanState.schedule.filter((item) => !removedIds.has(item.studentId));
      cleanState.records = cleanState.records.filter((record) => !removedIds.has(record.studentId));
    }
    cleanState.meta = cleanState.meta || {};
    cleanState.meta.demoCleared = true;
    return cleanState;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return cleanLegacyDemoData(normalizeState(JSON.parse(raw)));
    } catch (error) {
      console.warn('读取本地数据失败', error);
    }
    return defaultState();
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (error) {
      console.warn('保存本地数据失败', error);
      alert('数据保存失败，请检查浏览器存储空间。');
    }
  }

  let state = loadState();
  saveState();
  let currentView = 'today';
  let currentWeekStart = getWeekStart(new Date());
  let editingStudentId = null;
  let editingRecordId = null;
  const uiState = {
    studentSearch: '',
    recordStudentFilter: '',
    recordTypeFilter: '',
    reviewText: '',
    reviewResult: ''
  };

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (char) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[char]));
  }

  function dateKey(date) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function addDays(date, days) {
    const result = new Date(date);
    result.setDate(result.getDate() + days);
    return result;
  }

  function getWeekStart(date) {
    const result = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    result.setDate(result.getDate() - result.getDay());
    return result;
  }

  function getRelevantWeekDates(weekStart) {
    return RELEVANT_DAYS.map((dow) => {
      const date = addDays(weekStart, dow);
      return { dow, date: dateKey(date) };
    });
  }

  function parseTime(value) {
    const parts = String(value || '').split(':');
    return Number(parts[0] || 0) * 60 + Number(parts[1] || 0);
  }

  function formatTime(minutes) {
    return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
  }

  function addMinutes(time, minutes) {
    return formatTime(parseTime(time) + Number(minutes));
  }

  function currentTime() {
    const now = new Date();
    return `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  }

  function formatDateShort(value) {
    const parts = String(value).split('-');
    return `${Number(parts[1])}/${Number(parts[2])}`;
  }

  function generateSlots() {
    const settings = state.settings;
    const start = parseTime(settings.workStart);
    const end = parseTime(settings.workEnd);
    const step = Number(settings.slotMinutes) || 30;
    const slots = [];
    for (let time = start; time + step <= end; time += step) {
      slots.push({ start: formatTime(time), end: formatTime(time + step) });
    }
    return slots;
  }

  function getStudent(id) {
    return state.students.find((student) => student.id === id);
  }

  function isAvailable(student, dow, slotStart) {
    const entries = (student.availability || []).filter((entry) => Number(entry.weekday) === Number(dow));
    if (!entries.length) return false;
    const step = Number(state.settings.slotMinutes) || 30;
    const start = parseTime(slotStart);
    const end = start + step;
    return entries.some((entry) => start >= parseTime(entry.start) && end <= parseTime(entry.end));
  }

  function isOccupied(dow, start, ignoreId) {
    return state.schedule.some((item) => (
      item.weekday === Number(dow)
      && item.start === start
      && item.status !== 'cancelled'
      && item.id !== ignoreId
    ));
  }

  function completedFor(studentId, type, dateKeys) {
    const done = new Set();
    state.schedule.forEach((item) => {
      if (item.studentId === studentId && item.type === type && item.status === 'done' && dateKeys.includes(item.date)) {
        done.add(item.date);
      }
    });
    state.records.forEach((record) => {
      if (record.studentId === studentId && record.type === type && dateKeys.includes(record.date)) {
        done.add(record.date);
      }
    });
    return done.size;
  }

  function plannedFor(studentId, type, dateKeys) {
    const planned = new Set();
    state.schedule.forEach((item) => {
      if (item.studentId === studentId && item.type === type && item.status !== 'cancelled' && dateKeys.includes(item.date)) {
        planned.add(item.date);
      }
    });
    return planned.size;
  }

  function hasTask(studentId, type, dateKeys) {
    return plannedFor(studentId, type, dateKeys) > 0 || completedFor(studentId, type, dateKeys) > 0;
  }

  function getTasksForStudent(student, dateKeys) {
    const tasks = [];
    if (!student.oralDone && !hasTask(student.id, 'oral', dateKeys)) {
      tasks.push({ type: 'oral', label: '口测' });
    }

    const correctionTarget = Number(student.correctionPerWeek != null ? student.correctionPerWeek : state.settings.correctionPerWeek) || 0;
    const correctionCount = Math.max(plannedFor(student.id, 'correction', dateKeys), completedFor(student.id, 'correction', dateKeys));
    for (let index = correctionCount; index < correctionTarget; index += 1) {
      tasks.push({ type: 'correction', label: `纠音 ${index + 1}` });
    }

    const consultTarget = Number(student.consultTarget != null ? student.consultTarget : state.settings.consultTarget) || 0;
    if (consultTarget >= 1 && !hasTask(student.id, 'consult1', dateKeys)) {
      tasks.push({ type: 'consult1', label: '第一次咨询' });
    }
    if (consultTarget >= 2 && !hasTask(student.id, 'consult2', dateKeys)) {
      tasks.push({ type: 'consult2', label: '第二次咨询' });
    }
    return tasks;
  }

  function findAvailableSlot(student, dow) {
    const slots = generateSlots();
    return slots.find((slot) => isAvailable(student, dow, slot.start) && !isOccupied(dow, slot.start)) || null;
  }

  function intervalsOverlap(aStart, aEnd, bStart, bEnd) {
    return parseTime(aStart) < parseTime(bEnd) && parseTime(bStart) < parseTime(aEnd);
  }

  function isOverlapping(dow, start, end, ignoreId) {
    return state.schedule.some((item) => (
      item.weekday === Number(dow)
      && item.status !== 'cancelled'
      && item.id !== ignoreId
      && intervalsOverlap(start, end, item.start, item.end)
    ));
  }

  function addScheduleItem(studentId, dow, start, type, auto, end) {
    const entry = getRelevantWeekDates(currentWeekStart).find((day) => day.dow === Number(dow));
    if (!entry) return false;
    state.schedule.push({
      id: uid(),
      studentId,
      weekday: Number(dow),
      date: entry.date,
      start,
      end: end || addMinutes(start, state.settings.slotMinutes),
      type,
      status: 'scheduled',
      auto: Boolean(auto),
      createdAt: new Date().toISOString()
    });
    return true;
  }

  function placeTask(student, type, days, dateKeys) {
    for (const dow of days) {
      const slot = findAvailableSlot(student, dow);
      if (slot) {
        addScheduleItem(student.id, dow, slot.start, type, true);
        return true;
      }
    }
    return false;
  }

  function placeCorrection(student, dateKeys) {
    const usedDays = new Set(
      state.schedule
        .filter((item) => item.studentId === student.id && item.type === 'correction' && item.status !== 'cancelled' && dateKeys.includes(item.date))
        .map((item) => item.weekday)
    );
    const days = [2, 3, 4, 5].filter((dow) => !usedDays.has(dow));
    return placeTask(student, 'correction', days, dateKeys);
  }

  function placeConsult2(student, dateKeys) {
    const consult1 = state.schedule.find((item) => (
      item.studentId === student.id
      && item.type === 'consult1'
      && item.status !== 'cancelled'
      && dateKeys.includes(item.date)
    ));
    const gap = Math.max(1, Number(state.settings.consultGapDays) || 1);
    const days = [3, 4, 5].filter((dow) => !consult1 || dow >= consult1.weekday + gap);
    return placeTask(student, 'consult2', days, dateKeys);
  }

  function autoSchedule() {
    const before = state.schedule.length;
    const dateKeys = getRelevantWeekDates(currentWeekStart).map((day) => day.date);
    const students = [...state.students].sort((a, b) => {
      const rankA = a.priority === 'key' ? 0 : 1;
      const rankB = b.priority === 'key' ? 0 : 1;
      return rankA - rankB || String(a.name || '').localeCompare(String(b.name || ''), 'zh');
    });

    students.forEach((student) => {
      const tasks = getTasksForStudent(student, dateKeys);
      tasks.forEach((task) => {
        if (task.type === 'oral') {
          placeTask(student, 'oral', [0], dateKeys);
        } else if (task.type === 'consult1') {
          placeTask(student, 'consult1', [3, 4, 5], dateKeys);
        } else if (task.type === 'consult2') {
          placeConsult2(student, dateKeys);
        } else if (task.type === 'correction') {
          placeCorrection(student, dateKeys);
        }
      });
    });

    const added = state.schedule.length - before;
    saveState();
    render();
    if (!state.students.length) {
      alert('请先添加学生，再自动排期。');
    } else if (added === 0) {
      alert('没有找到可自动新增的排期，请先补充学生空闲时间。');
    } else {
      alert(`自动排期完成，新增 ${added} 项。`);
    }
  }

  function optionList(values, current) {
    return values.map((value) => (
      `<option value="${escapeHtml(value)}" ${value === current ? 'selected' : ''}>${escapeHtml(value)}</option>`
    )).join('');
  }

  function dayOptionList(current) {
    return RELEVANT_DAYS.map((dow) => (
      `<option value="${dow}" ${Number(dow) === Number(current) ? 'selected' : ''}>${WEEKDAY_LABELS[dow]}</option>`
    )).join('');
  }

  function studentOptions(selected) {
    if (!state.students.length) return '<option value="">暂无学生</option>';
    return state.students.map((student) => (
      `<option value="${student.id}" ${student.id === selected ? 'selected' : ''}>${escapeHtml(student.name)}${student.priority === 'key' ? '（重点）' : ''}</option>`
    )).join('');
  }

  function typeOptions(selected) {
    return Object.entries(TYPE_LABELS).map(([value, label]) => (
      `<option value="${value}" ${value === selected ? 'selected' : ''}>${label}</option>`
    )).join('');
  }

  function statCard(value, label, accent) {
    return `<div class="card stat-card ${accent || ''}"><span class="stat-value">${value}</span><span class="stat-label">${label}</span></div>`;
  }

  function emptyState(text) {
    return `<div class="card empty-state">${text}</div>`;
  }

  function taskRow(item) {
    const student = getStudent(item.studentId);
    return `
      <div class="task-row">
        <div class="task-row-main">
          <strong>${escapeHtml(student ? student.name : '未知学生')} · ${TYPE_LABELS[item.type]}</strong>
          <span>${item.start} - ${item.end}${item.status === 'done' ? ' · 已完成' : ' · 待完成'}</span>
        </div>
        <button class="btn btn-sm" type="button" data-action="open-schedule-item" data-id="${item.id}">详情</button>
      </div>`;
  }

  function unscheduledRow(entry) {
    const student = entry.student;
    return `
      <div class="task-row">
        <div class="task-row-main">
          <strong>${escapeHtml(student.name)} · ${entry.task.label}</strong>
          <span>${student.priority === 'key' ? '重点学生' : '普通学生'} · ${student.registrationStatus}</span>
        </div>
        <button class="btn btn-sm btn-primary" type="button" data-action="open-schedule-for-task" data-student-id="${student.id}" data-type="${entry.task.type}">安排</button>
      </div>`;
  }

  function unscheduledBlock() {
    const dateKeys = getRelevantWeekDates(currentWeekStart).map((day) => day.date);
    const tasks = state.students.flatMap((student) => (
      getTasksForStudent(student, dateKeys).map((task) => ({ student, task }))
    ));
    if (!tasks.length) return emptyState('本周任务已排满');
    return `<div class="task-list">${tasks.slice(0, 12).map(unscheduledRow).join('')}</div>`;
  }

  function todayHTML() {
    const today = dateKey(new Date());
    const dateKeys = getRelevantWeekDates(currentWeekStart).map((day) => day.date);
    const todayItems = state.schedule
      .filter((item) => item.date === today && item.status !== 'cancelled')
      .sort((a, b) => a.start.localeCompare(b.start));
    const pending = todayItems.filter((item) => item.status === 'scheduled').length;
    const done = todayItems.filter((item) => item.status === 'done').length;
    const missingTasks = state.students.flatMap((student) => (
      getTasksForStudent(student, dateKeys).map((task) => ({ student, task }))
    ));
    const keyStudents = state.students.filter((student) => student.priority === 'key').length;

    return `
      <section class="section">
        <div class="stat-grid">
          ${statCard(pending, '今日待办', 'accent-amber')}
          ${statCard(done, '今日已完成', 'accent-green')}
          ${statCard(missingTasks.length, '本周待安排', 'accent-blue')}
          ${statCard(keyStudents, '重点学生', 'accent-purple')}
        </div>
      </section>
      <section class="section">
        <div class="section-head">
          <div>
            <h2 class="section-title">今日安排</h2>
            <p class="section-sub">${today} ${WEEKDAY_LABELS[new Date().getDay()]}</p>
          </div>
          <button class="btn btn-sm" type="button" data-action="open-schedule-form">手动安排</button>
        </div>
        ${todayItems.length ? `<div class="task-list">${todayItems.map(taskRow).join('')}</div>` : emptyState('今天还没有排期')}
      </section>
      <section class="section">
        <div class="section-head">
          <div>
            <h2 class="section-title">本周待安排</h2>
            <p class="section-sub">系统会优先安排重点学生</p>
          </div>
          <button class="btn btn-sm btn-primary" type="button" data-action="auto-schedule">自动排期</button>
        </div>
        ${missingTasks.length ? `<div class="task-list">${missingTasks.slice(0, 8).map(unscheduledRow).join('')}</div>` : emptyState('本周任务已排满')}
      </section>`;
  }

  function filteredStudents() {
    const keyword = (uiState.studentSearch || '').trim().toLowerCase();
    if (!keyword) return state.students;
    return state.students.filter((student) => (
      String(student.name || '').toLowerCase().includes(keyword)
      || String(student.wechat || '').toLowerCase().includes(keyword)
      || String(student.englishLevel || '').toLowerCase().includes(keyword)
    ));
  }

  function studentCardsHTML(students) {
    return students.map((student) => {
      const records = state.records.filter((record) => record.studentId === student.id);
      const consultCount = records.filter((record) => record.type === 'consult1' || record.type === 'consult2').length;
      const correctionCount = records.filter((record) => record.type === 'correction').length;
      return `
        <div class="card student-card" data-student-card data-id="${student.id}">
          <div>
            <div class="student-name-line">
              <strong>${escapeHtml(student.name)}</strong>
              <span class="badge ${student.priority === 'key' ? 'badge-key' : 'badge-normal'}">${student.priority === 'key' ? '重点' : '普通'}</span>
            </div>
            <div class="student-meta">${escapeHtml(student.wechat || '未填微信')} · ${student.englishLevel} · ${student.registrationStatus}</div>
            <div class="student-stats">
              <span class="mini-chip">咨询 ${consultCount}/${student.consultTarget != null ? student.consultTarget : state.settings.consultTarget}</span>
              <span class="mini-chip">纠音 ${correctionCount} 次</span>
              ${student.oralDone ? '<span class="mini-chip badge-done">已口测</span>' : ''}
            </div>
          </div>
          <button class="btn btn-sm" type="button" data-action="edit-student" data-id="${student.id}">编辑</button>
        </div>`;
    }).join('');
  }

  function studentsHTML() {
    const students = filteredStudents();
    return `
      <section class="section">
        <div class="toolbar">
          <input id="student-search" type="search" placeholder="搜索姓名、微信或水平" value="${escapeHtml(uiState.studentSearch || '')}">
          <button class="btn btn-primary" type="button" data-action="add-student">添加</button>
        </div>
        ${students.length ? `<div class="list" id="student-list">${studentCardsHTML(students)}</div>` : `
          <div class="list" id="student-list">
            <div class="card empty-state">
              还没有学生，先添加第一位学生。
              <div class="btn-row" style="justify-content:center;">
                <button class="btn btn-primary" type="button" data-action="add-student">添加学生</button>
              </div>
            </div>
          </div>`}
      </section>`;
  }

  function availabilityRowHTML(entry) {
    const data = entry || {};
    const dow = data.weekday != null ? data.weekday : 2;
    const start = data.start || state.settings.workStart;
    const end = data.end || state.settings.workEnd;
    return `
      <div class="avail-row">
        <select data-avail-dow>${dayOptionList(dow)}</select>
        <input type="time" data-avail-start value="${escapeHtml(start)}">
        <input type="time" data-avail-end value="${escapeHtml(end)}">
        <button class="icon-btn danger" type="button" data-action="remove-availability" aria-label="删除时间段" title="删除">
          <i data-lucide="trash-2"></i>
        </button>
      </div>`;
  }

  function studentFormHTML(student) {
    const data = student || {};
    const availability = Array.isArray(data.availability) && data.availability.length
      ? data.availability
      : [{ weekday: 2, start: state.settings.workStart, end: state.settings.workEnd }];
    const correctionTarget = data.correctionPerWeek != null ? data.correctionPerWeek : state.settings.correctionPerWeek;
    const consultTarget = data.consultTarget != null ? data.consultTarget : state.settings.consultTarget;

    return `
      <form id="student-form">
        <div class="form-grid">
          <div class="form-field">
            <label>姓名 *</label>
            <input name="name" required value="${escapeHtml(data.name || '')}" placeholder="学生姓名">
          </div>
          <div class="form-field">
            <label>微信号</label>
            <input name="wechat" value="${escapeHtml(data.wechat || '')}" placeholder="微信号">
          </div>
        </div>
        <div class="form-grid">
          <div class="form-field">
            <label>英语水平</label>
            <select name="englishLevel">${optionList(LEVELS, data.englishLevel || '初级')}</select>
          </div>
          <div class="form-field">
            <label>报名意愿</label>
            <select name="willingness">${optionList(WILLINGNESS, data.willingness || '中')}</select>
          </div>
        </div>
        <div class="form-grid">
          <div class="form-field">
            <label>经济情况</label>
            <select name="economic">${optionList(ECONOMIC, data.economic || '中')}</select>
          </div>
          <div class="form-field">
            <label>学生类型</label>
            <select name="priority">
              <option value="normal" ${data.priority !== 'key' ? 'selected' : ''}>普通</option>
              <option value="key" ${data.priority === 'key' ? 'selected' : ''}>重点</option>
            </select>
          </div>
        </div>
        <div class="form-grid">
          <div class="form-field">
            <label>报名状态</label>
            <select name="registrationStatus">${optionList(REGISTRATION_STATUSES, data.registrationStatus || '了解中')}</select>
          </div>
          <div class="form-field">
            <label>每周纠音次数</label>
            <input name="correctionPerWeek" type="number" min="0" max="4" value="${correctionTarget}">
          </div>
        </div>
        <div class="form-grid">
          <div class="form-field">
            <label>咨询目标次数</label>
            <input name="consultTarget" type="number" min="0" max="2" value="${consultTarget}">
          </div>
          <div class="form-field">
            <label>未报名原因</label>
            <input name="unregisteredReason" value="${escapeHtml(data.unregisteredReason || '')}" placeholder="下次复盘用">
          </div>
        </div>
        <div class="form-field">
          <label>备注</label>
          <textarea name="notes" placeholder="家庭情况、跟进重点等">${escapeHtml(data.notes || '')}</textarea>
        </div>
        <div class="form-field">
          <label>空闲时间</label>
          <div id="availability-rows">${availability.map(availabilityRowHTML).join('')}</div>
          <button class="btn btn-sm" type="button" data-action="add-availability">添加时间段</button>
        </div>
        <label class="checkbox-field">
          <input type="checkbox" name="oralDone" ${data.oralDone ? 'checked' : ''}>
          <span>已完成口测</span>
        </label>
        <div class="modal-actions">
          <button class="btn btn-primary btn-block" type="submit">保存学生</button>
        </div>
      </form>`;
  }

  function openStudentForm(id) {
    editingStudentId = id || null;
    const student = id ? getStudent(id) : null;
    openModal(`
      <div class="modal-head">
        <h2>${student ? '编辑学生' : '添加学生'}</h2>
        <button class="icon-btn" type="button" data-action="close-modal" aria-label="关闭" title="关闭"><i data-lucide="x"></i></button>
      </div>
      ${studentFormHTML(student)}`);
  }

  function submitStudentForm(form) {
    const formData = new FormData(form);
    const availability = $$('.avail-row', form).map((row) => ({
      weekday: Number($('[data-avail-dow]', row).value),
      start: $('[data-avail-start]', row).value,
      end: $('[data-avail-end]', row).value
    })).filter((entry) => entry.start && entry.end);
    const data = {
      name: String(formData.get('name') || '').trim(),
      wechat: String(formData.get('wechat') || '').trim(),
      englishLevel: formData.get('englishLevel') || '初级',
      willingness: formData.get('willingness') || '中',
      economic: formData.get('economic') || '中',
      priority: formData.get('priority') || 'normal',
      registrationStatus: formData.get('registrationStatus') || '了解中',
      unregisteredReason: String(formData.get('unregisteredReason') || '').trim(),
      correctionPerWeek: Number(formData.get('correctionPerWeek')) || 0,
      consultTarget: Number(formData.get('consultTarget')) || 0,
      oralDone: formData.get('oralDone') === 'on',
      notes: String(formData.get('notes') || '').trim(),
      availability
    };

    if (!data.name) {
      alert('请填写学生姓名。');
      return;
    }

    if (editingStudentId) {
      const student = getStudent(editingStudentId);
      if (student) Object.assign(student, data);
    } else {
      data.id = uid();
      data.createdAt = dateKey(new Date());
      state.students.push(data);
    }
    saveState();
    closeModal();
    render();
  }

  function openStudentDetail(id) {
    const student = getStudent(id);
    if (!student) return;
    const dateKeys = getRelevantWeekDates(currentWeekStart).map((day) => day.date);
    const missing = getTasksForStudent(student, dateKeys);
    const records = state.records
      .filter((record) => record.studentId === id)
      .sort((a, b) => `${b.date}${b.time || ''}`.localeCompare(`${a.date}${a.time || ''}`))
      .slice(0, 5);
    const availabilityText = (student.availability || []).map((entry) => (
      `${WEEKDAY_LABELS[entry.weekday]} ${entry.start}-${entry.end}`
    )).join('；') || '未填写';
    const lines = [
      ['微信号', student.wechat || '未填写'],
      ['英语水平', student.englishLevel],
      ['报名意愿', student.willingness],
      ['经济情况', student.economic],
      ['学生类型', PRIORITY_LABELS[student.priority] || '普通'],
      ['报名状态', student.registrationStatus],
      ['未报名原因', student.unregisteredReason || '无'],
      ['每周纠音', `${student.correctionPerWeek != null ? student.correctionPerWeek : state.settings.correctionPerWeek} 次`],
      ['咨询目标', `${student.consultTarget != null ? student.consultTarget : state.settings.consultTarget} 次`],
      ['空闲时间', availabilityText],
      ['备注', student.notes || '无']
    ];

    openModal(`
      <div class="modal-head">
        <h2>${escapeHtml(student.name)}</h2>
        <button class="icon-btn" type="button" data-action="close-modal" aria-label="关闭" title="关闭"><i data-lucide="x"></i></button>
      </div>
      <div class="card" style="margin-bottom:12px;">
        ${lines.map(([label, value]) => `<div class="detail-line"><span>${label}</span><strong>${escapeHtml(value)}</strong></div>`).join('')}
      </div>
      <div class="section-head">
        <h2 class="section-title">待安排</h2>
      </div>
      ${missing.length ? `<div class="task-list">${missing.map((task) => `
        <div class="task-row">
          <div class="task-row-main"><strong>${task.label}</strong></div>
          <button class="btn btn-sm btn-primary" type="button" data-action="open-schedule-for-task" data-student-id="${student.id}" data-type="${task.type}">安排</button>
        </div>`).join('')}</div>` : emptyState('本周任务已排满')}
      <div class="section-head">
        <h2 class="section-title">最近记录</h2>
      </div>
      ${records.length ? `<div class="task-list">${records.map((record) => {
        const studentName = getStudent(record.studentId) ? getStudent(record.studentId).name : '未知学生';
        return `<div class="task-row"><div class="task-row-main"><strong>${escapeHtml(studentName)} · ${TYPE_LABELS[record.type]}</strong><span>${record.date} ${record.time || ''}</span></div></div>`;
      }).join('')}</div>` : emptyState('还没有任务记录')}
      <div class="modal-actions">
        <button class="btn" type="button" data-action="edit-student" data-id="${student.id}">编辑档案</button>
        <button class="btn" type="button" data-action="add-record-for-student" data-id="${student.id}">记录任务</button>
        <button class="btn" type="button" data-action="open-schedule-for-student" data-id="${student.id}">安排任务</button>
        <button class="btn btn-danger" type="button" data-action="delete-student" data-id="${student.id}">删除</button>
      </div>`);
  }

  function scheduleFormHTML(studentId, type, dow, start) {
    const day = dow !== '' && dow != null ? Number(dow) : 2;
    const startTime = start || state.settings.workStart;
    const endTime = addMinutes(startTime, state.settings.slotMinutes);
    return `
      <form id="schedule-form">
        <div class="form-field">
          <label>学生</label>
          <select name="studentId" required>${studentOptions(studentId)}</select>
        </div>
        <div class="form-field">
          <label>任务类型</label>
          <select name="type" required>${typeOptions(type)}</select>
        </div>
        <div class="form-field">
          <label>日期</label>
          <select name="weekday" required>${dayOptionList(day)}</select>
        </div>
        <div class="form-grid">
          <div class="form-field">
            <label>开始时间</label>
            <input type="time" name="start" required value="${escapeHtml(startTime)}">
          </div>
          <div class="form-field">
            <label>结束时间</label>
            <input type="time" name="end" required value="${escapeHtml(endTime)}">
          </div>
        </div>
        <p class="settings-info">时间可自由填写，不限定固定格子。</p>
        <div class="modal-actions">
          <button class="btn btn-primary btn-block" type="submit">安排任务</button>
        </div>
      </form>`;
  }

  function availableSlotOptions() {
    const dates = getRelevantWeekDates(currentWeekStart);
    const slots = generateSlots();
    const options = [];
    dates.forEach((day) => {
      slots.forEach((slot) => {
        if (!isOccupied(day.dow, slot.start)) {
          options.push(`<option value="${day.dow}_${slot.start}">${WEEKDAY_LABELS[day.dow]} ${slot.start}-${slot.end}</option>`);
        }
      });
    });
    return options.length ? options.join('') : '<option value="">本周没有空档</option>';
  }

  function openScheduleForm(studentId, type, dow, start) {
    openModal(`
      <div class="modal-head">
        <h2>手动安排</h2>
        <button class="icon-btn" type="button" data-action="close-modal" aria-label="关闭" title="关闭"><i data-lucide="x"></i></button>
      </div>
      ${scheduleFormHTML(studentId || '', type || '', dow || '', start || '')}`);
  }

  function submitScheduleForm(form) {
    const formData = new FormData(form);
    const studentId = formData.get('studentId');
    const type = formData.get('type');
    const weekday = Number(formData.get('weekday'));
    const start = formData.get('start');
    const end = formData.get('end');

    if (!studentId || !type || !weekday || !start || !end) {
      alert('请选择学生、任务类型、日期和时间。');
      return;
    }
    if (parseTime(end) <= parseTime(start)) {
      alert('结束时间必须晚于开始时间。');
      return;
    }
    if (isOverlapping(weekday, start, end)) {
      alert('这个时间段已经被占用，请重新选择。');
      return;
    }

    addScheduleItem(studentId, weekday, start, type, false, end);
    saveState();
    closeModal();
    render();
  }

  function openScheduleItem(id) {
    const item = state.schedule.find((entry) => entry.id === id);
    if (!item) return;
    const student = getStudent(item.studentId);
    const studentName = student ? student.name : '未知学生';
    openModal(`
      <div class="modal-head">
        <h2>${escapeHtml(studentName)} · ${TYPE_LABELS[item.type]}</h2>
        <button class="icon-btn" type="button" data-action="close-modal" aria-label="关闭" title="关闭"><i data-lucide="x"></i></button>
      </div>
      <div class="card">
        <div class="detail-line"><span>日期</span><strong>${item.date} ${WEEKDAY_LABELS[item.weekday]}</strong></div>
        <div class="detail-line"><span>时间</span><strong>${item.start} - ${item.end}</strong></div>
        <div class="detail-line"><span>状态</span><strong>${item.status === 'done' ? '已完成' : '待完成'}</strong></div>
        <div class="detail-line"><span>学生</span><strong>${escapeHtml(studentName)}</strong></div>
      </div>
      <div class="modal-actions">
        ${item.status !== 'done' ? `<button class="btn btn-primary" type="button" data-action="mark-schedule-done" data-id="${item.id}">标记完成</button>` : ''}
        <button class="btn" type="button" data-action="open-record-for-schedule" data-id="${item.id}">记录详情</button>
        <button class="btn btn-danger" type="button" data-action="remove-schedule-item" data-id="${item.id}">取消安排</button>
      </div>`);
  }

  function markScheduleDone(id) {
    const item = state.schedule.find((entry) => entry.id === id);
    if (!item) return;
    item.status = 'done';
    saveState();
    closeModal();
    render();
  }

  function removeScheduleItem(id) {
    const item = state.schedule.find((entry) => entry.id === id);
    if (!item || !confirm(`确认取消 ${TYPE_LABELS[item.type]} 安排吗？`)) return;
    item.status = 'cancelled';
    saveState();
    closeModal();
    render();
  }

  function recordFormHTML(record, studentId) {
    const data = record || {};
    const type = data.type || 'oral';
    const date = data.date || dateKey(new Date());
    const time = data.time || currentTime();
    return `
      <form id="record-form">
        <div class="form-grid">
          <div class="form-field">
            <label>学生</label>
            <select name="studentId" required>${studentOptions(data.studentId || studentId || '')}</select>
          </div>
          <div class="form-field">
            <label>类型</label>
            <select name="type" data-record-type>${typeOptions(type)}</select>
          </div>
        </div>
        <div class="form-grid">
          <div class="form-field">
            <label>日期</label>
            <input type="date" name="date" value="${escapeHtml(date)}">
          </div>
          <div class="form-field">
            <label>时间</label>
            <input type="time" name="time" value="${escapeHtml(time)}">
          </div>
        </div>
        <div class="record-field-group ${type === 'oral' ? 'active' : ''}" data-record-group="oral">
          <div class="form-grid">
            <div class="form-field"><label>英语水平</label><select name="level">${optionList(['', ...LEVELS], data.level || '')}</select></div>
            <div class="form-field"><label>主动学习/报班</label><select name="activeLearning">${optionList(['', '无', '偶尔', '主动'], data.activeLearning || '')}</select></div>
          </div>
          <div class="form-grid">
            <div class="form-field"><label>家庭支持</label><select name="familySupport">${optionList(['', ...WILLINGNESS], data.familySupport || '')}</select></div>
            <div class="form-field"><label>经济情况</label><select name="economic">${optionList(['', ...ECONOMIC], data.economic || '')}</select></div>
          </div>
          <div class="form-field"><label>口测备注</label><textarea name="notes">${escapeHtml(data.notes || '')}</textarea></div>
        </div>
        <div class="record-field-group ${type === 'correction' ? 'active' : ''}" data-record-group="correction">
          <div class="form-grid">
            <div class="form-field"><label>学习态度</label><select name="attitude">${optionList(['', '需督促', '一般', '主动'], data.attitude || '')}</select></div>
            <div class="form-field"><label>进度情况</label><input name="progress" value="${escapeHtml(data.progress || '')}" placeholder="例如：本周完成 4 次"></div>
          </div>
          <div class="form-field"><label>纠音备注</label><textarea name="notes">${escapeHtml(data.notes || '')}</textarea></div>
        </div>
        <div class="record-field-group ${type === 'consult1' || type === 'consult2' ? 'active' : ''}" data-record-group="consult">
          <div class="form-grid">
            <div class="form-field"><label>顾虑点</label><input name="concerns" value="${escapeHtml(data.concerns || '')}" placeholder="学生主要顾虑"></div>
            <div class="form-field"><label>报名意愿</label><select name="willingness">${optionList(['', ...WILLINGNESS], data.willingness || '')}</select></div>
          </div>
          <div class="form-field"><label>咨询备注</label><textarea name="notes">${escapeHtml(data.notes || '')}</textarea></div>
        </div>
        <div class="modal-actions">
          <button class="btn btn-primary btn-block" type="submit">保存记录</button>
        </div>
      </form>`;
  }

  function openRecordForm(id, studentId) {
    editingRecordId = id || null;
    const record = id ? state.records.find((entry) => entry.id === id) : null;
    openModal(`
      <div class="modal-head">
        <h2>${record ? '编辑记录' : '记录任务'}</h2>
        <button class="icon-btn" type="button" data-action="close-modal" aria-label="关闭" title="关闭"><i data-lucide="x"></i></button>
      </div>
      ${recordFormHTML(record, studentId)}`);
    const typeSelect = $('#record-form [name="type"]');
    if (typeSelect) syncRecordFields(typeSelect.value);
  }

  function syncRecordFields(type) {
    $$('.record-field-group').forEach((group) => {
      group.classList.toggle('active', group.dataset.recordGroup === 'consult'
        ? (type === 'consult1' || type === 'consult2')
        : group.dataset.recordGroup === type);
    });
  }

  function submitRecordForm(form) {
    const formData = new FormData(form);
    const studentId = formData.get('studentId');
    const type = formData.get('type');
    if (!studentId || !type) {
      alert('请选择学生和任务类型。');
      return;
    }
    const record = {
      id: editingRecordId || uid(),
      studentId,
      type,
      date: formData.get('date') || dateKey(new Date()),
      time: formData.get('time') || currentTime(),
      level: String(formData.get('level') || '').trim(),
      activeLearning: String(formData.get('activeLearning') || '').trim(),
      familySupport: String(formData.get('familySupport') || '').trim(),
      economic: String(formData.get('economic') || '').trim(),
      attitude: String(formData.get('attitude') || '').trim(),
      progress: String(formData.get('progress') || '').trim(),
      concerns: String(formData.get('concerns') || '').trim(),
      willingness: String(formData.get('willingness') || '').trim(),
      notes: String(formData.get('notes') || '').trim(),
      createdAt: new Date().toISOString()
    };

    if (editingRecordId) {
      const index = state.records.findIndex((entry) => entry.id === editingRecordId);
      if (index >= 0) state.records[index] = record;
    } else {
      state.records.push(record);
    }

    const student = getStudent(studentId);
    if (student && type === 'oral') student.oralDone = true;
    const scheduleItem = state.schedule.find((item) => (
      item.studentId === studentId
      && item.type === type
      && item.date === record.date
      && item.status === 'scheduled'
    ));
    if (scheduleItem) scheduleItem.status = 'done';

    saveState();
    closeModal();
    render();
  }

  function recordSummary(record) {
    if (record.type === 'oral') return record.level ? `水平：${record.level}` : '待补充详情';
    if (record.type === 'correction') return record.attitude ? `态度：${record.attitude}` : (record.progress || '待补充详情');
    if (record.type === 'consult1' || record.type === 'consult2') return record.concerns ? `顾虑：${record.concerns}` : '待补充详情';
    return record.notes || '';
  }

  function recordsHTML() {
    const records = state.records
      .filter((record) => (
        (!uiState.recordStudentFilter || record.studentId === uiState.recordStudentFilter)
        && (!uiState.recordTypeFilter || record.type === uiState.recordTypeFilter)
      ))
      .sort((a, b) => `${b.date}${b.time || ''}`.localeCompare(`${a.date}${a.time || ''}`));
    return `
      <section class="section">
        <div class="section-head">
          <h2 class="section-title">跟进记录</h2>
          <button class="btn btn-sm btn-primary" type="button" data-action="open-record">添加记录</button>
        </div>
        <div class="filter-row">
          <select id="record-student-filter">
            <option value="">全部学生</option>
            ${state.students.map((student) => `<option value="${student.id}" ${student.id === uiState.recordStudentFilter ? 'selected' : ''}>${escapeHtml(student.name)}</option>`).join('')}
          </select>
          <select id="record-type-filter">
            <option value="">全部类型</option>
            ${Object.entries(TYPE_LABELS).map(([value, label]) => `<option value="${value}" ${value === uiState.recordTypeFilter ? 'selected' : ''}>${label}</option>`).join('')}
          </select>
        </div>
        ${records.length ? `<div class="list">${records.map((record) => {
          const student = getStudent(record.studentId);
          return `
            <div class="card record-item">
              <div class="record-item-main">
                <strong>${escapeHtml(student ? student.name : '未知学生')} · ${TYPE_LABELS[record.type]}</strong>
                <span>${record.date} ${record.time || ''} · ${escapeHtml(recordSummary(record))}</span>
              </div>
              <button class="btn btn-sm" type="button" data-action="edit-record" data-id="${record.id}">编辑</button>
            </div>`;
        }).join('')}</div>` : emptyState('还没有记录，点击“添加记录”开始跟进。')}
      </section>`;
  }

  function statsHTML() {
    const dateKeys = getRelevantWeekDates(currentWeekStart).map((day) => day.date);
    const total = state.students.length;
    const keyCount = state.students.filter((student) => student.priority === 'key').length;
    const statusCounts = REGISTRATION_STATUSES.reduce((result, status) => {
      result[status] = state.students.filter((student) => student.registrationStatus === status).length;
      return result;
    }, {});
    const completed = {
      oral: state.students.filter((student) => (
        student.oralDone || completedFor(student.id, 'oral', dateKeys) > 0
      )).length,
      correction: state.students.reduce((sum, student) => sum + completedFor(student.id, 'correction', dateKeys), 0),
      consult1: state.students.reduce((sum, student) => sum + completedFor(student.id, 'consult1', dateKeys), 0),
      consult2: state.students.reduce((sum, student) => sum + completedFor(student.id, 'consult2', dateKeys), 0)
    };
    const rows = state.students.map((student) => ({
      name: student.name,
      priority: student.priority === 'key' ? '重点' : '普通',
      status: student.registrationStatus,
      oral: student.oralDone || completedFor(student.id, 'oral', dateKeys) > 0 ? '已完成' : '待完成',
      correction: completedFor(student.id, 'correction', dateKeys),
      consult: completedFor(student.id, 'consult1', dateKeys) + completedFor(student.id, 'consult2', dateKeys)
    }));

    return `
      <section class="section">
        <div class="stat-grid">
          ${statCard(total, '学生总数', 'accent-green')}
          ${statCard(keyCount, '重点学生', 'accent-purple')}
          ${statCard(completed.correction, '本周纠音', 'accent-blue')}
          ${statCard(completed.consult1 + completed.consult2, '本周咨询', 'accent-amber')}
        </div>
      </section>
      <section class="section">
        <div class="section-head">
          <h2 class="section-title">报名状态</h2>
        </div>
        <div class="stat-grid">
          ${Object.entries(statusCounts).map(([status, count]) => statCard(count, status, count > 0 ? 'accent-green' : '')).join('')}
        </div>
      </section>
      <section class="section">
        <div class="section-head">
          <h2 class="section-title">本周学生进度</h2>
          <button class="btn btn-sm" type="button" data-action="export-data">导出数据</button>
        </div>
        ${rows.length ? `
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>学生</th><th>类型</th><th>报名状态</th><th>口测</th><th>纠音</th><th>咨询</th></tr></thead>
              <tbody>${rows.map((row) => `
                <tr>
                  <td>${escapeHtml(row.name)}</td>
                  <td>${row.priority}</td>
                  <td>${row.status}</td>
                  <td>${row.oral}</td>
                  <td>${row.correction}</td>
                  <td>${row.consult}</td>
                </tr>`).join('')}
              </tbody>
            </table>
          </div>` : emptyState('还没有学生数据。')}
      </section>`;
  }

  function settingsHTML() {
    const settings = state.settings;
    const ai = settings.ai || {};
    return `
      <section class="section">
        <div class="section-head">
          <div>
            <h2 class="section-title">AI 设置</h2>
            <p class="section-sub">DeepSeek 用于复盘咨询分析</p>
          </div>
        </div>
        <form id="settings-form" class="card">
          <div class="form-field">
            <label>DeepSeek API Key</label>
            <input type="password" name="aiApiKey" value="${escapeHtml(ai.apiKey || '')}" placeholder="sk-..." autocomplete="off">
          </div>
          <div class="form-grid">
            <div class="form-field">
              <label>接口地址</label>
              <input name="aiBaseUrl" value="${escapeHtml(ai.baseUrl || 'https://api.deepseek.com/chat/completions')}">
            </div>
            <div class="form-field">
              <label>模型</label>
              <input name="aiModel" value="${escapeHtml(ai.model || 'deepseek-chat')}">
            </div>
          </div>
          <p class="settings-info">API Key 只保存在当前手机浏览器本地，可到 platform.deepseek.com 获取。</p>
          <hr class="settings-divider">
          <div class="section-head">
            <h2 class="section-title">默认排期设置</h2>
          </div>
          <div class="form-grid">
            <div class="form-field"><label>开始时间</label><input type="time" name="workStart" value="${settings.workStart}"></div>
            <div class="form-field"><label>结束时间</label><input type="time" name="workEnd" value="${settings.workEnd}"></div>
          </div>
          <div class="form-grid">
            <div class="form-field">
              <label>每格时长</label>
              <select name="slotMinutes">
                ${[15, 30, 45, 60].map((value) => `<option value="${value}" ${Number(settings.slotMinutes) === value ? 'selected' : ''}>${value} 分钟</option>`).join('')}
              </select>
            </div>
            <div class="form-field"><label>默认每周纠音</label><input type="number" name="correctionPerWeek" min="0" max="4" value="${settings.correctionPerWeek}"></div>
          </div>
          <div class="form-grid">
            <div class="form-field"><label>两次咨询最少间隔</label><input type="number" name="consultGapDays" min="1" max="3" value="${settings.consultGapDays}"></div>
            <div class="form-field"><label>默认咨询次数</label><input type="number" name="consultTarget" min="0" max="2" value="${settings.consultTarget}"></div>
          </div>
          <div class="modal-actions">
            <button class="btn btn-primary btn-block" type="submit">保存全部设置</button>
          </div>
        </form>
      </section>
      <section class="section">
        <div class="section-head">
          <h2 class="section-title">数据</h2>
        </div>
        <div class="card">
          <div class="btn-row">
            <button class="btn" type="button" data-action="export-data">导出数据</button>
            <button class="btn" type="button" data-action="import-data">导入数据</button>
            <button class="btn btn-danger" type="button" data-action="reset-data">清空数据</button>
          </div>
          <input id="import-file" type="file" accept=".json,application/json" style="display:none;">
          <p class="settings-info">工作台数据保存在当前浏览器的本地存储中。换手机或浏览器前，请先导出 JSON，再在新设备导入。</p>
        </div>
      </section>`;
  }


  function weekScheduleSummary(dateKeys) {
    const items = state.schedule.filter((item) => dateKeys.includes(item.date) && item.status !== 'cancelled');
    const done = items.filter((item) => item.status === 'done').length;
    const byType = { oral: 0, correction: 0, consult1: 0, consult2: 0 };
    items.forEach((item) => {
      if (byType[item.type] != null) byType[item.type] += 1;
    });
    return { total: items.length, done, byType };
  }

  function reviewHTML() {
    const dates = getRelevantWeekDates(currentWeekStart);
    const dateKeys = dates.map((day) => day.date);
    const summary = weekScheduleSummary(dateKeys);
    const registered = state.students.filter((student) => student.registrationStatus === '已报名').length;
    const preparing = state.students.filter((student) => student.registrationStatus === '准备报名').length;
    const statusRows = state.students.map((student) => ({
      name: student.name,
      priority: student.priority === 'key' ? '重点' : '普通',
      status: student.registrationStatus,
      reason: student.unregisteredReason || '无',
      consult: completedFor(student.id, 'consult1', dateKeys) + completedFor(student.id, 'consult2', dateKeys),
      correction: completedFor(student.id, 'correction', dateKeys),
      oral: student.oralDone || completedFor(student.id, 'oral', dateKeys) > 0 ? '已完成' : '待完成'
    }));
    const pastItems = state.schedule
      .filter((item) => dateKeys.includes(item.date) && item.status !== 'cancelled')
      .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
    const pastGroups = dates
      .map((day) => ({ day, items: pastItems.filter((item) => item.date === day.date) }))
      .filter((group) => group.items.length);

    return `
      <section class="section">
        <div class="schedule-weekbar">
          <button class="btn btn-sm" type="button" data-action="week-prev">上一周</button>
          <div class="week-label">${formatDateShort(dates[0].date)} - ${formatDateShort(dates[dates.length - 1].date)}</div>
          <button class="btn btn-sm" type="button" data-action="week-next">下一周</button>
        </div>
        <div class="stat-grid">
          ${statCard(summary.total, '本周排期', 'accent-blue')}
          ${statCard(summary.done, '本周完成', 'accent-green')}
          ${statCard(preparing, '准备报名', 'accent-amber')}
          ${statCard(registered, '已报名', 'accent-purple')}
        </div>
      </section>
      <section class="section">
        <div class="section-head">
          <h2 class="section-title">过去排期</h2>
        </div>
        ${pastGroups.length ? pastGroups.map((group) => `
          <div class="section" style="margin-bottom:10px;">
            <p class="section-sub">${WEEKDAY_LABELS[group.day.dow]} ${group.day.date}</p>
            <div class="task-list">${group.items.map(taskRow).join('')}</div>
          </div>`).join('') : emptyState('这一周还没有排期')}
      </section>
      <section class="section">
        <div class="section-head">
          <h2 class="section-title">报名情况</h2>
        </div>
        ${statusRows.length ? `
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>学生</th><th>类型</th><th>状态</th><th>未报名原因</th><th>口测</th><th>纠音</th><th>咨询</th></tr></thead>
              <tbody>${statusRows.map((row) => `
                <tr>
                  <td>${escapeHtml(row.name)}</td>
                  <td>${row.priority}</td>
                  <td>${row.status}</td>
                  <td>${escapeHtml(row.reason)}</td>
                  <td>${row.oral}</td>
                  <td>${row.correction}</td>
                  <td>${row.consult}</td>
                </tr>`).join('')}
              </tbody>
            </table>
          </div>` : emptyState('还没有学生数据。')}
      </section>
      <section class="section">
        <div class="card review-ai-card">
          <div class="section-head">
            <h2 class="section-title">AI 复盘助手</h2>
          </div>
          <p class="section-sub">已接入 DeepSeek；粘贴或上传咨询原文后生成分析。未配置 API Key 时会使用本地分析兜底。</p>
          <textarea id="review-text" rows="6" placeholder="粘贴学生咨询记录原文，例如：家长觉得价格有点高，学生担心自己坚持不了……">${escapeHtml(uiState.reviewText || '')}</textarea>
          <div class="btn-row">
            <button class="btn btn-primary" type="button" data-action="generate-review">生成分析</button>
            <button class="btn" type="button" data-action="load-review-file">上传文字</button>
          </div>
          <input id="review-file" type="file" accept=".txt,.md,text/plain" style="display:none;">
          <div id="review-output">${uiState.reviewResult || '<div class="review-placeholder">填写咨询原文后点击“生成分析”。</div>'}</div>
        </div>
      </section>`;
  }

  function buildReviewAnalysis(dateKeys, text) {
    const summary = weekScheduleSummary(dateKeys);
    const unregistered = state.students.filter((student) => student.registrationStatus !== '已报名');
    const points = [];
    if (!state.students.length) {
      points.push('当前没有学生数据，建议先录入学生档案和空闲时间。');
    } else {
      const rate = summary.total ? Math.round(summary.done / summary.total * 100) : 0;
      points.push(`本周共安排 ${summary.total} 项任务，已完成 ${summary.done} 项，完成率 ${rate}%。`);
      points.push(`口测 ${summary.byType.oral} 项、纠音 ${summary.byType.correction} 项、第一次咨询 ${summary.byType.consult1} 项、第二次咨询 ${summary.byType.consult2} 项。`);
      const statusCounts = REGISTRATION_STATUSES.map((status) => `${status} ${state.students.filter((student) => student.registrationStatus === status).length} 人`).join('，');
      points.push(`当前报名情况：${statusCounts}。`);
      if (unregistered.length) {
        const reasons = unregistered.map((student) => `${student.name}${student.unregisteredReason ? '（' + student.unregisteredReason + '）' : ''}`).join('、');
        points.push(`待跟进学生：${reasons}。`);
      }
      const missing = state.students.flatMap((student) => getTasksForStudent(student, dateKeys).map((task) => `${student.name} ${task.label}`));
      if (missing.length) {
        points.push(`本周仍有 ${missing.length} 项待安排或未完成：${missing.slice(0, 5).join('、')}${missing.length > 5 ? ' 等' : ''}。`);
      }
    }

    const content = String(text || '').trim();
    const findings = [];
    const objections = ['太贵', '价格', '贵', '再考虑', '再看看', '犹豫', '没时间', '没有效果', '效果', '担心', '再商量', '等一等'];
    const foundObjections = objections.filter((keyword) => content.includes(keyword));
    if (foundObjections.length) findings.push(`咨询原文提到关键顾虑：${foundObjections.join('、')}。`);
    const positives = ['可以', '想学', '报名', '试试', '没问题', '尽快', '愿意'];
    const foundPositives = positives.filter((keyword) => content.includes(keyword));
    if (foundPositives.length) findings.push(`咨询原文有积极信号：${foundPositives.join('、')}。`);
    if (content.includes('家长') || content.includes('父母')) findings.push('原文提到家长或父母，可能涉及家庭决策。');
    if (!content) findings.push('未提供咨询原文，以下建议仅基于本周排期和报名数据。');

    const suggestions = [];
    if (foundObjections.some((word) => word === '贵' || word === '价格' || word === '太贵')) {
      suggestions.push('把价格谈话改成价值清单：口测诊断、每日纠音、两次咨询分别解决什么问题，再说明长期班的周期和后续服务。');
    }
    if (foundObjections.some((word) => word === '效果' || word === '没有效果')) {
      suggestions.push('准备 1-2 个同水平学生的前后对比案例，展示纠音前的错点、纠音后的变化和每周坚持情况。');
    }
    if (foundObjections.some((word) => word === '没时间')) {
      suggestions.push('把纠音固定成 15-20 分钟的短时段，并在咨询时优先确认学生本周最稳定的空闲时间。');
    }
    if (foundObjections.some((word) => word === '再考虑' || word === '再看看' || word === '犹豫' || word === '再商量')) {
      suggestions.push('每次咨询结尾给一个明确下一步：补充试听、发送学习方案，或约定 2 天内再次确认。');
    }
    if (content.includes('家长') || content.includes('父母')) {
      suggestions.push('给家长发一份简短文字总结，并约一次家长同步沟通，把每日纠音反馈同步过去。');
    }
    if (foundPositives.length && summary.byType.consult2 > 0) {
      suggestions.push('已经出现积极信号的咨询，建议优先安排第二次咨询，并在结束时给出报名动作和短期优惠或开班节点。');
    }
    if (summary.byType.consult2 < summary.byType.consult1) {
      suggestions.push(`第一次咨询 ${summary.byType.consult1} 次，第二次咨询 ${summary.byType.consult2} 次，下一周优先补齐第二次咨询。`);
    }
    if (summary.total && summary.done / summary.total < 0.7) {
      suggestions.push('本周完成率偏低，建议减少每个学生的纠音次数或重新核对空闲时间，避免排了却完不成。');
    }
    const reasonText = unregistered.map((student) => student.unregisteredReason || '').join('|');
    if (reasonText.includes('价格') || reasonText.includes('贵')) suggestions.push('未报名原因集中提到价格，下次统一准备价值对比表和试听方案。');
    if (reasonText.includes('时间')) suggestions.push('未报名原因集中提到时间，建议提供更短的纠音档位和固定时段选项。');
    if (!suggestions.length) suggestions.push('当前数据没有明显短板；建议继续补充咨询原文，下一次复盘可以更具体。');

    return `
      <div class="review-result">
        <div class="review-section"><h4>本周复盘</h4><ul>${points.map((point) => `<li>${escapeHtml(point)}</li>`).join('')}</ul></div>
        <div class="review-section"><h4>咨询分析</h4><ul>${findings.map((finding) => `<li>${escapeHtml(finding)}</li>`).join('')}</ul></div>
        <div class="review-section"><h4>改进建议</h4><ul>${suggestions.map((suggestion) => `<li>${escapeHtml(suggestion)}</li>`).join('')}</ul></div>
      </div>`;
  }

  function normalizeAIBaseUrl(value) {
    let url = String(value || '').trim().replace(/\/+$/, '');
    if (!url) return 'https://api.deepseek.com/chat/completions';
    if (!/\/chat\/completions$/.test(url)) url += '/chat/completions';
    return url;
  }

  function buildAIPrompt(dateKeys, text) {
    const summary = weekScheduleSummary(dateKeys);
    const scheduleItems = state.schedule
      .filter((item) => dateKeys.includes(item.date) && item.status !== 'cancelled')
      .slice(0, 80)
      .map((item) => ({
        date: item.date,
        start: item.start,
        type: item.type,
        student: getStudent(item.studentId) ? getStudent(item.studentId).name : '未知学生',
        status: item.status
      }));
    const students = state.students.map((student) => ({
      name: student.name,
      priority: student.priority,
      status: student.registrationStatus,
      unregisteredReason: student.unregisteredReason || '',
      oralDone: student.oralDone,
      correction: completedFor(student.id, 'correction', dateKeys),
      consult1: completedFor(student.id, 'consult1', dateKeys),
      consult2: completedFor(student.id, 'consult2', dateKeys)
    }));
    return JSON.stringify({
      task: '英语助教周复盘分析',
      week: dateKeys,
      scheduleSummary: summary,
      students,
      scheduleItems,
      consultationText: String(text || '').trim()
    }, null, 2);
  }

  async function callDeepSeek(dateKeys, text) {
    const ai = state.settings.ai || {};
    const baseUrl = normalizeAIBaseUrl(ai.baseUrl);
    const response = await fetch(baseUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${String(ai.apiKey || '').trim()}`
      },
      body: JSON.stringify({
        model: ai.model || 'deepseek-chat',
        messages: [
          {
            role: 'system',
            content: '你是英语培训机构的助教复盘助手。你会收到一周排期、学生报名情况和咨询文字记录。请用简洁中文输出三部分：本周复盘、咨询分析、改进建议。改进建议要具体可执行，不要虚构数据。'
          },
          {
            role: 'user',
            content: buildAIPrompt(dateKeys, text)
          }
        ],
        temperature: 0.4,
        stream: false
      })
    });
    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new Error(`HTTP ${response.status} ${body.slice(0, 160)}`);
    }
    const data = await response.json();
    const content = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (!content) throw new Error('DeepSeek 返回内容为空');
    return String(content);
  }

  function renderAIResult(content) {
    return `<div class="review-result ai-result"><div class="review-section"><h4>DeepSeek 分析</h4><div class="ai-output">${escapeHtml(content)}</div></div></div>`;
  }

  async function generateReview() {
    const input = $('#review-text');
    if (input) uiState.reviewText = input.value;
    const dateKeys = getRelevantWeekDates(currentWeekStart).map((day) => day.date);
    const output = $('#review-output');
    if (!output) return;
    const ai = state.settings.ai || {};
    if (ai.apiKey && ai.baseUrl && ai.model) {
      output.innerHTML = '<div class="review-placeholder">DeepSeek 分析中，请稍候…</div>';
      try {
        const content = await callDeepSeek(dateKeys, uiState.reviewText);
        uiState.reviewResult = renderAIResult(content);
        output.innerHTML = uiState.reviewResult;
        return;
      } catch (error) {
        console.warn('DeepSeek 调用失败', error);
        uiState.reviewResult = buildReviewAnalysis(dateKeys, uiState.reviewText);
        output.innerHTML = `<div class="review-placeholder">DeepSeek 调用失败，已使用本地分析：${escapeHtml(error.message || '')}</div>${uiState.reviewResult}`;
        return;
      }
    }
    uiState.reviewResult = buildReviewAnalysis(dateKeys, uiState.reviewText);
    output.innerHTML = `<div class="review-placeholder">尚未配置 DeepSeek API Key，请到“设置”中填写后生成 AI 分析。当前显示本地分析。</div>${uiState.reviewResult}`;
  }

  function loadReviewFile() {
    const input = $('#review-file');
    if (input) input.click();
  }

  function readReviewFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      uiState.reviewText = String(reader.result || '');
      const input = $('#review-text');
      if (input) input.value = uiState.reviewText;
      generateReview();
    };
    reader.readAsText(file);
  }

  function toggleSidebar() {
    const sidebar = $('#sidebar');
    const backdrop = $('#sidebar-backdrop');
    if (sidebar) sidebar.classList.toggle('open');
    if (backdrop) backdrop.classList.toggle('open');
  }

  function closeSidebar() {
    const sidebar = $('#sidebar');
    const backdrop = $('#sidebar-backdrop');
    if (sidebar) sidebar.classList.remove('open');
    if (backdrop) backdrop.classList.remove('open');
  }

  function getViewHTML(view) {
    if (view === 'students') return studentsHTML();
    if (view === 'schedule') return scheduleHTML();
    if (view === 'records') return recordsHTML();
    if (view === 'review') return reviewHTML();
    if (view === 'stats') return statsHTML();
    if (view === 'settings') return settingsHTML();
    return todayHTML();
  }


  function weeklyScheduleListHTML() {
    const dates = getRelevantWeekDates(currentWeekStart);
    const dateKeys = dates.map((day) => day.date);
    const items = state.schedule
      .filter((item) => dateKeys.includes(item.date) && item.status !== 'cancelled')
      .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
    return items.length ? `<div class="task-list">${items.map(taskRow).join('')}</div>` : emptyState('本周还没有排期');
  }

  function scheduleHTML() {
    const dates = getRelevantWeekDates(currentWeekStart);
    const slots = generateSlots();
    const itemsByKey = {};
    state.schedule.forEach((item) => {
      if (item.status === 'cancelled') return;
      const key = `${item.weekday}_${item.start}`;
      (itemsByKey[key] = itemsByKey[key] || []).push(item);
    });
    const heads = dates.map((day) => (
      `<div class="schedule-day-head">${WEEKDAY_LABELS[day.dow]}<small>${formatDateShort(day.date)}</small></div>`
    )).join('');
    const rows = slots.map((slot) => {
      const cells = dates.map((day) => {
        const key = `${day.dow}_${slot.start}`;
        const items = itemsByKey[key] || [];
        if (!items.length) {
          return `<div class="schedule-cell empty" data-action="open-add-schedule" data-key="${day.dow}_${slot.start}"></div>`;
        }
        const item = items[0];
        const student = getStudent(item.studentId);
        return `
          <div class="schedule-cell">
            <div class="schedule-chip chip-${item.type} ${item.status === 'done' ? 'chip-done' : ''}" data-action="open-schedule-item" data-id="${item.id}">
              <strong>${escapeHtml(student ? student.name : '未知学生')}</strong>
              <small>${TYPE_SHORT[item.type]}${item.status === 'done' ? ' · 已完成' : ''}</small>
            </div>
          </div>`;
      }).join('');
      return `<div class="schedule-time-label">${slot.start}</div>${cells}`;
    }).join('');

    return `
      <section class="section">
        <div class="schedule-weekbar">
          <button class="btn btn-sm" type="button" data-action="week-prev">上周</button>
          <div class="week-label">${formatDateShort(dates[0].date)} - ${formatDateShort(dates[dates.length - 1].date)}</div>
          <button class="btn btn-sm" type="button" data-action="week-next">下周</button>
        </div>
        <div class="schedule-scroll">
          <div class="schedule-grid">
            <div class="schedule-time-label"></div>
            ${heads}
            ${rows}
          </div>
        </div>
      </section>
      <section class="section">
        <div class="section-head">
          <div>
            <h2 class="section-title">本周排期列表</h2>
            <p class="section-sub">自由时间排期也会显示在这里</p>
          </div>
        </div>
        ${weeklyScheduleListHTML()}
      </section>
      <section class="section">
        <div class="section-head">
          <div>
            <h2 class="section-title">本周未排任务</h2>
            <p class="section-sub">点击空档可手动安排</p>
          </div>
          <button class="btn btn-sm btn-primary" type="button" data-action="auto-schedule">自动排期</button>
        </div>
        ${unscheduledBlock()}
      </section>`;
  }

  function render() {
    const app = $('#app');
    if (!app) return;
    app.innerHTML = getViewHTML(currentView);
    $$('.nav-btn').forEach((button) => {
      button.classList.toggle('active', button.dataset.view === currentView);
    });
    renderHeader();
    refreshIcons();
  }

  function renderHeader() {
    const headerDate = $('#header-date');
    if (!headerDate) return;
    const now = new Date();
    headerDate.textContent = `${dateKey(now)} ${WEEKDAY_LABELS[now.getDay()]}`;
  }

  function refreshIcons() {
    if (window.lucide && window.lucide.createIcons) {
      window.lucide.createIcons();
    }
  }

  function openModal(html) {
    const root = $('#modal-root');
    if (!root) return;
    root.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-sheet">${html}</div>
      </div>`;
    refreshIcons();
  }

  function closeModal() {
    const root = $('#modal-root');
    if (root) root.innerHTML = '';
  }

  function setView(view) {
    currentView = view;
    if (view === 'today') currentWeekStart = getWeekStart(new Date());
    render();
  }

  function changeWeek(delta) {
    currentWeekStart = addDays(currentWeekStart, delta * 7);
    render();
  }

  function deleteStudent(id) {
    const student = getStudent(id);
    if (!student || !confirm(`确认删除 ${student.name} 及其所有排期和记录吗？`)) return;
    state.students = state.students.filter((entry) => entry.id !== id);
    state.schedule = state.schedule.filter((entry) => entry.studentId !== id);
    state.records = state.records.filter((entry) => entry.studentId !== id);
    saveState();
    closeModal();
    render();
  }

  function deleteRecord(id) {
    if (!confirm('确认删除这条记录吗？')) return;
    state.records = state.records.filter((entry) => entry.id !== id);
    saveState();
    render();
  }

  function exportData() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `english-tutor-workbench-${dateKey(new Date())}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function importDataFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        state = normalizeState(JSON.parse(reader.result));
        saveState();
        closeModal();
        render();
        alert('数据导入成功。');
      } catch (error) {
        alert('导入失败：请选择工作台导出的 JSON 文件。');
      }
    };
    reader.readAsText(file);
  }

  function resetData() {
    if (!confirm('确认清空所有学生、排期和记录吗？此操作不可撤销。')) return;
    state = defaultState();
    saveState();
    render();
    alert('数据已清空。');
  }

  function submitSettingsForm(form) {
    const formData = new FormData(form);
    const workStart = formData.get('workStart');
    const workEnd = formData.get('workEnd');
    if (parseTime(workEnd) <= parseTime(workStart)) {
      alert('结束时间必须晚于开始时间。');
      return;
    }
    state.settings = {
      workStart,
      workEnd,
      slotMinutes: Number(formData.get('slotMinutes')) || 30,
      correctionPerWeek: Number(formData.get('correctionPerWeek')) || 0,
      consultGapDays: Number(formData.get('consultGapDays')) || 1,
      consultTarget: Number(formData.get('consultTarget')) || 0,
      ai: {
        apiKey: String(formData.get('aiApiKey') || '').trim(),
        baseUrl: normalizeAIBaseUrl(formData.get('aiBaseUrl')),
        model: String(formData.get('aiModel') || 'deepseek-chat').trim() || 'deepseek-chat'
      }
    };
    saveState();
    closeModal();
    render();
  }

  function addAvailabilityRow() {
    const container = $('#availability-rows');
    if (!container) return;
    container.insertAdjacentHTML('beforeend', availabilityRowHTML({ weekday: 2, start: state.settings.workStart, end: state.settings.workEnd }));
    refreshIcons();
  }

  function removeAvailabilityRow(button) {
    const row = button.closest('.avail-row');
    if (row) row.remove();
  }

  function handleAction(action, id, element) {
    if (action === 'toggle-sidebar') {
      toggleSidebar();
      return;
    }
    if (action === 'close-sidebar') {
      closeSidebar();
      return;
    }
    if (action === 'generate-review') {
      generateReview();
      return;
    }
    if (action === 'load-review-file') {
      loadReviewFile();
      return;
    }
    if (action === 'open-settings') {
      closeSidebar();
      currentView = 'settings';
      render();
      return;
    }
    if (action === 'add-student') {
      openStudentForm();
      return;
    }
    if (action === 'edit-student') {
      openStudentForm(id);
      return;
    }
    if (action === 'delete-student') {
      deleteStudent(id);
      return;
    }
    if (action === 'add-availability') {
      addAvailabilityRow();
      return;
    }
    if (action === 'remove-availability') {
      removeAvailabilityRow(element);
      return;
    }
    if (action === 'open-schedule-form') {
      openScheduleForm();
      return;
    }
    if (action === 'open-schedule-for-student') {
      openScheduleForm(id);
      return;
    }
    if (action === 'open-schedule-for-task') {
      openScheduleForm(element.dataset.studentId, element.dataset.type);
      return;
    }
    if (action === 'open-add-schedule') {
      const parts = element.dataset.key.split('_');
      openScheduleForm('', '', parts[0], parts.slice(1).join('_'));
      return;
    }
    if (action === 'open-schedule-item') {
      openScheduleItem(id);
      return;
    }
    if (action === 'mark-schedule-done') {
      markScheduleDone(id);
      return;
    }
    if (action === 'remove-schedule-item') {
      removeScheduleItem(id);
      return;
    }
    if (action === 'open-record-for-schedule') {
      const item = state.schedule.find((entry) => entry.id === id);
      if (item) openRecordForm(null, item.studentId);
      return;
    }
    if (action === 'open-record') {
      openRecordForm();
      return;
    }
    if (action === 'add-record-for-student') {
      openRecordForm(null, id);
      return;
    }
    if (action === 'edit-record') {
      openRecordForm(id);
      return;
    }
    if (action === 'delete-record') {
      deleteRecord(id);
      return;
    }
    if (action === 'auto-schedule') {
      autoSchedule();
      return;
    }
    if (action === 'week-prev') {
      changeWeek(-1);
      return;
    }
    if (action === 'week-next') {
      changeWeek(1);
      return;
    }
    if (action === 'export-data') {
      exportData();
      return;
    }
    if (action === 'import-data') {
      const input = $('#import-file');
      if (input) input.click();
      return;
    }
    if (action === 'reset-data') {
      resetData();
      return;
    }
    if (action === 'close-modal') {
      closeModal();
    }
  }

  function handleClick(event) {
    const navButton = event.target.closest('.nav-btn[data-view]');
    if (navButton) {
      setView(navButton.dataset.view);
      closeSidebar();
      return;
    }

    const actionElement = event.target.closest('[data-action]');
    if (actionElement) {
      handleAction(actionElement.dataset.action, actionElement.dataset.id || null, actionElement);
      return;
    }

    const studentCard = event.target.closest('[data-student-card]');
    if (studentCard) {
      openStudentDetail(studentCard.dataset.id);
      return;
    }

    const backdrop = event.target.closest('.modal-backdrop');
    if (backdrop && !event.target.closest('.modal-sheet')) {
      closeModal();
    }
  }

  function handleSubmit(event) {
    const form = event.target;
    if (form.id === 'student-form') {
      event.preventDefault();
      submitStudentForm(form);
    } else if (form.id === 'schedule-form') {
      event.preventDefault();
      submitScheduleForm(form);
    } else if (form.id === 'record-form') {
      event.preventDefault();
      submitRecordForm(form);
    } else if (form.id === 'settings-form') {
      event.preventDefault();
      submitSettingsForm(form);
    }
  }

  function handleChange(event) {
    const target = event.target;
    if (target.id === 'record-student-filter') {
      uiState.recordStudentFilter = target.value;
      render();
      return;
    }
    if (target.id === 'record-type-filter') {
      uiState.recordTypeFilter = target.value;
      render();
      return;
    }
    if (target.matches('#record-form [name="type"]')) {
      syncRecordFields(target.value);
      return;
    }
    if (target.id === 'import-file') {
      importDataFile(target.files && target.files[0]);
      target.value = '';
      return;
    }
    if (target.id === 'review-file') {
      readReviewFile(target.files && target.files[0]);
      target.value = '';
    }
  }

  function handleInput(event) {
    const target = event.target;
    if (target.id === 'student-search') {
      uiState.studentSearch = target.value;
      const list = $('#student-list');
      if (list) {
        list.innerHTML = filteredStudents().length
          ? studentCardsHTML(filteredStudents())
          : '<div class="card empty-state">没有找到匹配的学生。</div>';
        refreshIcons();
      }
    }
  }

  function bindGlobalEvents() {
    document.addEventListener('click', handleClick);
    document.addEventListener('submit', handleSubmit);
    document.addEventListener('change', handleChange);
    document.addEventListener('input', handleInput);
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  render();
  bindGlobalEvents();
  registerServiceWorker();
})();
