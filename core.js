'use strict';
/* ShortcutForge core by A.R.J. Pure desktop-entry parsing, validation,
   duplicate/broken classification helpers, filtering, and export building.
   No I/O, no process execution, and no shell anywhere in this file. */

const MAX_ENTRIES_PER_DIR = 2000;
const MAX_FILE_BYTES = 256 * 1024;
const MAX_EXEC_LENGTH = 512;
const MAX_EXEC_TOKENS = 32;

const ALLOWED_CATEGORIES = [
  'AudioVideo', 'Audio', 'Video', 'Development', 'Education', 'Game',
  'Graphics', 'Network', 'Office', 'Science', 'Settings', 'System', 'Utility',
  '2DGraphics', '3DGraphics', 'Accessibility', 'Archiving', 'Art',
  'AudioVideoEditing', 'Building', 'Calendar', 'Chat', 'Compression',
  'ContactManagement', 'Database', 'Debugger', 'DesktopSettings',
  'Dictionary', 'DiscBurning', 'Documentation', 'Email', 'FileManager',
  'FileTools', 'Finance', 'FlowChart', 'IDE', 'ImageProcessing',
  'InstantMessaging', 'Math', 'Mixer', 'Monitor', 'Music', 'News',
  'PackageManager', 'Photography', 'Player', 'Presentation', 'Printing',
  'ProjectManagement', 'Publishing', 'Recorder', 'RemoteAccess', 'Security',
  'Sequencer', 'Spreadsheet', 'TerminalEmulator', 'TextEditor', 'TextTools',
  'Translation', 'Tuner', 'VectorGraphics', 'VideoConference', 'WebBrowser',
  'WebDevelopment', 'WordProcessor',
];
const CATEGORY_SET = new Set(ALLOWED_CATEGORIES);
const FIELD_CODES = new Set('fFuUdDnNiickvm%'.split(''));
const SHELL_PROGRAMS = new Set(['sh', 'bash', 'zsh', 'dash', 'fish', 'ksh',
  'csh', 'tcsh', 'powershell', 'pwsh']);
const PRIVILEGE_PROGRAMS = new Set(['sudo', 'pkexec', 'doas', 'su']);

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}
function cleanText(v, max) {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (s.length > max) return null;
  // No control characters (including newlines) may ever reach a .desktop
  // file through a text field: a newline would inject extra keys.
  if (/[\u0000-\u001f\u007f]/.test(s)) return null;
  return s;
}
function parseBool(v) {
  if (v === true || v === 'true' || v === '1') return true;
  if (v === false || v === 'false' || v === '0') return false;
  return null;
}

function validateSettings(input) {
  const s = isPlainObject(input) ? input : {};
  return {
    reducedMotion: s.reducedMotion === true,
    showHiddenEntries: s.showHiddenEntries !== false,
    defaultLocation: s.defaultLocation === 'desktop' ? 'desktop' : 'apps',
  };
}

/* ---------------- Exec validation ----------------
   A Desktop Entry Exec value is NOT a shell command line. ShortcutForge
   tokenizes it the way a desktop environment would (double quotes group
   arguments) and then rejects anything that would only make sense to a
   shell: metacharacters, substitution, redirection, globbing, shell
   interpreters with -c, env wrappers, and privilege escalation tools.
   ShortcutForge never launches the program; this validation protects the
   file it writes, because other software will launch it later. */
function tokenizeExec(exec) {
  const tokens = [];
  let cur = '';
  let inQuote = false;
  let started = false;
  for (let i = 0; i < exec.length; i++) {
    const ch = exec[i];
    if (inQuote) {
      if (ch === '"') { inQuote = false; continue; }
      if (ch === '\\') {
        const next = exec[i + 1];
        if (next === '"' || next === '\\') { cur += next; i++; continue; }
        return { ok: false, error: 'Backslash escapes in Exec may only escape a double quote or another backslash.' };
      }
      cur += ch; continue;
    }
    if (ch === '"') { inQuote = true; started = true; continue; }
    if (ch === ' ' || ch === '\t') {
      if (started || cur.length) { tokens.push(cur); cur = ''; started = false; }
      continue;
    }
    if (ch === '\\') {
      const next = exec[i + 1];
      if (next === ' ' || next === '"' || next === '\\') {
        cur += next; started = true; i++; continue;
      }
      return { ok: false, error: 'Backslash escapes in Exec may only escape a space, a double quote, or another backslash.' };
    }
    cur += ch; started = true;
  }
  if (inQuote) return { ok: false, error: 'Exec has an unterminated double quote.' };
  if (started || cur.length) tokens.push(cur);
  return { ok: true, tokens };
}

