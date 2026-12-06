// Admin panel: Cloudflare R2 connection settings for premium CDN storage.
(function () {
  'use strict';

  const fields = {
    accountId:       document.getElementById('r2-account'),
    bucket:          document.getElementById('r2-bucket'),
    accessKeyId:     document.getElementById('r2-access-key'),
    secretAccessKey: document.getElementById('r2-secret'),
    publicBaseUrl:   document.getElementById('r2-public-url'),
  };
  const statusEl = document.getElementById('r2-status');
  const saveBtn  = document.getElementById('r2-save-btn');
  const testBtn  = document.getElementById('r2-test-btn');
  const errEl    = document.getElementById('r2-err');
  const okEl     = document.getElementById('r2-success');

  function api() { return window.ImgPressAdmin; }

  function showMessage(el, text) {
    errEl.style.display = 'none';
    okEl.style.display = 'none';
    if (!el) return;
    el.textContent = text;
    el.style.display = '';
  }

  function render(s) {
    fields.accountId.value     = s.accountId || '';
    fields.bucket.value        = s.bucket || '';
    fields.accessKeyId.value   = s.accessKeyId || '';
    fields.publicBaseUrl.value = s.publicBaseUrl || '';
    fields.secretAccessKey.value = '';
    fields.secretAccessKey.placeholder = s.hasSecret ? 'Secret saved — leave empty to keep' : 'Secret access key';
    statusEl.textContent = s.configured ? '(configured · ' + s.source + ')' : '(not configured)';
    saveBtn.disabled = s.canSave === false;
    if (s.canSave === false) showMessage(errEl, 'Set APP_ENCRYPTION_KEY on the server to save R2 settings here.');
  }

  async function load() {
    try {
      const res = await fetch('/api/admin/storage-settings', { headers: api().authHeaders() });
      if (res.ok) render(await res.json());
    } catch (e) {
      console.error('Failed to load storage settings', e);
    }
  }

  saveBtn.addEventListener('click', async function () {
    const body = {};
    Object.keys(fields).forEach(function (name) { body[name] = fields[name].value.trim(); });
    saveBtn.disabled = true;
    try {
      const res = await fetch('/api/admin/storage-settings', {
        method: 'PUT', headers: api().authHeaders(), body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) return showMessage(errEl, data.error || 'Failed to save');
      render(Object.assign({ canSave: true }, data));
      showMessage(okEl, 'Saved. Use "Test connection" to verify access to the bucket.');
    } catch (e) {
      showMessage(errEl, 'Request failed');
    } finally {
      saveBtn.disabled = false;
    }
  });

  testBtn.addEventListener('click', async function () {
    testBtn.disabled = true;
    try {
      const res = await fetch('/api/admin/storage-settings/test', { method: 'POST', headers: api().authHeaders() });
      const data = await res.json();
      if (res.ok) showMessage(okEl, 'Connected to bucket "' + data.bucket + '".');
      else showMessage(errEl, data.error || 'Connection failed');
    } catch (e) {
      showMessage(errEl, 'Request failed');
    } finally {
      testBtn.disabled = false;
    }
  });

  document.addEventListener('imgpress:admin-ready', load);
})();
