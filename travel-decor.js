/* Small, original line illustrations for the travel notebook. */
(function () {
  const glyphs = {
    '行程': '<rect x="5" y="6" width="18" height="18" rx="3"/><path d="M5 11h18M10 4v5m8-5v5m-9 7 2 2 5-5"/>',
    '美食': '<path d="M7 5v8q0 3 3 3t3-3V5M10 5v19m10-19q-5 5-5 12h5m0-12v19"/>',
    '住宿交通': '<path d="M4 21V10m0 8h20v-5q0-3-3-3H10v8m-6 3v3m20-6v6"/><path d="M7 10h3v5H7z"/>',
    '分帳': '<circle cx="14" cy="14" r="10"/><path d="M17 9q-6-3-7 2 0 3 5 4t2 4q-3 3-7 0m4-12v15"/>',
    '清單': '<rect x="6" y="5" width="17" height="20" rx="3"/><path d="m9 11 1 1 2-3m3 2h5m-11 6 1 1 2-3m3 2h5"/>',
    '筆記': '<path d="M6 5h15q2 0 2 3v14q0 2-2 2H6q-2 0-2-2V8q0-3 2-3zm3 0v19m3-13h7m-7 4h7m-7 4h4"/>',
    '設定': '<circle cx="14" cy="14" r="4"/><path d="m12 4 4 0 1 3 3 1 3-1 2 4-2 3 2 3-2 4-3-1-3 1-1 3h-4l-1-3-3-1-3 1-2-4 2-3-2-3 2-4 3 1 3-1z"/>',
    'weather': '<circle cx="11" cy="10" r="4"/><path d="M11 3v2M4 10H2m4-5 2 2m8-2-2 2m-7 14h14q5 0 5-4t-5-4q-2-5-7-3-3 1-4 5-5-1-5 3 0 3 2 3z"/>'
  };
  window.travelHeadingIcon = function (name) {
    const groups = [
      [/行程|旅行|旅程|開始|還原|日期/, '行程'], [/美食|餐/, '美食'],
      [/住宿|交通/, '住宿交通'], [/分帳|支出|明細/, '分帳'], [/清單/, '清單'],
      [/筆記|心得|照片/, '筆記'], [/設定|備份|整理/, '設定'], [/天氣/, 'weather']
    ];
    const match = groups.find(([pattern]) => pattern.test(name));
    return window.travelIcon(match ? match[1] : '筆記');
  };
  window.travelIcon = function (name) {
    const drawing = glyphs[name] || glyphs['筆記'];
    return '<svg class="travel-icon" viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + drawing + '</svg>';
  };
})();
