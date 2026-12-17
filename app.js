'use strict';
/* ShortcutForge renderer by A.R.J. All shortcut data is rendered escaped;
   every write goes preview -> confirm modal -> main-process validation.
   Canceling a preview writes nothing. */
const api = window.shortcutForge;
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let data = { entries: [], summary: {}, duplicateGroups: [], sameExecGroups: [],
  folderNotes: [], folders: {} };
let settings = { reducedMotion: false, showHiddenEntries: true, defaultLocation: 'apps' };
let currentView = 'overview';
let historyStack = [];
let selectedId = null;
let editingId = null;
let editorSnapshot = '';
let modalOnConfirm = null;
let toastTimer = null;

function toast(message) {
  const t = $('toast');
  t.textContent = message;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 5200);
}

function statusOf(e) {
  if (e.symlink) return 'symlink';
  if (e.hidden) return 'hidden';
  if (e.noDisplay) return 'nodisplay';
  return 'enabled';
}
function statusLabel(e) {
  return { enabled: 'Enabled', hidden: 'Hidden', nodisplay: 'NoDisplay',
    symlink: 'Symbolic link' }[statusOf(e)];
}
function pills(e) {
  const out = [`<span class="pill ${statusOf(e) === 'enabled' ? 'ok' : 'dim'}">${esc(statusLabel(e))}</span>`];
  out.push(`<span class="pill">${e.location === 'apps' ? 'Applications' : 'Desktop'}</span>`);
  if (e.broken) out.push('<span class="pill broken">Broken Exec</span>');
  if (e.duplicate) out.push('<span class="pill dup">Duplicate</span>');
  if (e.iconBroken) out.push('<span class="pill broken">Icon missing</span>');
  for (const c of (e.categories || []).slice(0, 4)) {
    out.push(`<span class="pill dim">${esc(c)}</span>`);
  }
  return `<span class="pills">${out.join('')}</span>`;
}
function entryRow(e, compact) {
  return `<button class="shortcut-row ${e.id === selectedId ? 'selected' : ''}" data-entry="${esc(e.id)}">
    <span class="grow"><span class="name">${esc(e.name || e.filename)}</span>
    ${e.comment && !compact ? `<br><span class="muted small">${esc(e.comment)}</span>` : ''}
    <br><span class="addr muted">${esc(e.exec || '(no Exec)')}</span>
    <br><span class="muted small">${esc(e.displayPath || `${e.location}/${e.filename}`)}${e.icon ? ` · Icon: ${esc(e.icon)}` : ''}</span>
    ${pills(e)}</span></button>`;
}
function bindEntryRows(root) {
  root.querySelectorAll('[data-entry]').forEach(btn => {
    btn.addEventListener('click', () => {
      selectedId = btn.getAttribute('data-entry');
      renderList();
      renderDetail();
      if (currentView !== 'shortcuts') navigate('shortcuts');
      $('detailPanel').scrollIntoView({ block: 'nearest' });
    });
  });
}

/* ---------------- Navigation ---------------- */
function showView(view) {
  currentView = view;
  document.querySelectorAll('.view').forEach(v => { v.hidden = v.id !== `view-${view}`; });
  document.querySelectorAll('.nav-item').forEach(n =>
    n.classList.toggle('active', n.getAttribute('data-view') === view));
  $('backBtn').disabled = historyStack.length === 0;
  closeDrawer();
}
function navigate(view) {
  if (view === currentView) { closeDrawer(); return; }
  if (currentView === 'editor' && editorDirty()) {
    openModal({
      title: 'Discard unsaved changes?',
      bodyHtml: '<p>The editor has changes that have not been previewed or saved. ' +
        'Leaving now discards them. Nothing has been written to any shortcut file.</p>',
      confirmLabel: 'Discard changes',
      onConfirm: () => { resetEditor(); historyStack.push(currentView); showView(view); },
    });
    return;
  }
  historyStack.push(currentView);
  showView(view);
}
function goBack() {
  const prev = historyStack.pop();
  if (!prev) return;
  if (currentView === 'editor' && editorDirty()) {
    historyStack.push(prev);
    navigate(prev);
    return;
  }
  showView(prev);
}
function openDrawer() {
  $('drawer').hidden = false;
  $('scrim').hidden = false;
  $('hamburger').setAttribute('aria-expanded', 'true');
}
function closeDrawer() {
  $('drawer').hidden = true;
  $('scrim').hidden = true;
  $('hamburger').setAttribute('aria-expanded', 'false');
}

