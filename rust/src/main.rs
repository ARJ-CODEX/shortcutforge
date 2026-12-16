// ShortcutForge Rust assessment helper by A.R.J.
// Reads desktop-entry files on stdin, separated by a line containing only
// "@@@", and prints one JSON line:
// {"entries":N,"withExec":N,"hidden":N,"nameChecksum":N,"execChecksum":N}
// Used only to measure Rust against the JavaScript parser in core.js on
// identical input with identical output. See docs/RUST_ASSESSMENT.md.
use std::io::{self, Read};

const MAX_ENTRIES: u64 = 10_000;

fn checksum(s: &str) -> u64 {
    // Same checksum as tools/bench.mjs: sum of UTF-16 code units weighted
    // by position, wrapping. Bench inputs are ASCII, so chars == code units.
    let mut acc: u64 = 0;
    for (i, c) in s.chars().enumerate() {
        acc = acc.wrapping_add((c as u64).wrapping_mul(i as u64 + 1));
    }
    acc
}

fn main() {
    let mut text = String::new();
    if io::stdin().read_to_string(&mut text).is_err() {
        println!("{{\"entries\":0,\"withExec\":0,\"hidden\":0,\"nameChecksum\":0,\"execChecksum\":0}}");
        return;
    }
    let mut entries: u64 = 0;
    let mut with_exec: u64 = 0;
    let mut hidden: u64 = 0;
    let mut name_checksum: u64 = 0;
    let mut exec_checksum: u64 = 0;

    for chunk in text.split("\n@@@\n") {
        if chunk.trim().is_empty() {
            continue;
        }
        if entries >= MAX_ENTRIES {
            break; // same safety cap as tools/bench.mjs
        }
        entries += 1;
        let mut in_entry = false;
        let mut name = String::new();
        let mut exec = String::new();
        let mut is_hidden = false;
        for line in chunk.lines() {
            let line = line.trim();
            if line.starts_with('[') && line.ends_with(']') {
                in_entry = line == "[Desktop Entry]";
                continue;
            }
            if !in_entry {
                continue;
            }
            if let Some(eq) = line.find('=') {
                let key = line[..eq].trim();
                let value = line[eq + 1..].trim();
                match key {
                    "Name" if name.is_empty() => name = value.to_string(),
                    "Exec" if exec.is_empty() => exec = value.to_string(),
                    "Hidden" if value == "true" => is_hidden = true,
                    _ => {}
                }
            }
        }
        if !exec.is_empty() {
            with_exec += 1;
        }
        if is_hidden {
            hidden += 1;
        }
        name_checksum = name_checksum.wrapping_add(checksum(&name));
        exec_checksum = exec_checksum.wrapping_add(checksum(&exec));
    }
    println!(
        "{{\"entries\":{},\"withExec\":{},\"hidden\":{},\"nameChecksum\":{},\"execChecksum\":{}}}",
        entries, with_exec, hidden, name_checksum, exec_checksum
    );
}
