const KEY = 'nyushuttle.v1';
const DIRECTIONS = {
  'dorm-campus': 'Dorms → Campus',
  'campus-dorm': 'Campus → Dorms'
};
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SHORT_DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const CAMPUS = {latitude:31.150805, longitude:121.476978, radius:150, id:'nyush-qiantan-campus'};
const NOTIFICATION_SOUND = 'shuttle-notification.wav';
const ANDROID_REMINDER_CHANNEL = 'shuttle-reminders-bing-chilling-v1';
const WEEKDAY_TO_CAMPUS = ['07:30','07:45','08:00','08:30','08:45','09:00','09:15','09:30','10:00','10:30','10:45','11:00','11:30','12:15','13:00','13:45','15:15','16:45','17:30','18:15','19:30'];
const WEEKDAY_TO_DORMS = ['09:45','11:30','12:45','13:30','14:15','15:00','15:45','16:15','16:45','17:00','17:15','17:45','18:15','18:45','19:15','19:45','20:15','20:45','21:00','21:15','21:30','21:45','22:00','22:15','22:30','22:45','23:00'];
const WEEKEND_TO_CAMPUS = ['09:00','09:30','10:30','11:30','12:45','14:00','16:30'];
const WEEKEND_TO_DORMS = ['11:00','16:00','17:45','18:45','19:45','20:15','20:45'];
const DEFAULT = { buses: {
  weekday: {'dorm-campus': WEEKDAY_TO_CAMPUS, 'campus-dorm': WEEKDAY_TO_DORMS},
  saturday: {'dorm-campus': WEEKEND_TO_CAMPUS, 'campus-dorm': WEEKEND_TO_DORMS},
  sunday: {'dorm-campus': WEEKEND_TO_CAMPUS, 'campus-dorm': WEEKEND_TO_DORMS}
}, classes: [], reminders: true, walkMinutes: 10, campusGeofence: false, campusInside: false };
let data = loadData();
let selectedDay = daySchedule(new Date().getDay());
let deferredInstall = null;
let nativePermissionGranted = false;
function isNativeApp() { return Boolean(window.Capacitor?.isNativePlatform?.()); }
async function getNativeNotifications() {
  if (!isNativeApp()) return null;
  const { LocalNotifications } = await import('@capacitor/local-notifications');
  return LocalNotifications;
}
function withPermissionTimeout(promise, stage, timeoutMs = 30000) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${stage} did not respond within 30 seconds. Check the Xcode console and iOS notification settings.`)), timeoutMs);
    })
  ]).finally(() => clearTimeout(timer));
}

function loadData() {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!stored) return structuredClone(DEFAULT);
    const merged = {...structuredClone(DEFAULT), reminders: stored.reminders ?? true, walkMinutes: Number.isInteger(stored.walkMinutes) ? stored.walkMinutes : 10, campusGeofence: Boolean(stored.campusGeofence), campusInside: Boolean(stored.campusInside), classes: (stored.classes || []).map(cls => ({
      ...cls,
      days: (cls.days || [cls.day]).map(Number).filter(day => Number.isInteger(day) && day >= 0 && day <= 6)
    }))};
    return merged;
  } catch { return structuredClone(DEFAULT); }
}
function saveData() { localStorage.setItem(KEY, JSON.stringify({classes:data.classes, reminders:data.reminders, walkMinutes:data.walkMinutes, campusGeofence:data.campusGeofence, campusInside:data.campusInside})); render(); void syncNativeReminders(); }
function esc(value) { return String(value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch])); }
function minutes(value) { const [h,m] = value.split(':').map(Number); return h * 60 + m; }
function formatDay(date) { return DAY_NAMES[date.getDay()]; }
function daySchedule(day) { return day === 0 ? 'sunday' : day === 6 ? 'saturday' : 'weekday'; }
function localDateKey(date) { return date.getFullYear() + '-' + String(date.getMonth()+1).padStart(2,'0') + '-' + String(date.getDate()).padStart(2,'0'); }
function isClassDate(cls,date) {
  const key=localDateKey(date);
  return (!cls.startDate || key>=cls.startDate) && (!cls.endDate || key<=cls.endDate);
}
function upcomingClasses(limit=12) {
  const now = new Date();
  return data.classes.flatMap(cls => (cls.days || []).map(day => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const delta = (Number(day) - date.getDay() + 7) % 7;
    date.setDate(date.getDate() + delta);
    const [h,m] = cls.time.split(':').map(Number); date.setHours(h,m,0,0);
    if (date <= now) date.setDate(date.getDate() + 7);
    if (!isClassDate(cls,date)) return null;
    const buses = (data.buses[daySchedule(date.getDay())]?.[cls.direction] || []).slice().sort((a,b) => minutes(a)-minutes(b));
    const options = buses.filter(t => minutes(t) < minutes(cls.time)).slice(-3).reverse();
    return {...cls, day:Number(day), date, options, last: options[0] || null};
  })).filter(Boolean).sort((a,b) => a.date-b.date).slice(0,limit);
}
function subtractMinutes(time, amount) {
  const total = (minutes(time) - amount + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2,'0')}:${String(total % 60).padStart(2,'0')}`;
}
function nextNativeReminders(daysAhead=14) {
  const now = new Date();
  const entries = [];
  for (let offset=0; offset<daysAhead; offset++) {
    const dayDate = new Date(now.getFullYear(),now.getMonth(),now.getDate()+offset);
    for (const cls of data.classes) {
      if (!(cls.days || []).includes(dayDate.getDay())) continue;
      if (!isClassDate(cls,dayDate)) continue;
      if (data.campusGeofence && cls.direction === 'campus-dorm' && !data.campusInside) continue;
      const classDate = new Date(dayDate.getFullYear(),dayDate.getMonth(),dayDate.getDate(),Number(cls.time.slice(0,2)),Number(cls.time.slice(3)),0,0);
      if (classDate <= now) continue;
      const buses = (data.buses[daySchedule(dayDate.getDay())]?.[cls.direction] || []).slice().sort((a,b)=>minutes(a)-minutes(b));
      const last = buses.filter(time => minutes(time) < minutes(cls.time)).slice(-1)[0];
      if (!last) continue;
      const at = new Date(dayDate.getFullYear(),dayDate.getMonth(),dayDate.getDate(),Number(last.slice(0,2)),Number(last.slice(3)),0,0);
      at.setMinutes(at.getMinutes()-data.walkMinutes);
      if (at <= now) continue;
      const key = `${cls.id}.${dayDate.getFullYear()}-${dayDate.getMonth()+1}-${dayDate.getDate()}.${last}`;
      const id = [...key].reduce((hash,char)=>(hash*31+char.charCodeAt(0))>>>0,7) % 2147483000 + 1000;
      entries.push({id, title:`Leave by ${formatClock(at)} for the ${last} shuttle`, body:`${cls.name} starts at ${cls.time}. This is the last bus before class.`, schedule:{at, allowWhileIdle:true}, sound:NOTIFICATION_SOUND, channelId:ANDROID_REMINDER_CHANNEL, extra:{classId:cls.id, bus:last}});
    }
  }
  return entries.sort((a,b)=>a.schedule.at-b.schedule.at).slice(0,60);
}
function formatClock(date) { return `${String(date.getHours()).padStart(2,'0')}:${String(date.getMinutes()).padStart(2,'0')}`; }
async function syncNativeReminders() {
  if (!isNativeApp()) return;
  try {
    const notifications = await getNativeNotifications();
    if (!notifications) return;
    const previousIds = JSON.parse(localStorage.getItem('nyushuttle.nativeReminderIds') || '[]');
    if (previousIds.length) await notifications.cancel({notifications:previousIds.map(id=>({id}))});
    if (!data.reminders) { localStorage.removeItem('nyushuttle.nativeReminderIds'); return; }
    const permission = await notifications.checkPermissions();
    nativePermissionGranted = permission.display === 'granted';
    render();
    if (permission.display !== 'granted') return;
    if (window.Capacitor?.getPlatform?.() === 'android') {
      await notifications.createChannel({
        id: ANDROID_REMINDER_CHANNEL,
        name: 'Shuttle bus reminders',
        description: 'Reminders to leave for your last shuttle before class.',
        importance: 4,
        visibility: 1,
        sound: 'shuttle_notification.wav',
        vibration: true
      });
    }
    const upcoming = nextNativeReminders();
    if (upcoming.length) await notifications.schedule({notifications:upcoming});
    localStorage.setItem('nyushuttle.nativeReminderIds',JSON.stringify(upcoming.map(item=>item.id)));
    const status = document.getElementById('notificationStatus');
    if (status) status.textContent = upcoming.length
      ? `Notifications are on. ${upcoming.length} bus reminder${upcoming.length === 1 ? '' : 's'} scheduled on this phone.`
      : 'Notifications are allowed, but no future class has an eligible bus reminder yet. Add or update a future class.';
  } catch (error) { console.warn('Could not sync on-device bus reminders.',error); }
}
async function setCampusGeofence(enabled) {
  const status = document.getElementById('campusStatus');
  if (!isNativeApp()) { status.textContent = 'Campus location alerts require the installed phone app.'; render(); return; }
  try {
    const {BackgroundGeolocation} = await import('@capgo/background-geolocation');
    if (!enabled) {
      await BackgroundGeolocation.removeGeofence({identifier:CAMPUS.id}).catch(()=>{});
      if (campusListener) { await campusListener.remove(); campusListener = null; }
      data.campusGeofence = false; data.campusInside = false;
      status.textContent = 'Campus-aware reminders are off. No location is being monitored.';
      saveData(); return;
    }
    status.textContent = 'Requesting location permission for the campus boundary…';
    await BackgroundGeolocation.setupGeofencing({notifyOnEntry:true,notifyOnExit:true,backgroundLocation:true});
    if (campusListener) await campusListener.remove();
    campusListener = await BackgroundGeolocation.addListener('geofenceTransition', event => {
      if (event.identifier !== CAMPUS.id) return;
      data.campusInside = event.transition === 'enter';
      status.textContent = data.campusInside ? 'Campus detected on this phone. Return-bus reminders are enabled while you are here.' : 'Outside the campus area. Campus-to-dorm reminders are paused.';
      saveData();
    });
    await BackgroundGeolocation.removeGeofence({identifier:CAMPUS.id}).catch(()=>{});
    await BackgroundGeolocation.addGeofence({identifier:CAMPUS.id,latitude:CAMPUS.latitude,longitude:CAMPUS.longitude,radius:CAMPUS.radius});
    data.campusGeofence = true; data.campusInside = false;
    await checkCampusNow(BackgroundGeolocation);
    status.textContent = 'Campus boundary is on. Location stays on this phone and is not uploaded.';
    saveData();
  } catch (error) {
    console.warn('Could not enable campus reminders.',error);
    data.campusGeofence = false; data.campusInside = false;
    status.textContent = 'Location permission was not granted or the campus boundary could not start. You can still use scheduled bus reminders.';
    render();
  }
}
let campusListener = null;
async function checkCampusNow(BackgroundGeolocation) {
  let finish;
  const location = new Promise(resolve => { finish = resolve; });
  const timer = setTimeout(()=>finish(null),10000);
  try {
    await BackgroundGeolocation.start({requestPermissions:false,stale:false,distanceFilter:10}, (point,error) => {
      if (point) { clearTimeout(timer); finish(point); }
      else if (error) { clearTimeout(timer); finish(null); }
    });
    const point = await location;
    if (point) data.campusInside = distanceMeters(point.latitude,point.longitude,CAMPUS.latitude,CAMPUS.longitude) <= CAMPUS.radius;
  } catch { /* No fix means campus return alerts stay paused. */ }
  finally { clearTimeout(timer); await BackgroundGeolocation.stop().catch(()=>{}); }
}
function distanceMeters(lat1,lon1,lat2,lon2) {
  const radians = value => value * Math.PI / 180;
  const dLat=radians(lat2-lat1), dLon=radians(lon2-lon1);
  const a=Math.sin(dLat/2)**2+Math.cos(radians(lat1))*Math.cos(radians(lat2))*Math.sin(dLon/2)**2;
  return 6371000*2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a));
}
async function restoreCampusGeofence() {
  if (!isNativeApp() || !data.campusGeofence) return;
  try {
    const {BackgroundGeolocation} = await import('@capgo/background-geolocation');
    await BackgroundGeolocation.setupGeofencing({notifyOnEntry:true,notifyOnExit:true,backgroundLocation:true,requestPermissions:false});
    campusListener = await BackgroundGeolocation.addListener('geofenceTransition', event => {
      if (event.identifier !== CAMPUS.id) return;
      data.campusInside = event.transition === 'enter';
      document.getElementById('campusStatus').textContent = data.campusInside ? 'Campus detected on this phone. Return-bus reminders are enabled while you are here.' : 'Outside the campus area. Campus-to-dorm reminders are paused.';
      saveData();
    });
    await BackgroundGeolocation.addGeofence({identifier:CAMPUS.id,latitude:CAMPUS.latitude,longitude:CAMPUS.longitude,radius:CAMPUS.radius});
    await checkCampusNow(BackgroundGeolocation);
    void syncNativeReminders();
  } catch (error) { console.warn('Could not restore campus geofence.',error); }
}
function renderUpcoming() {
  const items = upcomingClasses(3);
  const container = document.getElementById('upcoming');
  document.getElementById('emptyUpcoming').hidden = items.length > 0;
  container.innerHTML = items.map(item => {
    const d = item.date;
    const label = d.toDateString() === new Date().toDateString() ? 'TODAY' : `${SHORT_DAYS[d.getDay()]} · ${d.toLocaleDateString(undefined,{month:'short',day:'numeric'})}`;
    if (!item.last) return `<article class="ride-card"><div class="ride-day">${label}</div><div class="ride-class">${esc(item.name)} · ${esc(item.time)}</div><div class="ride-empty">No earlier departures saved for ${esc(DIRECTIONS[item.direction])}.</div></article>`;
    const otherOptions = item.options.slice(1).map(t => `<span><strong>${esc(t)}</strong> bus · leave ${esc(subtractMinutes(t,data.walkMinutes))}</span>`).join('');
    return `<article class="ride-card featured"><div class="ride-top"><span class="ride-day">${label}</span><span class="badge">LAST BUS</span></div><div class="ride-class">${esc(item.name)} · class at ${esc(item.time)}</div><div class="ride-times"><div class="time-pair"><span class="time-caption">BUS</span><strong class="bus-time">${esc(item.last)}</strong></div><div class="time-pair leave-pair"><span class="time-caption">LEAVE BY</span><strong>${esc(subtractMinutes(item.last,data.walkMinutes))}</strong></div></div><div class="ride-bottom"><span>${esc(DIRECTIONS[item.direction])}</span><div class="choices">${otherOptions || '<span>No earlier bus options</span>'}</div></div></article>`;
  }).join('');
}
function renderTimetable() {
  const dir = document.getElementById('directionSelect').value;
  const times = data.buses[selectedDay]?.[dir] || [];
  document.getElementById('timetable').innerHTML = times.map(t => `<span class="time-pill">${esc(t)}</span>`).join('');
}
function formatClassDateRange(cls) {
  if (!cls.startDate && !cls.endDate) return '';
  const format=value=>{
    if (!value) return '—';
    const parts=value.split('-').map(Number);
    return new Date(parts[0],parts[1]-1,parts[2]).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});
  };
  return format(cls.startDate) + ' – ' + format(cls.endDate);
}
function renderClasses() {
  const list = document.getElementById('classList');
  if (!data.classes.length) { list.innerHTML = '<p class="class-empty">Your classes will appear here after you add them.</p>'; return; }
  list.innerHTML = data.classes.slice().sort((a,b) => (a.days[0] ?? 0)-(b.days[0] ?? 0) || a.time.localeCompare(b.time)).map(cls => `
    <details class="class-dropdown">
      <summary class="class-summary">
        <span class="class-summary-main"><strong>${esc(cls.name)}</strong><span>${esc(classDaysLabel(cls.days))} · ${esc(cls.time)}</span></span>
        <span class="class-chevron" aria-hidden="true">⌄</span>
      </summary>
      <div class="class-details">
        <div class="class-detail"><span>Days</span><strong>${esc(classDaysLabel(cls.days))}</strong></div>
        <div class="class-detail"><span>Starts</span><strong>${esc(cls.time)}</strong></div>
        <div class="class-detail"><span>Bus direction</span><strong>${esc(DIRECTIONS[cls.direction])}</strong></div>
        ${cls.startDate || cls.endDate ? '<div class="class-detail"><span>Dates</span><strong>' + esc(formatClassDateRange(cls)) + '</strong></div>' : ''}
        <button type="button" class="class-remove" data-remove="${esc(cls.id)}">Remove class</button>
      </div>
    </details>`).join('');
  list.querySelectorAll('[data-remove]').forEach(btn => btn.addEventListener('click', () => { data.classes = data.classes.filter(c => c.id !== btn.dataset.remove); saveData(); }));
}
function classDaysLabel(days) {
  const sorted = [...days].sort((a,b) => (a === 0 ? 7 : a) - (b === 0 ? 7 : b));
  if ([1,2,3,4,5].every(day => sorted.includes(day)) && sorted.length === 5) return 'MON–FRI';
  return sorted.map(day => SHORT_DAYS[day]).join(', ');
}
function render() {
  const now = new Date();
  document.getElementById('todayLabel').textContent = now.toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'}).toUpperCase();
  document.querySelectorAll('.tab').forEach(tab => tab.classList.toggle('active', tab.dataset.day === selectedDay));
  renderUpcoming(); renderTimetable(); renderClasses();
  document.getElementById('walkMinutes').value = String(data.walkMinutes);
  document.getElementById('campusGeofence').checked = data.campusGeofence;
  document.getElementById('campusGeofence').disabled = !isNativeApp();
  const status = document.getElementById('notificationStatus');
  const button = document.getElementById('notifyButton');
  if (isNativeApp()) { status.textContent = nativePermissionGranted && data.reminders ? 'Bus reminders are scheduled on this phone.' : 'Enable phone notifications to schedule bus reminders.'; button.textContent = nativePermissionGranted && data.reminders ? 'On' : 'Enable'; button.disabled = nativePermissionGranted && data.reminders; }
  else if (!('Notification' in window)) { status.textContent = 'This browser does not support notifications.'; button.hidden = true; }
  else if (Notification.permission === 'granted') { status.textContent = 'Reminders are on while this app is open.'; button.textContent = 'On'; button.disabled = true; }
  else if (Notification.permission === 'denied') { status.textContent = 'Notifications are blocked in browser settings.'; button.textContent = 'Blocked'; button.disabled = true; }
  else { status.textContent = `Get a heads-up ${data.walkMinutes} minutes before your last bus.`; button.textContent = 'Enable'; button.disabled = false; }
}
function checkReminders() {
  if (isNativeApp()) return;
  if (!('Notification' in window) || Notification.permission !== 'granted' || !data.reminders) return;
  const now = new Date();
  const stamp = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  for (const item of upcomingClasses(10)) {
    if (!item.last || item.date.toDateString() !== now.toDateString()) continue;
    const departure = new Date(now.getFullYear(),now.getMonth(),now.getDate(),Number(item.last.slice(0,2)),Number(item.last.slice(3)),0,0);
    const remindAt = departure.getTime() - data.walkMinutes*60*1000;
    const key = `nyushuttle.reminded.${stamp}.${item.id}.${item.last}`;
    if (now.getTime() >= remindAt && now.getTime() < remindAt + 60000 && !localStorage.getItem(key)) {
      new Notification(`Leave now for the ${item.last} shuttle`, {body:`${item.name} starts at ${item.time}. Your walk-to-stop buffer is ${data.walkMinutes} minutes.`, icon:new URL('icon.svg', location.href).href, tag:key});
      localStorage.setItem(key,'1');
    }
  }
}

