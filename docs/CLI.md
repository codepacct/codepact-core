# Codepact CLI

## Require at least one enum

Use `codepact --require-enums contracts/` in CI when a successful scan should
cover at least one Rust `#[contracterror]` enum.

If the combined scan finds none, Codepact writes the usual report, lists the
scanned paths on stderr, and exits with status 1. With no paths it scans the
current directory (`.`). Without the flag, an empty scan succeeds.
