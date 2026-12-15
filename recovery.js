/* Private, user-initiated transfer between Safari and the Home Screen app. */
let recoveryPanelOpen = false;
let tripPollingStarted = false;
function startTripPolling() {
  if (!tripPollingStarted) { tripPollingStarted = true; pollRemote(); }
}
function closeRecoveryPanel() {
  recoveryPanelOpen = false;
  render(trip() ? 6 : 0);
}
function showTripRestore() {
  recoveryPanelOpen = true;
  $('main').innerHTML = card('還原旅行',
    '<p>貼上從原裝置複製的私人還原碼，或旅伴提供的邀請連結。</p>' +
    '<label>還原碼或邀請連結<textarea id="restore-input" rows="4" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="在此貼上"></textarea></label>' +
    '<button type="button" id="restore-submit">從雲端還原</button> <button type="button" onclick="closeRecoveryPanel()">返回</button>' +
    '<p id="restore-status" role="status"></p>');
  $('restore-submit').onclick = restoreTripFromCode;
}
function parseTripRecovery(value) {
  const input = value.trim();
  let id, token;
  if (input.startsWith('TJ1.')) {
    const encoded = input.slice(4);
    if (!/^[A-Za-z0-9_-]+$/.test(encoded)) throw Error('還原碼格式不正確。');
    try {
      const data = JSON.parse(atob(encoded.replace(/-/g,'+').replace(/_/g,'/')));
      id = data.id; token = data.token;
    } catch { throw Error('還原碼格式不正確。'); }
  } else {
    let url;
    try { url = new URL(input); } catch { throw Error('請貼上完整的還原碼或邀請連結。'); }
    if (url.origin !== location.origin || ![location.pathname.replace(/index\.html$/,''), location.pathname.replace(/index\.html$/,'') + 'index.html'].includes(url.pathname)) {
      throw Error('請使用這個旅遊日誌的邀請連結。');
    }
    id = url.searchParams.get('trip'); token = url.searchParams.get('key');
  }
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id) ||
      typeof token !== 'string' || !/^[A-Za-z0-9_-]{64,256}$/.test(token)) {
    throw Error('還原碼或邀請連結格式不正確。');
  }
  return {id, token};
}
function makeTripRecoveryCode(id, token) {
  return 'TJ1.' + btoa(JSON.stringify({id,token})).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
}
async function restoreTripFromCode() {
  const status = $('restore-status'), button = $('restore-submit');
  if (!status || !button) return;
  let parsed;
  try { parsed = parseTripRecovery($('restore-input').value); }
  catch (e) { status.textContent = e.message; return; }
  button.disabled = true; status.textContent = '正在確認權限並讀取雲端旅行…';
  try {
    const {data,error} = await rpc('read_trip',{p_trip_id:parsed.id,p_access_token:parsed.token});
    if (error || !data?.payload || data.payload.id !== parsed.id) throw Error('無法讀取旅行，請確認還原碼、連結及網路。');
    let t = db.trips.find(x => x.id === parsed.id);
    if (!t) {
      t = {...data.payload};
      if (!data.is_owner) t._shared = true;
      db.trips.push(t);
    }
    if (data.is_owner) {
      t._ownerToken = parsed.token;
      if (data.invite_token) t._inviteToken = data.invite_token;
      delete t._accessToken; delete t._shared;
    } else if (!t._ownerToken) {
      t._accessToken = parsed.token; t._shared = true;
    }
    unhideTripForDevice(parsed.id);
    db.active = parsed.id;
    localStorage.setItem('travel-v2',JSON.stringify(db));
    recoveryPanelOpen = false;
    remoteReady = true;
    suppressSync = true;
    try { render(0); } finally { suppressSync = false; }
    startTripPolling();
  } catch (e) {
    status.textContent = e.message || '還原失敗，請確認網路後重試。';
    button.disabled = false;
  }
}
async function showTripRecoveryCode() {
  const t = trip();
  if (!t) return;
  recoveryPanelOpen = true;
  $('main').innerHTML = card('私人還原碼',
    '<p>將這趟旅行帶到自己的主畫面版。還原碼含有旅行存取權限，請勿傳給他人。</p>' +
    '<p id="recovery-code-status" role="status">正在確認雲端資料…</p>' +
    '<label>私人還原碼<textarea id="recovery-code" rows="4" readonly autocapitalize="off" spellcheck="false"></textarea></label>' +
    '<button type="button" id="copy-recovery" disabled>複製還原碼</button> <button type="button" onclick="closeRecoveryPanel()">返回</button>');
  const status = $('recovery-code-status');
  try {
    if (!remoteReady || !accessToken(t)) throw Error('尚未連上雲端，請確認網路並重新整理。');
    const until = Date.now() + 8000;
    while (saveInFlight && Date.now() < until) await new Promise(r => setTimeout(r,100));
    if (saveInFlight) throw Error('資料仍在同步，請稍後再試。');
    if (localRevision !== syncedRevision) {
      clearTimeout(syncTimer); syncTimer = null;
      await flushSync();
      if (saveInFlight || localRevision !== syncedRevision || syncTimer) throw Error('資料尚未同步完成，請稍後再試。');
    }
    const token = accessToken(t);
    const {data,error} = await rpc('read_trip',{p_trip_id:t.id,p_access_token:token});
    if (error || !data?.payload) throw Error('無法確認雲端旅行，請稍後再試。');
    const field = $('recovery-code'), copy = $('copy-recovery');
    if (!field || !copy) return;
    field.value = makeTripRecoveryCode(t.id,token);
    status.textContent = '已確認雲端旅行。請在自己的主畫面版選「還原旅行」貼上。';
    copy.disabled = false;
    copy.onclick = async () => {
      try { await navigator.clipboard.writeText(field.value); status.textContent = '已複製私人還原碼。'; }
      catch { field.focus(); field.select(); status.textContent = '請長按還原碼並選擇複製。'; }
    };
  } catch (e) { if (status) status.textContent = e.message || '無法取得還原碼。'; }
}
