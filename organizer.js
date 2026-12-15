/* Reversible, device-local trip list organization. No cloud records are deleted. */
function hiddenTripIds() {
  try {
    const value = JSON.parse(localStorage.getItem('travel-hidden-v1') || '[]');
    return new Set(Array.isArray(value) ? value.filter(x => typeof x === 'string') : []);
  } catch { return new Set(); }
}
function saveHiddenTripIds(ids) {
  localStorage.setItem('travel-hidden-v1', JSON.stringify([...ids]));
}
function tripDisplayName(name) {
  const text = String(name || '').trim().replace(/\s+/g,' ');
  return text === '2027 香港澳門' ? '香港澳門' : text;
}
function uniqueDeviceTrips() {
  const seen = new Set();
  return db.trips.filter(t => {
    if (!t || !t.id || seen.has(t.id)) return false;
    seen.add(t.id); return true;
  });
}
function visibleTrips() {
  const hidden = hiddenTripIds();
  return uniqueDeviceTrips().filter(t => !hidden.has(t.id));
}
function unhideTripForDevice(id) {
  const hidden = hiddenTripIds();
  if (hidden.delete(id)) saveHiddenTripIds(hidden);
}
function showTripOrganizer() {
  recoveryPanelOpen = true;
  const all = uniqueDeviceTrips(), hidden = hiddenTripIds();
  const groups = new Map();
  for (const t of all) {
    const name = tripDisplayName(t.name);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(t);
  }
  $('main').innerHTML = card('同名旅行整理',
    '<p>請核對日期與行程，確認要刪除的旅行。隱藏只影響此裝置，雲端資料和旅伴連結會保留。</p>' +
    '<div id="trip-organizer-list"></div><button type="button" onclick="closeRecoveryPanel()">返回設定</button>');
  const host = $('trip-organizer-list');
  let shown = 0;
  for (const [name, trips] of groups) {
    if (trips.length < 2 && !trips.some(t => hidden.has(t.id))) continue;
    shown++;
    const section = document.createElement('article');
    const title = document.createElement('h2'); title.textContent = name || '未命名旅行'; section.append(title);
    const visibleCount = trips.filter(t => !hidden.has(t.id)).length;
    trips.forEach((t, index) => {
      const row = document.createElement('div'); row.className = 'event';
      const info = document.createElement('p');
      info.textContent = '第 ' + (index + 1) + ' 筆 · ' + (t.start || '日期未定') + ' ～ ' +
        (t.end || '日期未定') + ' · ' + (t.n || 0) + ' 人 · ' +
        (t.events?.length || 0) + ' 項行程 · ' + (hidden.has(t.id) ? '已隱藏' : '顯示中') +
        (t._ownerToken ? ' · 建立者' : ' · 旅伴') +
        (t.events?.length ? ' · ' + t.events.slice(0,3).map(e => e.name).filter(Boolean).join('、') : '');
      row.append(info);
      const button = document.createElement('button'); button.type = 'button';
      if (hidden.has(t.id)) {
        button.textContent = '恢復顯示';
        button.onclick = () => { unhideTripForDevice(t.id); showTripOrganizer(); };
      } else if (visibleCount > 1) {
        button.textContent = '隱藏這一筆';
        button.onclick = () => hideDuplicateTrip(t.id);
      } else {
        button.textContent = '保留顯示中'; button.disabled = true;
      }
      row.append(button);
      if (t._ownerToken && visibleCount >= 1 && (hidden.has(t.id) || visibleCount > 1)) {
        const remove = document.createElement('button'); remove.type = 'button';
        remove.textContent = '刪除這一筆'; remove.style.marginLeft = '8px';
        remove.onclick = () => deleteDuplicateTrip(t.id, remove);
        row.append(remove);
      }
      section.append(row);
    });
    host.append(section);
  }
  if (!shown) {
    const p = document.createElement('p'); p.textContent = '目前沒有同名旅行或已隱藏的旅行。'; host.append(p);
  }
}
function hideDuplicateTrip(id) {
  const trips = visibleTrips(), target = trips.find(t => t.id === id);
  if (!target) return;
  const other = trips.find(t => t.id !== id && tripDisplayName(t.name) === tripDisplayName(target.name));
  if (!other) return;
  const hidden = hiddenTripIds(); hidden.add(id); saveHiddenTripIds(hidden);
  if (db.active === id) {
    db.active = other.id;
    localStorage.setItem('travel-v2', JSON.stringify(db));
  }
  showTripOrganizer();
}

function tripOptionLabel(t) {
  const matches = visibleTrips().filter(x => tripDisplayName(x.name) === tripDisplayName(t.name));
  if (matches.length < 2) return tripDisplayName(t.name);
  return tripDisplayName(t.name) + ' · ' + (t.start || '日期未定') + ' · 第 ' +
    (matches.findIndex(x => x.id === t.id) + 1) + ' 筆';
}
async function deleteDuplicateTrip(id, button) {
  const all = uniqueDeviceTrips(), target = all.find(t => t.id === id);
  if (!target?._ownerToken) return alert('只有旅行建立者可以刪除雲端資料。');
  const remaining = visibleTrips().filter(t => t.id !== id &&
    tripDisplayName(t.name) === tripDisplayName(target.name));
  if (!remaining.length) return alert('請至少保留一筆同名旅行。');
  if (!remoteReady || saveInFlight || syncTimer || localRevision !== syncedRevision)
    return alert('目前仍在同步，請稍後再刪除。');
  if (!confirm('永久刪除「' + tripDisplayName(target.name) + '」' +
    '\n' + (target.start || '日期未定') + ' ～ ' + (target.end || '日期未定') +
    '\n此筆的行程、分帳、照片及心得將從雲端刪除，旅伴也無法再開啟。確定刪除？')) return;
  button.disabled = true;
  try {
    if (!window.deleteJournalTrip) throw Error('服務尚未載入，請重新整理。');
    const result = await window.deleteJournalTrip(target);
    if (!result?.ok) throw Error('雲端尚未確認刪除，請重新整理後確認。');
    db.trips = db.trips.filter(t => t.id !== id);
    if (db.active === id) db.active = remaining[0].id;
    const hidden = hiddenTripIds(); hidden.delete(id); saveHiddenTripIds(hidden);
    localStorage.setItem('travel-v2', JSON.stringify(db));
    recoveryPanelOpen = false; suppressSync = true;
    try { render(6); } finally { suppressSync = false; }
    if (result.cleanup === false) alert('旅行已刪除，部分照片檔案清理未完成。');
  } catch (e) {
    button.disabled = false;
    alert(e.message || '刪除狀態未確認，請先重新整理確認。');
  }
}
