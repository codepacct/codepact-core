import test from "node:test"
import assert from "node:assert/strict"
import { existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const cli = fileURLToPath(new URL("../bin/codepact.js", import.meta.url))
const version = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version
const cleanExample = fileURLToPath(new URL("../examples/clean", import.meta.url))
const brokenExample = fileURLToPath(new URL("../examples/broken", import.meta.url))

function trySymlink(target, path, type) {
	try {
		symlinkSync(target, path, type)
		return true
	} catch (error) {
		if (error.code === "EPERM" || error.code === "EACCES") return false
		throw error
	}
}

test("CLI reports --help with usage and exit code 0", () => {
	for (const flag of ["--help", "-h"]) {
		const result = spawnSync(process.execPath, [cli, flag], { encoding: "utf8" })
		assert.equal(result.status, 0, result.stderr)
		assert.match(result.stdout, /codepact \[options\]/)
		assert.match(result.stdout, /^\s+--\s+Treat every later argument as a path/m)
		assert.equal(result.stderr, "")
	}
})

test("CLI scans clean and broken example fixtures with expected exit codes and formats", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-e2e-"))
	try {
		const cleanJson = spawnSync(process.execPath, [cli, "--json", "--strict", cleanExample], {
			encoding: "utf8",
		})
		assert.equal(cleanJson.status, 0, cleanJson.stderr)
		const parsedClean = JSON.parse(cleanJson.stdout)
		assert.ok(parsedClean.enums.length > 0)
		assert.deepEqual(parsedClean.findings, [])

		const outMarkdown = join(dir, "registry.md")
		const brokenMarkdown = spawnSync(
			process.execPath,
			[cli, "--markdown", "--out", outMarkdown, brokenExample],
			{ encoding: "utf8" },
		)
		assert.equal(brokenMarkdown.status, 1, brokenMarkdown.stderr)
		assert.equal(brokenMarkdown.stdout, "")
		const markdown = readFileSync(outMarkdown, "utf8")
		assert.match(markdown, /^# Contract error registry/m)
		assert.match(markdown, /code-collision/)

		const outJson = join(dir, "report.json")
		const brokenJson = spawnSync(process.execPath, [cli, "--json", "--out", outJson, brokenExample], {
			encoding: "utf8",
		})
		assert.equal(brokenJson.status, 1, brokenJson.stderr)
		assert.equal(brokenJson.stdout, "")
		const parsedBroken = JSON.parse(readFileSync(outJson, "utf8"))
		assert.ok(parsedBroken.findings.some((finding) => finding.severity === "error"))
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test("CLI requires --out to name a file", (t) => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-out-"))
	t.after(() => rmSync(dir, { recursive: true, force: true }))

	const directory = spawnSync(process.execPath, [cli, "--out", dir, cleanExample], { encoding: "utf8" })
	assert.equal(directory.status, 2, directory.stderr)
	assert.ok(directory.stderr.includes(dir), directory.stderr)
	assert.match(directory.stderr, /--out requires a file path/)
	assert.match(directory.stderr, /is a directory/)

	const relativeDirectory = spawnSync(process.execPath, [cli, "--out", ".", cleanExample], {
		cwd: dir,
		encoding: "utf8",
	})
	assert.equal(relativeDirectory.status, 2, relativeDirectory.stderr)
	assert.match(relativeDirectory.stderr, /--out requires a file path/)
	assert.ok(relativeDirectory.stderr.includes('"."'), relativeDirectory.stderr)

	// --out is validated before scanning or writing other outputs.
	const baseline = join(dir, "codepact.baseline.json")
	const beforeSideEffects = spawnSync(
		process.execPath,
		[cli, "--out", dir, "--write-baseline", baseline, cleanExample],
		{ encoding: "utf8" },
	)
	assert.equal(beforeSideEffects.status, 2, beforeSideEffects.stderr)
	assert.match(beforeSideEffects.stderr, /--out requires a file path/)
	assert.equal(existsSync(baseline), false, "an invalid --out must not create the baseline file")

	const path = join(dir, "report.json")
	const file = spawnSync(process.execPath, [cli, "--json", "--out", path, cleanExample], { encoding: "utf8" })
	assert.equal(file.status, 0, file.stderr)
	assert.ok(JSON.parse(readFileSync(path, "utf8")).enums.length > 0)
})

test("CLI handles warning-only workspaces differently with and without --strict", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-strict-"))
	try {
		writeFileSync(
			join(dir, "errors.rs"),
			["#[contracterror]", "pub enum WarnOnlyError { First = 100, Second }"].join("\n"),
		)

		const relaxed = spawnSync(process.execPath, [cli, "--json", dir], { encoding: "utf8" })
		assert.equal(relaxed.status, 0, relaxed.stderr)
		const relaxedReport = JSON.parse(relaxed.stdout)
		assert.equal(relaxedReport.findings.length, 1)
		assert.equal(relaxedReport.findings[0].severity, "warning")
		assert.equal(relaxedReport.findings[0].rule, "implicit-discriminant")

		const strict = spawnSync(process.execPath, [cli, "--strict", dir], { encoding: "utf8" })
		assert.equal(strict.status, 1, strict.stderr)
		assert.match(strict.stdout, /implicit-discriminant/)
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test("CLI exits 2 on bad arguments, unreadable paths, and malformed config files", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-err-"))
	try {
		const unknownFlag = spawnSync(process.execPath, [cli, "--not-a-flag"], { encoding: "utf8" })
		assert.equal(unknownFlag.status, 2)
		assert.match(unknownFlag.stderr, /Unknown option/)

		const conflictFlags = spawnSync(process.execPath, [cli, "--json", "--markdown", cleanExample], {
			encoding: "utf8",
		})
		assert.equal(conflictFlags.status, 2)
		assert.match(conflictFlags.stderr, /cannot be combined/)

		const missingOutArg = spawnSync(process.execPath, [cli, "--out"], { encoding: "utf8" })
		assert.equal(missingOutArg.status, 2)
		assert.match(missingOutArg.stderr, /--out requires a file path/)

		const missingConfig = spawnSync(
			process.execPath,
			[cli, "--config", join(dir, "missing.json"), cleanExample],
			{ encoding: "utf8" },
		)
		assert.equal(missingConfig.status, 2)
		assert.match(missingConfig.stderr, /^codepact:/m)

		const invalidConfig = join(dir, "bad-config.json")
		writeFileSync(invalidConfig, "{ not valid json")
		const malformedConfig = spawnSync(
			process.execPath,
			[cli, "--config", invalidConfig, cleanExample],
			{ encoding: "utf8" },
		)
		assert.equal(malformedConfig.status, 2)
		assert.match(malformedConfig.stderr, /^codepact:/m)
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test("CLI treats everything after -- as a path", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-ddash-"))
	try {
		const enumSource = [
			"#[contracterror]",
			"#[derive(Copy, Clone, Debug, Eq, PartialEq)]",
			"#[repr(u32)]",
			"pub enum DashedError {",
			"    Missing = 700,",
			"    Duplicated = 700,",
			"}",
			"",
		].join("\n")
		const dashed = join(dir, "--clean")
		mkdirSync(dashed)
		writeFileSync(join(dashed, "errors.rs"), enumSource)

		// Pass a relative path whose name begins with "-" so option parsing would
		// reject it without the separator.
		const scanned = spawnSync(process.execPath, [cli, "--", "--clean"], {
			cwd: dir,
			encoding: "utf8",
		})
		assert.equal(scanned.status, 1, "a collision inside the dashed directory is reported")
		assert.match(scanned.stdout, /Duplicated/, "the dashed directory is scanned")

		// --help after -- is a path too, not the help flag.
		const helpDirectory = join(dir, "--help")
		mkdirSync(helpDirectory)
		writeFileSync(join(helpDirectory, "errors.rs"), enumSource)
		const helpAsPath = spawnSync(process.execPath, [cli, "--", "--help"], {
			cwd: dir,
			encoding: "utf8",
		})
		assert.equal(helpAsPath.status, 1, helpAsPath.stderr)
		assert.match(helpAsPath.stdout, /Duplicated/, "--help after -- is scanned as a path")
		assert.doesNotMatch(helpAsPath.stdout, /codepact \[options\]/)

		const unknown = spawnSync(process.execPath, [cli, "--not-a-flag", "--", "--clean"], {
			cwd: dir,
			encoding: "utf8",
		})
		assert.equal(unknown.status, 2, "a flag before -- is still an error")
		assert.match(unknown.stderr, /Unknown option/)
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test("CLI scans qualified attributes and detects collisions", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-"))
	try {
		writeFileSync(join(dir, "errors.rs"), [
			"#[soroban_sdk::contracterror]", "enum First { A = 1 }",
			"#[ contracterror ]", "enum Second { B = 1 }",
		].join("\n"))
		const result = spawnSync(process.execPath, [cli, "--json", dir], { encoding: "utf8" })
		assert.equal(result.status, 1, result.stderr)
		const report = JSON.parse(result.stdout)
		assert.deepEqual(report.enums.map((entry) => entry.name), ["First", "Second"])
		assert.ok(report.findings.some((finding) => finding.rule === "code-collision"))
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test("CLI deduplicates repeated, overlapping, and symlinked scan paths", () => {
	// On macOS, tmpdir() can use /var while cwd resolves through /private/var.
	// Use one spelling for both absolute scan paths and the spawned cwd.
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "codepact-dedupe-")))
	try {
		const contracts = join(dir, "contracts")
		mkdirSync(contracts)
		const tokenFile = join(contracts, "token.rs")
		writeFileSync(
			tokenFile,
			["#[contracterror]", "pub enum TokenError { NotInit = 100 }"].join("\n"),
		)
		const symlinkFile = join(dir, "token_link.rs")
		const linked = trySymlink(tokenFile, symlinkFile)
		const paths = [contracts, tokenFile, join(contracts, "..", "contracts", "token.rs")]
		if (linked) paths.push(symlinkFile)

		const result = spawnSync(process.execPath, [cli, "--json", ...paths], {
			cwd: dir,
			encoding: "utf8",
		})
		assert.equal(result.status, 0, result.stderr)
		const report = JSON.parse(result.stdout)
		assert.equal(report.enums.length, 1)
		assert.equal(report.enums[0].file.replaceAll("\\", "/"), "contracts/token.rs")
		assert.deepEqual(report.findings, [])
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test("CLI reports unreadable Rust paths without printing a partial report", (t) => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-unreadable-"))
	try {
		writeFileSync(
			join(dir, "readable.rs"),
			["#[contracterror]", "pub enum ReadableError { Ok = 100 }"].join("\n"),
		)
		const unreadableFile = join(dir, "unreadable.rs")
		if (!trySymlink(join(dir, "missing-target.rs"), unreadableFile, "file")) {
			t.skip("symlink creation is not permitted")
			return
		}

		const result = spawnSync(process.execPath, [cli, "--json", dir], { encoding: "utf8" })
		assert.equal(result.status, 2)
		assert.equal(result.stdout, "")
		assert.match(result.stderr, /unreadable\.rs/)
		assert.match(result.stderr, /ENOENT/)
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test("CLI prints its version for both aliases", () => {
	for (const flag of ["--version", "-v"]) {
		const result = spawnSync(process.execPath, [cli, flag], { encoding: "utf8" })
		assert.equal(result.status, 0, result.stderr)
		assert.equal(result.stdout, `${version}\n`)
		assert.equal(result.stderr, "")
	}
})

test("CLI rejects a malformed config with the file name", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-config-"))
	try {
		const config = join(dir, "codepact.config.json")
		writeFileSync(config, JSON.stringify({ ranges: { TokenError: [200, 100] } }))
		const result = spawnSync(process.execPath, [cli, "--config", config, dir], { encoding: "utf8" })
		assert.equal(result.status, 2)
		assert.match(result.stderr, /Invalid config/)
		assert.match(result.stderr, /codepact\.config\.json/)
		assert.match(result.stderr, /inverted/)
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test("CLI still reports real collisions across distinct files when paths overlap", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-collision-"))
	try {
		const contracts = join(dir, "contracts")
		mkdirSync(contracts)
		const first = join(contracts, "first.rs")
		const second = join(contracts, "second.rs")
		writeFileSync(first, ["#[contracterror]", "pub enum FirstError { Boom = 300 }"].join("\n"))
		writeFileSync(second, ["#[contracterror]", "pub enum SecondError { Crash = 300 }"].join("\n"))

		const result = spawnSync(process.execPath, [cli, "--json", contracts, first], {
			cwd: dir,
			encoding: "utf8",
		})
		assert.equal(result.status, 1, result.stderr)
		const report = JSON.parse(result.stdout)
		assert.equal(report.enums.length, 2)
		assert.equal(report.findings.filter((f) => f.rule === "code-collision").length, 1)
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test("CLI emits GitHub annotations alongside text report for --format=github and GITHUB_ACTIONS=true", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-github-"))
	try {
		writeFileSync(
			join(dir, "errors.rs"),
			[
				"#[contracterror]",
				"pub enum RouterError {",
				"  A = 300,",
				"  B = 300,",
				"  C,",
				"}",
			].join("\n"),
		)
		writeFileSync(
			join(dir, "clean.rs"),
			["#[contracterror]", "pub enum CleanError { Ok = 100 }"].join("\n"),
		)

		const localEnv = { ...process.env, GITHUB_ACTIONS: "" }
		const ciEnv = { ...process.env, GITHUB_ACTIONS: "true" }

		// Local run without --format=github prints only human-readable report
		const local = spawnSync(process.execPath, [cli, "errors.rs"], {
			cwd: dir,
			env: localEnv,
			encoding: "utf8",
		})
		assert.equal(local.status, 1, local.stderr)
		assert.match(local.stdout, /1 enum\(s\), 1 error\(s\), 1 warning\(s\)\./)
		assert.doesNotMatch(local.stdout, /^::(?:error|warning)/m)

		// Explicit --format=github and --format github emit annotations alongside text report
		const formattedEq = spawnSync(process.execPath, [cli, "--format=github", "errors.rs"], {
			cwd: dir,
			env: localEnv,
			encoding: "utf8",
		})
		const formattedSp = spawnSync(process.execPath, [cli, "--format", "github", "errors.rs"], {
			cwd: dir,
			env: localEnv,
			encoding: "utf8",
		})
		assert.equal(formattedEq.status, 1, formattedEq.stderr)
		assert.equal(formattedSp.status, 1, formattedSp.stderr)
		assert.equal(formattedSp.stdout, formattedEq.stdout)
		assert.match(formattedEq.stdout, /1 enum\(s\), 1 error\(s\), 1 warning\(s\)\./)
		assert.match(formattedEq.stdout, /^::error file=errors\.rs,line=4::RouterError::B reuses code 300/m)
		assert.match(formattedEq.stdout, /^::warning file=errors\.rs,line=5::RouterError::C has no explicit discriminant/m)

		// Clean run emits no annotations
		const clean = spawnSync(process.execPath, [cli, "--format=github", "clean.rs"], {
			cwd: dir,
			env: ciEnv,
			encoding: "utf8",
		})
		assert.equal(clean.status, 0, clean.stderr)
		assert.doesNotMatch(clean.stdout, /^::(?:error|warning)/m)

		// Auto-detection under GITHUB_ACTIONS=true emits the same annotations alongside text
		const autoCi = spawnSync(process.execPath, [cli, "errors.rs"], {
			cwd: dir,
			env: ciEnv,
			encoding: "utf8",
		})
		assert.equal(autoCi.status, 1, autoCi.stderr)
		assert.equal(autoCi.stdout, formattedEq.stdout)

		// Explicit --format=text, --json, and --markdown are never corrupted under GITHUB_ACTIONS=true
		const textInCi = spawnSync(process.execPath, [cli, "--format=text", "errors.rs"], {
			cwd: dir,
			env: ciEnv,
			encoding: "utf8",
		})
		assert.equal(textInCi.status, 1, textInCi.stderr)
		assert.equal(textInCi.stdout, local.stdout)

		const jsonInCi = spawnSync(process.execPath, [cli, "--json", "errors.rs"], {
			cwd: dir,
			env: ciEnv,
			encoding: "utf8",
		})
		assert.equal(jsonInCi.status, 1, jsonInCi.stderr)
		assert.equal(JSON.parse(jsonInCi.stdout).findings.length, 2)

		const mdInCi = spawnSync(process.execPath, [cli, "--markdown", "errors.rs"], {
			cwd: dir,
			env: ciEnv,
			encoding: "utf8",
		})
		assert.equal(mdInCi.status, 1, mdInCi.stderr)
		assert.doesNotMatch(mdInCi.stdout, /^::(?:error|warning)/m)

		// --out keeps report file clean while emitting annotations to stdout in CI
		const outPath = join(dir, "report.txt")
		const outInCi = spawnSync(process.execPath, [cli, "--out", outPath, "errors.rs"], {
			cwd: dir,
			env: ciEnv,
			encoding: "utf8",
		})
		assert.equal(outInCi.status, 1, outInCi.stderr)
		assert.equal(readFileSync(outPath, "utf8"), local.stdout)
		assert.match(outInCi.stdout, /^::error file=errors\.rs,line=4::/m)
		assert.match(outInCi.stdout, /^::warning file=errors\.rs,line=5::/m)
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test("CLI rejects invalid and conflicting --format options with exit code 2", () => {
	for (const args of [
		["--format=xml"],
		["--format", "xml"],
		["--format"],
		["--format="],
		["--format=github", "--json"],
		["--format=github", "--markdown"],
	]) {
		const result = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" })
		assert.equal(result.status, 2, `Expected exit 2 for ${args.join(" ")}: ${result.stderr}`)
		assert.match(result.stderr, /^codepact: /)
	}
})

test("CLI --fail-on-unresolved fails only when a discriminant cannot be resolved", (t) => {
	const root = mkdtempSync(join(tmpdir(), "codepact-unresolved-"))
	t.after(() => rmSync(root, { recursive: true, force: true }))
	const resolvedDir = join(root, "resolved")
	const unresolvedDir = join(root, "unresolved")
	const implicitDir = join(root, "implicit")
	for (const directory of [resolvedDir, unresolvedDir, implicitDir]) mkdirSync(directory)

	writeFileSync(
		join(resolvedDir, "errors.rs"),
		[
			"const BASE: u32 = 100;",
			"#[contracterror]",
			"pub enum ResolvedError {",
			"    First = BASE + 1,",
			"    Second = BASE + 2,",
			"}",
		].join("\n"),
	)
	writeFileSync(
		join(unresolvedDir, "errors.rs"),
		[
			"#[contracterror]",
			"pub enum UnresolvedError {",
			"    External = shared::CODE,",
			"    Known = 7,",
			"}",
		].join("\n"),
	)
	writeFileSync(
		join(implicitDir, "errors.rs"),
		[
			"#[contracterror]",
			"pub enum ImplicitError {",
			"    First = 100,",
			"    Second,",
			"}",
		].join("\n"),
	)

	const run = (args) => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" })

	for (const format of [[], ["--json"], ["--markdown"]]) {
		const name = format[0] ?? "--text"
		const resolved = run(["--fail-on-unresolved", ...format, resolvedDir])
		assert.equal(resolved.status, 0, `${name}: ${resolved.stderr}`)

		// Without the flag, an unresolved workspace still reports and exits 0.
		const baseline = run([...format, unresolvedDir])
		assert.equal(baseline.status, 0, `${name}: ${baseline.stderr}`)
		const failed = run(["--fail-on-unresolved", ...format, unresolvedDir])
		assert.equal(failed.status, 1, `${name}: ${failed.stderr}`)
		assert.equal(failed.stdout, baseline.stdout, `${name}: flag changed the report`)

		// Implicit discriminants are warnings, not unresolved expressions.
		const implicit = run(["--fail-on-unresolved", ...format, implicitDir])
		assert.equal(implicit.status, 0, `${name}: ${implicit.stderr}`)
	}

	const json = JSON.parse(run(["--fail-on-unresolved", "--json", unresolvedDir]).stdout)
	assert.equal(json.enums[0].variants[0].valueState, "unresolved")
	assert.match(run(["--fail-on-unresolved", "--markdown", unresolvedDir]).stdout, /_unresolved_/)
})

test("--require-enums checks the combined scan and preserves JSON output", (t) => {
	const root = mkdtempSync(join(tmpdir(), "codepact-empty-"))
	t.after(() => rmSync(root, { recursive: true, force: true }))
	const file = join(root, "empty.rs")
	writeFileSync(file, "")
	const scan = (...args) => spawnSync(process.execPath, [cli, "--json", ...args], { encoding: "utf8" })

	const normal = scan(root, file)
	assert.equal(normal.status, 0, normal.stderr)
	assert.deepEqual(JSON.parse(normal.stdout).enums, [])

	const required = scan("--require-enums", root, file)
	assert.equal(required.status, 1, required.stderr)
	assert.ok(required.stderr.includes(root + ", " + file))
	assert.equal(required.stdout, normal.stdout)

	const mixed = scan("--require-enums", root, cleanExample)
	assert.equal(mixed.status, 0, mixed.stderr)
	assert.equal(mixed.stderr, "")
})

test("CLI reports misplaced attributes even when no enums are found", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-misplaced-"))
	try {
		const file = join(dir, "wrong.rs")
		writeFileSync(file, "#[contracterror]\nstruct Wrong;\nenum Unrelated { A = 1 }\n")
		for (const args of [[], ["--markdown"], ["--json"]]) {
			const result = spawnSync(process.execPath, [cli, ...args, file], { encoding: "utf8" })
			assert.equal(result.status, 1, result.stderr)
			assert.match(result.stdout, /attribute-misplaced/)
			assert.match(result.stdout, /struct Wrong/)
		}
	} finally { rmSync(dir, { recursive: true, force: true }) }
})

test("CLI reports empty enums as warnings and accepts the ignore rule", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-empty-enum-"))
	try {
		writeFileSync(join(dir, "errors.rs"), "#[contracterror]\nenum Empty {}\n")
		const config = join(dir, "config.json")
		writeFileSync(config, JSON.stringify({ ignore: ["empty-enum"] }))
		const regular = spawnSync(process.execPath, [cli, "--json", dir], { encoding: "utf8" })
		assert.equal(regular.status, 0, regular.stderr)
		assert.equal(JSON.parse(regular.stdout).findings[0].rule, "empty-enum")
		const strict = spawnSync(process.execPath, [cli, "--strict", dir], { encoding: "utf8" })
		assert.equal(strict.status, 1, strict.stderr)
		const ignored = spawnSync(process.execPath, [cli, "--json", "--strict", "--config", config, dir], { encoding: "utf8" })
		assert.equal(ignored.status, 0, ignored.stderr)
		assert.deepEqual(JSON.parse(ignored.stdout).findings, [])
	} finally { rmSync(dir, { recursive: true, force: true }) }
})


test("CLI --exclude skips nested directories before reading files", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-exclude-"))
	try {
		mkdirSync(join(dir, "contracts", "vendor", "generated"), { recursive: true })
		writeFileSync(join(dir, "contracts", "ok.rs"), "#[contracterror]\nenum Ok { A = 1 }\n")
		writeFileSync(join(dir, "contracts", "vendor", "generated", "broken.rs"), "#[contracterror]\nenum Broken { A = 2, B = 2 }\n")
		const result = spawnSync(process.execPath, [cli, "--json", "--exclude", "vendor/**", join(dir, "contracts")], { encoding: "utf8" })
		assert.equal(result.status, 0, result.stderr)
		assert.deepEqual(JSON.parse(result.stdout).enums.map((item) => item.name), ["Ok"])
	} finally { rmSync(dir, { recursive: true, force: true }) }
})

test("CLI scans paths containing spaces with --config and --out", () => {
	const root = mkdtempSync(join(tmpdir(), "codepact windows path "))
	try {
		const workspace = join(root, "contract workspace")
		mkdirSync(workspace)
		const source = join(workspace, "errors.rs")
		const config = join(workspace, "codepact config.json")
		const output = join(workspace, "codepact report.json")
		writeFileSync(source, "#[contracterror]\npub enum WindowsPathError { Ok = 100 }\n")
		writeFileSync(config, JSON.stringify({ ranges: { WindowsPathError: [100, 199] } }))

		const result = spawnSync(
			process.execPath,
			[cli, "--json", "--config", config, "--out", output, workspace],
			{ encoding: "utf8" },
		)
		assert.equal(result.status, 0, result.stderr)
		assert.equal(result.stdout, "")
		const report = JSON.parse(readFileSync(output, "utf8"))
		assert.equal(report.enums.length, 1)
		assert.equal(report.enums[0].name, "WindowsPathError")
		assert.deepEqual(report.findings, [])
	} finally {
		rmSync(root, { recursive: true, force: true })
	}
})

test("CLI --summary prints only the single-line counts summary", (t) => {
	const emptyDir = mkdtempSync(join(tmpdir(), "codepact-summary-empty-"))
	t.after(() => rmSync(emptyDir, { recursive: true, force: true }))

	const clean = spawnSync(process.execPath, [cli, "--summary", cleanExample], {
		env: { ...process.env, GITHUB_ACTIONS: "true" },
		encoding: "utf8",
	})
	assert.equal(clean.status, 0, clean.stderr)
	assert.equal(clean.stderr, "")
	assert.match(clean.stdout, /^\d+ enum\(s\), 0 error\(s\), 0 warning\(s\)\.\n$/)

	const broken = spawnSync(process.execPath, [cli, "--summary", brokenExample], {
		env: { ...process.env, GITHUB_ACTIONS: "true" },
		encoding: "utf8",
	})
	assert.equal(broken.status, 1, broken.stderr)
	assert.equal(broken.stderr, "")
	assert.match(broken.stdout, /^\d+ enum\(s\), [1-9]\d* error\(s\), \d+ warning\(s\)\.\n$/)
	assert.doesNotMatch(broken.stdout, /^::(?:error|warning)/m)

	const empty = spawnSync(process.execPath, [cli, "--summary", emptyDir], { encoding: "utf8" })
	assert.equal(empty.status, 0, empty.stderr)
	assert.equal(empty.stdout, "0 enum(s), 0 error(s), 0 warning(s).\n")

	for (const args of [
		["--summary", "--json", cleanExample],
		["--summary", "--markdown", cleanExample],
		["--summary", "--format=text", cleanExample],
	]) {
		const conflict = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" })
		assert.equal(conflict.status, 2, `Expected exit 2 for ${args.join(" ")}`)
		assert.match(conflict.stderr, /--summary cannot be combined/)
	}
})

test("--out files end with exactly one newline for JSON and Markdown outputs", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-newline-"))
	try {
		const outJson = join(dir, "report.json")
		spawnSync(process.execPath, [cli, "--json", "--out", outJson, cleanExample], { encoding: "utf8" })
		const jsonContent = readFileSync(outJson, "utf8")
		assert.equal(jsonContent.at(-1), "\n", "JSON output file must end with a newline")
		assert.notEqual(jsonContent.at(-2), "\n", "JSON output file must not end with a blank line")

		const outMarkdown = join(dir, "registry.md")
		spawnSync(process.execPath, [cli, "--markdown", "--out", outMarkdown, cleanExample], { encoding: "utf8" })
		const mdContent = readFileSync(outMarkdown, "utf8")
		assert.equal(mdContent.at(-1), "\n", "Markdown output file must end with a newline")
		assert.notEqual(mdContent.at(-2), "\n", "Markdown output file must not end with a blank line")
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test("CLI --max-findings caps the printed findings in order and reports the omitted count", () => {
	const env = { ...process.env, GITHUB_ACTIONS: "" }
	const run = (...args) => spawnSync(process.execPath, [cli, ...args, brokenExample], { env, encoding: "utf8" })
	const all = JSON.parse(run("--json").stdout).findings
	assert.equal(all.length, 3)

	const text = run("--max-findings", "1")
	assert.equal(text.status, 1, text.stderr)
	assert.equal(text.stdout.match(/^(?:error|warning): /gm).length, 1)
	assert.ok(text.stdout.includes(all[0].message))
	assert.match(text.stdout, /2 error\(s\), 1 warning\(s\)\. 2 finding\(s\) omitted\.\n$/)

	const json = JSON.parse(run("--json", "--max-findings", "2").stdout)
	assert.deepEqual(json.findings, all.slice(0, 2))
	assert.equal(json.omittedFindings, 1)

	const markdown = run("--markdown", "--max-findings", "1").stdout
	assert.equal(markdown.match(/^\| (?:error|warning) \|/gm).length, 1)
	assert.match(markdown, /^2 finding\(s\) omitted\.$/m)

	const github = run("--format", "github", "--max-findings", "1").stdout
	assert.equal(github.match(/^::(?:error|warning)/gm).length, 1)

	for (const format of ["text", "json", "markdown", "github"]) {
		assert.equal(run("--format", format, "--max-findings", "3").stdout, run("--format", format).stdout)
	}
})

test("CLI --max-findings bases the exit code on every finding, not just the printed ones", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-max-findings-"))
	try {
		// The warning is reported first, so the error is only among the omitted findings.
		writeFileSync(join(dir, "a.rs"), "#[contracterror]\npub enum AError { First, Second = 100 }\n")
		writeFileSync(join(dir, "b.rs"), "#[contracterror]\npub enum BError { Other = 100 }\n")
		const result = spawnSync(process.execPath, [cli, "--json", "--max-findings", "1", dir], { encoding: "utf8" })
		const output = JSON.parse(result.stdout)
		assert.deepEqual(output.findings.map((finding) => finding.severity), ["warning"])
		assert.equal(output.omittedFindings, 1)
		assert.equal(result.status, 1, result.stderr)
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test("CLI --max-findings rejects values that are not positive integers", () => {
	for (const args of [["0"], ["-1"], ["1.5"], ["abc"], [""], []]) {
		const result = spawnSync(process.execPath, [cli, "--max-findings", ...args], { encoding: "utf8" })
		assert.equal(result.status, 2, `Expected exit 2 for ${JSON.stringify(args)}`)
		assert.match(result.stderr, /--max-findings requires a positive integer/)
	}
})

// spawnSync always pipes stdout, so a terminal is simulated with a preload.
function runColour(args, { tty = true, env = {} } = {}) {
	const preload = tty ? ["--import", "data:text/javascript,process.stdout.isTTY=true"] : []
	const base = { ...process.env }
	delete base.NO_COLOR
	delete base.GITHUB_ACTIONS
	return spawnSync(process.execPath, [...preload, cli, ...args], { encoding: "utf8", env: { ...base, ...env } })
}

test("CLI colours the text report on a terminal only", () => {
	const terminal = runColour([brokenExample])
	assert.equal(terminal.status, 1, terminal.stderr)
	assert.ok(terminal.stdout.includes("\x1b[31merror\x1b[0m"), terminal.stdout)

	const piped = runColour([brokenExample], { tty: false })
	assert.equal(piped.status, 1, piped.stderr)
	assert.ok(!piped.stdout.includes("\x1b"), piped.stdout)
})

test("CLI turns colour off for --no-color and NO_COLOR", () => {
	for (const options of [{ args: ["--no-color"] }, { env: { NO_COLOR: "1" } }, { env: { NO_COLOR: "" } }]) {
		const result = runColour([...(options.args ?? []), brokenExample], { env: options.env })
		assert.equal(result.status, 1, result.stderr)
		assert.ok(!result.stdout.includes("\x1b"), result.stdout)
	}
})

test("CLI never writes escape codes to JSON, Markdown or an --out file", () => {
	for (const args of [["--json"], ["--markdown"], ["--format", "github"]]) {
		const result = runColour([...args, brokenExample])
		assert.equal(result.status, 1, result.stderr)
		assert.ok(!result.stdout.includes("\x1b"), result.stdout)
	}

	const dir = mkdtempSync(join(tmpdir(), "codepact-colour-"))
	try {
		const out = join(dir, "report.txt")
		const result = runColour(["--out", out, brokenExample])
		assert.equal(result.status, 1, result.stderr)
		assert.ok(!readFileSync(out, "utf8").includes("\x1b"))
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})

test("CLI JSON findings include enum and variant when applicable and omit them otherwise", () => {
	const dir = mkdtempSync(join(tmpdir(), "codepact-enum-variant-"))
	try {
		writeFileSync(
			join(dir, "errors.rs"),
			[
				"#[contracterror]",
				"pub struct NotAnEnum;",
				"",
				"#[contracterror]",
				"pub enum EmptyError {}",
				"",
				"#[contracterror]",
				"pub enum AlphaError { First = 10, Implicit }",
				"",
				"#[contracterror]",
				"pub enum BetaError { Collide = 10, Dup = 10 }",
			].join("\n"),
		)

		const result = spawnSync(process.execPath, [cli, "--json", dir], { encoding: "utf8" })
		assert.equal(result.status, 1, result.stderr)
		const { findings } = JSON.parse(result.stdout)

		const misplaced = findings.find((f) => f.rule === "attribute-misplaced")
		assert.ok(misplaced)
		assert.equal("enum" in misplaced, false)
		assert.equal("variant" in misplaced, false)

		const empty = findings.find((f) => f.rule === "empty-enum")
		assert.ok(empty)
		assert.equal(empty.enum, "EmptyError")
		assert.equal("variant" in empty, false)

		const implicit = findings.find((f) => f.rule === "implicit-discriminant")
		assert.ok(implicit)
		assert.equal(implicit.enum, "AlphaError")
		assert.equal(implicit.variant, "Implicit")

		const dup = findings.find((f) => f.rule === "duplicate-discriminant")
		assert.ok(dup)
		assert.equal(dup.enum, "BetaError")
		assert.equal(dup.variant, "Dup")

		const collision = findings.find((f) => f.rule === "code-collision")
		assert.ok(collision)
		assert.equal(collision.enum, "BetaError")
		assert.equal(collision.variant, "Collide")
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
})