/* ---------------- Modal (preview + confirm) ---------------- */
function openModal({ title, bodyHtml, confirmLabel, canConfirm = true,
                     needAck = false, onConfirm }) {
  $('modalTitle').textContent = title;
  $('modalBody').innerHTML = bodyHtml;
  $('modalConfirm').textContent = confirmLabel || 'Confirm';
  $('modalAckWrap').hidden = !needAck;
  $('modalAck').checked = false;
  const update = () => {
    $('modalConfirm').disabled = !canConfirm || (needAck && !$('modalAck').checked);
  };
  $('modalAck').onchange = update;
  update();
  modalOnConfirm = onConfirm;
  $('modalWrap').hidden = false;
  $('modalCancel').focus();
}
function closeModal() {
  $('modalWrap').hidden = true;
  modalOnConfirm = null;
}
function previewBody(preview, intro) {
  const warnings = (preview.warnings || []).map(w =>
    `<p class="warn">${esc(w)}</p>`).join('');
  const diff = (preview.diff && preview.diff.length)
    ? '<h3>Changes</h3>' + preview.diff.map(d =>
        `<div class="diff-row"><strong>${esc(d.key)}</strong><br>` +
        `<span class="before">- ${esc(d.before)}</span><br>` +
        `<span class="after">+ ${esc(d.after)}</span></div>`).join('')
    : (preview.diff ? '<p class="muted">No key changes: the file already has these values.</p>' : '');
  return `<p>${esc(intro)}</p>
    <p class="muted small">Target: <span class="addr">${esc(preview.targetDisplay || '')}</span></p>
    ${warnings}${diff}
    <h3>${preview.diff ? 'Resulting file' : 'File that will be written'}</h3>
    <pre>${esc(preview.content || '')}</pre>
    <p class="muted small">Cancel writes nothing. Confirm writes exactly this content` +
    `${preview.kind === 'create' ? '' : ', after saving a timestamped backup'}.</p>`;
}

/* ---------------- Rendering ---------------- */
function renderOverview() {
  const s = data.summary || {};
  const cards = [
    ['Shortcuts', s.total ?? 0, `${s.apps ?? 0} applications · ${s.desktop ?? 0} Desktop`],
    ['Enabled', s.enabled ?? 0, `${s.hidden ?? 0} Hidden · ${s.noDisplay ?? 0} NoDisplay`],
    ['Broken Exec', s.broken ?? 0, 'program missing or Exec invalid'],
    ['Duplicates', s.duplicateGroups ?? 0, `${s.duplicateEntries ?? 0} shortcuts in duplicate groups`],
    ['Symbolic links', s.symlinks ?? 0, 'listed, never followed'],
  ];
  $('statCards').innerHTML = cards.map(([label, value, sub]) =>
    `<div class="card"><div class="label">${esc(label)}</div>` +
    `<div class="value">${esc(value)}</div><div class="sub">${esc(sub)}</div></div>`).join('');
  const f = data.folders || {};
  $('scopeLine').textContent =
    `Managing ${f.apps || '~/.local/share/applications'} and ${f.desktop || '~/Desktop'}. ` +
    `Backups go to ${f.backups || '~/.local/share/shortcutforge/backups'}. ` +
    'System shortcuts are never edited and no program is ever launched.';
  $('folderNote').textContent = `${f.apps || ''} · ${f.desktop || ''}`;
  $('folderNotes').innerHTML = (data.folderNotes || []).map(n =>
    `<div class="note">${esc(n)}</div>`).join('');
  const recent = [...data.entries]
    .sort((a, b) => String(b.modifiedAt || '').localeCompare(String(a.modifiedAt || '')))
    .slice(0, 6);
  $('recentList').innerHTML = recent.length
    ? recent.map(e => entryRow(e, true)).join('')
    : '<p class="muted">No shortcuts yet. Create your first one with New shortcut.</p>';
  bindEntryRows($('recentList'));
  const attention = data.entries.filter(e => e.broken || e.duplicate || e.iconBroken).slice(0, 6);
  $('attentionList').innerHTML = attention.length
    ? attention.map(e => entryRow(e, true)).join('')
    : '<p class="muted">Nothing needs attention: no broken Exec targets, duplicates, or missing icons.</p>';
  bindEntryRows($('attentionList'));
}

