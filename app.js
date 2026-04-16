/* =============================================
   GymTrack — Application Logic
   ============================================= */

// =============================================
// Storage helpers
// =============================================
const DB = {
  getWorkouts()       { return JSON.parse(localStorage.getItem('gt_workouts')    || '[]'); },
  getDailyStats()     { return JSON.parse(localStorage.getItem('gt_daily_stats') || '[]'); },
  saveWorkouts(data)  { localStorage.setItem('gt_workouts',    JSON.stringify(data)); },
  saveDailyStats(data){ localStorage.setItem('gt_daily_stats', JSON.stringify(data)); },
};

// =============================================
// Utilities
// =============================================
function genId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

function fullDate(str) {
  if (!str) return '';
  const d = new Date(str + 'T12:00:00');
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

function shortDate(str) {
  if (!str) return '';
  const d = new Date(str + 'T12:00:00');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function weekLabel(dateStr) {
  const d = new Date(dateStr + 'T12:00:00');
  const day = d.getDay();
  const monday = new Date(d);
  monday.setDate(d.getDate() - (day === 0 ? 6 : day - 1));
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  const fmt = dt => dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return `Week of ${fmt(monday)} \u2013 ${fmt(sunday)}`;
}

function showToast(msg, type = 'success') {
  const old = document.querySelector('.toast');
  if (old) old.remove();
  const el = document.createElement('div');
  el.className = 'toast' + (type === 'error' ? ' error' : '');
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => {
    el.style.transition = 'opacity 0.3s';
    el.style.opacity = '0';
  }, 2000);
  setTimeout(() => el.remove(), 2400);
}

function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// =============================================
// In-memory workout session state
// =============================================
let session = {
  exercises: [],  // [{ id, name, sets: [{weight, reps}] }]
};

// =============================================
// Chart instances (so we can destroy on re-render)
// =============================================
let charts = { weight: null, calories: null, steps: null, exercise: null };

// =============================================
// Tab navigation
// =============================================
function initTabs() {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`tab-${tab}`).classList.add('active');
      if (tab === 'dashboard') renderDashboard();
      if (tab === 'stats')     renderStatsHistory();
      if (tab === 'progress')  renderProgress();
    });
  });
}

