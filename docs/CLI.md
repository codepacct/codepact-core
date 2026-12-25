# CLI Reference

`codepact` scans Rust source files for `#[contracterror]` enums and verifies
that a Soroban workspace keeps its error-code contract.

## Synopsis

```bash
codepact [options] [paths...]
```

When run directly from the repository:

```bash
node bin/codepact.js [options] [paths...]
```

## Positional arguments

| Argument | Default | Description |
| --- | --- | --- |
| `paths...` | `.` | One or more `.rs` files or directories to scan recursively. |

Use `--` to stop option parsing: every argument after `--` is treated as a
path, even if it starts with `-`.

Directories named `.git`, `node_modules`, `target`, `dist`, and `build` are
skipped automatically. Overlapping or repeated paths are deduplicated by
resolved real path so enums are never counted twice.

## Options

`--exclude <glob>` may be repeated to skip matching directories before files are read. Patterns match directory names and slash-separated relative paths, for example `--exclude vendor --exclude fixtures/**`.

| Flag | Default | Description |
| --- | --- | --- |
| `--json` | `false` | Emit machine-readable JSON (`enums`, `findings`, and optional `baseline`) instead of text. Cannot be combined with `--markdown`, `--summary`, or `--format`. |
| `--markdown` | `false` | Emit a Markdown error-code registry table instead of text. Cannot be combined with `--json`, `--summary`, or `--format`. |
| `--summary` | `false` | Print only the single-line counts summary (`<enums> enum(s), <errors> error(s), <warnings> warning(s).`) without the registry table or finding details. Cannot be combined with `--json`, `--markdown`, or `--format`. |
| `--format <name>` | `text` | Output format: `text`, `json`, `markdown`, or `github`. Also accepts `--format=<name>`. Cannot be combined with `--json`, `--markdown`, or `--summary`. |
| `--out <file>` | stdout | Write the report to `<file>` instead of stdout. Cannot point to the same file as `--baseline` or `--write-baseline`. |
| `--config <file>` | none | Path to a JSON configuration file with `ranges` and/or `ignore` keys. See [`docs/CONFIG.md`](CONFIG.md). |
| `--max-findings <n>` | none | Print at most `<n>` findings, in the usual order, and report how many were omitted. `<n>` must be a positive integer. The counts and exit code still cover every finding. |
| `--require-enums` | `false` | Fail with exit code `1` if no `#[contracterror]` enums are found across the scanned paths. |
| `--no-color` | `false` | Never colour the text report. Colour is otherwise used when stdout is a terminal and `NO_COLOR` is not set. |
| `--strict` | `false` | Treat warnings as failures (exit code `1`). |
| `--fail-on-unresolved` | `false` | Fail with exit code `1` if any explicit discriminant cannot be resolved. Works with `--json` and `--markdown`; implicit discriminants remain warnings. |
| `--write-baseline <file>` | none | Record current findings as an accepted baseline JSON file and exit `0`. Fails with exit code `2` if `<file>` already exists. Cannot be combined with `--baseline`. |
| `--baseline <file>` | none | Compare current findings against a recorded baseline file, reporting and failing only on findings not in the baseline. Cannot be combined with `--write-baseline`. |
| `-v`, `--version` | `false` | Print the Codepact version and exit `0`. |
| `-h`, `--help` | `false` | Print usage information and exit `0`. |

### Require at least one enum

Use `codepact --require-enums contracts/` in CI when a successful scan should
cover at least one Rust `#[contracterror]` enum.

If the combined scan finds none, Codepact writes the usual report, lists the
scanned paths on stderr, and exits with status `1`. With no paths it scans the
current directory (`.`). Without the flag, an empty scan succeeds.

### Limit the findings printed

Use `--max-findings <n>` to keep a first run on a large workspace readable:

```bash
node bin/codepact.js --max-findings 1 examples/broken
```

The summary counts every finding and says how many were left out:

```text
2 enum(s), 2 error(s), 1 warning(s). 2 finding(s) omitted.
```

The cap applies to text, Markdown, JSON and GitHub annotations. JSON output
gains an `omittedFindings` count when findings are left out. `--summary` prints
no findings, so its output is unchanged, and `--write-baseline` always records
every finding.

### GitHub Actions behavior

When `GITHUB_ACTIONS=true` is set in the environment and no explicit output
format (`--json`, `--markdown`, `--summary`, or `--format`) is given, Codepact emits
`::error` and `::warning` workflow commands alongside the text report.

When `--out <file>` is used together with `--format github` (or automatic
GitHub Actions detection), the report is written to `<file>` and the workflow
annotations are still written to stdout.

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Clean run: no errors (and no warnings when `--strict` is set), no unresolved discriminants when `--fail-on-unresolved` is set, or `--help`, `--version`, or `--write-baseline` completed. |
| `1` | A finding failed the run (at least one error, or at least one warning with `--strict`), an explicit discriminant could not be resolved under `--fail-on-unresolved`, or required enums were missing (`--require-enums`). |
| `2` | Execution error: the tool could not run (unknown or conflicting flags, missing flag argument, invalid config, unreadable path, or `--write-baseline` target already exists). |