function validateProgramToken(program) {
  if (!program) return 'Exec must start with a program name or an absolute program path.';
  if (program.startsWith('-')) return 'The Exec program must not start with a dash.';
  if (program.startsWith('/')) {
    if (!/^\/[A-Za-z0-9._+\/-]+$/.test(program) || program.endsWith('/') ||
        program.includes('//') || program.split('/').includes('..')) {
      return 'The Exec program path contains characters that are not allowed.';
    }
  } else if (program.includes('/')) {
    return 'The Exec program must be a plain command name or an absolute path, not a relative path.';
  } else if (!/^[A-Za-z0-9][A-Za-z0-9._+-]*$/.test(program)) {
    return 'The Exec program name contains characters that are not allowed.';
  }
  const base = program.split('/').pop().toLowerCase();
  if (base === 'env') return 'Exec must name the program directly, not through an env wrapper.';
  if (PRIVILEGE_PROGRAMS.has(base)) {
    return 'Exec must not use privilege escalation tools such as sudo or pkexec.';
  }
  return null;
}

function validateExec(exec) {
  if (typeof exec !== 'string') return { ok: false, error: 'Exec is required.' };
  const value = exec.trim();
  if (!value) return { ok: false, error: 'Exec is required.' };
  if (value.length > MAX_EXEC_LENGTH) {
    return { ok: false, error: `Exec must be at most ${MAX_EXEC_LENGTH} characters.` };
  }
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    return { ok: false, error: 'Exec must not contain control characters or newlines.' };
  }
  // Shell metacharacters and substitution have no meaning in a desktop
  // entry and are the classic injection vector, so they are rejected
  // wherever they appear, quoted or not.
  if (/[;|&$`<>]/.test(value)) {
    return { ok: false, error: 'Exec must not contain shell characters such as ; | & $ ` < or >. A shortcut runs one program directly, without a shell.' };
  }
  if (value.includes("'")) {
    return { ok: false, error: 'Exec must not contain single quotes. Use double quotes around arguments that contain spaces.' };
  }
  if (/[*?[\]{}()!]/.test(value)) {
    return { ok: false, error: 'Exec must not contain glob or grouping characters such as * ? [ ] { } ( ) or !.' };
  }
  if (value.includes('~')) {
    return { ok: false, error: 'Exec must not contain ~. Use a full absolute path instead.' };
  }
  if (value.includes('#')) {
    return { ok: false, error: 'Exec must not contain #. A shortcut has no comments.' };
  }
  const tok = tokenizeExec(value);
  if (!tok.ok) return tok;
  const tokens = tok.tokens;
  if (!tokens.length) return { ok: false, error: 'Exec is required.' };
  if (tokens.length > MAX_EXEC_TOKENS) {
    return { ok: false, error: `Exec must have at most ${MAX_EXEC_TOKENS} arguments.` };
  }
  const programError = validateProgramToken(tokens[0]);
  if (programError) return { ok: false, error: programError };
  const base = tokens[0].split('/').pop().toLowerCase();
  if (SHELL_PROGRAMS.has(base) &&
      tokens.slice(1).some(t => t === '-c' || t === '--command' || /^-[a-z]*c[a-z]*$/.test(t))) {
    return { ok: false, error: 'Exec must not run a shell with -c. Name the program to run directly.' };
  }
  for (const token of tokens.slice(1)) {
    if (!/^[A-Za-z0-9 _.\/:+=,@%+-]+$/.test(token)) {
      return { ok: false, error: `Exec argument "${token.slice(0, 40)}" contains characters that are not allowed.` };
    }
    for (let i = 0; i < token.length; i++) {
      if (token[i] === '%') {
        const next = token[i + 1];
        if (!next || !FIELD_CODES.has(next)) {
          return { ok: false, error: `Exec contains an unknown field code "%${next || ''}". Allowed codes include %f, %F, %u, %U, %i, %c, and %k.` };
        }
        i++;
      }
    }
  }
  return { ok: true, value, tokens, program: tokens[0], args: tokens.slice(1) };
}