// =============================================
// Dashboard
// =============================================
function renderDashboard() {
  const todayStr = today();
  const allStats = DB.getDailyStats();
  const todayStats = allStats.find(s => s.date === todayStr) || null;

  const $w  = document.getElementById('dash-weight');
  const $wu = document.getElementById('dash-weight-unit');
  const $c  = document.getElementById('dash-calories');
  const $s  = document.getElementById('dash-steps');

  if (todayStats?.bodyWeight != null) {
    $w.textContent  = todayStats.bodyWeight;
    $wu.textContent = ' ' + (todayStats.weightUnit || 'lbs');
  } else {
    $w.textContent  = '\u2014';
    $wu.textContent = '';
  }
  $c.textContent = todayStats?.calories != null ? todayStats.calories.toLocaleString() : '\u2014';
  $s.textContent = todayStats?.steps    != null ? todayStats.steps.toLocaleString()    : '\u2014';

  // Recent workouts (last 6)
  const workouts = DB.getWorkouts().sort((a,b) => b.date.localeCompare(a.date)).slice(0, 6);
  const el = document.getElementById('recent-workouts');

  if (workouts.length === 0) {
    el.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">&#127947;</div>
        <p>No workouts logged yet. Start tracking your progress!</p>
      </div>`;
    return;
  }

  el.innerHTML = workouts.map(w => `
    <div class="history-item">
      <div class="history-date">${fullDate(w.date)}</div>
      <div>
        ${w.exercises.map(e => `
          <span class="exercise-tag">${esc(e.name)} <span style="color:var(--accent)">${e.sets.length}&#215;</span></span>
        `).join('')}
      </div>
    </div>
  `).join('');
}

// =============================================
// Workout form
// =============================================
function initWorkoutForm() {
  document.getElementById('workout-date').value = today();

  document.getElementById('add-exercise-btn').addEventListener('click', () => {
    const inp = document.getElementById('exercise-name-input');
    const name = inp.value.trim();
    if (!name) { inp.focus(); return; }
    session.exercises.push({ id: genId(), name, sets: [{ weight: '', reps: '' }] });
    renderSession();
    inp.value = '';
    inp.focus();
  });

  document.getElementById('exercise-name-input').addEventListener('keydown', e => {
    if (e.key === 'Enter') document.getElementById('add-exercise-btn').click();
  });

  document.getElementById('save-workout-btn').addEventListener('click', saveWorkout);

  document.getElementById('clear-workout-btn').addEventListener('click', () => {
    if (session.exercises.length === 0 || confirm('Clear this workout session?')) {
      session.exercises = [];
      renderSession();
    }
  });
}

function renderSession() {
  const el = document.getElementById('workout-session');
  if (session.exercises.length === 0) {
    el.innerHTML = `
      <div class="empty-state" style="padding:1.75rem 1rem">
        <div class="empty-state-icon">&#128170;</div>
        <p>Add exercises above to build your workout</p>
      </div>`;
    return;
  }

  el.innerHTML = session.exercises.map(ex => `
    <div class="exercise-card" data-ex-id="${esc(ex.id)}">
      <div class="exercise-header">
        <span class="exercise-name">${esc(ex.name)}</span>
        <div style="display:flex;gap:0.5rem;align-items:center">
          <button class="btn btn-sm btn-secondary" onclick="addSet('${esc(ex.id)}')">+ Set</button>
          <button class="btn-del" onclick="removeExercise('${esc(ex.id)}')" title="Remove exercise">&#10005;</button>
        </div>
      </div>
      <table class="sets-table">
        <thead>
          <tr>
            <th>Set</th>
            <th>Weight (lbs)</th>
            <th>Reps</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          ${ex.sets.map((set, si) => `
            <tr>
              <td><span class="set-num">${si + 1}</span></td>
              <td>
                <input type="number" min="0" step="0.5"
                       value="${esc(String(set.weight))}"
                       placeholder="0"
                       onchange="updateSet('${esc(ex.id)}', ${si}, 'weight', this.value)">
              </td>
              <td>
                <input type="number" min="0" step="1"
                       value="${esc(String(set.reps))}"
                       placeholder="0"
                       onchange="updateSet('${esc(ex.id)}', ${si}, 'reps', this.value)">
              </td>
              <td style="width:32px">
                ${ex.sets.length > 1
                  ? `<button class="btn-del" onclick="removeSet('${esc(ex.id)}', ${si})" title="Remove set">&#10005;</button>`
                  : ''}
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `).join('');
}

function addSet(exId) {
  const ex = session.exercises.find(e => e.id === exId);
  if (!ex) return;
  const last = ex.sets[ex.sets.length - 1];
  ex.sets.push({ weight: last.weight, reps: last.reps });
  renderSession();
}

function removeSet(exId, idx) {
  const ex = session.exercises.find(e => e.id === exId);
  if (!ex || ex.sets.length <= 1) return;
  ex.sets.splice(idx, 1);
  renderSession();
}

function removeExercise(exId) {
  session.exercises = session.exercises.filter(e => e.id !== exId);
  renderSession();
}

function updateSet(exId, idx, field, value) {
  const ex = session.exercises.find(e => e.id === exId);
  if (!ex) return;
  ex.sets[idx][field] = value === '' ? '' : parseFloat(value);
}

function saveWorkout() {
  if (session.exercises.length === 0) {
    showToast('Add at least one exercise before saving', 'error');
    return;
  }

  // Validate all sets have values
  for (const ex of session.exercises) {
    for (const set of ex.sets) {
      if (set.weight === '' || set.reps === '') {
        showToast(`Fill in weight and reps for every set in "${ex.name}"`, 'error');
        return;
      }
    }
  }

  const date = document.getElementById('workout-date').value;
  if (!date) { showToast('Select a date', 'error'); return; }

  const allWorkouts = DB.getWorkouts();
  const existingIdx = allWorkouts.findIndex(w => w.date === date);

  const newExercises = session.exercises.map(ex => ({
    id: ex.id,
    name: ex.name,
    sets: ex.sets.map(s => ({
      weight: parseFloat(s.weight) || 0,
      reps: parseInt(s.reps) || 0,
    })),
  }));

  if (existingIdx >= 0) {
    // Merge exercises into existing session for that date
    allWorkouts[existingIdx].exercises.push(...newExercises);
  } else {
    allWorkouts.push({ id: genId(), date, exercises: newExercises });
  }

  DB.saveWorkouts(allWorkouts);
  session.exercises = [];
  renderSession();
  renderWorkoutHistory();
  showToast('Workout saved!');
}

function renderWorkoutHistory() {
  const workouts = DB.getWorkouts().sort((a,b) => b.date.localeCompare(a.date));
  const el = document.getElementById('workout-history');

  if (workouts.length === 0) {
    el.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">&#128203;</div>
        <p>No workouts logged yet</p>
      </div>`;
    return;
  }

  // Group by week
  const weeks = {};
  workouts.forEach(w => {
    const wk = weekLabel(w.date);
    if (!weeks[wk]) weeks[wk] = [];
    weeks[wk].push(w);
  });

  el.innerHTML = Object.entries(weeks).map(([wk, wkWorkouts]) => `
    <div class="week-heading">${esc(wk)}</div>
    ${wkWorkouts.map(w => `
      <div class="history-item">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;margin-bottom:0.5rem">
          <span class="history-date">${fullDate(w.date)}</span>
          <button class="btn-del" onclick="deleteWorkout('${esc(w.id)}')" title="Delete workout">&#10005;</button>
        </div>
        ${w.exercises.map(ex => `
          <div style="margin-bottom:0.5rem">
            <div style="font-size:0.875rem;font-weight:700;margin-bottom:0.2rem">${esc(ex.name)}</div>
            <div style="font-size:0.8125rem;color:var(--muted)">
              ${ex.sets.map((s, i) =>
                `Set&nbsp;${i+1}: <span style="color:var(--text)">${s.weight}&#8202;lbs &#215; ${s.reps}</span>`
              ).join(' &nbsp;&middot;&nbsp; ')}
            </div>
          </div>
        `).join('')}
      </div>
    `).join('')}
  `).join('');
}

function deleteWorkout(id) {
  if (!confirm('Delete this workout?')) return;
  DB.saveWorkouts(DB.getWorkouts().filter(w => w.id !== id));
  renderWorkoutHistory();
  showToast('Workout deleted', 'error');
}

// =============================================
// Daily Stats form
// =============================================
function initStatsForm() {
  document.getElementById('stats-date').value = today();
  document.getElementById('save-stats-btn').addEventListener('click', saveDailyStats);
}

function saveDailyStats() {
  const date       = document.getElementById('stats-date').value;
  const bodyWeight = parseFloat(document.getElementById('body-weight').value);
  const weightUnit = document.getElementById('weight-unit').value;
  const calories   = parseInt(document.getElementById('calories').value, 10);
  const steps      = parseInt(document.getElementById('steps').value, 10);

  if (!date) { showToast('Select a date', 'error'); return; }

  const hasData = !isNaN(bodyWeight) || !isNaN(calories) || !isNaN(steps);
  if (!hasData) { showToast('Enter at least one value to save', 'error'); return; }

  const allStats   = DB.getDailyStats();
  const existingIdx = allStats.findIndex(s => s.date === date);

  const entry = {
    id:          existingIdx >= 0 ? allStats[existingIdx].id : genId(),
    date,
    bodyWeight:  isNaN(bodyWeight) ? null : bodyWeight,
    weightUnit,
    calories:    isNaN(calories)   ? null : calories,
    steps:       isNaN(steps)      ? null : steps,
  };

  if (existingIdx >= 0) {
    allStats[existingIdx] = entry;
  } else {
    allStats.push(entry);
  }

  DB.saveDailyStats(allStats);

  document.getElementById('body-weight').value = '';
  document.getElementById('calories').value    = '';
  document.getElementById('steps').value       = '';

  renderStatsHistory();
  showToast('Stats saved!');
}

function renderStatsHistory() {
  const stats = DB.getDailyStats().sort((a,b) => b.date.localeCompare(a.date));
  const el = document.getElementById('stats-history');

  if (stats.length === 0) {
    el.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">&#128202;</div>
        <p>No stats logged yet</p>
      </div>`;
    return;
  }

  el.innerHTML = `
    <div style="overflow-x:auto">
      <table class="data-table">
        <thead>
          <tr>
            <th>Date</th>
            <th>Weight</th>
            <th>Calories</th>
            <th>Steps</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          ${stats.map(s => `
            <tr>
              <td>${fullDate(s.date)}</td>
              <td>${s.bodyWeight != null ? `${s.bodyWeight} ${s.weightUnit || 'lbs'}` : '\u2014'}</td>
              <td>${s.calories != null ? s.calories.toLocaleString() : '\u2014'}</td>
              <td>${s.steps    != null ? s.steps.toLocaleString()    : '\u2014'}</td>
              <td>
                <button class="btn-del" onclick="deleteStat('${esc(s.id)}')" title="Delete">&#10005;</button>
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function deleteStat(id) {
  if (!confirm('Delete this entry?')) return;
  DB.saveDailyStats(DB.getDailyStats().filter(s => s.id !== id));
  renderStatsHistory();
  showToast('Entry deleted', 'error');
}

