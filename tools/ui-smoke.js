'use strict';
/* ShortcutForge UI smoke by A.R.J: renders every view at desktop/tablet/
   phone sizes with hostile seeded data, checks horizontal overflow
   (including at large font size), search/filter, detail, create with
   preview + cancel + confirm, hostile Exec rejection, edit, Hidden/
   NoDisplay toggle with cancel + confirm, health, export, navigation
   with Back/Close, reduced motion, and animation frame budget.
   Run: xvfb-run -a npx electron tools/ui-smoke.js */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0, checks = 0;
function check(name, cond, detail = '') {
  checks++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
  if (!cond) failures++;
}

// Fail loudly instead of hanging forever if a step stalls under load.
setTimeout(() => {
  console.error(`UI smoke: TIMEOUT after 240s (${checks} checks done, ${failures} failures)`);
  app.exit(2);
}, 240000).unref();
process.on('unhandledRejection', e => {
  console.error('UI smoke: unhandled rejection:', e && e.message);
  app.exit(2);
});

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1180, height: 860, show: true,
    webPreferences: {
      preload: path.join(__dirname, 'ui-stub-preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  await win.loadFile(path.join(__dirname, '..', 'index.html'));
  await sleep(900);
  const js = code => Promise.race([
    win.webContents.executeJavaScript(code),
    sleep(30000).then(() => {
      throw new Error(`executeJavaScript timed out: ${code.slice(0, 120)}`);
    }),
  ]);

  check('overview renders counts and scope',
    await js(`document.body.innerText.includes('Broken Exec') &&
              document.body.innerText.includes('System shortcuts are never edited')`));
  check('no script injection from hostile shortcut name',
    await js(`!document.querySelector('main script') &&
              document.body.innerText.includes('<script>alert(1)</script>')`));

  const sizes = [[1180, 860], [860, 900], [700, 900], [420, 850], [360, 740]];
  const views = ['overview', 'shortcuts', 'editor', 'health', 'guide', 'settings', 'pro'];
  for (const [w, h] of sizes) {
    win.setSize(w, h);
    await sleep(220);
    for (const v of views) {
      await js(`document.querySelector('[data-view="${v}"]')?.click()`);
      await sleep(130);
      const overflow = await js(
        `Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - document.documentElement.clientWidth`);
      check(`no horizontal overflow ${v} @${w}px`, overflow <= 1, `overflow ${overflow}px`);
    }
  }
  win.setSize(420, 850); await sleep(220);
  await js(`document.documentElement.style.fontSize = '22px'`);
  for (const v of views) {
    await js(`document.querySelector('[data-view="${v}"]')?.click()`);
    await sleep(130);
    const overflow = await js(
      `Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - document.documentElement.clientWidth`);
    check(`no horizontal overflow ${v} @420px large font`, overflow <= 1, `overflow ${overflow}px`);
  }
  await js(`document.documentElement.style.fontSize = ''`);
  win.setSize(1180, 860); await sleep(250);

  // Shortcuts: search, status filter, category filter.
  await js(`document.querySelector('[data-view="shortcuts"]').click()`);
  await sleep(250);
  check('list renders seeded shortcuts',
    await js(`document.body.innerText.includes('Gone App') &&
              document.querySelectorAll('#shortcutList .shortcut-row').length === 6`));
  await js(`const s=document.querySelector('#search'); s.value='gone';
            s.dispatchEvent(new Event('input',{bubbles:true}))`);
  await sleep(200);
  check('search filters', await js(
    `document.querySelectorAll('#shortcutList .shortcut-row').length === 1`));
  await js(`const s2=document.querySelector('#search'); s2.value='';
            s2.dispatchEvent(new Event('input',{bubbles:true}));
            const f=document.querySelector('#filterStatus'); f.value='broken';
            f.dispatchEvent(new Event('change',{bubbles:true}))`);
  await sleep(200);
  check('broken status filter', await js(
    `document.querySelectorAll('#shortcutList .shortcut-row').length === 2`));
  await js(`const f2=document.querySelector('#filterStatus'); f2.value='all';
            f2.dispatchEvent(new Event('change',{bubbles:true}));
            const c=document.querySelector('#filterCategory'); c.value='Office';
            c.dispatchEvent(new Event('change',{bubbles:true}))`);
  await sleep(200);
  check('category filter', await js(
    `document.querySelectorAll('#shortcutList .shortcut-row').length === 2`));
  await js(`const c2=document.querySelector('#filterCategory'); c2.value='all';
            c2.dispatchEvent(new Event('change',{bubbles:true}))`);
  await sleep(150);

  // Detail panel + toggle cancel, then confirm.
  await js(`document.querySelector('[data-entry="apps:notes.desktop"]').click()`);
  await sleep(250);
  check('detail opens with actions', await js(
    `!document.querySelector('#detailPanel').hidden &&
     document.querySelector('#detailPanel').innerText.includes('/usr/bin/notes') &&
     !!document.querySelector('#detailNoDisplay')`));
  await js(`document.querySelector('#detailNoDisplay').click()`);
  await sleep(300);
  check('toggle preview modal shows diff', await js(
    `!document.querySelector('#modalWrap').hidden &&
     document.querySelector('#modalBody').innerText.includes('NoDisplay') &&
     document.querySelector('#modalBody').innerText.includes('Cancel writes nothing')`));
  await js(`document.querySelector('#modalCancel').click()`);
  await sleep(250);
  check('toggle cancel keeps shortcut enabled', await js(
    `document.querySelector('#modalWrap').hidden &&
     !!document.querySelector('#detailNoDisplay')`));
  await js(`document.querySelector('#detailHide').click()`);
  await sleep(300);
  await js(`document.querySelector('#modalConfirm').click()`);
  await sleep(400);
  check('Hidden confirm applies and offers Enable again', await js(
    `!!document.querySelector('#detailEnable') &&
     document.querySelector('#toast').innerText.includes('Backup:')`));
  await js(`document.querySelector('#detailEnable').click()`);
  await sleep(300);
  await js(`document.querySelector('#modalConfirm').click()`);
  await sleep(400);
  check('Enable again restores actions', await js(
    `!!document.querySelector('#detailNoDisplay')`));

  // Health view.
  await js(`document.querySelector('[data-view="health"]').click()`);
  await sleep(250);
  check('health shows broken, duplicates, symlink warning', await js(
    `document.body.innerText.includes('does not exist or is not executable') &&
     document.body.innerText.includes('2 copies') &&
     document.body.innerText.includes('never follows')`));

  // Create flow: hostile Exec rejected, preview cancel, preview confirm.
  await js(`document.querySelector('#newBtn').click()`);
  await sleep(250);
  await js(`document.querySelector('#fName').value='Evil App';
            document.querySelector('#fExec').value='app; rm -rf /';
            document.querySelector('#fFilename').value='evil-app';
            document.querySelector('#previewBtn').click()`);
  await sleep(350);
  check('hostile Exec rejected in editor', await js(
    `document.querySelector('#editorErrors').innerText.includes('shell characters') &&
     document.querySelector('#modalWrap').hidden`));
  await js(`document.querySelector('#fName').value='Focus Timer';
            document.querySelector('#fExec').value='/usr/bin/notes --focus %U';
            document.querySelector('#fIcon').value='notes';
            document.querySelector('#fCategories').value='Utility;';
            document.querySelector('#fFilename').value='focus-timer';
            document.querySelector('#previewBtn').click()`);
  await sleep(350);
  check('create preview shows exact file', await js(
    `!document.querySelector('#modalWrap').hidden &&
     document.querySelector('#modalBody').innerText.includes('[Desktop Entry]') &&
     document.querySelector('#modalBody').innerText.includes('Name=Focus Timer')`));
  await js(`document.querySelector('#modalCancel').click()`);
  await sleep(250);
  check('create cancel returns to editor, nothing created', await js(
    `!document.querySelector('#view-editor').hidden &&
     document.querySelector('#toast').innerText.includes('Nothing was written')`));
  await js(`document.querySelector('#previewBtn').click()`);
  await sleep(350);
  await js(`document.querySelector('#modalConfirm').click()`);
  await sleep(450);
  check('create confirm lands in list with new shortcut', await js(
    `!document.querySelector('#view-shortcuts').hidden &&
     document.body.innerText.includes('Focus Timer') &&
     document.querySelector('#toast').innerText.includes('Created')`));

  // Edit flow from detail.
  await js(`document.querySelector('[data-entry="apps:focus-timer.desktop"]').click()`);
  await sleep(250);
  await js(`document.querySelector('#detailEdit').click()`);
  await sleep(300);
  check('edit fills form and locks identity fields', await js(
    `document.querySelector('#fName').value === 'Focus Timer' &&
     document.querySelector('#fLocation').disabled &&
     document.querySelector('#fFilename').disabled`));
  await js(`document.querySelector('#fName').value='Focus Timer Pro';
            document.querySelector('#previewBtn').click()`);
  await sleep(350);
  check('edit preview shows diff', await js(
    `document.querySelector('#modalBody').innerText.includes('Changes') &&
     document.querySelector('#modalBody').innerText.includes('Focus Timer Pro')`));
  await js(`document.querySelector('#modalConfirm').click()`);
  await sleep(450);
  check('edit confirm saves with backup toast', await js(
    `document.body.innerText.includes('Focus Timer Pro') &&
     document.querySelector('#toast').innerText.includes('Backup:')`));

  // Export.
  await js(`document.querySelector('[data-view="overview"]').click()`);
  await sleep(250);
  await js(`document.querySelector('#exportText').click()`);
  await sleep(300);
  check('export reports destination', await js(
    `document.querySelector('#toast').innerText.includes('Exported to')`));

  // Hamburger, drawer Close, Back at phone size.
  win.setSize(380, 800); await sleep(280);
  await js(`document.querySelector('#hamburger').click()`);
  await sleep(300);
  check('drawer opens', await js(`!document.querySelector('#drawer').hidden`));
  await js(`document.querySelector('#drawerClose').click()`);
  await sleep(200);
  check('drawer Close button closes', await js(`document.querySelector('#drawer').hidden`));
  await js(`document.querySelector('#hamburger').click()`);
  await sleep(250);
  await js(`document.querySelector('[data-view="guide"]').click()`);
  await sleep(250);
  check('drawer closes after navigation, guide renders', await js(
    `document.querySelector('#drawer').hidden &&
     document.body.innerText.includes('Exec rules')`));
  await js(`document.querySelector('#backBtn').click()`);
  await sleep(250);
  check('Back returns to previous view', await js(
    `!document.querySelector('#view-overview').hidden`));

  // Rapid view switching + frame budget.
  win.setSize(1180, 860); await sleep(250);
  const frames = await js(`new Promise(resolve => {
    const times = []; let last = performance.now();
    function tick(now) { times.push(now - last); last = now;
      if (times.length < 60) requestAnimationFrame(tick); else resolve(times); }
    requestAnimationFrame(tick);
    const views = ['shortcuts','health','editor','guide','overview','shortcuts','overview'];
    views.forEach((v, i) => setTimeout(() =>
      document.querySelector('[data-view="' + v + '"]')?.click(), i * 90));
  })`);
  const idle = await js(`new Promise(resolve => {
    const times = []; let last = performance.now();
    function tick(now) { times.push(now - last); last = now;
      if (times.length < 60) requestAnimationFrame(tick); else resolve(times); }
    requestAnimationFrame(tick);
  })`);
  const p95 = a => [...a].sort((x, y) => x - y)[Math.floor(a.length * 0.95)];
  console.log(`      idle frame p95 ${p95(idle).toFixed(1)}ms (headless baseline)`);
  check('rapid view-switch frames within 2.5x idle baseline',
    p95(frames) < Math.max(50, p95(idle) * 2.5),
    `p95 ${p95(frames).toFixed(1)}ms vs idle ${p95(idle).toFixed(1)}ms, max ${Math.max(...frames).toFixed(1)}ms`);

  // Reduced motion setting.
  await js(`document.querySelector('[data-view="settings"]').click()`);
  await sleep(200);
  await js(`document.querySelector('#optMotion').click();
            document.querySelector('#saveSettings').click()`);
  await sleep(300);
  check('reduced-motion class applied and saved', await js(
    `document.body.classList.contains('reduced-motion') &&
     document.querySelector('#settingsMsg').textContent.includes('saved')`));

  // Screenshots for visual inspection.
  win.setSize(1180, 860);
  await js(`document.querySelector('[data-view="overview"]').click()`);
  await sleep(700);
  let img = await win.capturePage();
  fs.writeFileSync(path.join(__dirname, '..', 'ui-smoke-overview.png'), img.toPNG());
  await js(`document.querySelector('[data-view="shortcuts"]').click()`);
  await sleep(500);
  img = await win.capturePage();
  const shot = path.join(__dirname, '..', 'ui-smoke-shortcuts.png');
  fs.writeFileSync(shot, img.toPNG());
  console.log(`screenshots: ui-smoke-overview.png, ${shot}`);

  // Overflow audit (2026-12-17): hostile long labels/numbers/paths/env
  // values in every view at 800x600/1024x768/1280x800, default + 22px
  // root font. Asserts document overflow <=1px, no element bbox beyond
  // the viewport, leaf text fits its container (ellipsis/scroll
  // wrappers allowed), and big numbers/timers stay inside their card.
  {
    const views = await js(`[...new Set([...document.querySelectorAll('[data-view]')].map(e => e.dataset.view))]`);
    const inject = `(() => { const LONG = 'UNBREAKABLE_' + 'X'.repeat(90);
      const PATH = '/home/user/' + 'verylongdirectoryname/'.repeat(6) + 'file-with-an-extremely-long-name.conf';
      document.querySelectorAll('body *').forEach(el => {
        if (el.children.length || ['SCRIPT','STYLE','OPTION','INPUT','TEXTAREA','SELECT','SVG','PATH','CANVAS','IMG','BR'].includes(el.tagName)) return;
        const t = (el.textContent || '').trim(); if (!t || el.dataset.hostile) return; el.dataset.hostile = 1;
        if (/^[\\d.,:%+\\-\\s\\/]+$/.test(t) && /\\d/.test(t)) el.textContent = '123,456,789,012,345';
        else if (el.closest('code,pre') || /[\\/=]/.test(t)) el.textContent = t + ' ' + PATH + '=' + LONG;
        else el.textContent = t + ' ' + LONG; });
      document.querySelectorAll('input,textarea').forEach(i => {
        if (i.type !== 'checkbox' && i.type !== 'radio' && !i.dataset.hostile) {
          i.dataset.hostile = 1; i.value = '/home/user/' + 'verylongdirectoryname/'.repeat(5) + 'x.conf'; } });
      return true; })()`;
    const audit = `(() => { const vw = document.documentElement.clientWidth; const out = [];
      const docOv = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - vw;
      if (docOv > 1) out.push('doc-overflow ' + docOv + 'px');
      const scrollAnc = el => { let p = el.parentElement;
        while (p && p !== document.body) { if (['auto','scroll'].includes(getComputedStyle(p).overflowX)) return true; p = p.parentElement; } return false; };
      const clipAnc = el => { let p = el.parentElement;
        while (p && p !== document.body) { if (['hidden','clip'].includes(getComputedStyle(p).overflowX)) return true; p = p.parentElement; } return false; };
      const vis = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('[hidden]'); };
      document.querySelectorAll('body *').forEach(el => {
        if (!vis(el) || el.classList.contains('sr') || el.id === 'sparkCanvas') return;
        const r = el.getBoundingClientRect(), s = getComputedStyle(el);
        const name = el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') +
          (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\\s+/).join('.') : '');
        if ((r.right > vw + 1 || r.left < -1) && !scrollAnc(el) && s.position !== 'fixed' &&
            ((el.textContent || '').trim() || !clipAnc(el)))
          out.push('bbox ' + name + ' ' + Math.round(r.left) + '-' + Math.round(r.right) + ' vw ' + vw);
        if (!el.children.length && (el.textContent || '').trim() && !['SCRIPT','STYLE'].includes(el.tagName)) {
          const ell = s.textOverflow === 'ellipsis' && ['hidden','clip'].includes(s.overflowX);
          if (!ell && !scrollAnc(el) && s.display !== 'inline' && el.scrollWidth > el.clientWidth + 1)
            out.push('text-fit ' + name + ' ' + el.scrollWidth + '>' + el.clientWidth);
          if (s.overflowY === 'hidden' && !ell && el.scrollHeight > el.clientHeight + 2 && el.clientHeight > 4)
            out.push('vclip ' + name + ' ' + el.scrollHeight + '>' + el.clientHeight);
          const box = el.closest('.card,.panel,.list-row,.shortcut-row,.step-row,.audit-row,.alert-row,.proc-card,.stat,.sysctl-card,.env-row,.var-row,li');
          if (box && box !== el && !scrollAnc(el)) { const c = box.getBoundingClientRect();
            if (r.right > c.right + 1 || r.left < c.left - 1) out.push('leaf-in-box ' + name); }
        } });
      document.querySelectorAll('.card .value,.stat-num,.score-num,.session-timer,#sessionTimer').forEach(el => {
        if (!vis(el)) return;
        const card = el.closest('.card,.panel,.stat,.score-ring,section,article') || el.parentElement;
        if (!card) return; const r = el.getBoundingClientRect(), c = card.getBoundingClientRect();
        if (r.left < c.left - 1 || r.right > c.right + 1) out.push('bignum-in-card ' + (el.className || el.id));
        if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'hidden')
          out.push('bignum-scroll ' + (el.className || el.id)); });
      return out; })()`;
    for (const font of [0, 22]) for (const [w, h] of [[800, 600], [1024, 768], [1280, 800]]) {
      win.setSize(w, h); await sleep(120);
      await js(font ? `document.documentElement.style.fontSize = '22px'`
                    : `document.documentElement.style.fontSize = ''`);
      const bad = [];
      for (const v of views) {
        await js(`document.querySelector('[data-view="${v}"]')?.click()`); await sleep(70);
        await js(inject); await sleep(30);
        await js(`(() => { const sp = document.querySelector('#sessionPanel');
          if (sp && '${v}' === 'boost') { sp.hidden = false;
            const t = document.querySelector('#sessionTimer'); if (t) t.textContent = '127:59:59'; } })()`);
        const fails = await js(audit);
        if (fails.length) bad.push(v + ': ' + fails.slice(0, 3).join('; '));
      }
      check(`overflow audit hostile @${w}x${h} font${font || 'def'}`, bad.length === 0, bad.join(' | '));
    }
    // Hostile modal pass at 800x600 / 22px.
    win.setSize(800, 600); await sleep(120);
    await js(`document.documentElement.style.fontSize = '22px'`);
    await js(`document.querySelectorAll('.modal-wrap,.modal,[id*="modal" i]').forEach(m => {
      let p = m; while (p && p !== document.body) { if (p.hidden) p.hidden = false; p = p.parentElement; } })`);
    await js(inject); await sleep(80);
    const modalFails = await js(audit);
    check('overflow audit hostile modal @800x600 font22', modalFails.length === 0,
      modalFails.slice(0, 4).join('; '));
    await js(`document.documentElement.style.fontSize = ''`);
  }

  console.log(failures ? `\nUI smoke: ${failures}/${checks} FAILURES`
    : `\nUI smoke: all ${checks} checks passed`);
  app.exit(failures ? 1 : 0);
});