document.querySelectorAll('.tab').forEach(tab => tab.addEventListener('click', () => {
  selectedDay = tab.dataset.day;
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t === tab));
  renderTimetable();
}));
document.getElementById('directionSelect').addEventListener('change', renderTimetable);
document.getElementById('walkMinutes').addEventListener('change', e => { data.walkMinutes = Number(e.target.value); saveData(); });
document.getElementById('campusGeofence').addEventListener('change', e => { void setCampusGeofence(e.target.checked); });
document.getElementById('classForm').addEventListener('submit', e => {
  e.preventDefault();
  const days = [...document.querySelectorAll('input[name="classDays"]:checked')].map(input => Number(input.value));
  if (!days.length) { document.getElementById('dayError').textContent = 'Choose at least one day.'; return; }
  data.classes.push({id:crypto.randomUUID(), name:document.getElementById('className').value.trim(), days, time:document.getElementById('classTime').value, direction:document.getElementById('classDirection').value});
  e.target.reset(); saveData();
});
document.querySelectorAll('[data-weekdays]').forEach(button => button.addEventListener('click', () => {
  document.querySelectorAll('input[name="classDays"]').forEach(input => { input.checked = Number(input.value) >= 1 && Number(input.value) <= 5; });
  document.getElementById('dayError').textContent = '';
}));
document.querySelectorAll('input[name="classDays"]').forEach(input => input.addEventListener('change', () => { document.getElementById('dayError').textContent = ''; }));
document.getElementById('notifyButton').addEventListener('click', async () => {
  if (isNativeApp()) {
    const status = document.getElementById('notificationStatus');
    const button = document.getElementById('notifyButton');
    button.disabled = true;
    status.textContent = 'Checking notification permission with iOS…';
    try {
      const notifications = await getNativeNotifications();
      if (!notifications) return;
      const current = await withPermissionTimeout(notifications.checkPermissions(), 'iOS permission check');
      let permission = current;
      if (current.display !== 'granted') {
        status.textContent = 'Waiting for iOS to show the notification permission prompt…';
        permission = await withPermissionTimeout(notifications.requestPermissions(), 'iOS permission prompt');
      }
      nativePermissionGranted = permission.display === 'granted';
      data.reminders = nativePermissionGranted;
      if (!nativePermissionGranted) {
        render();
        status.textContent = 'Notifications are off. Turn them on in iPhone Settings → Notifications → NYU Shanghai Shuttle Planner, then return here.';
        return;
      }
      status.textContent = 'Notification access granted. Scheduling your bus reminders…';
      saveData();
    } catch (error) {
      console.warn('Could not enable phone reminders.',error);
      render();
      status.textContent = `Could not enable notifications: ${error?.message || error}. Check the Xcode console for details.`;
    } finally {
      button.disabled = false;
    }
    return;
  }
  if (!('Notification' in window)) return;
  const permission = await Notification.requestPermission();
  if (permission === 'granted') { data.reminders = true; saveData(); }
  else render();
});
function activateView(view, animate = true, focusTab = false) {
  const panels = [...document.querySelectorAll('[data-view-panel]')];
  const target = panels.find(panel => panel.dataset.viewPanel === view);
  if (!target) return;
  panels.forEach(panel => {
    const active = panel === target;
    panel.hidden = !active;
    panel.classList.toggle('is-active', active);
    if (active && animate) {
      panel.classList.remove('tab-enter');
      void panel.offsetWidth;
      panel.classList.add('tab-enter');
    } else {
      panel.classList.remove('tab-enter');
    }
  });
  document.querySelectorAll('[data-view-tab]').forEach(tab => {
    const active = tab.dataset.viewTab === view;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    if (active && focusTab) tab.focus();
  });
  window.scrollTo({top:0, behavior:'auto'});
}
const viewTabs = [...document.querySelectorAll('[data-view-tab]')];
viewTabs.forEach((tab,index) => {
  tab.addEventListener('click', () => activateView(tab.dataset.viewTab));
  tab.addEventListener('keydown', event => {
    let nextIndex = null;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % viewTabs.length;
    if (event.key === 'ArrowLeft') nextIndex = (index - 1 + viewTabs.length) % viewTabs.length;
    if (event.key === 'Home') nextIndex = 0;
    if (event.key === 'End') nextIndex = viewTabs.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    activateView(viewTabs[nextIndex].dataset.viewTab, true, true);
  });
});
document.querySelectorAll('[data-view-target]').forEach(button => button.addEventListener('click', event => {
  event.preventDefault();
  activateView(button.dataset.viewTarget);
}));
activateView('upcoming', false);

