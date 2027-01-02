import test from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
	KNOWN_RULES,
	RUST_RESERVED_KEYWORDS,
	RUST_STRICT_KEYWORDS,
	loadConfig,
	validateConfig,
} from "../src/config.js"

test("accepts an empty configuration", () => {
	assert.deepEqual(validateConfig({}), [])
})

test("accepts ranges, ignore and a schema reference", () => {
	const errors = validateConfig({
		$schema: "https://example.test/schema.json",
		ranges: { TokenError: [100, 199], RouterError: [200, 299] },
		ignore: ["implicit-discriminant"],
	})
	assert.deepEqual(errors, [])
})

test("rejects an unknown top-level key", () => {
	const errors = validateConfig({ range: {} })
	assert.equal(errors.length, 1)
	assert.match(errors[0], /Unknown top-level key "range"/)
})

test("rejects an unknown rule id", () => {
	const errors = validateConfig({ ignore: ["not-a-rule"] })
	assert.equal(errors.length, 1)
	assert.match(errors[0], /not a known rule id/)
	assert.match(errors[0], new RegExp(KNOWN_RULES[0]))
})

test("rejects duplicate rule ids", () => {
	const errors = validateConfig({ ignore: ["range-overlap", "range-overlap"] })
	assert.equal(errors.length, 1)
	assert.match(errors[0], /more than once/)
})

test("rejects malformed and inverted ranges", () => {
	assert.match(validateConfig({ ranges: { A: [1] } })[0], /two element array/)
	assert.match(validateConfig({ ranges: { A: [10, 1] } })[0], /inverted/)
	assert.match(validateConfig({ ranges: { A: [-1, 10] } })[0], /u32/)
	assert.match(validateConfig({ ranges: { A: [1.5, 10] } })[0], /integers/)
})

test("loads a valid file", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-load-"))
	try {
		const file = join(dir, "codepact.config.json")
		writeFileSync(file, JSON.stringify({ ranges: { TokenError: [100, 199] } }))
		assert.deepEqual(loadConfig(file), { ranges: { TokenError: [100, 199] } })
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test("reports the file name for missing and malformed files", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-load-"))
	try {
		const missing = join(dir, "missing.json")
		assert.throws(() => loadConfig(missing), /Could not read config ".*missing\.json"/)

		const malformed = join(dir, "malformed.json")
		writeFileSync(malformed, "{")
		assert.throws(() => loadConfig(malformed), /Could not parse config ".*malformed\.json"/)

		const invalid = join(dir, "invalid.json")
		writeFileSync(invalid, JSON.stringify({ ignore: ["nope"] }))
		assert.throws(() => loadConfig(invalid), /Invalid config ".*invalid\.json"/)
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test("rejects ranges keys that are not Rust identifiers (spaces, semicolon)", () => {
	const errors = validateConfig({ ranges: { "Token Error": [100, 199], "TokenError;": [200, 299] } })
	assert.equal(errors.length, 2)
	assert.match(errors[0], /"Token Error" is not a valid Rust identifier/)
	assert.match(errors[1], /"TokenError;" is not a valid Rust identifier/)
})

test("rejects ranges keys that start with a digit", () => {
	const errors = validateConfig({ ranges: { "1Token": [100, 199] } })
	assert.equal(errors.length, 1)
	assert.match(errors[0], /"1Token" is not a valid Rust identifier/)
})

test("accepts valid Rust identifiers (including leading underscore and digits inside)", () => {
	const errors = validateConfig({ ranges: { TokenError: [100, 199], _Internal2: [200, 299] } })
	assert.deepEqual(errors, [])
})


// The complete strict and reserved keyword sets, written out independently of
// src/config.js so a keyword dropped from the implementation fails here.
const STRICT_KEYWORD_TABLE = [
	"as", "async", "await", "break", "const", "continue", "crate", "dyn",
	"else", "enum", "extern", "false", "fn", "for", "if", "impl", "in",
	"let", "loop", "match", "mod", "move", "mut", "pub", "ref", "return",
	"self", "Self", "static", "struct", "super", "trait", "true", "type",
	"unsafe", "use", "where", "while",
]
const RESERVED_KEYWORD_TABLE = [
	"abstract", "become", "box", "do", "final", "gen", "macro", "override",
	"priv", "try", "typeof", "unsized", "virtual", "yield",
]

test("keyword tables match the exported strict and reserved sets", () => {
	assert.deepEqual([...RUST_STRICT_KEYWORDS].sort(), [...STRICT_KEYWORD_TABLE].sort())
	assert.deepEqual([...RUST_RESERVED_KEYWORDS].sort(), [...RESERVED_KEYWORD_TABLE].sort())
})

for (const keyword of [...STRICT_KEYWORD_TABLE, ...RESERVED_KEYWORD_TABLE]) {
	test(`rejects the Rust keyword "${keyword}" as a ranges key`, () => {
		const errors = validateConfig({ ranges: { [keyword]: [100, 199] } })
		assert.equal(errors.length, 1)
		assert.ok(errors[0].includes(`"${keyword}"`), `error should name the key: ${errors[0]}`)
		assert.match(errors[0], /Rust keyword/)
	})
}

test("rejects the issue's named examples, including lone underscore, with the key in each error", () => {
	const examples = ["_", "enum", "type", "self", "Self", "crate", "super", "gen"]
	const ranges = Object.fromEntries(examples.map((name, index) => [name, [index * 100, index * 100 + 99]]))
	const errors = validateConfig({ ranges })
	assert.equal(errors.length, examples.length)
	examples.forEach((name, index) => {
		assert.ok(errors[index].includes(`"${name}"`), `error should name "${name}": ${errors[index]}`)
	})
})

test("rejects a lone underscore as a ranges key", () => {
	const errors = validateConfig({ ranges: { _: [100, 199] } })
	assert.equal(errors.length, 1)
	assert.match(errors[0], /"_" is not a valid Rust identifier/)
})

test("loadConfig reports a keyword key with the file name", () => {
	const read = () => JSON.stringify({ ranges: { enum: [100, 199] } })
	assert.throws(() => loadConfig("codepact.config.json", read), (error) => {
		assert.match(error.message, /Invalid config "codepact.config.json"/)
		assert.match(error.message, /"enum" is a Rust keyword/)
		return true
	})
})

test("accepts non-keyword names that resemble keywords", () => {
	const ranges = {
		TokenError: [100, 199],
		_Internal2: [200, 299],
		enumeration: [300, 399],
		TypeError: [400, 499],
		__: [500, 599],
		Enum: [600, 699],
		selfish: [700, 799],
		union: [800, 899],
		Gen: [900, 999],
	}
	assert.deepEqual(validateConfig({ ranges }), [])
})
