'use strict';
/* ShortcutForge in-app guide by A.R.J. Mirrors GUIDE.md. */
window.SHORTCUTFORGE_GUIDE = [
  ['Install and start',
   'AppImage: make the file executable (chmod +x ShortcutForge-1.0.2-linux-x86_64.AppImage), then run it. ' +
   'Debian package: sudo apt install ./ShortcutForge-1.0.2-linux-amd64.deb, then launch ShortcutForge from the applications menu. ' +
   'Verify downloads with sha256sum -c SHA256SUMS.txt before installing. Packages are unsigned; the checksums are the integrity check.'],
  ['What ShortcutForge manages',
   'Only your own shortcuts: .desktop files in ~/.local/share/applications (shown in menus) and ~/Desktop (shown on the desktop). ' +
   'System shortcuts in /usr/share/applications are never edited and never listed for editing. ShortcutForge never launches the programs ' +
   'your shortcuts point to; it only reads and writes the shortcut files themselves.'],
  ['Overview',
   'Counts of all shortcuts, how many live in each folder, how many are enabled, hidden, or NoDisplay, how many have a broken Exec target, ' +
   'and how many duplicate groups exist. Export the full list as text or JSON from here or from the Shortcuts view.'],
  ['Shortcuts list, search, and filters',
   'Every shortcut with its name, Exec, icon, categories, folder, and status. Search matches name, comment, Exec, icon, categories, and keywords. ' +
   'Filter by folder, status (enabled, Hidden, NoDisplay, broken, duplicate, symbolic link), or category. Select a shortcut to see its details, ' +
   'edit it, duplicate it into the editor, or change its Hidden/NoDisplay state.'],
  ['Create a shortcut',
   'Open Create / Edit, fill in Name and Exec, and optionally a comment, icon, categories, keywords, working directory, and terminal/startup options. ' +
   'Choose the applications folder or the Desktop folder and a file name. Press Preview: you see the exact .desktop file that would be written, ' +
   'any warnings, and any duplicate warning. Nothing is written until you press Confirm. Cancel writes nothing. Creating never overwrites an existing file.'],
  ['Exec rules (important)',
   'Exec is not a shell command. Write one program, either a plain command name found in your PATH or an absolute path, followed by plain arguments. ' +
   'Use double quotes around arguments that contain spaces, and field codes such as %f, %F, %u, %U, %i, %c, or %k when needed. Shell characters ' +
   '(; | & $ ` < >), single quotes, globs, ~, shell interpreters with -c, env wrappers, and sudo/pkexec are rejected with an explanation, ' +
   'because other software will launch this file later and it must stay safe.'],
  ['Icon rules',
   'Icon is either a theme icon name (for example text-editor) or an absolute path to an existing .png, .svg, .xpm, .jpg, or .ico image. ' +
   'Relative paths are rejected. A theme name is accepted as written; whether it exists depends on your icon theme. An absolute path that does ' +
   'not exist is rejected before anything is written, and existing shortcuts with a missing icon file are flagged.'],
  ['Edit a shortcut',
   'Select a shortcut, then Edit. The form is filled from the file. Preview shows a line-by-line diff of the [Desktop Entry] keys that would change; ' +
   'comments, unknown keys, and Desktop Action sections in the file are preserved. Confirm saves atomically after writing a backup; Cancel changes nothing. ' +
   'The folder and file name are the shortcut identity and cannot be changed by editing; create a new shortcut instead.'],
  ['Enable, disable: Hidden and NoDisplay',
   'NoDisplay=true keeps the shortcut installed but hides it from menus. Hidden=true removes it from menus and desktop environments treat it as deleted. ' +
   'Turning both off re-enables the shortcut. Every change goes through Preview with a diff, then Confirm, and a timestamped backup of the previous ' +
   'file is saved in ~/.local/share/shortcutforge/backups before the write.'],
  ['Health: duplicates and broken targets',
   'Duplicates are shortcuts with the same name and the same Exec; the Health view groups them, and shortcuts that merely share an Exec are listed separately. ' +
   'A broken Exec target means the program does not exist or is not executable, the command is not found in your PATH, the Exec value is invalid, or there is ' +
   'no Exec at all. Detection only checks existence; nothing is launched. Fix a broken shortcut by editing its Exec, or hide it with NoDisplay.'],
  ['Symbolic links',
   'A .desktop symbolic link is listed with its target shown, but ShortcutForge never follows, edits, or writes through symbolic links, and it refuses to ' +
   'write into a folder reached through a symbolic link. Replace the link with a real file if you want to manage it here.'],
  ['Backups and recovery',
   'Before every edit or Hidden/NoDisplay change, the previous file is copied to ~/.local/share/shortcutforge/backups with a timestamped name and ' +
   'owner-only permissions. To restore, copy the backup back over the shortcut file yourself, or edit the shortcut to match the backup contents. ' +
   'ShortcutForge does not delete shortcuts; hide them with NoDisplay or Hidden instead.'],
  ['Export',
   'Export list (text) or Export list (JSON) writes a report generated from a fresh scan: every shortcut with folder, Exec, icon, categories, and status flags. ' +
   'You choose the destination in a save dialog; canceling writes nothing.'],
  ['Settings and accessibility',
   'Reduced motion, whether hidden entries are shown in the list by default, and the default folder for new shortcuts are saved on this device only. ' +
   'Navigation is via the hamburger menu, with a Back button for the previous view and a Close button in the menu. All controls are keyboard reachable ' +
   'with visible focus, type is sized for readability, and the system reduced-motion preference is respected.'],
  ['Data safety',
   'ShortcutForge works fully offline: the renderer cannot connect anywhere (CSP connect-src \'none\'), there is no telemetry, and no program is ever launched. ' +
   'It reads and writes only ~/.local/share/applications, ~/Desktop, its backup folder, and its settings file, always after preview and confirmation for writes. ' +
   'The renderer is sandboxed with context isolation, no Node integration, and a narrow validated IPC bridge. On close, nothing is left running: ' +
   'ShortcutForge starts no timers, workers, or child processes.'],
  ['Pro and sponsorship',
   'Planned architecture only in this release: no checkout, no wallet address, and no paid feature is required. ' +
   'Official details will be published by A.R.J when available.'],
  ['Troubleshooting',
   'A new menu shortcut does not appear: check it is not Hidden or NoDisplay, that its categories are recognized, and give the desktop a few seconds to rescan; ' +
   'some desktops need a log-out and log-in. A Desktop shortcut shows as untrusted: right-click it on the desktop and choose Allow Launching (ShortcutForge ' +
   'already makes Desktop files executable). Broken Exec after an update: the program moved; edit Exec to the new path. Icon missing: the theme name may not ' +
   'exist in your theme; use an absolute image path instead. A folder note says a folder is a symbolic link: ShortcutForge will not write through it by design.'],
  ['Contributors',
   'Verified bug reporters may opt in to be credited by name and GitHub profile as development contributors. ' +
   'A.R.J remains the owner. No credit is added without verification and explicit consent.'],
  ['License',
   'Proprietary A.R.J License. See the LICENSE file in the repository.'],
  ['Closing the app',
   'Closing ShortcutForge always asks first: choose Stay to keep using the app, or Exit to close it. If something could be lost or interrupted — for example unsaved shortcut editor changes — the dialog says exactly what will happen before you decide. Stay is the safe default. Cleanup runs only after you confirm Exit, so no helper processes, timers, or half-finished operations are left behind. Moving between views inside the app stays immediate unless unsaved data or a running operation would be affected.'],
];
