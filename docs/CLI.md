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

## JSON output schema

When `--json` or `--format json` is passed, Codepact writes one JSON object to
stdout (or `--out <file>`).

### Top-level object

| Field | Type | Presence | Description |
| --- | --- | --- | --- |
| `enums` | `ErrorEnum[]` | Always | Every parsed `#[contracterror]` enum across the scanned paths. |
| `findings` | `Finding[]` | Always | Findings to report, after `--baseline` filtering and `--max-findings` capping. |
| `omittedFindings` | `number` | Only when `--max-findings` omits at least one finding | Number of findings excluded from `findings` by `--max-findings`. |
| `baseline` | `BaselineStatus` | Only when `--baseline` or `--write-baseline` is passed | Summary of baseline recording or comparison. |

### `ErrorEnum` and `Variant`

| Object | Field | Type | Presence | Description |
| --- | --- | --- | --- | --- |
| `ErrorEnum` | `name` | `string` | Always | Rust enum identifier. |
| `ErrorEnum` | `file` | `string` | Always | Path relative to the current working directory (or the input path when equal). |
| `ErrorEnum` | `line` | `number` | Always | 1-based line number of the `#[contracterror]` attribute. |
| `ErrorEnum` | `variants` | `Variant[]` | Always | Variants declared inside the enum body. |
| `Variant` | `name` | `string` | Always | Variant identifier. |
| `Variant` | `value` | `number \| null` | Always | Resolved numeric discriminant, or `null` when implicit or unresolved. |
| `Variant` | `valueState` | `"unresolved"` | Only when an explicit expression cannot be resolved | Distinguishes an unresolved explicit expression from an implicit variant. |
| `Variant` | `line` | `number` | Always | 1-based line number of the variant declaration. |

### `Finding`

| Field | Type | Presence | Description |
| --- | --- | --- | --- |
| `rule` | `string` | Always | Rule id from `RULES` (see [`docs/RULES.md`](RULES.md)). |
| `severity` | `"error" \| "warning"` | Always | Severity of the finding. |
| `file` | `string` | Always | Path associated with the finding. |
| `line` | `number` | Always | 1-based line number where the finding is reported. |
| `identity` | `string[]` | Always | Stable, line-independent identity used by baselines (see below). |
| `message` | `string` | Always | Human-readable explanation. |

### Finding identity

`identity` is a non-empty array of non-empty strings with at least 3 elements.
The first element is always the `rule` id. Line numbers are deliberately
excluded so moving lines inside a file does not invalidate a recorded baseline.
Two findings with the same `identity` in one run are rejected as ambiguous when
creating or comparing a baseline.

| Rule | `identity` elements |
| --- | --- |
| `empty-enum` | `["empty-enum", file, enumName]` |
| `attribute-misplaced` | `["attribute-misplaced", file, kind, name]` |
| `code-out-of-range` | `["code-out-of-range", file, enumName, variantName, String(value)]` |
| `duplicate-discriminant` | `["duplicate-discriminant", file, enumName, variantName, previousVariantName, String(value)]` |
| `code-collision` | `["code-collision", sideAJson, sideBJson]` (sorted; each side is JSON of `[file, enumName, [[String(value), sortedVariantNames], ...]]`) |
| `range-violation` | `["range-violation", file, enumName, variantName, String(value), String(low), String(high)]` |
| `range-overlap` | `["range-overlap", sideAJson, sideBJson]` (sorted; each side is JSON of `[file, enumName, min, max]`) |
| `implicit-discriminant` | `["implicit-discriminant", file, enumName, variantName]` |

### `BaselineStatus`

| Field | Type | Presence | Description |
| --- | --- | --- | --- |
| `written` | `number` | Only with `--write-baseline` | Number of unique finding identities written to the baseline file. |
| `accepted` | `number` | Always (when `baseline` is present) | Number of current findings matched by the baseline (`0` for `--write-baseline`). |
| `stale` | `string[][]` | Always (when `baseline` is present) | Sorted baseline identities no longer present in the current scan (`[]` for `--write-baseline`). |

The baseline file written by `--write-baseline` contains `{ "version": 1, "findings": string[][] }`
with sorted `identity` arrays.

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