function validateTryExec(tryExec) {
  if (tryExec === undefined || tryExec === null || tryExec === '') {
    return { ok: true, value: '' };
  }
  if (typeof tryExec !== 'string') return { ok: false, error: 'TryExec must be text.' };
  const value = tryExec.trim();
  if (!value) return { ok: true, value: '' };
  if (/\s/.test(value)) return { ok: false, error: 'TryExec must be one program name or absolute path, without arguments.' };
  const err = validateProgramToken(value);
  if (err) return { ok: false, error: err.replace('Exec', 'TryExec') };
  return { ok: true, value };
}

/* Icon: a theme name (no slash) or an absolute image path. Relative paths
   and parent-directory segments are rejected; existence of an absolute
   path is checked by the engine, which has filesystem access. */
function validateIcon(icon) {
  if (icon === undefined || icon === null || icon === '') return { ok: true, value: '', kind: 'none' };
  if (typeof icon !== 'string') return { ok: false, error: 'Icon must be text.' };
  const value = icon.trim();
  if (!value) return { ok: true, value: '', kind: 'none' };
  if (value.length > 512 || /[\u0000-\u001f\u007f;|$`]/.test(value)) {
    return { ok: false, error: 'Icon contains characters that are not allowed.' };
  }
  if (value.startsWith('/')) {
    if (value.split('/').includes('..') || value.includes('//')) {
      return { ok: false, error: 'The Icon path must not contain .. or empty path segments.' };
    }
    if (!/\.(png|svg|xpm|jpg|jpeg|ico)$/i.test(value)) {
      return { ok: false, error: 'An Icon path must point to a .png, .svg, .xpm, .jpg, or .ico image.' };
    }
    return { ok: true, value, kind: 'path' };
  }
  if (value.includes('/')) {
    return { ok: false, error: 'Icon must be a theme icon name or an absolute image path, not a relative path.' };
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value) || value.includes('..')) {
    return { ok: false, error: 'The Icon theme name contains characters that are not allowed.' };
  }
  return { ok: true, value, kind: 'theme' };
}

function validateWorkingDirectory(dir) {
  if (dir === undefined || dir === null || dir === '') return { ok: true, value: '' };
  if (typeof dir !== 'string') return { ok: false, error: 'Working directory must be text.' };
  const value = dir.trim();
  if (!value) return { ok: true, value: '' };
  if (!value.startsWith('/') || value.split('/').includes('..') ||
      /[\u0000-\u001f\u007f;|$`]/.test(value) || value.length > 512) {
    return { ok: false, error: 'The working directory must be an absolute path without .. segments.' };
  }
  return { ok: true, value };
}

function normalizeList(value, { splitOn, maxItems, maxItemLength }) {
  let items;
  if (Array.isArray(value)) items = value;
  else if (typeof value === 'string') items = value.split(splitOn);
  else if (value === undefined || value === null || value === '') items = [];
  else return null;
  const out = [];
  for (const raw of items) {
    if (typeof raw !== 'string') return null;
    const item = raw.trim();
    if (!item) continue;
    if (item.length > maxItemLength || /[\u0000-\u001f\u007f]/.test(item)) return null;
    if (!out.includes(item)) out.push(item);
  }
  if (out.length > maxItems) return null;
  return out;
}

