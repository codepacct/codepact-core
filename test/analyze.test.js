import test from "node:test"
import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"

import { analyze, summarize } from "../src/analyze.js"
import { parseContractErrors } from "../src/parse.js"

function declaration(name, file, variants) {
	return {
		name,
		file,
		line: 1,
		variants: variants.map(([variantName, value], index) => ({
			name: variantName,
			value,
			line: index + 2,
		})),
	}
}

test("flags a repeated code inside one enum", () => {
	const findings = analyze([
		declaration("PairError", "pair.rs", [
			["AlreadyInitialized", 54],
			["InsufficientLiquidity", 54],
		]),
	])

	assert.equal(findings.length, 1)
	assert.equal(findings[0].rule, "duplicate-discriminant")
	assert.equal(findings[0].severity, "error")
	assert.match(findings[0].message, /E0081/)
})

test("points a cross-enum collision to the variant that defines the shared code", () => {
	const findings = analyze([
		declaration("RouterError", "router.rs", [["PairNotFound", 300]]),
		declaration("FactoryError", "factory.rs", [["OtherError", 200], ["NotInitialized", 300]]),
	])

	assert.equal(findings.length, 1)
	assert.deepEqual(findings[0], {
		rule: "code-collision",
		identity: [
			"code-collision",
			JSON.stringify(["factory.rs", "FactoryError", [["300", ["NotInitialized"]]]]),
			JSON.stringify(["router.rs", "RouterError", [["300", ["PairNotFound"]]]]),
		],
		severity: "error",
		file: "factory.rs",
		line: 3,
		message: "RouterError (router.rs) and FactoryError (factory.rs) both define code 300. " +
			"A caller that only sees the numeric code cannot tell which contract rejected the call.",
	})
})

test("overlapping ranges without a shared code are a warning, not an error", () => {
	const findings = analyze([
		declaration("RouterError", "router.rs", [
			["A", 200],
			["B", 310],
		]),
		declaration("FactoryError", "factory.rs", [
			["C", 300],
			["D", 305],
		]),
	])

	assert.equal(findings.length, 1)
	assert.equal(findings[0].rule, "range-overlap")
	assert.equal(findings[0].severity, "warning")
})

test("disjoint ranges produce no findings", () => {
	const findings = analyze([
		declaration("PairError", "pair.rs", [
			["A", 100],
			["B", 120],
		]),
		declaration("RouterError", "router.rs", [
			["C", 200],
			["D", 220],
		]),
	])

	assert.deepEqual(findings, [])
})

test("an implicit discriminant is reported once per variant", () => {
	const findings = analyze([
		declaration("TokenError", "token.rs", [
			["A", 1],
			["B", null],
		]),
	])

	assert.equal(findings.length, 1)
	assert.equal(findings[0].rule, "implicit-discriminant")
	assert.equal(findings[0].line, 3)
})

test("suffixed codes participate in duplicate, collision and range checks", () => {
	const source = [
		"#[contracterror]", "enum First { A = 300u32, B = 0x12Cu32, Outside = 450_u32 }",
		"#[contracterror]", "enum Second { Collision = 300u32 }",
	].join("\n")
	const enums = parseContractErrors(source, "codes.rs")
	const findings = analyze(enums, { ranges: { First: [300, 399] } })
	for (const rule of ["duplicate-discriminant", "code-collision", "range-violation"]) {
		assert.ok(findings.some((entry) => entry.rule === rule), rule)
	}
})

test("a declared range is enforced", () => {
	const enums = [
		declaration("RouterError", "router.rs", [
			["InRange", 205],
			["OutOfRange", 300],
		]),
	]

	const findings = analyze(enums, { ranges: { RouterError: [200, 299] } })

	assert.equal(findings.length, 1)
	assert.equal(findings[0].rule, "range-violation")
	assert.match(findings[0].message, /OutOfRange/)
})

test("ignored rules are dropped", () => {
	const enums = [declaration("TokenError", "token.rs", [["A", null]])]

	assert.equal(analyze(enums).length, 1)
	assert.equal(analyze(enums, { ignore: ["implicit-discriminant"] }).length, 0)
})

test("summarize counts errors and warnings separately", () => {
	const findings = [
		{ severity: "error" },
		{ severity: "warning" },
		{ severity: "warning" },
	]

	assert.deepEqual(summarize(findings), { errors: 1, warnings: 2 })
})

test("end to end: parse then analyze a colliding pair of contracts", () => {
	const router = parseContractErrors(
		["#[contracterror]", "pub enum RouterError {", "    PairNotFound = 300,", "}"].join("\n"),
		"router.rs",
	)
	const factory = parseContractErrors(
		["#[contracterror]", "pub enum FactoryError {", "    NotInitialized = 300,", "}"].join("\n"),
		"factory.rs",
	)

	const findings = analyze([...router, ...factory])

	assert.equal(summarize(findings).errors, 1)
})

test("resolved constants participate in collisions while unresolved expressions are not implicit", () => {
	const source = ["const BASE: u32 = 200;", "#[contracterror]", "enum E { A = BASE, B = 200, C = unknown(), D }"].join("\n")
	const findings = analyze(parseContractErrors(source))
	assert.deepEqual(findings.map((finding) => finding.rule), ["duplicate-discriminant", "implicit-discriminant"])
	assert.match(findings[1].message, /E::D/)
})

