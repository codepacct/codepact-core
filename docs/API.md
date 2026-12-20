# API Reference

## `parseContractErrors(source, filename?)`

Parse a Rust source file and extract all `#[contracterror]` enums.

```typescript
import { parseContractErrors } from "@codepact/core";

const source = fs.readFileSync("src/error.rs", "utf8");
const enums = parseContractErrors(source, "src/error.rs");
```

### Returns

```typescript
interface ContractError {
  name: string;
  file: string;
  isPublic: boolean;
  line: number;
  column: number;
  variants: Variant[];
  attributeArgs?: string;
  attributeSpan: { start: number; end: number };
  bodySpan: { start: number; end: number };
}
```

## `analyze(enums, config?)`

Analyze parsed enums and produce findings.

```typescript
import { analyze } from "@codepact/core";

const findings = analyze(enums, {
  ranges: { TokenError: { min: 100, max: 199 } },
  strict: true,
});
```

### Returns

```typescript
interface Finding {
  ruleId: string;
  severity: "error" | "warning" | "advice";
  message: string;
  file: string;
  line: number;
  column: number;
  enumName?: string;
  variantName?: string;
  value?: number;
  data?: Record<string, unknown>;
}
```

## `summarize(findings)`

Summarize findings into counts by severity.

```typescript
import { summarize } from "@codepact/core";

const summary = summarize(findings);
// { errors: 2, warnings: 1, advice: 0, total: 3 }
```

## `toText(findings)`

Format findings as plain text.

```typescript
import { toText } from "@codepact/core";

console.log(toText(findings));
```

## `toMarkdown(findings)`

Format findings as Markdown.

```typescript
import { toMarkdown } from "@codepact/core";

fs.writeFileSync("report.md", toMarkdown(findings));
```

## `toGithubAnnotations(findings)`

Format findings as GitHub Actions annotations.

```typescript
import { toGithubAnnotations } from "@codepact/core";

for (const annotation of toGithubAnnotations(findings)) {
  console.log(`::${annotation.level} file=${annotation.file},line=${annotation.line}::${annotation.message}`);
}
```

## `createBaseline(findings)`

Create a baseline from findings.

```typescript
import { createBaseline } from "@codepact/core";

const baseline = createBaseline(findings);
fs.writeFileSync(".codepact-baseline.json", JSON.stringify(baseline));
```

## `compareBaseline(findings, baseline)`

Compare findings against a baseline.

```typescript
import { compareBaseline } from "@codepact/core";

const { suppressed, new: newFindings, stale } = compareBaseline(
  findings,
  baseline,
);
```

## `loadConfig(configPath)`

Load configuration from a file.

```typescript
import { loadConfig } from "@codepact/core";

const config = loadConfig(".codepact.config.json");
```

## `validateConfig(config)`

Validate a configuration object.

```typescript
import { validateConfig } from "@codepact/core";

validateConfig(config); // throws if invalid
```

## `KNOWN_RULES`

All known rule identifiers.

```typescript
import { KNOWN_RULES } from "@codepact/core";

console.log(KNOWN_RULES);
// ["duplicate-code", "duplicate-ignore", "gapless-allocation", ...]
```

## `RULES`

All available rules with metadata.

```typescript
import { RULES } from "@codepact/core";

for (const [id, rule] of Object.entries(RULES)) {
  console.log(`${id}: ${rule.description}`);
}
```
