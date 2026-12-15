/* Weather uses Open-Meteo forecast and geocoding APIs. */
(function () {
  'use strict';
  const presets = [
    {name:'香港', lat:22.3193, lon:114.1694},
    {name:'澳門', lat:22.1987, lon:113.5439},
    {name:'台北', lat:25.0330, lon:121.5654},
    {name:'新北', lat:25.0120, lon:121.4657},
    {name:'桃園', lat:24.9937, lon:121.3010},
    {name:'台中', lat:24.1618, lon:120.6469},
    {name:'台南', lat:22.9929, lon:120.1880},
    {name:'高雄', lat:22.6273, lon:120.3014},
    {name:'東京', lat:35.6762, lon:139.6503}
  ];
  const $w = id => document.getElementById(id);
  const panel = $w('weather-panel');
  let activeId = null, locationKey = '', gpsLocation = null, requestId = 0, searchId = 0, lastFetch = 0;
  const cache = new Map();
  function valid(loc) {
    return loc && typeof loc.name === 'string' && loc.name.length > 0 &&
      Number.isFinite(loc.lat) && Math.abs(loc.lat) <= 90 &&
      Number.isFinite(loc.lon) && Math.abs(loc.lon) <= 180;
  }
  function suggested(t) {
    if (valid(t.weatherLocation)) return t.weatherLocation;
    const name = String(t.name || '').replace(/臺/g, '台');
    return presets.find(p => name.includes(p.name)) ||
      (/香港|hong.?kong/i.test(name) ? presets[0] : /澳門|macau|macao/i.test(name) ? presets[1] : null);
  }
  function condition(code, day) {
    if (code === 0) return [day ? '☀️' : '🌙', '晴朗'];
    if (code === 1 || code === 2) return [day ? '🌤️' : '🌙', '晴時多雲'];
    if (code === 3) return ['☁️','陰天'];
    if ([45,48].includes(code)) return ['🌫️','有霧'];
    if ([51,53,55,56,57].includes(code)) return ['🌦️','毛毛雨'];
    if ([61,63,65,66,67].includes(code)) return ['🌧️','下雨'];
    if ([71,73,75,77,85,86].includes(code)) return ['❄️','下雪'];
    if ([80,81,82].includes(code)) return ['🌦️','陣雨'];
    if ([95,96,99].includes(code)) return ['⛈️','雷雨'];
    return ['🌡️','天氣未知'];
  }
  function el(tag, text, cls) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  }
  function degree(n) { return Number.isFinite(n) ? Math.round(n) + '°' : '—'; }
  function dateLabel(s) {
    const d = new Date(s + 'T12:00:00Z');
    return Number.isNaN(d.getTime()) ? s : new Intl.DateTimeFormat('zh-TW', {
      month:'numeric', day:'numeric', weekday:'short', timeZone:'UTC'
    }).format(d);
  }
  function renderForecast(data, loc) {
    const c = data.current, d = data.daily;
    if (!c || !d || !Array.isArray(d.time)) throw Error('天氣資料格式錯誤');
    const [icon, desc] = condition(c.weather_code, c.is_day === 1);
    const current = $w('weather-current');
    current.replaceChildren(el('div', icon, 'weather-icon'), el('div', null, 'weather-reading'));
    current.lastChild.append(el('strong', loc.name + '　' + degree(c.temperature_2m) + 'C'),
      el('div', desc + ' · 體感 ' + degree(c.apparent_temperature) + 'C', 'weather-muted'));
    const forecast = $w('weather-forecast');
    forecast.replaceChildren();
    d.time.slice(0,3).forEach((date, i) => {
      const [symbol, label] = condition(d.weather_code?.[i], true);
      const row = el('div', null, 'weather-day');
      row.append(el('small', i === 0 ? '今天' : dateLabel(date)),
        el('span', symbol + ' ' + label),
        el('small', degree(d.temperature_2m_min?.[i]) + ' ～ ' + degree(d.temperature_2m_max?.[i]) +
          (Number.isFinite(d.precipitation_probability_max?.[i]) ? ' · 降雨 ' + d.precipitation_probability_max[i] + '%' : '')));
      forecast.append(row);
    });
    const time = typeof c.time === 'string' ? c.time.slice(11,16) : '';
    $w('weather-status').textContent = (time ? '當地 ' + time + ' 預報 · ' : '') + '資料來源 Open-Meteo';
  }
  async function fetchWeather(loc, force) {
    const id = ++requestId, key = loc.lat + ',' + loc.lon;
    const saved = cache.get(key);
    $w('weather-current').textContent = '載入天氣中…';
    $w('weather-forecast').replaceChildren();
    $w('weather-status').textContent = loc.name;
    try {
      let data;
      if (!force && saved && Date.now() - saved.time < 600000) data = saved.data;
      else {
        const params = new URLSearchParams({
          latitude:loc.lat, longitude:loc.lon,
          current:'temperature_2m,apparent_temperature,weather_code,is_day',
          daily:'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
          timezone:'auto', forecast_days:'3'
        });
        const response = await fetch('https://api.open-meteo.com/v1/forecast?' + params,
          {signal:AbortSignal.timeout(15000)});
        if (!response.ok) throw Error('天氣服務暫時無法使用');
        data = await response.json();
        cache.set(key, {data, time:Date.now()});
      }
      if (id !== requestId) return;
      renderForecast(data, loc);
      lastFetch = Date.now();
    } catch (e) {
      if (id !== requestId) return;
      $w('weather-current').textContent = loc.name + ' · 暫時無法取得天氣';
      $w('weather-status').textContent = '請確認網路後按重新整理。';
    }
  }
  function update(t) {
    if (!t) {
      panel.hidden = true; activeId = null; locationKey = ''; gpsLocation = null; ++requestId; ++searchId;
      return;
    }
    panel.hidden = false;
    if (activeId !== t.id) {
      activeId = t.id; gpsLocation = null; locationKey = ''; ++searchId;
      $w('weather-options').open = false;
      $w('weather-results').replaceChildren();
      $w('weather-search').value = '';
      $w('weather-message').textContent = '';
    }
    const loc = gpsLocation || suggested(t);
    const key = loc ? loc.name + ':' + loc.lat + ',' + loc.lon : 'none';
    if (key === locationKey) return;
    locationKey = key;
    if (loc) fetchWeather(loc, false);
    else {
      ++requestId;
      $w('weather-current').textContent = '請選擇旅程城市以查看天氣';
      $w('weather-forecast').replaceChildren();
      $w('weather-status').textContent = '';
    }
  }
  function choose(loc) {
    const t = trip();
    if (!t || !valid(loc)) return;
    gpsLocation = null;
    t.weatherLocation = {name:loc.name, lat:loc.lat, lon:loc.lon};
    persist();
    ++searchId;
    $w('weather-options').open = false;
    $w('weather-results').replaceChildren();
    $w('weather-message').textContent = '';
    locationKey = '';
    update(t);
  }
  const presetBox = $w('weather-presets');
  presets.forEach(loc => {
    const b = el('button', loc.name);
    b.type = 'button'; b.addEventListener('click', () => choose(loc)); presetBox.append(b);
  });
  $w('weather-form').addEventListener('submit', async e => {
    e.preventDefault();
    const name = $w('weather-search').value.trim(), id = ++searchId;
    if (name.length < 2) { $w('weather-message').textContent = '請輸入至少兩個字元的城市名稱。'; return; }
    $w('weather-message').textContent = '搜尋中…';
    $w('weather-results').replaceChildren();
    try {
      const q = new URLSearchParams({name, count:'8', language:'zh', format:'json'});
      const r = await fetch('https://geocoding-api.open-meteo.com/v1/search?' + q,
        {signal:AbortSignal.timeout(15000)});
      if (!r.ok) throw Error();
      const data = await r.json();
      if (id !== searchId) return;
      const rows = (data.results || []).filter(x => Number.isFinite(x.latitude) && Number.isFinite(x.longitude));
      $w('weather-message').textContent = rows.length ? '請選擇城市' : '找不到城市，請試英文名稱。';
      rows.forEach(x => {
        const label = [...new Set([x.name,x.admin1,x.country].filter(Boolean))].join(' · ');
        const b = el('button', label);
        b.type = 'button'; b.addEventListener('click', () => choose({name:label,lat:x.latitude,lon:x.longitude}));
        $w('weather-results').append(b);
      });
    } catch {
      if (id === searchId) $w('weather-message').textContent = '搜尋失敗，請確認網路後再試。';
    }
  });
  $w('weather-gps').addEventListener('click', () => {
    if (!navigator.geolocation) { $w('weather-message').textContent = '此裝置無法使用定位。'; return; }
    const id = ++searchId, tripId = activeId;
    $w('weather-message').textContent = '等待定位授權…';
    navigator.geolocation.getCurrentPosition(pos => {
      if (id !== searchId || tripId !== activeId) return;
      gpsLocation = {name:'目前位置', lat:Math.round(pos.coords.latitude * 100) / 100,
        lon:Math.round(pos.coords.longitude * 100) / 100};
      $w('weather-options').open = false;
      $w('weather-message').textContent = '';
      locationKey = ''; update(trip());
    }, () => {
      if (id === searchId) $w('weather-message').textContent = '無法取得定位，請確認瀏覽器定位權限，或直接選城市。';
    }, {enableHighAccuracy:false, timeout:12000, maximumAge:300000});
  });
  $w('weather-refresh').addEventListener('click', () => {
    const t = trip(), loc = t && (gpsLocation || suggested(t));
    if (loc) fetchWeather(loc, true);
    else $w('weather-options').open = true;
  });
  $w('weather-reset').addEventListener('click', () => {
    gpsLocation = null; locationKey = ''; ++searchId;
    $w('weather-options').open = false; update(trip());
  });
  setInterval(() => {
    if (document.hidden || Date.now() - lastFetch < 900000) return;
    const t = trip(), loc = t && (gpsLocation || suggested(t));
    if (loc) fetchWeather(loc, false);
  }, 900000);
  window.updateWeather = update;
  update(trip());
})();
