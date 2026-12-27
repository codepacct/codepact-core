import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

import { analyze } from "../src/analyze.js"
import { parseContractErrors } from "../src/parse.js"
import { blankComments } from "../src/comments.js"
import { analyze } from "../src/analyze.js"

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

test("ignores attributes inside nested block comments and preserves line numbers", () => {
	const source = [
		"/*",
		" outer",
		" /* nested",
		"  #[contracterror]",
		"  pub enum Ghost { A = 1 }",
		" */",
		"*/",
		"#[contracterror]",
		"pub enum RealError {",
		"    Boom = 7,",
		"}",
	].join("\n")

	const clean = blankComments(source)
	assert.equal(clean.split("\n").length, source.split("\n").length)
	assert.doesNotMatch(clean, /pub enum Ghost/)
	assert.equal((clean.match(/contracterror/g) ?? []).length, 1)

	const declarations = parseContractErrors(source, "nested.rs")
	assert.deepEqual(declarations.map(({ name, line }) => [name, line]), [["RealError", 8]])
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

test("preserves unknown, complex and ambiguous expressions as unresolved while retaining out-of-range values", () => {
	const source = ["const DUP: u32 = 1;", "const DUP: u32 = 2;", "#[contracterror]", "enum E {", " A = UNKNOWN, B = 1 << 4, C = DUP, D = 0 - 1, E = 4294967295 + 1, F,", "}"].join("\n")
	const variants = parseContractErrors(source)[0].variants
	assert.deepEqual(variants.map((v) => [v.name, v.value, v.valueState]), [["A", null, "unresolved"], ["B", null, "unresolved"], ["C", null, "unresolved"], ["D", -1, undefined], ["E", 4294967296, undefined], ["F", null, undefined]])
})

test("marks duplicate const declarations ambiguous without checking unresolved variants", () => {
	const source = [
		"const DUP: u32 = 77;",
		"const DUP: u32 = 78;",
		"const ONE: u32 = 77;",
		"#[contracterror]",
		"enum Ambiguous { A = DUP }",
		"#[contracterror]",
		"enum Single { B = ONE }",
		"#[contracterror]",
		"enum Other { C = 77 }",
	].join("\n")

	const declarations = parseContractErrors(source)
	const ambiguous = declarations.find(({ name }) => name === "Ambiguous").variants[0]
	const single = declarations.find(({ name }) => name === "Single").variants[0]

	assert.equal(ambiguous.value, null)
	assert.equal(ambiguous.valueState, "unresolved")
	assert.equal(single.value, 77)

	const findings = analyze(declarations)
	assert.deepEqual(findings.map(({ rule }) => rule), ["code-collision"])
	assert.equal(findings.length, 1)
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

test("recognizes contracterror attributes with arguments", () => {
	const source = [
		"#[contracterror(export = false)]",
		"pub enum First { A = 1 }",
		"#[soroban_sdk::contracterror(export = false)]",
		"pub enum Second { B = 2 }",
		"#[contracterror()]",
		"pub enum Third { C = 3 }",
		"#[ contracterror ( export = false ) ]",
		"pub enum Fourth { D = 4 }",
	].join("\n")

	assert.deepEqual(
		parseContractErrors(source).map(({ name, line, variants }) => [name, line, variants.map((v) => [v.name, v.value])]),
		[
			["First", 1, [["A", 1]]],
			["Second", 3, [["B", 2]]],
			["Third", 5, [["C", 3]]],
			["Fourth", 7, [["D", 4]]],
		],
	)
})

test("handles nested parentheses and commas inside contracterror arguments", () => {
	const source = [
		"#[contracterror(export = false, meta(a, b(c, d)), flag)]",
		"pub enum Nested { A = 1 }",
		"#[soroban_sdk::contracterror(wrapper(enum), mode = (1, 2))]",
		"pub enum WithKeywordInArgs { B = 2 }",
	].join("\n")

	assert.deepEqual(
		parseContractErrors(source).map(({ name, line, variants }) => [name, line, variants.map((v) => [v.name, v.value])]),
		[
			["Nested", 1, [["A", 1]]],
			["WithKeywordInArgs", 3, [["B", 2]]],
		],
	)
})

test("recognizes contracterror inside cfg_attr with nested conditions", () => {
	const source = [
		'#[cfg_attr(feature = "errors", contracterror)]',
		"pub enum FeatureError {",
		"    Nested = 1,",
		"}",
		"",
		'#[cfg_attr(all(feature = "errors", not(test)), soroban_sdk::contracterror(export = false))]',
		"pub enum NestedError { Value = 0x12C }",
		"",
		'#[cfg_attr(any(target_os = "macos", all(unix, not(test))), contracterror(wrapper(enum), mode = (1, 2)))]',
		"pub enum ConditionalError { Wrapped = 7 }",
		"",
		"#[cfg_attr(test, something_else)]",
		"#[cfg_attr(test, contracterror_extra)]",
		"#[cfg_attr(contracterror, something_else)]",
		"pub enum Ignored { Plain = 9 }",
		"",
		'#[cfg_attr(feature = "errors", contracterror)]',
		"pub enum AfterIgnored { Later = 11 }",
	].join("\n")

	const declarations = parseContractErrors(source, "conditional.rs")
	assert.deepEqual(
		declarations.map(({ name, line, variants }) => [name, line, variants.map((v) => [v.name, v.value])]),
		[
			["FeatureError", 1, [["Nested", 1]]],
			["NestedError", 6, [["Value", 300]]],
			["ConditionalError", 9, [["Wrapped", 7]]],
			["AfterIgnored", 17, [["Later", 11]]],
		],
	)
})

test("ignores malformed contracterror attributes with arguments and bounds missing enums", () => {
	const source = [
		"#[contracterror_extra(export = false)]",
		"pub enum NotAnError { A = 1 }",
		"#[contracterror(export = false) trailing]",
		"pub enum AlsoNotAnError { B = 2 }",
		"#[contracterror]",
		"struct NotAnEnum;",
		"#[contracterror(export = false)]",
		"pub enum Real { C = 3 }",
	].join("\n")

	assert.deepEqual(
		parseContractErrors(source).map(({ name, line }) => [name, line]),
		[["Real", 7]],
	)
})

test("recognizes misplaced attributes without consuming later enums", async () => {
	const { parseContractErrorItems } = await import("../src/parse.js")
	const source = [
		"#[contracterror]", "#[derive(Clone)]", "pub(crate) struct Wrong;",
		"enum Unrelated { A = 1 }",
		"#[soroban_sdk::contracterror]", "pub union Other { a: u32 }",
		"#[contracterror]", "pub enum Right { A = 42 }",
	].join("\n")
	const parsed = parseContractErrorItems(source, "sample.rs")
	assert.deepEqual(parsed.misplaced, [
		{ kind: "struct", name: "Wrong", file: "sample.rs", line: 1 },
		{ kind: "union", name: "Other", file: "sample.rs", line: 5 },
	])
	assert.deepEqual(parsed.enums.map((item) => item.name), ["Right"])
	assert.deepEqual(parseContractErrors(source, "sample.rs"), parsed.enums)
})

test("resolves decimal and hexadecimal u32 suffixes in literals, constants and expressions", () => {
	const source = [
		"const BASE: u32 = 0x12Cu32;",
		"const OFFSET: u32 = 2_u32;",
		"#[contracterror]",
		"enum E { Decimal = 300u32, Hex = 0x12Cu32, Underscore = 1_000_u32, UpperHex = 0XFFu32, Maximum = 0xFFFF_FFFFu32, Sum = BASE + OFFSET - 1u32 }",
	].join("\n")
	const variants = parseContractErrors(source)[0].variants
	assert.deepEqual(variants.map(({ name, value }) => [name, value]), [
		["Decimal", 300], ["Hex", 300], ["Underscore", 1000], ["UpperHex", 255], ["Maximum", 4294967295], ["Sum", 301],
	])
})

test("keeps unsupported suffixes unresolved while preserving out-of-range literals", () => {
	const source = [
		"#[contracterror]",
		"enum E { OtherType = 300u64, UpperSuffix = 0x12CU32, Extra = 1u32oops, Overflow = 4294967296u32, HexOverflow = 0x100000000u32, SumOverflow = 4294967295u32 + 1u32 }",
	].join("\n")
	const variants = parseContractErrors(source)[0].variants
	for (const variant of variants.slice(0, 3)) {
		assert.equal(variant.value, null, variant.name)
		assert.equal(variant.valueState, "unresolved", variant.name)
	}
	assert.deepEqual(variants.slice(3).map(({ name, value }) => [name, value]), [
		["Overflow", 4294967296],
		["HexOverflow", 4294967296],
		["SumOverflow", 4294967296],
	])
})

test("nested block comment containing contracterror produces no enum and preserves newlines", () => {
	// A regression that stops at the first */ would leave the inner #[contracterror]
	// visible to the parser and produce a spurious enum.
	const source = [
		"/*",
		" * Outer comment start",
		" * /* inner block",
		" *    #[contracterror]",
		" *    pub enum Phantom { A = 1 }",
		" * end inner */",
		" * Outer comment end",
		"*/",
		"#[contracterror]",
		"pub enum Real {",
		"    Boom = 7,",
		"}",
	].join("\n")

	const declarations = parseContractErrors(source, "nested.rs")

	// The nested comment must not leak a Phantom enum.
	assert.equal(declarations.length, 1)
	assert.equal(declarations[0].name, "Real")

	// The enum after the comment starts on line 9 (after 8 comment lines).
	assert.equal(declarations[0].line, 9)

	// The variant is on line 11; confirms newlines inside the comment are counted.
	assert.equal(declarations[0].variants[0].line, 11)
})

test("duplicate const declarations make the discriminant unresolved and a single const still resolves", () => {
	// findConstants sets the name to null when the same name appears twice in one
	// scope (cfg alternatives are ambiguous). The unresolved variant must not
	// participate in collision checks (value stays null, valueState is set).
	const source = [
		"const DUP: u32 = 10;",
		"const DUP: u32 = 20;",
		"const UNIQUE: u32 = 42;",
		"#[contracterror]",
		"enum E {",
		"    Ambiguous = DUP,",
		"    Known = UNIQUE,",
		"    Implicit,",
		"}",
	].join("\n")

	const [declaration] = parseContractErrors(source)

	const byName = Object.fromEntries(declaration.variants.map((v) => [v.name, v]))

	// Duplicate constant → value is null and valueState is "unresolved".
	assert.equal(byName.Ambiguous.value, null)
	assert.equal(byName.Ambiguous.valueState, "unresolved")

	// Single constant → resolves normally, no valueState flag.
	assert.equal(byName.Known.value, 42)
	assert.equal(byName.Known.valueState, undefined)

	// Implicit variant → null with no valueState (not unresolved, just absent).
	assert.equal(byName.Implicit.value, null)
	assert.equal(byName.Implicit.valueState, undefined)
})

test("seeded parser corpus covers tricky Rust fragments deterministically", () => {
	const corpus = JSON.parse(readFileSync(new URL("./fixtures/corpus.json", import.meta.url), "utf8"))
	assert.ok(corpus.length >= 20)
	for (const fragment of corpus) {
		assert.ok(fragment.syntax, "every corpus fragment names its syntax")
		assert.deepEqual(
			parseContractErrors(fragment.source, `corpus/${fragment.syntax}.rs`).map((entry) => entry.name),
			fragment.expected ?? [],
			fragment.syntax,
		)
	}
})

test("reports the same enum, variant, and finding lines for CRLF and LF fixtures", () => {
	const lines = [
		"use soroban_sdk::contracterror;",
		"",
		"#[contracterror]",
		"#[repr(u32)]",
		"pub enum CrlfError {",
		"    First = 1,",
		"    Duplicate = 1,",
		"    Missing,",
		"}",
	]
	const lfSource = lines.join("\n")
	const crlfSource = lines.join("\r\n")

	const lfDeclarations = parseContractErrors(lfSource, "crlf.rs")
	const crlfDeclarations = parseContractErrors(crlfSource, "crlf.rs")

	assert.equal(crlfDeclarations.length, 1)
	assert.equal(crlfDeclarations[0].name, "CrlfError")
	assert.equal(crlfDeclarations[0].line, 3)
	assert.deepEqual(
		crlfDeclarations[0].variants.map((variant) => [variant.name, variant.value, variant.line]),
		[
			["First", 1, 6],
			["Duplicate", 1, 7],
			["Missing", null, 8],
		],
	)
	assert.deepEqual(crlfDeclarations, lfDeclarations)

	const lfFindings = analyze(lfDeclarations)
	const crlfFindings = analyze(crlfDeclarations)

	assert.ok(crlfFindings.length > 0)
	assert.deepEqual(
		crlfFindings.map((finding) => [finding.rule, finding.line, finding.message]),
		lfFindings.map((finding) => [finding.rule, finding.line, finding.message]),
	)
})
