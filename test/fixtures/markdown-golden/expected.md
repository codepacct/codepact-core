# Contract error registry

| Code | Enum | Variant | Source |
| ---: | --- | --- | --- |
| 7 | `Pipe\|Error` | `Known` | contracts/with\|pipe and-newline.rs:5 |
| 100 | `SecondError` | `Earlier` | contracts/second.rs:2 |
| 200 | `SecondError` | `Later` | contracts/second.rs:3 |
| _unresolved_ | `Pipe\|Error` | `Unresolved` | contracts/with\|pipe and-newline.rs:6 |

1 explicit discriminant(s) could not be resolved and were not checked.

## Findings

| Severity | Rule | Location | Detail |
| --- | --- | --- | --- |
| error | `code-collision` | contracts/a\|b c.rs:9 | First line second \| line |