// =============================================
// Progress Charts
// =============================================

// Shared Chart.js defaults (dark theme)
const CHART_OPTS = {
  responsive: true,
  maintainAspectRatio: false,
  animation: { duration: 400 },
  plugins: {
    legend: { display: false },
    tooltip: {
      backgroundColor: '#1e1e2e',
      borderColor: '#2a2a40',
      borderWidth: 1,
      titleColor: '#e2e2f0',
      bodyColor: '#6b6b90',
      padding: 10,
    },
  },
  scales: {
    x: {
      grid:  { color: '#2a2a40' },
      ticks: { color: '#6b6b90', maxRotation: 45, font: { size: 11 } },
    },
    y: {
      grid:  { color: '#2a2a40' },
      ticks: { color: '#6b6b90', font: { size: 11 } },
    },
  },
};

function mergeTooltip(extra) {
  return {
    ...CHART_OPTS,
    plugins: {
      ...CHART_OPTS.plugins,
      tooltip: { ...CHART_OPTS.plugins.tooltip, callbacks: extra },
    },
  };
}

function toggleEmpty(emptyId, show) {
  const el = document.getElementById(emptyId);
  if (show) el.classList.add('visible');
  else      el.classList.remove('visible');
}

function renderProgress() {
  const stats    = DB.getDailyStats().sort((a,b) => a.date.localeCompare(b.date));
  const workouts = DB.getWorkouts().sort((a,b) => a.date.localeCompare(b.date));

  renderWeightChart(stats);
  renderCaloriesChart(stats);
  renderStepsChart(stats);
  populateExerciseDropdown(workouts);
}

