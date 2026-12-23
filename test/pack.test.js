import test from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { execFileSync, spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("..", import.meta.url))
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm"

test("packed tarball includes every tracked source, binary, and metadata file", () => {
	const cacheDir = mkdtempSync(join(tmpdir(), "codepact-npm-cache-"))
	try {
		const tracked = execFileSync("git", ["ls-files", "-z", "src", "bin"], {
			cwd: root,
			encoding: "utf8",
		})
			.split("\0")
			.filter(Boolean)
			.sort()
		assert.ok(tracked.length > 0, "expected tracked files under src/ and bin/")

		const packResult = spawnSync(npmCommand, ["pack", "--dry-run", "--json"], {
			cwd: root,
			encoding: "utf8",
			shell: process.platform === "win32",
			env: { ...process.env, npm_config_cache: cacheDir },
		})
		assert.equal(packResult.status, 0, packResult.stderr)

		const packMetadata = JSON.parse(packResult.stdout)
		assert.equal(packMetadata.length, 1)
		const packedPaths = new Set(packMetadata[0].files.map((entry) => entry.path))

		const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
		const expectedRequired = ["package.json", "README.md", "LICENSE", ...tracked]
		if (typeof pkg.main === "string") expectedRequired.push(pkg.main.replace(/^\.\//, ""))

		const missing = expectedRequired.filter((file) => !packedPaths.has(file))
		assert.deepEqual(missing, [], `Files missing from packed tarball: ${missing.join(", ")}`)
	} finally {
		rmSync(cacheDir, { recursive: true, force: true })
	}
})

test("documented ESM API works from an installed package", () => {
	const tempDir = mkdtempSync(join(tmpdir(), "codepact-library-consumer-"))
	const consumerDir = join(tempDir, "consumer")
	const npmEnv = {
		...process.env,
		npm_config_cache: join(tempDir, "npm-cache"),
		npm_config_offline: "true",
	}
	try {
		const pack = spawnSync(npmCommand, ["pack", "--json", "--pack-destination", tempDir], {
			cwd: root,
			encoding: "utf8",
			shell: process.platform === "win32",
			env: npmEnv,
		})
		assert.equal(pack.status, 0, pack.stderr)
		const [{ filename }] = JSON.parse(pack.stdout)

		mkdirSync(consumerDir)
		writeFileSync(join(consumerDir, "package.json"), JSON.stringify({ private: true, type: "module" }))
		const install = spawnSync(
			npmCommand,
			[
				"install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund",
				"--no-package-lock", "--no-save", join(tempDir, filename),
			],
			{
				cwd: consumerDir,
				encoding: "utf8",
				shell: process.platform === "win32",
				env: npmEnv,
			},
		)
		assert.equal(install.status, 0, install.stderr)
		const installedPackage = JSON.parse(
			readFileSync(join(consumerDir, "node_modules", "@codepact", "core", "package.json"), "utf8"),
		)
		assert.ok(installedPackage.exports, "installed package must define an exports map")

		const consumerScript = join(consumerDir, "consumer.mjs")
		writeFileSync(consumerScript, `
import assert from "node:assert/strict"
import { parseContractErrors, analyze, toMarkdown, createBaseline, compareBaseline } from "@codepact/core"

const source = "#[contracterror]\\npub enum RouterError { Missing = 200, Duplicate = 200 }"
const enums = parseContractErrors(source, "router.rs")
assert.equal(enums.length, 1)
const findings = analyze(enums)
assert.deepEqual(findings.map((finding) => finding.rule), ["duplicate-discriminant"])
assert.match(toMarkdown(enums, findings), /duplicate-discriminant/)
const baseline = createBaseline(findings)
assert.equal(compareBaseline(findings, baseline).accepted, 1)
`)

		const result = spawnSync(process.execPath, [consumerScript], {
			cwd: consumerDir,
			encoding: "utf8",
		})
		assert.equal(result.status, 0, result.stderr)

		// Exercise the installed bin shim in a path with spaces, not the source
		// file or npx's registry fallback.
		const cliDir = join(tempDir, "consumer with spaces")
		renameSync(consumerDir, cliDir)
		const bin = join(cliDir, "node_modules", ".bin", process.platform === "win32" ? "codepact.cmd" : "codepact")
		writeFileSync(join(cliDir, "clean.rs"), "#[contracterror]\npub enum Error { A = 100 }\n")
		writeFileSync(join(cliDir, "broken.rs"), "#[contracterror]\npub enum Error { A = 100, B = 100 }\n")
		for (const [fixture, expected] of [["clean.rs", 0], ["broken.rs", 1]]) {
			const command = process.platform === "win32" ? process.env.ComSpec || "cmd.exe" : bin
			const args = process.platform === "win32" ? ["/d", "/s", "/c", `""${bin}" ${fixture}"`] : [fixture]
			// cmd.exe /s /c needs the outer quotes preserved exactly. Node's
			// default Windows argument escaping would escape those quotes instead.
			const cli = spawnSync(command, args, {
				cwd: cliDir, encoding: "utf8", env: npmEnv,
				windowsVerbatimArguments: process.platform === "win32",
			})
			assert.equal(cli.status, expected, `${fixture}: ${cli.stdout} ${cli.stderr} ${cli.error || ""}`)
		}
	} finally {
		rmSync(tempDir, { recursive: true, force: true })
	}
})
