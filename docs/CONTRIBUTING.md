# Contributing to Codepact Core

## Development Setup

```bash
# Clone the repository
git clone https://github.com/codepacct/codepact-core.git
cd codepact-core

# Install dependencies (none required)
npm install

# Run tests
npm test

# Run the CLI
node bin/codepact.js examples/clean --strict
```

## Project Structure

```
codepact-core/
├── bin/
│   └── codepact.js          # CLI entry point
├── src/
│   ├── index.js             # Public API
│   ├── index.d.ts           # TypeScript definitions
│   ├── parse.js             # Rust parser
│   ├── analyze.js           # Rule engine
│   ├── config.js            # Configuration loader
│   ├── report.js            # Output formatters
│   ├── comments.js          # Comment generator
│   └── baseline.js          # Baseline manager
├── docs/
│   ├── API.md               # API reference
│   ├── RULES.md             # Rules reference
│   └── CONTRIBUTING.md      # This file
├── examples/
│   ├── clean/               # Clean example workspace
│   ├── broken/              # Broken example workspace
│   └── glob/                # Glob pattern examples
├── test/
│   ├── parse.test.js        # Parser tests
│   ├── analyze.test.js      # Analyzer tests
│   ├── config.test.js       # Config tests
│   ├── cli.test.js          # CLI tests
│   ├── baseline.test.js     # Baseline tests
│   ├── pack.test.js         # Package tests
│   └── report.test.js       # Report tests
├── scripts/
│   └── generate-types.sh    # TypeScript generator
├── package.json
├── README.md
└── LICENSE
```

## Making Changes

### 1. Create a branch

```bash
git checkout -b feat/my-feature
```

### 2. Make your changes

Follow the existing code style:
- Use ES modules (`import`/`export`)
- No external dependencies
- Comprehensive error messages
- Full test coverage

### 3. Add tests

Every change must include tests:

```javascript
// test/my-feature.test.js
import { test } from "node:test";
import assert from "node:assert/strict";

test("my feature works", () => {
  // Arrange
  const input = "test input";

  // Act
  const result = myFeature(input);

  // Assert
  assert.equal(result, "expected output");
});
```

### 4. Update documentation

If you change the public API:
- Update `src/index.d.ts` with new types
- Update `docs/API.md` with examples
- Update `docs/RULES.md` if adding rules

### 5. Run tests

```bash
npm test
```

### 6. Submit a PR

- Describe the change clearly
- Reference the issue it fixes
- Include test results

## Code Style

- **Modules**: ES modules only
- **Imports**: Use `.js` extension
- **Naming**: camelCase for functions, PascalCase for types
- **Errors**: Descriptive messages with context
- **Tests**: Node.js built-in test runner

## Release Process

1. Update version in `package.json`
2. Update `CHANGELOG.md`
3. Create a git tag
4. Publish to npm

```bash
npm version patch
git push --tags
npm publish
```