function renderWeightChart(stats) {
  const data = stats.filter(s => s.bodyWeight != null);
  const ctx  = document.getElementById('weight-chart').getContext('2d');

  if (charts.weight) charts.weight.destroy();
  toggleEmpty('weight-chart-empty', data.length === 0);
  if (data.length === 0) return;

  charts.weight = new Chart(ctx, {
    type: 'line',
    data: {
      labels: data.map(s => shortDate(s.date)),
      datasets: [{
        data: data.map(s => s.bodyWeight),
        borderColor: '#f97316',
        backgroundColor: 'rgba(249,115,22,0.12)',
        borderWidth: 2.5,
        fill: true,
        tension: 0.35,
        pointBackgroundColor: '#f97316',
        pointRadius: 4,
        pointHoverRadius: 6,
      }],
    },
    options: mergeTooltip({
      label: ctx => `${ctx.parsed.y} ${data[ctx.dataIndex]?.weightUnit || 'lbs'}`,
    }),
  });
}

function renderCaloriesChart(stats) {
  const data = stats.filter(s => s.calories != null);
  const ctx  = document.getElementById('calories-chart').getContext('2d');

  if (charts.calories) charts.calories.destroy();
  toggleEmpty('calories-chart-empty', data.length === 0);
  if (data.length === 0) return;

  charts.calories = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: data.map(s => shortDate(s.date)),
      datasets: [{
        data: data.map(s => s.calories),
        backgroundColor: 'rgba(34,197,94,0.6)',
        borderColor: '#22c55e',
        borderWidth: 1.5,
        borderRadius: 5,
      }],
    },
    options: mergeTooltip({
      label: ctx => `${ctx.parsed.y.toLocaleString()} kcal`,
    }),
  });
}

