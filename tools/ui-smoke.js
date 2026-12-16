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

  console.log(failures ? `\nUI smoke: ${failures}/${checks} FAILURES`
    : `\nUI smoke: all ${checks} checks passed`);
  app.exit(failures ? 1 : 0);
});
