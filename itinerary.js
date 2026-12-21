/* Daily itinerary cards and editor. The event fields remain part of the shared trip. */
function itineraryEventsForDate(t, date) {
  return t.events.filter(e => e.date === date).map((e, index) => ({e, index}))
    .sort((a, b) => {
      const ar = Number.isFinite(a.e.itineraryOrder), br = Number.isFinite(b.e.itineraryOrder);
      if (ar && br) return a.e.itineraryOrder - b.e.itineraryOrder || a.index - b.index;
      if (ar !== br) return ar ? -1 : 1;
      return (a.e.time || '99').localeCompare(b.e.time || '99') || a.index - b.index;
    }).map(x => x.e);
}
function itineraryDateLabel(date) {
  const d = new Date(date + 'T12:00:00');
  if (Number.isNaN(d.getTime())) return date || '日期未定';
  return date.replaceAll('-', '/') + ' · 週' + '日一二三四五六'[d.getDay()];
}
const itineraryFilters = new Map();
function setItineraryDate(value) {
  const t = trip();
  if (t) { itineraryFilters.set(t.id,value); render(0); }
}
function renderItinerary(t) {
  const dates = [...new Set(t.events.map(e => e.date).filter(Boolean))].sort();
  for (const h of tripHotels(t)) {
    const start=Date.parse(h.checkIn+'T00:00:00Z'), end=Date.parse(h.checkOut+'T00:00:00Z');
    for(let n=start;n<=end && n<start+366*86400000;n+=86400000) {
      const date=new Date(n).toISOString().slice(0,10);
      if(!dates.includes(date)) dates.push(date);
    }
  }
  dates.sort();
  if (!dates.length && t.start) dates.push(t.start);
  let html = '<section class="itinerary"><div class="itinerary-heading"><h2>每日行程</h2>' +
    '<button type="button" class="itinerary-add" data-it-action="add">＋ 新增行程</button></div>';

  const selected = itineraryFilters.get(t.id) || dates[0] || 'all';
  const filter = selected === 'all' || dates.includes(selected) ? selected : dates[0] || 'all';
  const dateLabel = date => {
    const day = Math.round((Date.parse(date + 'T00:00:00Z') - Date.parse((t.start || '') + 'T00:00:00Z')) / 86400000);
    return (Number.isFinite(day) && day >= 0 ? 'Day ' + (day + 1) + ' · ' : '') + itineraryDateLabel(date);
  };
  if (dates.length) html += '<label class="itinerary-filter">選擇天數<select aria-label="選擇行程天數" onchange="setItineraryDate(this.value)">' +
    '<option value="all"' + (filter === 'all' ? ' selected' : '') + '>全部天數</option>' +
    dates.map(d => '<option value="' + esc(d) + '"' + (filter === d ? ' selected' : '') + '>' + esc(dateLabel(d)) + '</option>').join('') + '</select></label>';
  if (!dates.length) html += '<p class="itinerary-empty">還沒有行程，新增一筆開始安排。</p>';
  for (const date of dates.filter(d => filter === 'all' || d === filter)) {
    const events = itineraryEventsForDate(t, date);
    html += '<section class="itinerary-day"><div class="itinerary-day-heading"><h3>' + esc(itineraryDateLabel(date)) +
      '</h3><button type="button" class="itinerary-day-add" data-it-action="add-day" data-date="' + esc(date) + '">＋</button></div>';
    const stays=hotelOnDate(t,date);
    const checkouts=tripHotels(t).filter(h=>h.checkOut===date);
    for(const h of stays) html += '<div class="itinerary-hotel">🏨 '+(h.checkIn===date?'入住':'住宿')+' · '+esc(h.name)+
      (h.note?'<small class="lodging-note">'+esc(h.note)+'</small>':'')+'</div>';
    for(const h of checkouts) html += '<div class="itinerary-checkout">退房 · '+esc(h.name)+'</div>';
    if (!events.length) html += '<p class="itinerary-empty">當天尚無行程</p>';
    events.forEach((e, i) => {
      const details = [e.transport, e.duration ? '停留 ' + e.duration : ''].filter(Boolean).join(' · ');
      html += '<div class="itinerary-row"><time class="itinerary-time">' + esc(e.time || '未定') + '</time>' +
        '<button type="button" class="itinerary-card' + (e.done ? ' itinerary-done' : '') + '" data-it-action="edit" data-id="' + esc(e.id) + '">' +
        '<span class="itinerary-name">' + esc(e.name) + '</span>' +
        (e.note ? '<span class="itinerary-note">' + esc(e.note) + '</span>' : '') +
        (details ? '<span class="itinerary-detail">' + esc(details) + '</span>' : '') +
        (e.done ? '<span class="itinerary-detail">✓ 已完成</span>' : '') + '</button>' +
        '<div class="itinerary-arrows"><button type="button" aria-label="將 ' + esc(e.name) + ' 往上移" data-it-action="up" data-id="' + esc(e.id) + '"' + (i === 0 ? ' disabled' : '') + '>▲</button>' +
        '<button type="button" aria-label="將 ' + esc(e.name) + ' 往下移" data-it-action="down" data-id="' + esc(e.id) + '"' + (i === events.length - 1 ? ' disabled' : '') + '>▼</button></div></div>';
    });
    html += '</section>';
  }
  return html + '</section>';
}
function setItineraryOrder(events) {
  events.forEach((e, i) => { e.itineraryOrder = i; });
}
function moveItineraryEvent(id, delta) {
  const t = trip(), e = t?.events.find(x => x.id === id);
  if (!e) return;
  const events = itineraryEventsForDate(t, e.date), index = events.findIndex(x => x.id === id), target = index + delta;
  if (target < 0 || target >= events.length) return;
  [events[index], events[target]] = [events[target], events[index]];
  setItineraryOrder(events);
  persist();
  render(0);
  const row = [...document.querySelectorAll('[data-it-action="edit"]')].find(x => x.dataset.id === id);
  row?.focus({preventScroll:true});
}
function placeItineraryEvent(t, event, previous) {
  const samePosition = previous && previous.date === event.date && previous.time === event.time;
  const index = t.events.findIndex(x => x.id === event.id);
  if (index >= 0) t.events[index] = event; else t.events.push(event);
  if (samePosition) return;
  const others = itineraryEventsForDate(t, event.date).filter(x => x.id !== event.id);
  const next = others.findIndex(x => (x.time || '99').localeCompare(event.time || '99') > 0);
  others.splice(next < 0 ? others.length : next, 0, event);
  setItineraryOrder(others);
}
function openItineraryEditor(id, date) {
  const t = trip();
  if (!t || document.querySelector('.itinerary-dialog[open]')) return;
  const existing = id ? t.events.find(e => e.id === id) : null;
  if (id && !existing) return;
  const e = existing || {date:date || t.start || '', time:'', name:'', note:'', transport:'', duration:''};
  const dialog = document.createElement('dialog');
  dialog.className = 'itinerary-dialog';
  dialog.setAttribute('aria-labelledby', 'itinerary-dialog-title');
  const transports = ['步行','地鐵／鐵路','巴士','電車','計程車','自駕','飛機','渡輪','其他'];
  if (e.transport && !transports.includes(e.transport)) transports.push(e.transport);
  dialog.innerHTML = '<form class="itinerary-form"><h2 id="itinerary-dialog-title">' + (existing ? '編輯行程' : '新增行程') + '</h2>' +
    '<label>日期<input name="date" type="date" required value="' + esc(e.date) + '"></label>' +
    '<label>時間<input name="time" type="time" value="' + esc(e.time) + '"></label>' +
    '<label>景點／行程<input name="name" required maxlength="200" value="' + esc(e.name) + '" placeholder="輸入景點或活動"></label>' +
    '<label>交通方式<select name="transport"><option value="">（未選）</option>' + transports.map(v =>
      '<option value="' + esc(v) + '"' + (v === e.transport ? ' selected' : '') + '>' + esc(v) + '</option>').join('') + '</select></label>' +
    '<label>預計停留時間<input name="duration" value="' + esc(e.duration || '') + '" placeholder="例如 30 分鐘"></label>' +
    '<label>備註<textarea name="note" rows="3" placeholder="例如推薦餐點">' + esc(e.note) + '</textarea></label>' +
    (existing ? '<label class="itinerary-check"><input name="done" type="checkbox"' + (e.done ? ' checked' : '') + '> 已完成</label>' +
      '<a class="itinerary-map" href="' + map(e.name) + '" target="_blank" rel="noopener">查看地圖</a>' : '') +
    '<div class="itinerary-form-actions"><button type="button" data-close>取消</button>' +
    (existing ? '<button type="button" data-delete>刪除</button>' : '') + '<button type="submit" class="itinerary-save">儲存</button></div></form>';
  const form = dialog.querySelector('form');
  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  const remove = dialog.querySelector('[data-delete]');
  if (remove) remove.onclick = () => {
    if (!confirm('刪除此行程？')) return;
    t.events = t.events.filter(x => x.id !== id);
    persist(); dialog.close(); render(0);
  };
  form.onsubmit = event => {
    event.preventDefault();
    const values = new FormData(form), name = String(values.get('name') || '').trim();
    if (!name) { form.elements.name.setCustomValidity('請輸入景點或行程'); form.elements.name.reportValidity(); return; }
    const updated = {...e, id:id || uid(), date:values.get('date'), time:values.get('time'),
      name, transport:values.get('transport'), duration:String(values.get('duration') || '').trim(),
      note:String(values.get('note') || '').trim(), done:values.has('done')};
    placeItineraryEvent(t, updated, existing);
    persist(); dialog.close(); render(0);
  };
  form.elements.name.oninput = () => form.elements.name.setCustomValidity('');
  dialog.addEventListener('close', () => dialog.remove(), {once:true});
  document.body.append(dialog);
  dialog.showModal();
}
document.addEventListener('click', event => {
  const button = event.target.closest('[data-it-action]');
  if (!button || button.disabled) return;
  const {itAction, id, date} = button.dataset;
  if (itAction === 'up' || itAction === 'down') moveItineraryEvent(id, itAction === 'up' ? -1 : 1);
  else openItineraryEditor(itAction === 'edit' ? id : null, date);
});