function renderStepsChart(stats) {
  const data = stats.filter(s => s.steps != null);
  const ctx  = document.getElementById('steps-chart').getContext('2d');

  if (charts.steps) charts.steps.destroy();
  toggleEmpty('steps-chart-empty', data.length === 0);
  if (data.length === 0) return;

  charts.steps = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: data.map(s => shortDate(s.date)),
      datasets: [{
        data: data.map(s => s.steps),
        backgroundColor: 'rgba(167,139,250,0.6)',
        borderColor: '#a78bfa',
        borderWidth: 1.5,
        borderRadius: 5,
      }],
    },
    options: mergeTooltip({
      label: ctx => `${ctx.parsed.y.toLocaleString()} steps`,
    }),
  });
}

function populateExerciseDropdown(workouts) {
  const names = [...new Set(workouts.flatMap(w => w.exercises.map(e => e.name)))].sort();
  const sel   = document.getElementById('exercise-select');
  sel.innerHTML = names.length === 0
    ? `<option value="">\u2014 No exercises logged yet \u2014</option>`
    : names.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('');

  sel.onchange = () => renderExerciseChart(workouts, sel.value);

  if (names.length > 0) {
    sel.value = names[0];
    renderExerciseChart(workouts, names[0]);
  } else {
    toggleEmpty('exercise-chart-empty', true);
  }
}

function renderExerciseChart(workouts, name) {
  if (!name) { toggleEmpty('exercise-chart-empty', true); return; }

  const points = workouts
    .map(w => {
      const ex = w.exercises.find(e => e.name === name);
      if (!ex || ex.sets.length === 0) return null;
      const maxWeight = Math.max(...ex.sets.map(s => s.weight));
      return { date: w.date, maxWeight };
    })
    .filter(Boolean);

  const ctx = document.getElementById('exercise-chart').getContext('2d');
  if (charts.exercise) charts.exercise.destroy();
  toggleEmpty('exercise-chart-empty', points.length === 0);
  if (points.length === 0) return;

  charts.exercise = new Chart(ctx, {
    type: 'line',
    data: {
      labels: points.map(p => shortDate(p.date)),
      datasets: [{
        label: name,
        data: points.map(p => p.maxWeight),
        borderColor: '#60a5fa',
        backgroundColor: 'rgba(96,165,250,0.1)',
        borderWidth: 2.5,
        fill: true,
        tension: 0.3,
        pointBackgroundColor: '#60a5fa',
        pointRadius: 5,
        pointHoverRadius: 7,
      }],
    },
    options: {
      ...mergeTooltip({
        label: ctx => `${ctx.parsed.y} lbs`,
      }),
      plugins: {
        ...CHART_OPTS.plugins,
        legend: {
          display: true,
          labels: { color: '#e2e2f0', font: { size: 12, weight: '600' } },
        },
        tooltip: {
          ...CHART_OPTS.plugins.tooltip,
          callbacks: { label: ctx => `${ctx.parsed.y} lbs` },
        },
      },
    },
  });
}

// =============================================
// Bootstrap
// =============================================
document.addEventListener('DOMContentLoaded', () => {
  initTabs();
  initWorkoutForm();
  initStatsForm();

  // Initial renders
  renderDashboard();
  renderWorkoutHistory();
  renderStatsHistory();
});
