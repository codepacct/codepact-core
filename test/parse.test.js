import test from "node:test"
import assert from "node:assert/strict"
import { analyze } from "../src/analyze.js"

import { parseContractErrors } from "../src/parse.js"



test("reads variant names, explicit codes and hexadecimal codes", () => {
	const source = [
		"use soroban_sdk::contracterror;",
		"",
		"#[contracterror]",
		"#[derive(Copy, Clone, Debug, Eq, PartialEq)]",
		"#[repr(u32)]",
		"pub enum LedgerError {",
		"    NotInitialized = 1,",
		"    AlreadyClosed = 0x10,",
		"    Unauthorized,",
		"}",
	].join("\n")

	const [declaration] = parseContractErrors(source, "ledger.rs")

	assert.equal(declaration.name, "LedgerError")
	assert.equal(declaration.file, "ledger.rs")
	assert.equal(declaration.line, 3)
	assert.deepEqual(
		declaration.variants.map((variant) => [variant.name, variant.value, variant.line]),
		[
			["NotInitialized", 1, 7],
			["AlreadyClosed", 16, 8],
			["Unauthorized", null, 9],
		],
	)
})

test("ignores the attribute inside comments", () => {
	const source = [
		"/// Historically this was #[contracterror] but it was removed.",
		"/*",
		" #[contracterror]",
		" pub enum Ghost { A = 1 }",
		"*/",
		"pub struct NotAnError;",
	].join("\n")

	assert.deepEqual(parseContractErrors(source, "ghost.rs"), [])
})

test("ignores the attribute inside string literals", () => {
	const source = [
		'pub const DOC: &str = "see #[contracterror] pub enum Fake { A = 1 }";',
		"",
		"#[contracterror]",
		"pub enum RealError {",
		"    Boom = 7,",
		"}",
	].join("\n")

	const declarations = parseContractErrors(source, "real.rs")

	assert.equal(declarations.length, 1)
	assert.equal(declarations[0].name, "RealError")
})

test("finds several enums in one file", () => {
	const source = [
		"#[contracterror]",
		"pub enum First {",
		"    A = 1,",
		"}",
		"",
		"#[contracterror]",
		"pub enum Second {",
		"    B = 2,",
		"}",
	].join("\n")

	assert.deepEqual(
		parseContractErrors(source, "pair.rs").map((declaration) => declaration.name),
		["First", "Second"],
	)
})

test("skips per-variant attributes", () => {
	const source = [
		"#[contracterror]",
		"pub enum Gated {",
		'    #[cfg(feature = "testutils")]',
		"    OnlyInTests = 900,",
		"    Always = 901,",
		"}",
	].join("\n")

	const [declaration] = parseContractErrors(source, "gated.rs")

	assert.deepEqual(
		declaration.variants.map((variant) => [variant.name, variant.value]),
		[
			["OnlyInTests", 900],
			["Always", 901],
		],
	)
})

test("a trailing comma does not produce an empty variant", () => {
	const withTrailingComma = parseContractErrors(
		["#[contracterror]", "pub enum E {", "    A = 1,", "}"].join("\n"),
	)
	const withoutTrailingComma = parseContractErrors(
		["#[contracterror]", "pub enum E {", "    A = 1", "}"].join("\n"),
	)

	assert.equal(withTrailingComma[0].variants.length, 1)
	assert.equal(withoutTrailingComma[0].variants.length, 1)
})

test("resolves same-scope constants and simple arithmetic", () => {
	const source = ["const BASE: u32 = 200;", "#[contracterror]", "enum E {", " A = BASE, B = BASE + 1, C = 0xff - 1, D,", "}"].join("\n")
	assert.deepEqual(parseContractErrors(source)[0].variants.map(({name, value}) => [name, value]), [["A", 200], ["B", 201], ["C", 254], ["D", null]])
})

test("preserves unknown, complex, ambiguous and overflowing expressions as unresolved", () => {
	const source = ["const DUP: u32 = 1;", "const DUP: u32 = 2;", "#[contracterror]", "enum E {", " A = UNKNOWN, B = 1 << 4, C = DUP, D = 0 - 1, E = 4294967295 + 1, F,", "}"].join("\n")
	const variants = parseContractErrors(source)[0].variants
	assert.deepEqual(variants.map((v) => [v.name, v.value, v.valueState]), [["A", null, "unresolved"], ["B", null, "unresolved"], ["C", null, "unresolved"], ["D", null, "unresolved"], ["E", null, "unresolved"], ["F", null, undefined]])
})