function slugify(name) {
  const slug = String(name || '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
    .replace(/-+$/g, '');
  return slug || 'shortcut';
}

function validateFilenameStem(stem) {
  if (typeof stem !== 'string') return null;
  const s = stem.trim().toLowerCase().replace(/\.desktop$/i, '');
  if (!/^[a-z0-9][a-z0-9._-]{0,79}$/.test(s) || s.includes('..')) return null;
  return s;
}

/* Validate a create/edit form payload. Returns {ok, errors[], value}.
   Every field is re-validated here in the main process; the renderer is
   never trusted. */
function validateShortcutInput(input) {
  const errors = [];
  if (!isPlainObject(input)) return { ok: false, errors: ['Invalid shortcut data.'] };
  const name = cleanText(input.name, 80);
  if (!name) errors.push('Name is required and must be at most 80 characters, without newlines.');
  const genericName = input.genericName === undefined || input.genericName === ''
    ? '' : cleanText(input.genericName, 80);
  if (genericName === null) errors.push('Generic name must be at most 80 characters, without newlines.');
  const comment = input.comment === undefined || input.comment === ''
    ? '' : cleanText(input.comment, 200);
  if (comment === null) errors.push('Comment must be at most 200 characters, without newlines.');

  const exec = validateExec(input.exec);
  if (!exec.ok) errors.push(exec.error);
  const tryExec = validateTryExec(input.tryExec);
  if (!tryExec.ok) errors.push(tryExec.error);
  const icon = validateIcon(input.icon);
  if (!icon.ok) errors.push(icon.error);
  const workingDirectory = validateWorkingDirectory(input.workingDirectory);
  if (!workingDirectory.ok) errors.push(workingDirectory.error);

  const categories = normalizeList(input.categories,
    { splitOn: /[;,]/, maxItems: 12, maxItemLength: 40 });
  if (categories === null) errors.push('Categories must be a short list of category names.');
  else {
    for (const c of categories) {
      if (!CATEGORY_SET.has(c) && !/^X-[A-Za-z][A-Za-z-]*$/.test(c)) {
        errors.push(`Category "${c}" is not a recognized desktop category.`);
      }
    }
  }
  const keywords = normalizeList(input.keywords,
    { splitOn: /[;,]/, maxItems: 16, maxItemLength: 40 });
  if (keywords === null) errors.push('Keywords must be a short list of words.');
  else if (keywords.some(k => !/^[A-Za-z0-9][A-Za-z0-9 _-]*$/.test(k))) {
    errors.push('Keywords may contain only letters, numbers, spaces, hyphens, and underscores.');
  }

  const location = input.location === undefined ? 'apps' : input.location;
  if (!['apps', 'desktop'].includes(location)) {
    errors.push('Location must be the applications folder or the Desktop folder.');
  }
  let filenameStem = null;
  if (input.filenameStem !== undefined && input.filenameStem !== '') {
    filenameStem = validateFilenameStem(input.filenameStem);
    if (!filenameStem) {
      errors.push('File name may contain only lowercase letters, numbers, dots, hyphens, and underscores, and must not contain ..');
    }
  } else if (name) filenameStem = slugify(name);

  for (const flag of ['terminal', 'hidden', 'noDisplay', 'startupNotify']) {
    if (input[flag] !== undefined && typeof input[flag] !== 'boolean') {
      errors.push(`The ${flag} option must be on or off.`);
    }
  }
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    errors: [],
    value: {
      name, genericName: genericName || '', comment: comment || '',
      exec: exec.value, execTokens: exec.tokens, program: exec.program,
      tryExec: tryExec.value, icon: icon.value, iconKind: icon.kind,
      workingDirectory: workingDirectory.value,
      categories, keywords, location, filenameStem,
      filename: `${filenameStem}.desktop`,
      terminal: input.terminal === true,
      hidden: input.hidden === true,
      noDisplay: input.noDisplay === true,
      startupNotify: input.startupNotify === true,
    },
  };
}

/* An entry id is "<location>:<filename>.desktop" and nothing else. It can
   never contain a slash, so it can never escape its folder. */
function validateEntryId(id) {
  if (typeof id !== 'string') return null;
  const m = /^(apps|desktop):([A-Za-z0-9][A-Za-z0-9._-]{0,99}\.desktop)$/.exec(id);
  if (!m || m[2].includes('..')) return null;
  return { location: m[1], filename: m[2], id };
}

/* ---------------- Desktop entry parsing ---------------- */
function unescapeValue(v) {
  return v.replace(/\\(.)/g, (_m, c) =>
    c === 's' ? ' ' : c === 'n' ? '\n' : c === 't' ? '\t' :
    c === 'r' ? '\r' : c === '\\' ? '\\' : c);
}
function escapeValue(v) {
  return String(v).replace(/\\/g, '\\\\').replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t').replace(/\r/g, '\\r');
}