## Examples

### JSON output

Emit the parsed enums and findings as JSON for scripts or CI pipelines:

```bash
node bin/codepact.js contracts/ --json
```

Write the JSON report to a file:

```bash
node bin/codepact.js contracts/ --format json --out report.json
```

### Markdown registry

Generate a Markdown registry table of every error code and save it to docs:

```bash
node bin/codepact.js contracts/ --markdown --out docs/ERROR_CODES.md
```

### Unresolved discriminants

Unresolved explicit discriminants are excluded from collision and range checks.
By default they are reported without failing the run, even under `--strict`.
Use `--fail-on-unresolved` to fail when any variant uses an expression the
lexical parser cannot evaluate:

```bash
node bin/codepact.js contracts/ --fail-on-unresolved
```

### Baseline workflow

Record existing findings in a new baseline file for review:

```bash
node bin/codepact.js contracts/ --config codepact.config.json --write-baseline codepact.baseline.json
```

On subsequent runs, fail only on new findings not present in the baseline:

```bash
node bin/codepact.js contracts/ --config codepact.config.json --baseline codepact.baseline.json
```

### Summary output

Print only the stable single-line counts summary (`<enums> enum(s), <errors> error(s), <warnings> warning(s).`) for CI wrappers:

```bash
node bin/codepact.js --summary examples/broken
```

### Strict mode

Fail the run on both errors and warnings (exit code `1`):

```bash
node bin/codepact.js contracts/ --strict
```

Combine strict mode with a config and baseline in CI:

```bash
node bin/codepact.js contracts/ --config codepact.config.json --baseline codepact.baseline.json --strict
```

## JSON finding schema

Each entry in the top-level `findings` array emitted by `--json` / `--format json` has the following shape (produced by `analyze()` in `src/analyze.js`):

| Field | Type | Always present | Description |
| --- | --- | --- | --- |
| `rule` | `string` | Yes | Rule identifier (e.g. `empty-enum`, `attribute-misplaced`, `duplicate-discriminant`, `code-collision`, `range-violation`, `range-overlap`, `implicit-discriminant`). |
| `severity` | `"error" \| "warning"` | Yes | Finding severity. Errors always fail the run (exit code `1`); warnings fail when `--strict` is set. |
| `file` | `string` | Yes | Source file path where the finding was reported. |
| `line` | `number` | Yes | 1-based line number in `file`. |
| `identity` | `string[]` | Yes | Stable, line-independent key used by `--baseline` / `--write-baseline` to match accepted findings across line shifts. Validated in `src/baseline.js` to have at least 3 non-empty strings, with `identity[0]` equal to `rule`. |
| `message` | `string` | Yes | Human-readable explanation of the finding. |

No optional fields are added on individual finding objects; variant-specific findings encode the enum and variant names inside `identity` and `message`.

### `identity` formats by rule

- `empty-enum` (no variant): `["empty-enum", file, enumName]`
- `attribute-misplaced` (no variant): `["attribute-misplaced", file, itemKind, itemName]`
- `implicit-discriminant` (with variant): `["implicit-discriminant", file, enumName, variantName]`
- `duplicate-discriminant` (with variant): `["duplicate-discriminant", file, enumName, variantName, previousVariantName, code]`
- `range-violation` (with variant): `["range-violation", file, enumName, variantName, code, rangeMin, rangeMax]`
- `code-collision` (with variants): `["code-collision", sideAJson, sideBJson]` (sorted for order independence)
- `range-overlap` (enum spans): `["range-overlap", sideAJson, sideBJson]` (sorted for order independence)

Because `line` is excluded from `identity`, moving an enum or variant up or down in a file does not invalidate its baseline entry.

### Finding examples

Without a variant (`empty-enum`):

```json
{
  "rule": "empty-enum",
  "severity": "warning",
  "file": "contracts/token/src/errors.rs",
  "line": 3,
  "identity": ["empty-enum", "contracts/token/src/errors.rs", "EmptyError"],
  "message": "EmptyError has no variants and cannot represent a failure. Add an error variant or remove the empty enum."
}
```

With a variant (`implicit-discriminant`):

```json
{
  "rule": "implicit-discriminant",
  "severity": "warning",
  "file": "contracts/token/src/errors.rs",
  "line": 6,
  "identity": ["implicit-discriminant", "contracts/token/src/errors.rs", "TokenError", "Unauthorized"],
  "message": "TokenError::Unauthorized has no explicit discriminant. Its numeric code depends on declaration order, so inserting a variant above it silently changes the code every client already depends on."
}
```