function extractClockTimes(text) {
  const found = new Set();
  const pattern = /(?:^|[^\d])([01]?\d|2[0-3])\s*[:.]\s*([0-5]\d)\s*(a\.?m\.?|p\.?m\.?)?(?=$|[^\w])/gi;
  for (const match of text.replace(/\u00a0/g, ' ').matchAll(pattern)) {
    let hour = Number(match[1]);
    const minute = Number(match[2]);
    const meridiem = (match[3] || '').replace(/\./g, '').toLowerCase();
    if (meridiem) {
      if (hour < 1 || hour > 12) continue;
      hour %= 12;
      if (meridiem === 'pm') hour += 12;
    }
    found.add(String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0'));
  }
  return [...found].sort((a, b) => minutes(a) - minutes(b));
}

function ocrWords(data) {
  const words = [];
  for (const block of data.blocks || []) {
    for (const paragraph of block.paragraphs || []) {
      for (const line of paragraph.lines || []) {
        for (const word of line.words || []) {
          const box = word.bbox;
          if (word.text && box) words.push({text:word.text, x0:box.x0, x1:box.x1, y0:box.y0, y1:box.y1});
        }
      }
    }
  }
  if (words.length || !data.tsv) return words;
  const rows=data.tsv.split(/\r?\n/).slice(1);
  for (const row of rows) {
    const columns=row.split('\t');
    if (columns.length<12 || !columns[11].trim()) continue;
    const left=Number(columns[6]), top=Number(columns[7]), width=Number(columns[8]), height=Number(columns[9]);
    if ([left,top,width,height].every(Number.isFinite)) words.push({text:columns[11],x0:left,x1:left+width,y0:top,y1:top+height});
  }
  return words;
}

async function recognizeWithLayout(worker,canvas) {
  try {
    return await worker.recognize(canvas,{}, {blocks:true,tsv:true});
  } catch (error) {
    console.warn('Detailed OCR output failed; retrying text recognition.',error);
    return worker.recognize(canvas);
  }
}

function findGridBands(canvas, horizontal) {
  const context = canvas.getContext('2d', {willReadFrequently:true});
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const length = horizontal ? canvas.width : canvas.height;
  const count = horizontal ? canvas.height : canvas.width;
  const threshold = horizontal ? 0.42 : 0.48;
  const hits = [];
  for (let position = 0; position < count; position++) {
    let dark = 0;
    for (let offset = 0; offset < length; offset++) {
      const x = horizontal ? offset : position;
      const y = horizontal ? position : offset;
      const index = (y * canvas.width + x) * 4;
      if (pixels[index] < 105 && pixels[index + 1] < 105 && pixels[index + 2] < 105) dark++;
    }
    if (dark / length >= threshold) hits.push(position);
  }
  const bands = [];
  for (const hit of hits) {
    const last = bands[bands.length - 1];
    if (last && hit <= last.end + 1) {
      last.end = hit;
      last.total += hit;
      last.count++;
    } else bands.push({start:hit, end:hit, total:hit, count:1});
  }
  return bands.map(band => Math.round(band.total / band.count));
}

function ocrLines(words) {
  const sorted = words.slice().sort((a,b) => ((a.y0+a.y1)/2)-((b.y0+b.y1)/2));
  const typicalHeight = sorted.length ? sorted.map(word=>word.y1-word.y0).sort((a,b)=>a-b)[Math.floor(sorted.length/2)] : 12;
  const lines = [];
  for (const word of sorted) {
    const center = (word.y0 + word.y1) / 2;
    let line = lines[lines.length - 1];
    if (!line || Math.abs(center - line.center) > Math.max(4, typicalHeight * 0.7)) {
      line = {center, words:[]};
      lines.push(line);
    }
    line.words.push(word);
    line.center = line.words.reduce((sum,item)=>sum+(item.y0+item.y1)/2,0)/line.words.length;
  }
  return lines.map(line => ({y:line.center, words:line.words.sort((a,b)=>a.x0-b.x0)}));
}

function parseAlbertDays(text) {
  let value = text.replace(/[^A-Za-z]/g, '').replace(/TH/g, 'Th').replace(/SA/g, 'Sa').replace(/SU/g, 'Su');
  const tokens = value.match(/Th|Sa|Su|M|T|W|F/g) || [];
  const map = {M:1,T:2,W:3,Th:4,F:5,Sa:6,Su:0};
  return [...new Set(tokens.map(token=>map[token]).filter(day=>day !== undefined))];
}

function parseAlbertTime(text) {
  const matches = [...text.matchAll(/(\d{1,2})\s*[:.]\s*(\d{2})\s*(a\.?m\.?|p\.?m\.?)?/gi)];
  if (!matches.length) return null;
  const match = matches[0];
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const meridiem = (match[3] || '').replace(/\./g, '').toLowerCase();
  if (minute > 59 || hour > 23) return null;
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    hour %= 12;
    if (meridiem === 'pm') hour += 12;
  }
  return String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0');
}

