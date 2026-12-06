// Admin panel: premium toggle, storage quota, API keys and stored-file management per domain.
(function () {
  'use strict';

  const keyBox    = document.getElementById('api-key-box');
  const keyDomain = document.getElementById('api-key-domain');
  const keyValue  = document.getElementById('api-key-value');
  const keyCopy   = document.getElementById('api-key-copy');

  function api() { return window.ImgPressAdmin; }

  async function request(method, url, body) {
    const res = await fetch(url, {
      method: method, headers: api().authHeaders(), body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data;
  }

  async function updateDomain(id, body) {
    try {
      await request('PATCH', '/api/admin/domains/' + id, body);
    } catch (e) {
      alert(e.message);
    }
    api().reload();
  }

  async function createKey(btn) {
    const rotating = btn.textContent.indexOf('Rotate') === 0;
    if (rotating && !confirm('Rotate the API key? The current key stops working immediately.')) return;
    btn.disabled = true;
    try {
      const data = await request('POST', '/api/admin/domains/' + btn.dataset.id + '/api-key');
      keyDomain.textContent = btn.dataset.domain;
      keyValue.value = data.apiKey;
      keyBox.style.display = '';
      api().reload();
    } catch (e) {
      alert(e.message);
      btn.disabled = false;
    }
  }

  function closeFilesRow(row) {
    const next = row.nextElementSibling;
    if (next && next.classList.contains('adm-files-row')) { next.remove(); return true; }
    return false;
  }

  function fileItem(domainId, f) {
    const esc = api().esc;
    return '<li><a href="' + esc(f.cdnUrl) + '" target="_blank" rel="noopener">' + esc(f.filename) + '</a>' +
      ' <span class="adm-sub">' + esc(api().fmtBytes(f.size)) + '</span>' +
      ' <button class="adm-danger adm-file-del" data-domain-id="' + domainId + '" data-file-id="' + esc(f.id) + '">Delete</button></li>';
  }

  async function toggleFiles(btn, page) {
    const row = btn.closest('tr');
    if (!page && closeFilesRow(row)) return;
    closeFilesRow(row);
    const id = btn.dataset.id;
    const cell = document.createElement('tr');
    cell.className = 'adm-files-row';
    cell.innerHTML = '<td colspan="6">Loading…</td>';
    row.after(cell);
    try {
      const data = await request('GET', '/api/admin/domains/' + id + '/files?page=' + (page || 1));
      const pages = Math.max(Math.ceil(data.total / data.limit), 1);
      cell.firstChild.innerHTML = data.files.length === 0 ? 'No stored files.' :
        '<ul class="adm-file-list">' + data.files.map(function (f) { return fileItem(id, f); }).join('') + '</ul>' +
        '<div class="adm-row adm-row--actions">' +
        (data.page > 1 ? '<button class="adm-act adm-files-page" data-id="' + id + '" data-page="' + (data.page - 1) + '">← Prev</button>' : '') +
        '<span class="adm-sub">Page ' + data.page + ' / ' + pages + '</span>' +
        (data.page < pages ? '<button class="adm-act adm-files-page" data-id="' + id + '" data-page="' + (data.page + 1) + '">Next →</button>' : '') +
        '<button class="adm-danger adm-purge" data-id="' + id + '">Delete all files</button></div>';
    } catch (e) {
      cell.firstChild.textContent = e.message;
    }
  }

  async function deleteFile(btn) {
    if (!confirm('Delete this file from the CDN permanently?')) return;
    btn.disabled = true;
    try {
      await request('DELETE', '/api/admin/domains/' + btn.dataset.domainId + '/files/' + btn.dataset.fileId);
      btn.closest('li').remove();
      api().reload();
    } catch (e) {
      alert(e.message);
      btn.disabled = false;
    }
  }

  async function purge(btn) {
    if (!confirm('Delete ALL stored files for this domain? This cannot be undone.')) return;
    btn.disabled = true;
    try {
      const data = await request('DELETE', '/api/admin/domains/' + btn.dataset.id + '/files');
      alert('Deleted ' + data.deleted + ' file(s).');
      api().reload();
    } catch (e) {
      alert(e.message);
      btn.disabled = false;
    }
  }

  document.addEventListener('change', function (e) {
    const t = e.target;
    if (t.classList.contains('adm-premium')) updateDomain(t.dataset.id, { isPremium: t.checked });
    if (t.classList.contains('adm-quota')) updateDomain(t.dataset.id, { quotaMb: (parseFloat(t.value) || 0) * 1024 });
  });

  document.addEventListener('click', function (e) {
    const t = e.target;
    if (t.classList.contains('adm-key')) createKey(t);
    else if (t.classList.contains('adm-files')) toggleFiles(t);
    else if (t.classList.contains('adm-files-page')) toggleFiles(t.closest('tr').previousElementSibling.querySelector('.adm-files'), Number(t.dataset.page));
    else if (t.classList.contains('adm-file-del')) deleteFile(t);
    else if (t.classList.contains('adm-purge')) purge(t);
  });

  keyCopy.addEventListener('click', function () {
    keyValue.select();
    navigator.clipboard.writeText(keyValue.value).then(function () { keyCopy.textContent = 'Copied'; });
  });
})();
