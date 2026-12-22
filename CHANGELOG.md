# Changelog

## Unreleased

### Fixed

- Installs codex bridge 0.4.0 and token diet 0.2.0, which fix safety bugs in both. See their changelogs.
- With Claude Code installed through npm (`claude.ps1`), adding codex bridge failed with `unknown option '--ui'`, after any earlier entry had already been removed.
- A server you already had under one of the four names was removed without asking. The installer now asks first (`-Force` skips the question), and puts the old entry back if adding the new one fails.
- A failed download or build could leave a previously working tool broken. Each tool is now built in a temporary folder and swapped in only when it works.
- One tool failing stopped the whole run. The others are now installed, and a summary lists what failed. The exit code is 1 if anything did.
- Folders with non-English characters or `[ ]` in their path, and a relative `-Dest`, broke the install.
- A desktop icon that cannot be created is now a warning, not an error.

### Changed

- Each tool is installed at a fixed commit instead of the tip of `main`.
- An existing tool folder is no longer updated with `git pull`. It is replaced by a fresh download, and kept as `<tool>.old-<date>` if it has another git origin or anything of yours in it.

### Added

- `-Force` option.
- Installer tests (`node --test test/install.test.mjs`).
