/* Shared photo journal. Images are stored privately and accessed with short-lived URLs. */
(function () {
  'use strict';
  const states = new Map();
  const kinds = {place:'景點',food:'美食',reflection:'旅程心得'};
  const node = (tag, text, cls) => {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  };
  const button = (label, fn, cls) => {
    const el = node('button', label, cls);
    el.type = 'button'; el.addEventListener('click', fn); return el;
  };
  function getState(id) {
    if (!states.has(id)) {
      let author = '';
      try { author = localStorage.getItem('journal-author-' + id) || ''; } catch {}
      states.set(id, {entries:[], urls:{}, signedAt:0, signature:'', loadedAt:0, version:0,
        comments:[], commentDrafts:new Map(), commentOpen:new Map(), dirty:false,
        drafts:{photo:{kind:'place',title:'',author,note:'',files:[]},
          reflection:{kind:'reflection',title:'旅程心得',author,note:'',files:[]}},
        busy:{photo:false,reflection:false}, messages:{photo:'',reflection:''}, pending:null});
    }
    return states.get(id);
  }
  function visible(id) { return tab === 5 && trip()?.id === id && !!document.getElementById('journal-section'); }
  async function api(t, meta, files) {
    const token = accessToken(t);
    if (!token) throw Error('此旅程尚未連上雲端，請稍後再試。');
    const headers = {apikey:SUPABASE_KEY,'x-trip-id':t.id,'x-trip-token':token};
    let body;
    if (files?.length) {
      body = new FormData(); body.set('meta', JSON.stringify(meta));
      for (const file of files) body.append('images', file, file.name);
    } else {
      headers['Content-Type'] = 'application/json'; body = JSON.stringify(meta);
    }
    const r = await fetch(SUPABASE_URL + '/functions/v1/travel-memories', {method:'POST',headers,body});
    let data;
    try { data = await r.json(); } catch { throw Error('服務暫時無法使用，請稍後再試。'); }
    if (!r.ok) throw Error(data.error || '操作失敗，請稍後再試。');
    return data;
  }
  async function jpeg(file) {
    let source, release = () => {};
    try {
      if (typeof createImageBitmap === 'function') {
        try { source = await createImageBitmap(file); release = () => source.close(); } catch {}
      }
      if (!source) {
        const url = URL.createObjectURL(file);
        release = () => URL.revokeObjectURL(url);
        source = await new Promise((resolve,reject) => {
          const img = new Image(); img.onload = () => resolve(img);
          img.onerror = () => reject(Error('無法讀取照片，請改用 JPG、PNG 或裝置可開啟的照片。'));
          img.src = url;
        });
      }
      let width = source.width || source.naturalWidth, height = source.height || source.naturalHeight;
      if (!width || !height) throw Error('照片尺寸無效。');
      let scale = Math.min(1, 1600 / Math.max(width,height)), blob;
      for (let attempt = 0; attempt < 5; attempt++) {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) throw Error('無法處理照片。');
        ctx.fillStyle = '#fff'; ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(source,0,0,canvas.width,canvas.height);
        blob = await new Promise(resolve => canvas.toBlob(resolve,'image/jpeg',0.82));
        if (blob && blob.size <= 2097152) break;
        scale *= 0.75;
      }
      if (!blob || blob.size > 2097152) throw Error('照片壓縮失敗，請選擇較小的照片。');
      return new File([blob], 'photo.jpg', {type:'image/jpeg'});
    } finally { release(); }
  }
  function formMarkup(reflection) {
    return '<form class="journal-form">' +
      (reflection ? '' : '<label>紀錄類別<select name="kind"><option value="place">景點</option><option value="food">美食</option></select></label>') +
      '<label>' + (reflection ? '心得標題' : '景點或店名') + '<input name="title" maxlength="120" required placeholder="' + (reflection ? '旅程心得' : '例如 大館、蘭芳園') + '"></label>' +
      '<label>分享者暱稱<input name="author" maxlength="40" required placeholder="輸入你的暱稱"></label>' +
      '<label>' + (reflection ? '這趟旅程的心得' : '心得與備註') + '<textarea name="note" rows="3" maxlength="4000" ' + (reflection ? 'required' : '') + ' placeholder="' + (reflection ? '分享這趟旅行的回憶、感想或推薦…' : '分享感想、推薦餐點或當天的小故事…') + '"></textarea></label>' +
      '<label class="journal-file-label">上傳照片（最多 5 張）<input name="images" type="file" accept="image/*" multiple></label>' +
      '<small class="journal-files"></small><p class="journal-form-message" role="status"></p>' +
      '<button type="submit" class="journal-submit">新增紀錄</button> <button type="button" class="journal-cancel" hidden>取消編輯</button></form>';
  }
  function resetDraft(s, key) {
    const author = s.drafts[key].author;
    s.drafts[key] = {kind:key === 'photo' ? 'place' : 'reflection',
      title:key === 'photo' ? '' : '旅程心得', author, note:'',files:[]};
  }
  function bindForm(t, s, key, host) {
    host.innerHTML = formMarkup(key === 'reflection');
    const form = host.querySelector('form'), draft = s.drafts[key];
    const control = name => form.elements.namedItem(name);
    for (const name of ['kind','title','author','note']) {
      const field = control(name);
      if (field) { field.value = draft[name] || ''; field.addEventListener('input', () => { draft[name] = field.value; }); }
    }
    const files = control('images'), fileLabel = form.querySelector('.journal-file-label');
    const message = form.querySelector('.journal-form-message'), fileText = form.querySelector('.journal-files');
    const submit = form.querySelector('.journal-submit'), cancel = form.querySelector('.journal-cancel');
    const show = () => {
      fileLabel.hidden = !!draft.id;
      fileText.textContent = draft.id ? '編輯文字會保留原有照片。' : draft.files.length ? '已選 ' + draft.files.length + ' 張 · ' + draft.files.map(f => f.name).join('、') : '';
      message.textContent = s.messages[key] || '';
      submit.textContent = s.busy[key] ? '儲存中…' : draft.id ? '儲存修改' : '新增紀錄';
      for (const name of ['kind','title','author','note','images']) {
        const field = control(name); if (field) field.disabled = s.busy[key];
      }
      submit.disabled = s.busy[key]; cancel.hidden = !draft.id; cancel.disabled = s.busy[key];
    };
    files.addEventListener('change', () => {
      const picked = Array.from(files.files || []);
      if (picked.length > 5) { files.value = ''; draft.files = []; s.messages[key] = '每則最多選擇 5 張照片。'; }
      else { draft.files = picked; s.messages[key] = ''; }
      show();
    });
    cancel.addEventListener('click', () => {
      resetDraft(s,key); s.messages[key] = ''; bindForm(t,s,key,host);
    });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (s.busy[key]) return;
      const meta = {action:draft.id ? 'update' : 'create', id:draft.id,
        kind:draft.kind,title:draft.title.trim(),author:draft.author.trim(),note:draft.note.trim()};
      if (!meta.title || !meta.author || (key === 'reflection' && !meta.note)) {
        s.messages[key] = '請填寫標題、暱稱及旅程心得。'; show(); return;
      }
      s.busy[key] = true; s.messages[key] = '正在處理照片與儲存…'; show();
      try {
        const images = [];
        if (!draft.id) for (const f of draft.files) images.push(await jpeg(f));
        await api(t,meta,images);
        s.version++; s.loadedAt = 0;
        try { localStorage.setItem('journal-author-' + t.id, meta.author); } catch {}
        s.drafts.photo.author = meta.author; s.drafts.reflection.author = meta.author;
        resetDraft(s,key); s.messages[key] = '已儲存，旅伴可以看到這則紀錄。';
        if (visible(t.id)) await load(t,true);
      } catch (err) { s.messages[key] = err.message || '儲存失敗，請確認網路後重試。'; }
      finally {
        s.busy[key] = false;
        if (visible(t.id)) {
          const current = document.getElementById('journal-' + key + '-form');
          if (current) bindForm(t,s,key,current);
        }
      }
    });
    show();
  }
  function lightbox(url, caption) {
    const dialog = node('dialog', null, 'journal-lightbox');
    const img = node('img'); img.src = url; img.alt = caption;
    const close = button('關閉', () => dialog.close ? dialog.close() : dialog.remove());
    dialog.append(close,img,node('p',caption));
    dialog.addEventListener('close', () => dialog.remove());
    document.body.append(dialog);
    if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open','');
  }
  function showEntries(t,s) {
    if (!visible(t.id)) return;
    if (document.activeElement?.closest('.journal-comment-form')) { s.dirty = true; return; }
    s.dirty = false;
    for (const key of ['photo','reflection']) {
      const host = document.getElementById('journal-' + key + '-entries');
      if (!host) continue;
      host.replaceChildren();
      const entries = s.entries.filter(e => key === 'reflection' ? e.kind === 'reflection' : e.kind !== 'reflection');
      if (!entries.length) { host.append(node('p','目前還沒有紀錄。','journal-muted')); continue; }
      for (const entry of entries) {
        const article = node('div',null,'journal-entry');
        article.append(node('strong', (kinds[entry.kind] || '') + ' · ' + entry.title),
          node('small',entry.author + ' · ' + new Date(entry.created_at).toLocaleDateString('zh-TW'), 'journal-muted'));
        if (entry.note) article.append(node('p',entry.note,'journal-note'));
        const gallery = node('div',null,'journal-gallery');
        for (const path of entry.image_paths || []) {
          const url = s.urls[path];
          if (!url) { gallery.append(node('small','照片載入中','journal-muted')); continue; }
          const open = button('', () => lightbox(url,entry.title), 'journal-thumb');
          open.setAttribute('aria-label','放大 ' + entry.title + ' 的照片');
          const image = node('img'); image.src = url; image.alt = entry.title; image.loading = 'lazy';
          open.append(image); gallery.append(open);
        }
        if (gallery.childNodes.length) article.append(gallery);
        const actions = node('div',null,'journal-actions');
        actions.append(button('編輯', () => {
          if (s.busy[key]) return;
          s.drafts[key] = {id:entry.id,kind:entry.kind,title:entry.title,author:entry.author,note:entry.note,files:[]};
          s.messages[key] = '';
          const formHost = document.getElementById('journal-' + key + '-form');
          bindForm(t,s,key,formHost); formHost.scrollIntoView({behavior:'smooth',block:'center'});
        }),button('刪除', async () => {
          if (!confirm('刪除這則紀錄及照片？')) return;
          try {
            await api(t,{action:'delete',id:entry.id});
            s.version++; s.loadedAt = 0;
            if (s.drafts[key].id === entry.id) { resetDraft(s,key); if (visible(t.id)) bindForm(t,s,key,document.getElementById('journal-' + key + '-form')); }
            await load(t,true);
          } catch (err) { alert(err.message || '刪除失敗。'); }
        }));
        article.append(actions);
        const comments = s.comments.filter(c => c.memory_id === entry.id);
        const thread = node('details',null,'journal-thread');
        thread.open = s.commentOpen.has(entry.id) ? s.commentOpen.get(entry.id) : comments.length > 0;
        thread.append(node('summary','留言（' + comments.length + '）'));
        thread.addEventListener('toggle', () => s.commentOpen.set(entry.id,thread.open));
        for (const comment of comments) {
          const line = node('div',null,'journal-comment');
          line.append(node('small',comment.author + ' · ' + new Date(comment.created_at).toLocaleDateString('zh-TW')),
            node('p',comment.body,'journal-note'),button('刪除留言',async () => {
              if (!confirm('刪除這則留言？')) return;
              try { await api(t,{action:'delete_comment',id:comment.id}); s.version++; await load(t,true); }
              catch (err) { alert(err.message || '刪除失敗。'); }
            }));
          thread.append(line);
        }
        const draft = s.commentDrafts.get(entry.id) || {author:s.drafts.photo.author || '',body:''};
        s.commentDrafts.set(entry.id,draft);
        const form = node('form',null,'journal-comment-form');
        const authorLabel = node('label','暱稱'), author = node('input');
        author.required = true; author.maxLength = 40; author.value = draft.author;
        author.addEventListener('input',() => { draft.author = author.value; }); authorLabel.append(author);
        const bodyLabel = node('label','留言'), body = node('textarea');
        body.required = true; body.maxLength = 1000; body.rows = 2; body.value = draft.body;
        body.addEventListener('input',() => { draft.body = body.value; }); bodyLabel.append(body);
        const send = node('button','送出留言'); send.type = 'submit';
        const status = node('small',null,'journal-muted');
        form.append(authorLabel,bodyLabel,send,status);
        form.addEventListener('submit',async e => {
          e.preventDefault();
          if (!draft.author.trim() || !draft.body.trim()) { status.textContent = '請填寫暱稱與留言。'; return; }
          send.disabled = true; status.textContent = '儲存中…';
          try {
            await api(t,{action:'comment',id:entry.id,author:draft.author,body:draft.body});
            draft.body = ''; body.value = ''; s.version++; s.commentOpen.set(entry.id,true);
            document.activeElement?.blur(); await load(t,true);
          } catch (err) { status.textContent = err.message || '留言失敗。'; }
          finally { send.disabled = false; }
        });
        thread.append(form); article.append(thread); host.append(article);
      }
    }
  }
  async function load(t, force) {
    const s = getState(t.id);
    if (s.pending) {
      if (!force) return;
      await s.pending;
    }
    if (!force && Date.now() - s.loadedAt < 15000) { showEntries(t,s); return; }
    const version = s.version;
    const work = (async () => {
      try {
        const data = await api(t,{action:'list'});
        if (version !== s.version) return;
        const entries = data.entries || [], comments = data.comments || [], signature = JSON.stringify([entries,comments]);
        const paths = [...new Set(entries.flatMap(e => e.image_paths || []))];
        if (Date.now() - s.signedAt > 2400000) s.urls = {};
        const missing = paths.filter(p => !s.urls[p]);
        for (let i = 0; i < missing.length; i += 100) {
          const signed = await api(t,{action:'sign',paths:missing.slice(i,i+100)});
          Object.assign(s.urls,signed.urls || {});
        }
        if (version !== s.version) return;
        if (missing.length) s.signedAt = Date.now();
        s.entries = entries; s.comments = comments; s.loadedAt = Date.now();
        if (signature !== s.signature || missing.length || force || s.dirty) {
          s.signature = signature; showEntries(t,s);
        }
        if (visible(t.id)) document.getElementById('journal-status').textContent = '旅伴可共同查看與編輯，紀錄會自動更新。';
      } catch (err) {
        if (visible(t.id)) document.getElementById('journal-status').textContent = err.message || '無法載入紀錄，請確認網路。';
      }
    })();
    s.pending = work;
    try { await work; } finally { if (s.pending === work) s.pending = null; }
  }
  function mount(t) {
    const host = document.getElementById('journal-section');
    if (!host || !t) return;
    const s = getState(t.id);
    host.innerHTML = '<article><h2>景點與美食照片</h2><p class="journal-muted">上傳旅途照片，記下店名、景點與心得。</p>' +
      '<div id="journal-photo-form"></div><div id="journal-photo-entries"></div></article>' +
      '<article><h2>這趟旅程的心得</h2><p class="journal-muted">每位旅伴都可以留下自己的旅行心得。</p>' +
      '<div id="journal-reflection-form"></div><div id="journal-reflection-entries"></div></article>' +
      '<p id="journal-status" class="journal-muted" role="status"></p><button type="button" id="journal-reload">重新整理紀錄</button>';
    for (const key of ['photo','reflection']) bindForm(t,s,key,document.getElementById('journal-' + key + '-form'));
    document.getElementById('journal-reload').addEventListener('click', () => load(t,true));
    showEntries(t,s); load(t,false);
  }
  window.mountJournal = mount;
  window.deleteJournalTrip = t => api(t,{action:'delete_trip'});
  setInterval(() => {
    if (!document.hidden && tab === 5 && trip()) load(trip(),false);
  }, 30000);
})();