test("reports unresolved expressions transparently in text and markdown", async () => {
	const { toText, toMarkdown } = await import("../src/report.js")
	const enums = parseContractErrors("#[contracterror]\nenum E { A = external::CODE }")
	const findings = analyze(enums)
	assert.deepEqual(findings, [])
	assert.match(toText(enums, findings), /unresolved/)
	assert.match(toText(enums, findings), /could not be resolved and were not checked/)
	assert.match(toMarkdown(enums, findings), /_unresolved_/)
	assert.match(toMarkdown(enums, findings), /No issues found in resolved codes/)
})

test("CLI finds collisions involving constants", async () => {
	const { mkdtempSync, writeFileSync, rmSync } = await import("node:fs")
	const { tmpdir } = await import("node:os")
	const { join } = await import("node:path")
	const { spawnSync } = await import("node:child_process")
	const dir = mkdtempSync(join(tmpdir(), "codepact-const-"))
	try {
		writeFileSync(join(dir, "errors.rs"), "const BASE: u32 = 200;\n#[contracterror]\nenum A { X = BASE + 1 }\n#[contracterror]\nenum B { Y = 201 }")
		const result = spawnSync(process.execPath, [fileURLToPath(new URL("../bin/codepact.js", import.meta.url)), "--json", dir], { encoding: "utf8" })
		assert.equal(result.status, 1, result.stderr)
		assert.ok(JSON.parse(result.stdout).findings.some((finding) => finding.rule === "code-collision"))
	} finally { rmSync(dir, { recursive: true, force: true }) }
})

test("misplaced attributes produce suppressible error findings with locations", async () => {
	const { parseContractErrorItems } = await import("../src/parse.js")
	const parsed = parseContractErrorItems("#[contracterror]\npub struct Wrong;\n", "wrong.rs")
	const findings = analyze(parsed.enums, {}, parsed.misplaced)
	assert.equal(findings.length, 1)
	assert.equal(findings[0].rule, "attribute-misplaced")
	assert.equal(findings[0].severity, "error")
	assert.equal(findings[0].line, 1)
	assert.match(findings[0].message, /struct Wrong/)
	assert.deepEqual(analyze(parsed.enums, { ignore: ["attribute-misplaced"] }, parsed.misplaced), [])
	const valid = parseContractErrorItems("#[contracterror]\nenum Right { A = 100 }", "right.rs")
	assert.deepEqual(analyze(valid.enums, {}, valid.misplaced), [])
})

test("reports empty contract error enums and respects ignore configuration", () => {
	const enums = parseContractErrors("// leading comment\n#[contracterror]\nenum Empty { /* no variants */ }\n#[contracterror]\nenum Nonempty { A = 100 }", "errors.rs")
	const findings = analyze(enums)
	assert.equal(findings.length, 1)
	assert.equal(findings[0].rule, "empty-enum")
	assert.equal(findings[0].severity, "warning")
	assert.equal(findings[0].file, "errors.rs")
	assert.equal(findings[0].line, 2)
	assert.match(findings[0].message, /Empty.*no variants/)
	assert.deepEqual(analyze(enums, { ignore: ["empty-enum"] }), [])
})


test("reports negative and above-u32 discriminants with their variant and line", () => {
	const enums = parseContractErrors([
		"#[contracterror]",
		"enum HostError {",
		"    Max = 4294967295,",
		"    TooLarge = 4294967296,",
		"    Negative = -1,",
		"}",
	].join("\n"), "host.rs")
	const findings = analyze(enums).filter((finding) => finding.rule === "code-out-of-range")
	assert.deepEqual(findings.map(({ rule, file, line, message }) => ({ rule, file, line, message })), [
		{
			rule: "code-out-of-range",
			file: "host.rs",
			line: 4,
			message: "HostError::TooLarge = 4294967296 is outside the u32 range 0-4294967295.",
		},
		{
			rule: "code-out-of-range",
			file: "host.rs",
			line: 5,
			message: "HostError::Negative = -1 is outside the u32 range 0-4294967295.",
		},
	])
})

test("ignores unresolved duplicate-const variants while reporting resolved collisions", () => {
	const source = [
		"const DUP: u32 = 100;",
		"const DUP: u32 = 200;",
		"#[contracterror]",
		"enum First {",
		"    Ambiguous = DUP,",
		"    Shared = 100,",
		"}",
		"#[contracterror]",
		"enum Second {",
		"    Duplicate = 100,",
		"}",
	].join("\n")

	const enums = parseContractErrors(source, "ambiguous.rs")
	assert.equal(enums[0].variants[0].value, null)
	assert.equal(enums[0].variants[0].valueState, "unresolved")

	const findings = analyze(enums)
	assert.equal(findings.length, 1)
	assert.equal(findings[0].rule, "code-collision")
	assert.match(findings[0].message, /100/)
	assert.doesNotMatch(findings[0].message, /Ambiguous/)
})