function parseDesktop(text) {
  const warnings = [];
  const sections = {};
  let current = null;
  const lines = String(text || '').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const sectionMatch = /^\[([^\]]+)\]$/.exec(line);
    if (sectionMatch) {
      current = sectionMatch[1].trim();
      if (!sections[current]) sections[current] = {};
      continue;
    }
    const eq = line.indexOf('=');
    if (eq <= 0) { warnings.push(`Ignored unrecognized line: ${line.slice(0, 60)}`); continue; }
    if (!current) { warnings.push('Key found before any section header.'); continue; }
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim();
    if (Object.prototype.hasOwnProperty.call(sections[current], key)) {
      warnings.push(`Duplicate key "${key}" in [${current}]; the first value is shown.`);
      continue;
    }
    sections[current][key] = value;
  }
  const entry = sections['Desktop Entry'] || {};
  if (!sections['Desktop Entry']) warnings.push('No [Desktop Entry] section found.');
  const list = v => (v ? v.split(';').map(s => s.trim()).filter(Boolean) : []);
  const execRaw = entry.Exec || '';
  const execCheck = execRaw ? validateExec(execRaw) : { ok: false, error: 'No Exec key.' };
  return {
    sections, warnings,
    type: entry.Type || '',
    name: unescapeValue(entry.Name || ''),
    genericName: unescapeValue(entry.GenericName || ''),
    comment: unescapeValue(entry.Comment || ''),
    exec: execRaw,
    execValid: execCheck.ok,
    execError: execCheck.ok ? '' : execCheck.error,
    program: execCheck.ok ? execCheck.program
      : (tokenizeExec(execRaw).tokens || [])[0] || '',
    tryExec: entry.TryExec || '',
    icon: entry.Icon || '',
    categories: list(entry.Categories),
    keywords: list(entry.Keywords),
    workingDirectory: entry.Path || '',
    terminal: parseBool(entry.Terminal) === true,
    hidden: parseBool(entry.Hidden) === true,
    noDisplay: parseBool(entry.NoDisplay) === true,
    startupNotify: parseBool(entry.StartupNotify) === true,
  };
}

/* Apply key changes inside [Desktop Entry] only, preserving every other
   line (comments, unknown keys, Desktop Action sections) exactly.
   A null value removes the key. */
function applyDesktopChanges(text, changes) {
  const lines = String(text || '').split(/\r?\n/);
  // Drop a single trailing empty line so re-joining is stable.
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  let start = -1;
  let end = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const m = /^\s*\[([^\]]+)\]\s*$/.exec(lines[i]);
    if (m) {
      if (start === -1 && m[1].trim() === 'Desktop Entry') start = i;
      else if (start !== -1) { end = i; break; }
    }
  }
  const pending = new Map(Object.entries(changes));
  if (start === -1) {
    const block = ['[Desktop Entry]'];
    for (const [k, v] of pending) if (v !== null) block.push(`${k}=${v}`);
    return [...block, ...lines].join('\n') + '\n';
  }
  const out = [];
  const seen = new Set();
  let insertAt = null;
  for (let i = 0; i < lines.length; i++) {
    // The first line after the [Desktop Entry] section is where new keys
    // belong. Record the position in the OUTPUT array, because removals
    // above shift it relative to the input line numbers.
    if (i === end) insertAt = out.length;
    if (i > start && i < end) {
      const eq = lines[i].indexOf('=');
      const key = eq > 0 ? lines[i].slice(0, eq).trim() : '';
      if (key && Object.prototype.hasOwnProperty.call(changes, key)) {
        // Replace the first occurrence; drop later duplicates of a changed
        // key so no stale value can win in another desktop environment.
        if (!seen.has(key)) {
          seen.add(key);
          pending.delete(key);
          if (changes[key] !== null) out.push(`${key}=${changes[key]}`);
        }
        continue;
      }
    }
    out.push(lines[i]);
  }
  if (pending.size) {
    const additions = [];
    for (const [k, v] of pending) if (v !== null) additions.push(`${k}=${v}`);
    out.splice(insertAt === null ? out.length : insertAt, 0, ...additions);
  }
  return out.join('\n') + '\n';
}