function filteredEntries() {
  const query = $('search').value.trim().toLowerCase();
  const loc = $('filterLocation').value;
  const status = $('filterStatus').value;
  const category = $('filterCategory').value;
  return data.entries.filter(e => {
    if (!settings.showHiddenEntries && status === 'all' &&
        (e.hidden || e.noDisplay)) return false;
    if (loc !== 'all' && e.location !== loc) return false;
    if (category !== 'all' && !(e.categories || []).includes(category)) return false;
    if (status === 'broken' && !e.broken) return false;
    else if (status === 'duplicate' && !e.duplicate) return false;
    else if (!['all', 'broken', 'duplicate'].includes(status) &&
             statusOf(e) !== status) return false;
    if (query) {
      const hay = [e.name, e.genericName, e.comment, e.exec, e.icon, e.filename,
        e.location, ...(e.categories || []), ...(e.keywords || [])]
        .join(' ').toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });
}

function renderList() {
  const list = filteredEntries();
  $('listCount').textContent = `${list.length} of ${data.entries.length} shortcuts`;
  $('shortcutList').innerHTML = list.length
    ? list.map(e => entryRow(e, false)).join('')
    : '<p class="muted">No shortcuts match. Clear the search or filters, or create a new shortcut.</p>';
  bindEntryRows($('shortcutList'));
  const cats = [...new Set(data.entries.flatMap(e => e.categories || []))].sort();
  const sel = $('filterCategory');
  const keep = sel.value;
  sel.innerHTML = '<option value="all">Any category</option>' +
    cats.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
  sel.value = cats.includes(keep) ? keep : 'all';
}

function renderDetail() {
  const panel = $('detailPanel');
  const e = data.entries.find(x => x.id === selectedId);
  if (!e) { panel.hidden = true; panel.innerHTML = ''; return; }
  const rows = [
    ['Name', e.name], ['Generic name', e.genericName], ['Comment', e.comment],
    ['Exec', e.exec || '(none)'], ['TryExec', e.tryExec], ['Icon', e.icon || '(none)'],
    ['Categories', (e.categories || []).join('; ')],
    ['Keywords', (e.keywords || []).join('; ')],
    ['Working directory', e.workingDirectory],
    ['Folder', e.location === 'apps' ? 'Applications' : 'Desktop'],
    ['File', e.displayPath], ['Status', statusLabel(e)],
    ['Terminal', e.terminal ? 'Yes' : 'No'],
    ['Modified', e.modifiedAt ? new Date(e.modifiedAt).toLocaleString() : ''],
  ].filter(([, v]) => v !== '' && v !== undefined && v !== null);
  const warnings = [
    ...(e.broken ? [`Broken Exec: ${e.brokenReason}`] : []),
    ...(e.warnings || []),
  ].map(w => `<p class="warn">${esc(w)}</p>`).join('');
  const canEdit = e.editable && !e.symlink;
  panel.innerHTML = `
    <div class="detail-head"><h2>${esc(e.name || e.filename)}</h2>
      <button class="btn ghost small" id="detailClose">Close</button></div>
    ${pills(e)}${warnings}
    ${e.symlink ? `<p>Symbolic link to <span class="addr">${esc(e.linkTarget)}</span>.
      ShortcutForge never follows, edits, or writes through symbolic links.</p>` : ''}
    <dl class="kv">${rows.map(([k, v]) =>
      `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
    <div class="detail-actions">
      <button class="btn primary" id="detailEdit" ${canEdit ? '' : 'disabled'}>Edit</button>
      <button class="btn ghost" id="detailDuplicate" ${e.symlink ? 'disabled' : ''}>Duplicate into editor</button>
      ${canEdit && !e.noDisplay && !e.hidden
        ? '<button class="btn ghost" id="detailNoDisplay">Hide from menus (NoDisplay)</button>' : ''}
      ${canEdit && e.noDisplay && !e.hidden
        ? '<button class="btn ghost" id="detailShow">Show in menus again</button>' : ''}
      ${canEdit && !e.hidden
        ? '<button class="btn danger" id="detailHide">Disable (Hidden)</button>' : ''}
      ${canEdit && e.hidden
        ? '<button class="btn primary" id="detailEnable">Enable again</button>' : ''}
    </div>
    <p class="muted small">Every change is previewed with a diff and confirmed by you first;
      a backup is saved before writing. ShortcutForge never launches this shortcut.</p>`;
  panel.hidden = false;
  $('detailClose').addEventListener('click', () => {
    selectedId = null; panel.hidden = true; renderList();
  });
  if (canEdit) $('detailEdit').addEventListener('click', () => fillEditor(e, true));
  if (!e.symlink) {
    $('detailDuplicate').addEventListener('click', () => fillEditor(e, false, true));
  }
  const toggle = (id, change, title) => {
    const btn = $(id);
    if (btn) btn.addEventListener('click', () => previewToggleFlow(e, change, title));
  };
  toggle('detailNoDisplay', { noDisplay: true }, 'Hide from menus (NoDisplay)');
  toggle('detailShow', { noDisplay: false }, 'Show in menus again');
  toggle('detailHide', { hidden: true }, 'Disable shortcut (Hidden)');
  toggle('detailEnable', { hidden: false, noDisplay: false }, 'Enable shortcut again');
}

async function previewToggleFlow(entry, change, title) {
  const preview = await api.previewToggle(entry.id, change);
  if (!preview.ok) { toast((preview.errors || ['Preview failed.']).join(' ')); return; }
  openModal({
    title,
    bodyHtml: previewBody(preview,
      `Change "${entry.name || entry.filename}"? Hidden removes it from menus and desktop ` +
      'environments treat it as deleted; NoDisplay only hides it from menus.'),
    confirmLabel: 'Confirm change',
    onConfirm: async () => {
      const result = await api.toggle(entry.id, change);
      if (!result.ok) { toast(result.error || 'Change failed.'); return; }
      toast(`Saved ${result.targetDisplay}. Backup: ${result.backupDisplay}`);
      await refresh();
    },
  });
}

function renderHealth() {
  const broken = data.entries.filter(e => e.broken);
  $('brokenList').innerHTML = broken.length
    ? broken.map(e => entryRow(e, true) +
        `<p class="warn small">${esc(e.brokenReason)}</p>`).join('')
    : '<p class="muted">No broken Exec targets. Every shortcut points to an existing, executable program.</p>';
  bindEntryRows($('brokenList'));
  const byId = id => data.entries.find(e => e.id === id);
  $('duplicateList').innerHTML = data.duplicateGroups.length
    ? data.duplicateGroups.map(g =>
        `<div class="list-row"><div class="grow"><strong>${esc(g.name)}</strong><br>` +
        `<span class="addr muted">${esc(g.exec)}</span><br>` +
        `<span class="muted small">${g.ids.map(id => {
          const e = byId(id); return e ? esc(e.displayPath) : esc(id);
        }).join('<br>')}</span></div>` +
        `<span class="pill dup">${g.ids.length} copies</span></div>`).join('')
    : '<p class="muted">No duplicates: no two shortcuts share the same name and Exec.</p>';
  $('sameExecList').innerHTML = data.sameExecGroups.length
    ? data.sameExecGroups.map(g =>
        `<div class="list-row"><div class="grow"><span class="addr">${esc(g.exec)}</span><br>` +
        `<span class="muted small">${g.names.map(esc).join(' · ')}</span></div>` +
        `<span class="pill">${g.ids.length} shortcuts</span></div>`).join('')
    : '<p class="muted">No Exec value is shared by multiple shortcuts.</p>';
  const warned = data.entries.filter(e => e.symlink || (e.warnings || []).length);
  $('warningList').innerHTML = warned.length
    ? warned.map(e => `<div class="list-row"><div class="grow"><strong>${esc(e.name || e.filename)}</strong> ` +
        `<span class="muted small">${esc(e.displayPath)}</span>` +
        (e.warnings || []).map(w => `<br><span class="warn small">${esc(w)}</span>`).join('') +
        '</div></div>').join('')
    : '<p class="muted">No symbolic links or file warnings.</p>';
}

function renderGuide() {
  $('guideBody').innerHTML = (window.SHORTCUTFORGE_GUIDE || []).map(([title, body]) =>
    `<div class="guide-item"><h3>${esc(title)}</h3><p>${esc(body)}</p></div>`).join('');
}

function renderAll() {
  renderOverview();
  renderList();
  renderDetail();
  renderHealth();
}

async function refresh() {
  const result = await api.list();
  if (result && result.ok) {
    data = result;
    if (selectedId && !data.entries.some(e => e.id === selectedId)) selectedId = null;
    renderAll();
  } else {
    toast('Could not read your shortcut folders.');
  }
}

/* ---------------- Editor ---------------- */
const FIELDS = ['fName', 'fGeneric', 'fComment', 'fExec', 'fTryExec', 'fIcon',
  'fCategories', 'fKeywords', 'fPath', 'fLocation', 'fFilename'];
const CHECKS = ['fTerminal', 'fStartup', 'fNoDisplay', 'fHidden'];
function readEditor() {
  return {
    name: $('fName').value, genericName: $('fGeneric').value,
    comment: $('fComment').value, exec: $('fExec').value,
    tryExec: $('fTryExec').value, icon: $('fIcon').value,
    categories: $('fCategories').value, keywords: $('fKeywords').value,
    workingDirectory: $('fPath').value, location: $('fLocation').value,
    filenameStem: $('fFilename').value,
    terminal: $('fTerminal').checked, startupNotify: $('fStartup').checked,
    noDisplay: $('fNoDisplay').checked, hidden: $('fHidden').checked,
  };
}
function editorDirty() {
  return JSON.stringify(readEditor()) !== editorSnapshot;
}
function snapshotEditor() { editorSnapshot = JSON.stringify(readEditor()); }
function setEditorErrors(errors) {
  $('editorErrors').innerHTML = (errors || []).map(e =>
    `<p class="error">${esc(e)}</p>`).join('');
}
function resetEditor() {
  editingId = null;
  for (const id of FIELDS) $(id).value = '';
  for (const id of CHECKS) $(id).checked = false;
  $('fLocation').value = settings.defaultLocation || 'apps';
  $('fLocation').disabled = false;
  $('fFilename').disabled = false;
  $('editorTitle').textContent = 'Create shortcut';
  $('editorHint').textContent = 'Fill in the form, preview the exact file, then confirm. ' +
    'Nothing is written before you confirm, and canceling writes nothing.';
  setEditorErrors([]);
  snapshotEditor();
}
function fillEditor(entry, isEdit, isDuplicate) {
  resetEditor();
  editingId = isEdit ? entry.id : null;
  $('fName').value = isDuplicate ? `${entry.name} Copy` : entry.name;
  $('fGeneric').value = entry.genericName || '';
  $('fComment').value = entry.comment || '';
  $('fExec').value = entry.exec || '';
  $('fTryExec').value = entry.tryExec || '';
  $('fIcon').value = entry.icon || '';
  $('fCategories').value = (entry.categories || []).join(';') +
    ((entry.categories || []).length ? ';' : '');
  $('fKeywords').value = (entry.keywords || []).join(';') +
    ((entry.keywords || []).length ? ';' : '');
  $('fPath').value = entry.workingDirectory || '';
  $('fLocation').value = entry.location;
  const stem = entry.filename.replace(/\.desktop$/i, '');
  $('fFilename').value = isDuplicate ? `${stem}-copy` : stem;
  $('fTerminal').checked = !!entry.terminal;
  $('fStartup').checked = !!entry.startupNotify;
  $('fNoDisplay').checked = !!entry.noDisplay;
  $('fHidden').checked = !!entry.hidden;
  if (isEdit) {
    $('fLocation').disabled = true;
    $('fFilename').disabled = true;
    $('editorTitle').textContent = `Edit shortcut — ${entry.name || entry.filename}`;
    $('editorHint').textContent = `Editing ${entry.displayPath}. The folder and file name are ` +
      'the shortcut identity and stay fixed. Preview shows a diff; confirm saves after a backup.';
  } else if (isDuplicate) {
    $('editorTitle').textContent = 'Create shortcut (duplicate)';
    $('editorHint').textContent = 'This is a new shortcut copied from the selected one. ' +
      'Change the name or Exec, or acknowledge the duplicate warning in the preview.';
  }
  setEditorErrors([]);
  snapshotEditor();
  navigate('editor');
}

async function previewEditorFlow() {
  const input = readEditor();
  setEditorErrors([]);
  const preview = editingId
    ? await api.previewUpdate(editingId, input)
    : await api.previewCreate(input);
  if (!preview.ok) {
    setEditorErrors(preview.errors || [preview.error || 'Preview failed.']);
    toast('Fix the highlighted problems, then preview again. Nothing was written.');
    return;
  }
  const isEdit = !!editingId;
  openModal({
    title: isEdit ? 'Preview changes' : 'Preview new shortcut',
    bodyHtml: previewBody(preview, isEdit
      ? 'Save these changes to the existing shortcut?'
      : 'Create this shortcut file?'),
    confirmLabel: isEdit ? 'Confirm save' : 'Confirm create',
    canConfirm: preview.canConfirm !== false,
    needAck: (preview.duplicates || []).length > 0,
    onConfirm: async () => {
      const ack = $('modalAck').checked;
      const result = isEdit
        ? await api.update(editingId, input, ack)
        : await api.create(input, ack);
      if (!result.ok) {
        setEditorErrors([result.error || 'Write failed.']);
        toast(result.error || 'Write failed. Nothing else was changed.');
        return;
      }
      toast(isEdit
        ? `Saved ${result.targetDisplay}. Backup: ${result.backupDisplay}`
        : `Created ${result.targetDisplay}.`);
      selectedId = result.id || editingId;
      resetEditor();
      await refresh();
      navigate('shortcuts');
    },
  });
}

/* ---------------- Wiring ---------------- */
function applySettings() {
  document.body.classList.toggle('reduced-motion', !!settings.reducedMotion);
  $('optMotion').checked = !!settings.reducedMotion;
  $('optShowHidden').checked = settings.showHiddenEntries !== false;
  $('optLocation').value = settings.defaultLocation || 'apps';
}

async function exportFlow(kind) {
  const result = await api.exportList(kind);
  if (result && result.ok) toast(`Exported to ${result.filePath}`);
  else if (result && result.canceled) toast('Export canceled. Nothing was written.');
  else toast((result && result.error) || 'Export failed.');
}

document.addEventListener('DOMContentLoaded', async () => {
  document.querySelectorAll('.nav-item').forEach(n =>
    n.addEventListener('click', () => navigate(n.getAttribute('data-view'))));
  document.querySelectorAll('[data-goto]').forEach(b =>
    b.addEventListener('click', () => navigate(b.getAttribute('data-goto'))));
  $('hamburger').addEventListener('click', () =>
    $('drawer').hidden ? openDrawer() : closeDrawer());
  $('drawerClose').addEventListener('click', closeDrawer);
  $('scrim').addEventListener('click', closeDrawer);
  $('backBtn').addEventListener('click', goBack);
  $('refreshBtn').addEventListener('click', async () => {
    await refresh(); toast('Shortcut list refreshed.');
  });
  $('newBtn').addEventListener('click', () => { resetEditor(); navigate('editor'); });
  $('editorReset').addEventListener('click', () => { resetEditor(); toast('Editor cleared for a new shortcut.'); });
  $('editorCancel').addEventListener('click', () => navigate('shortcuts'));
  $('previewBtn').addEventListener('click', previewEditorFlow);
  $('modalCancel').addEventListener('click', () => {
    closeModal(); toast('Canceled. Nothing was written.');
  });
  $('modalConfirm').addEventListener('click', async () => {
    const fn = modalOnConfirm;
    closeModal();
    if (fn) await fn();
  });
  for (const id of ['search', 'filterLocation', 'filterStatus', 'filterCategory']) {
    $(id).addEventListener('input', renderList);
    $(id).addEventListener('change', renderList);
  }
  $('exportText').addEventListener('click', () => exportFlow('text'));
  $('exportJson').addEventListener('click', () => exportFlow('json'));
  $('githubBtn').addEventListener('click', () => api.openGithub());
  $('saveSettings').addEventListener('click', async () => {
    settings = await api.settingsSet({
      reducedMotion: $('optMotion').checked,
      showHiddenEntries: $('optShowHidden').checked,
      defaultLocation: $('optLocation').value,
    });
    applySettings();
    renderList();
    $('settingsMsg').textContent = 'Settings saved.';
    toast('Settings saved.');
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (!$('modalWrap').hidden) { closeModal(); toast('Canceled. Nothing was written.'); }
      else closeDrawer();
    }
  });

  renderGuide();
  try { settings = await api.settingsGet(); } catch {}
  applySettings();
  resetEditor();
  showView('overview');
  await refresh();
});

/* Back/close law (2026-12-17): report unsaved/running state to the
   main process, which asks Stay/Exit before the window closes. */
window.__arjCloseState = () => {
  const details = [];
  if (editorDirty())
    details.push('The shortcut editor has unsaved changes that will be lost. Nothing has been written to any shortcut file.');
  if (!$('modalWrap').hidden)
    details.push('A preview or confirmation is open; exiting cancels it and writes nothing.');
  if ($('optMotion').checked !== !!settings.reducedMotion ||
      $('optShowHidden').checked !== !!settings.showHiddenEntries ||
      $('optLocation').value !== settings.defaultLocation)
    details.push('Settings changes have not been saved.');
  return { dirty: details.length > 0, running: false, detail: details.join(' ') };
};
