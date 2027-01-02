import test from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { readFileSync } from "node:fs"

import { toText, toMarkdown, toGithubAnnotations } from "../src/report.js"

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url))

test("registry example Markdown matches CLI generated output", () => {
	const generatedDirectory = mkdtempSync(join(tmpdir(), "codepact-registry-"))
	const generatedFile = join(generatedDirectory, "registry.md")

	try {
		const result = spawnSync(
			process.execPath,
			["bin/codepact.js", "examples/registry", "--markdown", "--out", generatedFile],
			{ cwd: repositoryRoot, encoding: "utf8" },
		)

		assert.equal(result.status, 0, result.stderr)
		assert.equal(
			readFileSync(generatedFile, "utf8"),
			readFileSync(join(repositoryRoot, "examples/registry.md"), "utf8"),
		)
	} finally {
		rmSync(generatedDirectory, { recursive: true, force: true })
	}
})

function countUnescapedPipes(line) {
	let count = 0
	for (let i = 0; i < line.length; i++) {
		if (line[i] === "\\") {
			i++
			continue
		}
		if (line[i] === "|") count++
	}
	return count
}

test("toMarkdown preserves ordinary sorting and structure", () => {
	const enums = [
		{
			name: "RouterError",
			file: "contracts/router.rs",
			line: 1,
			variants: [
				{ name: "Later", value: 200, line: 4 },
				{ name: "Implicit", value: null, line: 5 },
				{ name: "Earlier", value: 100, line: 3 },
			],
		},
	]
	const output = toMarkdown(enums, [])
	const lines = output.split("\n")

	assert.equal(lines[2], "| Code | Enum | Variant | Source |")
	assert.equal(lines[4], "| 100 | `RouterError` | `Earlier` | contracts/router.rs:3 |")
	assert.equal(lines[5], "| 200 | `RouterError` | `Later` | contracts/router.rs:4 |")
	assert.equal(lines[6], "| _implicit_ | `RouterError` | `Implicit` | contracts/router.rs:5 |")
	assert.equal(lines[10], "No issues found.")
})

test("toMarkdown escapes pipes, backslashes, and line breaks in registry and finding rows", () => {
	const enums = [
		{
			name: "WeirdError",
			file: "contracts\\dir|v1\nerr\r\npath\\",
			line: 2,
			variants: [{ name: "Bad", value: 42, line: 3 }],
		},
	]
	const findings = [
		{
			rule: "code-collision",
			severity: "error",
			file: "contracts\\dir|v1\nerr\\",
			line: 2,
			message: "Line 1\nLine 2 | C:\\path\\",
		},
	]

	const output = toMarkdown(enums, findings)
	const lines = output.split("\n")

	// Registry header + separator + 1 data row, blank, ## Findings, blank, header + separator + 1 finding row
	assert.equal(lines.length, 11)

	const registryRow = lines[4]
	assert.equal(countUnescapedPipes(registryRow), 5)
	assert.equal(
		registryRow,
		"| 42 | `WeirdError` | `Bad` | contracts\\\\dir\\|v1 err path\\\\:3 |",
	)

	const findingRow = lines[10]
	assert.equal(countUnescapedPipes(findingRow), 5)
	assert.equal(
		findingRow,
		"| error | `code-collision` | contracts\\\\dir\\|v1 err\\\\:2 | Line 1 Line 2 \\| C:\\\\path\\\\ |",
	)
})

test("toGithubAnnotations formats error and warning findings as exact workflow commands", () => {
	const findings = [
		{
			rule: "duplicate-discriminant",
			severity: "error",
			file: "contracts/router/src/error.rs",
			line: 17,
			message: "RouterError::IdenticalAddresses reuses code 300, already assigned to RouterError::Paused on line 12.",
		},
		{
			rule: "implicit-discriminant",
			severity: "warning",
			file: "contracts/factory/src/error.rs",
			line: 19,
			message: "FactoryError::Unknown has no explicit discriminant.",
		},
	]

	assert.equal(
		toGithubAnnotations(findings),
		[
			"::error file=contracts/router/src/error.rs,line=17::RouterError::IdenticalAddresses reuses code 300, already assigned to RouterError::Paused on line 12.",
			"::warning file=contracts/factory/src/error.rs,line=19::FactoryError::Unknown has no explicit discriminant.",
		].join("\n"),
	)
	assert.equal(toGithubAnnotations([]), "")
})

test("toGithubAnnotations escapes percent signs, line breaks, colons, and commas", () => {
	const findings = [
		{
			rule: "code-collision",
			severity: "error",
			file: "contracts/a,b:100%\r\nerr.rs",
			line: 7,
			message: "First line 100%\nSecond line %0A\r\nThird line",
		},
		{
			rule: "implicit-discriminant",
			severity: "warning",
			file: "",
			line: null,
			message: "Line A\rLine B",
		},
	]

	assert.equal(
		toGithubAnnotations(findings),
		[
			"::error file=contracts/a%2Cb%3A100%25%0D%0Aerr.rs,line=7::First line 100%25%0ASecond line %250A%0D%0AThird line",
			"::warning::Line A%0DLine B",
		].join("\n"),
	)
})

test("toMarkdown matches the committed golden document", () => {
	const readFixture = (name) =>
		readFileSync(new URL(`./fixtures/markdown-golden/${name}`, import.meta.url), "utf8").replace(/\r\n?/g, "\n")
	const enums = JSON.parse(readFixture("enums.json"))
	const findings = JSON.parse(readFixture("findings.json"))

	assert.equal(toMarkdown(enums, findings) + "\n", readFixture("expected.md"))
})

const mixedFindings = [
	{ rule: "code-collision", severity: "error", file: "a.rs", line: 1, message: "first" },
	{ rule: "implicit-discriminant", severity: "warning", file: "a.rs", line: 2, message: "second" },
]

test("toText paints errors red and warnings yellow when colour is enabled", () => {
	const output = toText([], mixedFindings, { color: true })

	assert.ok(output.includes("\x1b[31merror\x1b[0m: a.rs:1"), output)
	assert.ok(output.includes("\x1b[33mwarning\x1b[0m: a.rs:2"), output)
})

test("toText and toMarkdown emit no escape codes unless colour is asked for", () => {
	assert.ok(!toText([], mixedFindings).includes("\x1b"))
	assert.ok(!toText([], mixedFindings, { color: false }).includes("\x1b"))
	assert.ok(!toMarkdown([], mixedFindings, { color: true }).includes("\x1b"))
})