function changesFromValue(value) {
  const changes = {
    Type: 'Application',
    Version: '1.0',
    Name: escapeValue(value.name),
    Exec: value.exec,
    Terminal: value.terminal ? 'true' : 'false',
  };
  changes.GenericName = value.genericName ? escapeValue(value.genericName) : null;
  changes.Comment = value.comment ? escapeValue(value.comment) : null;
  changes.TryExec = value.tryExec || null;
  changes.Icon = value.icon || null;
  changes.Path = value.workingDirectory || null;
  changes.Categories = value.categories.length ? value.categories.join(';') + ';' : null;
  changes.Keywords = value.keywords.length ? value.keywords.join(';') + ';' : null;
  changes.StartupNotify = value.startupNotify ? 'true' : null;
  changes.Hidden = value.hidden ? 'true' : null;
  changes.NoDisplay = value.noDisplay ? 'true' : null;
  return changes;
}

function serializeDesktop(value) {
  const changes = changesFromValue(value);
  const order = ['Type', 'Version', 'Name', 'GenericName', 'Comment', 'Exec',
    'TryExec', 'Icon', 'Path', 'Terminal', 'Categories', 'Keywords',
    'StartupNotify', 'Hidden', 'NoDisplay'];
  const lines = ['[Desktop Entry]'];
  for (const key of order) {
    if (changes[key] !== null && changes[key] !== undefined) {
      lines.push(`${key}=${changes[key]}`);
    }
  }
  return lines.join('\n') + '\n';
}

/* Human-readable list of key lines that differ between two file bodies. */
function diffDesktop(beforeText, afterText) {
  const before = parseDesktop(beforeText).sections['Desktop Entry'] || {};
  const after = parseDesktop(afterText).sections['Desktop Entry'] || {};
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
  const diff = [];
  for (const key of keys) {
    if (before[key] === after[key]) continue;
    diff.push({
      key,
      before: before[key] === undefined ? '(not set)' : before[key],
      after: after[key] === undefined ? '(removed)' : after[key],
    });
  }
  return diff;
}

/* ---------------- Duplicates, filtering, export ---------------- */
function duplicateKey(entry) {
  const name = String(entry.name || '').trim().toLowerCase();
  const exec = String(entry.exec || '').trim().replace(/\s+/g, ' ');
  if (!name || !exec) return null;
  return `${name}\n${exec}`;
}
function duplicateGroups(entries) {
  const byKey = new Map();
  for (const e of entries) {
    const key = duplicateKey(e);
    if (!key) continue;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(e);
  }
  return [...byKey.values()].filter(g => g.length > 1)
    .map(g => ({ name: g[0].name, exec: g[0].exec, ids: g.map(e => e.id),
      locations: g.map(e => e.location) }));
}
function sameExecGroups(entries) {
  const byExec = new Map();
  for (const e of entries) {
    const exec = String(e.exec || '').trim().replace(/\s+/g, ' ');
    if (!exec) continue;
    if (!byExec.has(exec)) byExec.set(exec, []);
    byExec.get(exec).push(e);
  }
  return [...byExec.entries()].filter(([, g]) => g.length > 1)
    .map(([exec, g]) => ({ exec, ids: g.map(e => e.id),
      names: g.map(e => e.name) }));
}
function findDuplicatesFor(candidate, entries, excludeId) {
  const key = duplicateKey(candidate);
  if (!key) return [];
  return entries.filter(e => e.id !== excludeId && duplicateKey(e) === key)
    .map(e => ({ id: e.id, name: e.name, location: e.location, filename: e.filename }));
}

