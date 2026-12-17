# CLI Reference

## Usage

```bash
codepact [options] [paths...]
```

Checks that a Soroban workspace keeps its error-code contract. Scans Rust sources for `#[contracterror]` enums and reports duplicate discriminants, cross-contract code collisions and overlapping code ranges.

## Options

| Option | Alias | Description |
|--------|-------|-------------|
| `--json` | | Emit machine readable JSON instead of text. With `--version`, prints `{"version":"..."}`. |
| `--markdown` | | Emit a Markdown registry table instead of text. |
| `--format <name>` | | Output format: `text`, `json`, `markdown`, or `github`. |
| `--out <file>` | | Write the report to a file instead of stdout. |
| `--config <file>` | | JSON config with `ranges` and/or `ignore` keys. |
| `--strict` | | Treat warnings as failures. |
| `--write-baseline <file>` | | Record current findings as accepted. |
| `--baseline <file>` | | Report and fail only on findings not in the baseline. |
| `--version` | `-v` | Print the Codepact version and exit. |
| `--help` | `-h` | Show this message. |

## Version Output

### Plain Text (Default)

```bash
$ codepact --version
0.2.0

$ codepact -v
0.2.0
```

### JSON Format

```bash
$ codepact --version --json
{"version":"0.2.0"}

$ codepact -v --json
{"version":"0.2.0"}
```

The JSON output is useful for scripting and automation where parsing plain text would be fragile.

## Exit Codes

| Code | Meaning |
|------|---------|
| 0 | No errors (and no warnings when `--strict` is set) |
| 1 | At least one finding failed the run |
| 2 | The tool could not run (bad arguments, unreadable file) |

## Examples

### Scan a Workspace

```bash
codepact .
```

### Output JSON Report

```bash
codepact --json > report.json
```

### Output Markdown Registry

```bash
codepact --markdown > registry.md
```

### Use GitHub Annotations (in CI)

```bash
codepact --format=github
```

### Strict Mode (Fail on Warnings)

```bash
codepact --strict
```

### Baseline Workflow

```bash
# Record current findings as baseline
codepact --write-baseline baseline.json

# Later: only report new findings
codepact --baseline baseline.json
```

## Configuration

Create a `codepact.config.json` file:

```json
{
  "ranges": {
    "MyError": [100, 199]
  },
  "ignore": ["implicit-discriminant"]
}
```

Then run:

```bash
codepact --config codepact.config.json
```

## Environment Variables

| Variable | Description |
|----------|-------------|
| `GITHUB_ACTIONS` | When set to `true`, automatically enables `--format=github` for GitHub Actions annotations. |