function parseAlbertDateRange(text) {
  const matches = [...text.matchAll(/(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/g)];
  if (matches.length < 2) return {};
  const toKey = match => match[3] + '-' + String(Number(match[1])).padStart(2,'0') + '-' + String(Number(match[2])).padStart(2,'0');
  return {startDate:toKey(matches[0]), endDate:toKey(matches[1])};
}

function classTitleFromCell(lines) {
  if (!lines.length) return '';
  const codePattern = /\b[A-Z]{2,6}[-\s][A-Z]{2,6}\s*\d{2,4}\b/i;
  const codeLine = lines.findIndex(line=>codePattern.test(line));
  const titleLines = codeLine > 0 ? lines.slice(0,codeLine) : [lines[0]];
  const title = titleLines.join(' ').replace(/\b[A-Z]{2,6}[-\s][A-Z]{2,6}\s*\d{2,4}\b.*$/i, '').replace(/\s+/g,' ').trim();
  return title;
}

function parseAlbertTable(words, canvas) {
  const horizontal = findGridBands(canvas, true);
  const vertical = findGridBands(canvas, false);
  if (horizontal.length < 3 || vertical.length < 6) return [];
  const lines = ocrLines(words);
  const classes = [];
  for (let row = 0; row < horizontal.length - 1; row++) {
    const top = horizontal[row], bottom = horizontal[row + 1];
    if (bottom - top < 24) continue;
    const cells = Array.from({length:vertical.length-1},()=>[]);
    for (const line of lines) {
      if (line.y <= top + 2 || line.y >= bottom - 2) continue;
      for (const word of line.words) {
        const x = (word.x0 + word.x1) / 2;
        const column = vertical.findIndex((edge,index)=>index < vertical.length-1 && x >= edge && x < vertical[index+1]);
        if (column >= 0) cells[column].push({y:line.y, word});
      }
    }
    const cellLines = cells.map(cell => {
      const grouped = [];
      for (const item of cell) {
        let line = grouped.find(candidate=>Math.abs(candidate.y-item.y)<5);
        if (!line) { line={y:item.y,words:[]}; grouped.push(line); }
        line.words.push(item.word);
      }
      return grouped.sort((a,b)=>a.y-b.y).map(line=>line.words.sort((a,b)=>a.x0-b.x0).map(word=>word.text).join(' '));
    });
    const title = classTitleFromCell(cellLines[0] || []);
    const time = parseAlbertTime((cellLines[3] || []).join(' '));
    const days = parseAlbertDays((cellLines[4] || []).join(' '));
    if (!title || !time || !days.length) continue;
    const dates = parseAlbertDateRange((cellLines[5] || []).join(' '));
    classes.push({name:title, time, days, direction:'dorm-campus', ...dates});
  }
  return classes;
}

function unfoldIcs(text) {
  return text.replace(/\r\n[ \t]/g,'').replace(/\n[ \t]/g,'').split(/\r?\n/);
}

function parseIcsDate(value, propertyLine='') {
  if (!value) return null;
  const dateOnly=/^\d{8}$/.test(value) || /VALUE=DATE/i.test(propertyLine);
  const match=value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!match) return null;
  let year=Number(match[1]), month=Number(match[2]), day=Number(match[3]);
  let hour=Number(match[4] || 0), minute=Number(match[5] || 0);
  if (match[7]) {
    const date=new Date(Date.UTC(year,month-1,day,hour,minute,Number(match[6] || 0)));
    year=date.getFullYear(); month=date.getMonth()+1; day=date.getDate(); hour=date.getHours(); minute=date.getMinutes();
  }
  const dateKey=year+'-'+String(month).padStart(2,'0')+'-'+String(day).padStart(2,'0');
  return {dateKey,time:String(hour).padStart(2,'0')+':'+String(minute).padStart(2,'0'),dayOfWeek:new Date(year,month-1,day).getDay(),allDay:dateOnly};
}