function entryStatus(entry) {
  if (entry.symlink) return 'symlink';
  if (entry.hidden) return 'hidden';
  if (entry.noDisplay) return 'nodisplay';
  return 'enabled';
}
function filterEntries(entries, filters) {
  const f = isPlainObject(filters) ? filters : {};
  const query = String(f.query || '').trim().toLowerCase();
  return entries.filter(e => {
    if (f.location && f.location !== 'all' && e.location !== f.location) return false;
    if (f.category && f.category !== 'all' &&
        !(e.categories || []).includes(f.category)) return false;
    if (f.status && f.status !== 'all') {
      if (f.status === 'broken') { if (!e.broken) return false; }
      else if (f.status === 'duplicate') { if (!e.duplicate) return false; }
      else if (entryStatus(e) !== f.status) return false;
    }
    if (query) {
      const hay = [e.name, e.genericName, e.comment, e.exec, e.icon,
        e.filename, e.location, ...(e.categories || []), ...(e.keywords || [])]
        .join(' ').toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });
}

function summarize(entries) {
  const groups = duplicateGroups(entries);
  return {
    total: entries.length,
    apps: entries.filter(e => e.location === 'apps').length,
    desktop: entries.filter(e => e.location === 'desktop').length,
    enabled: entries.filter(e => entryStatus(e) === 'enabled').length,
    hidden: entries.filter(e => e.hidden).length,
    noDisplay: entries.filter(e => e.noDisplay && !e.hidden).length,
    broken: entries.filter(e => e.broken).length,
    invalidExec: entries.filter(e => e.exec && !e.execValid).length,
    symlinks: entries.filter(e => e.symlink).length,
    duplicateGroups: groups.length,
    duplicateEntries: groups.reduce((a, g) => a + g.ids.length, 0),
  };
}

function buildExportObject(entries, generatedAt) {
  return {
    app: 'ShortcutForge',
    version: '1.0.2',
    owner: 'A.R.J',
    generatedAt: generatedAt || new Date().toISOString(),
    summary: summarize(entries),
    shortcuts: entries.map(e => ({
      name: e.name, location: e.location, filename: e.filename,
      exec: e.exec, icon: e.icon, categories: e.categories,
      comment: e.comment, terminal: !!e.terminal,
      hidden: !!e.hidden, noDisplay: !!e.noDisplay,
      broken: !!e.broken, duplicate: !!e.duplicate, symlink: !!e.symlink,
    })),
  };
}
function buildExportText(entries, generatedAt) {
  const data = buildExportObject(entries, generatedAt);
  const s = data.summary;
  const lines = [
    'ShortcutForge shortcut list by A.R.J',
    `Generated: ${data.generatedAt}`,
    `Total: ${s.total} (${s.apps} in applications folder, ${s.desktop} on Desktop)`,
    `Enabled: ${s.enabled}  Hidden: ${s.hidden}  NoDisplay: ${s.noDisplay}  ` +
      `Broken Exec: ${s.broken}  Duplicate groups: ${s.duplicateGroups}`,
    '',
  ];
  for (const e of data.shortcuts) {
    const flags = [
      e.hidden ? 'Hidden' : null,
      e.noDisplay ? 'NoDisplay' : null,
      e.broken ? 'BROKEN EXEC' : null,
      e.duplicate ? 'DUPLICATE' : null,
      e.symlink ? 'SYMLINK (not followed)' : null,
    ].filter(Boolean).join(', ');
    lines.push(`- ${e.name || e.filename} [${e.location}/${e.filename}]` +
      (flags ? ` (${flags})` : ''));
    if (e.exec) lines.push(`    Exec: ${e.exec}`);
    if (e.icon) lines.push(`    Icon: ${e.icon}`);
    if (e.categories.length) lines.push(`    Categories: ${e.categories.join(';')}`);
    if (e.comment) lines.push(`    Comment: ${e.comment}`);
  }
  return lines.join('\n') + '\n';
}

/* Resolve ".." lexically before deciding: a path that merely passes
   through a normal folder on its way into /proc, /sys, or /dev is still
   a system path. Callers additionally realpath the parent folder so a
   symlinked folder cannot smuggle the write into a system tree. */
function isForbiddenSystemPath(p) {
  if (typeof p !== 'string' || !p.startsWith('/')) return true;
  const parts = [];
  for (const seg of p.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') parts.pop(); else parts.push(seg);
  }
  return ['proc', 'sys', 'dev'].includes(parts[0]);
}

module.exports = { isForbiddenSystemPath,
  MAX_ENTRIES_PER_DIR, MAX_FILE_BYTES, ALLOWED_CATEGORIES,
  validateSettings, tokenizeExec, validateExec, validateTryExec,
  validateIcon, validateWorkingDirectory, validateShortcutInput,
  validateEntryId, validateFilenameStem, slugify, parseDesktop,
  applyDesktopChanges, changesFromValue, serializeDesktop, diffDesktop,
  duplicateKey, duplicateGroups, sameExecGroups, findDuplicatesFor,
  entryStatus, filterEntries, summarize, buildExportObject, buildExportText,
  parseBool, escapeValue, unescapeValue,
};