test("does not resolve constants from a different module scope or macro arguments", () => {
	const source = ["macro_call!(const FAKE: u32 = 3;);", "mod other { const BASE: u32 = 100; }", "mod own { const BASE: u32 = 200;", "#[contracterror]", "enum E { A = BASE, B = FAKE }", "}"].join("\n")
	const variants = parseContractErrors(source)[0].variants
	assert.equal(variants[0].value, 200)
	assert.equal(variants[1].valueState, "unresolved")
})

test("recognizes path-qualified and whitespace-padded contracterror attributes", () => {
	const source = [
		"#[soroban_sdk::contracterror]", "pub enum First { A = 1 }",
		"#[ contracterror ]", "pub enum Second { B = 2 }",
		"#[ ::foo :: bar :: contracterror ]", "pub enum Third { C = 3 }",
		"#[r#type::模块::contracterror]", "pub enum Fourth { D = 4 }",
	].join("\n")
	assert.deepEqual(parseContractErrors(source).map(({ name, line }) => [name, line]), [
		["First", 1], ["Second", 3], ["Third", 5], ["Fourth", 7],
	])
})

test("does not confuse similar attributes or quoted qualified attributes", () => {
	const source = [
		'const DOC: &str = "#[soroban_sdk::contracterror] pub enum Fake { A = 1 }";',
		"// #[other::contracterror]", "#[not_contracterror]", "enum NotAnError { A = 1 }",
		"#[contracterror_extra]", "enum AlsoNotAnError { B = 2 }",
	].join("\n")
	assert.deepEqual(parseContractErrors(source), [])
})

test("bounds a missing enum by the next qualified attribute", () => {
	const source = [
		"#[contracterror]", "struct NotAnEnum;",
		"#[soroban_sdk::contracterror]", "enum Real { A = 1 }",
	].join("\n")
	assert.deepEqual(parseContractErrors(source).map(({ name, line }) => [name, line]), [["Real", 3]])
})


test("resolves constants in a qualified contracterror enum", () => {
	const source = "const BASE: u32 = 200;\n#[soroban_sdk::contracterror]\nenum E { A = BASE, B = BASE + 1 }"
	assert.deepEqual(parseContractErrors(source)[0].variants.map((v) => v.value), [200, 201])
})


test("resolves decimal and hexadecimal literals with a u32 suffix", () => {
	const source = [
		"#[contracterror]",
		"enum E {",
		"    Decimal = 300u32,",
		"    Hexadecimal = 0x12Cu32,",
		"    Underscore = 1_000u32,",
		"    Zero = 0u32,",
		"    Maximum = 4294967295u32,",
		"}",
	].join("\n")

	const [declaration] = parseContractErrors(source)

	assert.deepEqual(
		declaration.variants.map(({ name, value }) => [name, value]),
		[
			["Decimal", 300],
			["Hexadecimal", 300],
			["Underscore", 1000],
			["Zero", 0],
			["Maximum", 4294967295],
		],
	)
})

test("preserves unsupported suffixes and overflowing literals as unresolved", () => {
	const source = [
		"#[contracterror]",
		"enum E {",
		"    Unsupported = 300u64,",
		"    Signed = 300i32,",
		"    Overflow = 4294967296u32,",
		"}",
	].join("\n")

	const [declaration] = parseContractErrors(source)

	assert.deepEqual(
		declaration.variants.map(({ name, value, valueState }) => [
			name, value, valueState,
		]),
		[
			["Unsupported", null, "unresolved"],
			["Signed", null, "unresolved"],
			["Overflow", null, "unresolved"],
		],
	)
})


test("suffixed literals participate in duplicate checks", () => {
	const source = [
		"#[contracterror]",
		"enum E { A = 300u32, B = 0x12Cu32 }",
	].join("\n")

	const findings = analyze(parseContractErrors(source))

	assert.equal(findings.length, 1)
	assert.equal(findings[0].rule, "duplicate-discriminant")
})

test("suffixed literals participate in range checks", () => {
	const source = [
		"#[contracterror]",
		"enum E { InRange = 205u32, OutOfRange = 300u32 }",
	].join("\n")

	const findings = analyze(parseContractErrors(source), {
		ranges: { E: [200, 299] },
	})

	assert.equal(findings.length, 1)
	assert.equal(findings[0].rule, "range-violation")
	assert.match(findings[0].message, /OutOfRange/)
})

test("resolves suffixed constants and simple arithmetic", () => {
	const source = [
		"const BASE: u32 = 200u32;",
		"#[contracterror]",
		"enum E { A = BASE, B = 300u32 + 1, C = 0x12Cu32 - 1 }",
	].join("\n")

	const [declaration] = parseContractErrors(source)

	assert.deepEqual(
		declaration.variants.map(({ name, value }) => [name, value]),
		[
			["A", 200],
			["B", 301],
			["C", 299],
		],
	)
})