function decodeIcsText(value) {
  return value.replace(/\\n/gi,' ').replace(/\\,/g,',').replace(/\\;/g,';').replace(/\\\\/g,'\\').trim();
}

function parseIcsEvents(text) {
  const lines=unfoldIcs(text);
  const rawEvents=[];
  let current=null;
  for (const line of lines) {
    if (line.toUpperCase()==='BEGIN:VEVENT') { current={}; continue; }
    if (line.toUpperCase()==='END:VEVENT') { if(current) rawEvents.push(current); current=null; continue; }
    if (!current) continue;
    const colon=line.indexOf(':');
    if (colon<0) continue;
    const property=line.slice(0,colon);
    const name=property.split(';')[0].toUpperCase();
    const params=property.slice(name.length);
    const value=line.slice(colon+1);
    if (name==='SUMMARY' || name==='STATUS' || name==='RRULE' || name==='RECURRENCE-ID' || name==='EXDATE') current[name]=value;
    else if (name==='DTSTART' || name==='DTEND' || name==='DUE') current[name]={value,property:params};
  }
  const classes=[];
  for (const event of rawEvents) {
    if (!event.SUMMARY || event.STATUS?.toUpperCase()==='CANCELLED' || event['RECURRENCE-ID']) continue;
    const start=parseIcsDate(event.DTSTART?.value,event.DTSTART?.property);
    if (!start || start.allDay) continue;
    const rule={};
    for (const part of (event.RRULE || '').split(';')) {
      const split=part.indexOf('=');
      if(split>0) rule[part.slice(0,split).toUpperCase()]=part.slice(split+1).toUpperCase();
    }
    let days=[start.dayOfWeek];
    if (rule.FREQ==='WEEKLY') {
      const dayMap={SU:0,MO:1,TU:2,WE:3,TH:4,FR:5,SA:6};
      const byday=(rule.BYDAY || '').split(',').map(token=>token.match(/(?:[+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/)?.[1]).filter(Boolean);
      days=byday.length ? [...new Set(byday.map(token=>dayMap[token]))] : days;
    } else if (rule.FREQ && rule.FREQ!=='DAILY') {
      continue;
    } else if (rule.FREQ==='DAILY' && rule.BYDAY) {
      const dayMap={SU:0,MO:1,TU:2,WE:3,TH:4,FR:5,SA:6};
      const byday=rule.BYDAY.split(',').map(token=>token.match(/(?:[+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/)?.[1]).filter(Boolean);
      if(byday.length) days=[...new Set(byday.map(token=>dayMap[token]))];
    } else if (rule.FREQ==='DAILY') days=[0,1,2,3,4,5,6];
    let endDate=null;
    if (rule.UNTIL) endDate=parseIcsDate(rule.UNTIL)?.dateKey || null;
    if (!rule.FREQ) endDate=start.dateKey;
    classes.push({
      name:decodeIcsText(event.SUMMARY),
      time:start.time,
      days,
      direction:'dorm-campus',
      startDate:start.dateKey,
      endDate
    });
  }
  return classes;
}

function formatImportedDates(cls) {
  if (!cls.startDate || !cls.endDate) return '';
  const format = value => {
    const parts=value.split('-').map(Number);
    return new Date(parts[0],parts[1]-1,parts[2]).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});
  };
  return format(cls.startDate) + ' – ' + format(cls.endDate);
}

function renderImportReview(classes, statusNode) {
  const box = document.createElement('div');
  box.className = 'detected-times';
  const heading = document.createElement('span');
  heading.textContent = 'Found ' + classes.length + ' possible class rows. Review the names, days, times, and bus direction, then add the selected classes.';
  const list = document.createElement('div');
  list.className = 'import-class-list';
  classes.forEach((cls,index) => {
    const row = document.createElement('div');
    row.className = 'import-class-row';
    row.dataset.index = String(index);
    const selectLabel = document.createElement('label');
    selectLabel.className = 'import-select-row';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'import-selected';
    checkbox.checked = true;
    selectLabel.append(checkbox, document.createTextNode('Add'));
    row.append(selectLabel);
    const fields = document.createElement('div');
    fields.className = 'import-class-fields';
    const nameLabel = document.createElement('label');
    nameLabel.textContent = 'Class';
    const name = document.createElement('input');
    name.className = 'import-class-name';
    name.value = cls.name;
    name.maxLength = 48;
    nameLabel.append(name);
    const timeLabel = document.createElement('label');
    timeLabel.textContent = 'Starts';
    const time = document.createElement('input');
    time.type = 'time';
    time.className = 'import-class-time';
    time.value = cls.time;
    timeLabel.append(time);
    const daysLabel = document.createElement('label');
    daysLabel.textContent = 'Days (M T W Th F Sa Su)';
    const dayText = document.createElement('input');
    dayText.className = 'import-class-days';
    dayText.value = cls.days.map(day=>({0:'Su',1:'M',2:'T',3:'W',4:'Th',5:'F',6:'Sa'})[day]).join('');
    daysLabel.append(dayText);
    const directionLabel = document.createElement('label');
    directionLabel.textContent = 'Bus from';
    const direction = document.createElement('select');
    direction.className = 'import-class-direction';
    [['dorm-campus','Dorms → Campus'],['campus-dorm','Campus → Dorms']].forEach(optionData=>{
      const option=document.createElement('option');
      option.value=optionData[0]; option.textContent=optionData[1]; direction.append(option);
    });
    direction.value=cls.direction;
    directionLabel.append(direction);
    fields.append(nameLabel,timeLabel,daysLabel,directionLabel);
    row.append(fields);
    const dates= document.createElement('small');
    dates.className='import-class-dates';
    dates.textContent=formatImportedDates(cls);
    if (dates.textContent) row.append(dates);
    list.append(row);
  });
  const addButton = document.createElement('button');
  addButton.type = 'button';
  addButton.className = 'button button-purple import-add-button';
  addButton.textContent = 'Add selected classes';
  addButton.addEventListener('click',()=>{
    let added=0, skipped=0, invalid=0;
    for (const row of list.querySelectorAll('.import-class-row')) {
      const checkbox=row.querySelector('.import-selected');
      if (!checkbox.checked) { skipped++; continue; }
      const name=row.querySelector('.import-class-name').value.trim();
      const time=row.querySelector('.import-class-time').value;
      const dayText=row.querySelector('.import-class-days').value;
      const days=parseAlbertDays(dayText);
      if (!name || !time || !days.length) { invalid++; continue; }
      const source=classes[Number(row.dataset.index)];
      const duplicate=data.classes.some(existing=>existing.name.toLowerCase()===name.toLowerCase() && existing.time===time && existing.direction===row.querySelector('.import-class-direction').value && JSON.stringify([...existing.days].sort())===JSON.stringify([...days].sort()) && (existing.startDate||'')===(source.startDate||'') && (existing.endDate||'')===(source.endDate||''));
      if (duplicate) { skipped++; continue; }
      data.classes.push({id:crypto.randomUUID(),name,days,time,direction:row.querySelector('.import-class-direction').value,startDate:source.startDate,endDate:source.endDate});
      added++;
    }
    statusNode.textContent=added + ' class' + (added===1?'':'es') + ' added.' + (invalid ? ' ' + invalid + ' row' + (invalid===1?'':'s') + ' need a valid name, time, and day(s).' : '') + (skipped ? ' ' + skipped + ' skipped or already saved.' : '');
    if (added) saveData();
  });
  box.append(heading,list,addButton);
  statusNode.replaceChildren(box);
}

function timeButtons(times, statusNode) {
  const box = document.createElement('div');
  box.className = 'detected-times';
  const label = document.createElement('span');
  label.textContent = 'Found ' + times.length + ' clock times. Tap a class start time, then enter its name and day(s) above.';
  const timeList = document.createElement('div');
  for (const time of times) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'time-pill detected';
    button.dataset.time = time;
    button.textContent = time;
    button.addEventListener('click', () => {
      document.getElementById('classTime').value = time;
      document.getElementById('className').focus();
    });
    timeList.append(button);
  }
  box.append(label, timeList);
  statusNode.replaceChildren(box);
}

async function imageCanvas(file) {
  const url = URL.createObjectURL(file);
  return new Promise((resolve,reject)=>{
    const image = new Image();
    image.onload=()=>{
      try {
        const canvas=document.createElement('canvas');
        canvas.width=image.naturalWidth;
        canvas.height=image.naturalHeight;
        const context=canvas.getContext('2d');
        if (!context) throw new Error('The browser could not create an image canvas.');
        context.drawImage(image,0,0);
        URL.revokeObjectURL(url);
        resolve(canvas);
      } catch(error) {
        URL.revokeObjectURL(url);
        reject(error);
      }
    };
    image.onerror=()=>{
      URL.revokeObjectURL(url);
      reject(new Error('This image format could not be opened. Save the screenshot as PNG or JPEG and try again.'));
    };
    image.src=url;
  });
}

async function readUpload(file, statusNode) {
  if (!file) return;
  statusNode.textContent = 'Reading the file…';
  try {
    const isIcs = /\.ics$/i.test(file.name) || /text\/calendar|application\/ics/i.test(file.type);
    if (isIcs) {
      const classes=parseIcsEvents(await file.text());
      if (!classes.length) {
        statusNode.textContent='No supported class events were found in this .ics file. Export a calendar containing timed weekly classes, not all-day events.';
        return;
      }
      renderImportReview(classes,statusNode);
      return;
    }
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const { createWorker } = await import('https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.esm.min.js');
    const worker = await createWorker('eng');
    const pages = [];
    let recognizedText = '';
    try {
      if (isPdf) {
        const pdfjs = await import('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.min.mjs');
        pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.worker.min.mjs';
        const pdf = await pdfjs.getDocument({data:await file.arrayBuffer()}).promise;
        for (let pageNumber=1; pageNumber<=pdf.numPages; pageNumber++) {
          statusNode.textContent='Reading schedule page ' + pageNumber + ' of ' + pdf.numPages + '…';
          const page=await pdf.getPage(pageNumber);
          const viewport=page.getViewport({scale:2});
          const canvas=document.createElement('canvas');
          canvas.width=Math.ceil(viewport.width); canvas.height=Math.ceil(viewport.height);
          await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
          const result=await recognizeWithLayout(worker,canvas);
          recognizedText+=' ' + result.data.text;
          pages.push({canvas,words:ocrWords(result.data)});
        }
      } else {
        const canvas=await imageCanvas(file);
        const result=await recognizeWithLayout(worker,canvas);
        recognizedText=result.data.text;
        pages.push({canvas,words:ocrWords(result.data)});
      }
    } finally {
      await worker.terminate();
    }
    const parsed=pages.flatMap(page=>parseAlbertTable(page.words,page.canvas));
    if (parsed.length) {
      renderImportReview(parsed,statusNode);
      return;
    }
    const times=extractClockTimes(recognizedText);
    if (times.length) {
      timeButtons(times,statusNode);
      return;
    }
    statusNode.textContent='No class rows or clock times were recognized. Upload a clear screenshot or PDF of the Albert schedule table, or enter classes manually.';
  } catch (error) {
    console.warn(error);
    statusNode.textContent='Could not read that file: ' + (error?.message || String(error)) + '. Try a PNG/JPEG screenshot or PDF; if it repeats, share this message.';
  }
}
document.getElementById('classFile').addEventListener('change', e => readUpload(e.target.files[0],document.getElementById('classImportStatus')));
for (const [inputId, previewId] of [['classFile','classPreview']]) {
  document.getElementById(inputId).addEventListener('change', e => {
    const file = e.target.files[0], preview = document.getElementById(previewId);
    preview.replaceChildren();
    if (!file) return;
    const url = URL.createObjectURL(file);
    const link = document.createElement('a'); link.href=url; link.target='_blank'; link.rel='noopener'; link.textContent=`Open ${file.name} to check the original schedule`;
    preview.append(link);
    if (file.type.startsWith('image/')) { const image=document.createElement('img'); image.src=url; image.alt='Uploaded schedule preview'; preview.append(image); }
  });
}
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); deferredInstall = event; document.getElementById('installButton').hidden = false; });
document.getElementById('installButton').addEventListener('click', async () => { if (!deferredInstall) return; deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall = null; });
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(()=>{});
render(); void restoreCampusGeofence(); void syncNativeReminders(); setInterval(checkReminders,15000); checkReminders();


// Show a brief animated startup screen, then reveal the app.
const startupSplash=document.getElementById("startupSplash");
if(startupSplash){
  const dismissStartupSplash=()=>window.setTimeout(()=>{
    startupSplash.classList.add("is-leaving");
    window.setTimeout(()=>startupSplash.remove(),360);
  },950);
  if(document.readyState==="complete")dismissStartupSplash();
  else window.addEventListener("load",dismissStartupSplash,{once:true});
}
