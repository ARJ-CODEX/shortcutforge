# Rust Assessment — ShortcutForge

Owner: A.R.J. Rule: Rust only where a measured benefit exists, with a safe fallback.

## Hot path assessed

Desktop-entry parsing: turning `.desktop` file bodies into name, Exec, and Hidden state plus checksums. That is the only parsing ShortcutForge does, and it happens once per list refresh (user-triggered), not in a sampling loop. The other candidate paths were reviewed and are not hot: duplicate grouping and filtering are linear passes over at most a few thousand small records, Exec validation is a single tokenization per file, and broken-target checks are filesystem `stat`/`access` calls whose cost is I/O, not computation. The dominant real cost of a refresh is reading the files themselves, which a native helper would not remove.

## Measurement

`cargo build --release --manifest-path rust/Cargo.toml`, then `node tools/bench.mjs`. Identical input for both implementations, identical output required (the benchmark fails on any mismatch, including the shared 10,000-entry safety cap). Rust timing includes process spawn and stdin transfer, because that is how a helper would actually be used. Note the comparison favors Rust: the helper extracts only Name/Exec/Hidden, while the JavaScript `parseDesktop` additionally validates every Exec value, parses categories/keywords/flags, and collects warnings. The build machine had no real user `.desktop` files in the two managed folders, so synthetic workloads were used; 40 shortcuts is a typical user, 500 is a heavy user, and 20,000 (capped at 10,000) is beyond any real desktop.

| Workload | JavaScript | Rust helper (incl. spawn) | Speedup |
|---|---|---|---|
| Synthetic typical user, 40 shortcuts | 7.006 ms | 32.984 ms | 0.21x |
| Synthetic heavy user, 500 shortcuts | 51.265 ms | 39.788 ms | 1.29x |
| Synthetic extreme, 20,000 shortcuts (capped at 10,000) | 938.248 ms | 209.100 ms | 4.49x |

Absolute times are pessimistic (shared build machine under load), but the direction is clear and consistent with the earlier FORGE assessments.

## Decision

Defer Rust; do not ship a helper. At a realistic shortcut count (tens of files), process spawn alone costs several times the entire JavaScript parse, so a Rust helper would make every refresh slower. Even at 500 shortcuts — far more than a typical user folder — the saving is about 11 ms once per user-triggered refresh, in exchange for shipping, signing, and maintaining a native binary and giving up the extra validation the JavaScript parser performs. Rust only wins clearly on a synthetic 20,000-file workload that the safety cap truncates and no desktop produces. The JavaScript parser in `core.js` is therefore the shipped path, with the entry cap, file-size cap, and output bounds as its safety limits.

The benchmark source is kept in `rust/` so the decision can be re-measured if shortcut counts or the refresh model change. Revisit if a future feature parses sustained high-volume data (for example indexing every icon theme on the system), where a long-lived Rust process could amortise spawn cost.
