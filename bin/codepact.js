#!/usr/bin/env node

import { readFileSync, writeFileSync, readdirSync, statSync, realpathSync } from "node:fs"
import { join, relative, resolve, dirname, basename } from "node:path"

import { parseContractErrorItems } from "../src/parse.js"
import { analyze, summarize } from "../src/analyze.js"
import { toText, toMarkdown, toGithubAnnotations } from "../src/report.js"
import { createBaseline, compareBaseline } from "../src/baseline.js"
import { loadConfig } from "../src/config.js"

const SKIPPED_DIRECTORIES = new Set([".git", "node_modules", "target", "dist", "build"])
const VALID_FORMATS = new Set(["text", "json", "markdown", "github"])
const VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version

const USAGE = `codepact [options] [paths...]

Checks that a Soroban workspace keeps its error-code contract. Scans Rust
sources for #[contracterror] enums and reports duplicate discriminants,
cross-contract code collisions and overlapping code ranges.

Options:
  --json             Emit machine readable JSON instead of text.
  --markdown         Emit a Markdown registry table instead of text.
  --summary          Print only the single-line counts summary.
  --format <name>    Output format: text, json, markdown, or github.
  --out <file>       Write the report to a file instead of stdout.
  --config <file>    JSON config with "ranges" and/or "ignore" keys.
  --exclude <glob>   Skip matching directories (repeatable).
  --max-findings <n> Print at most <n> findings; the exit code still covers all.
  --require-enums    Fail if no #[contracterror] enums are found.
  --strict           Treat warnings as failures.
  --fail-on-unresolved  Fail if any explicit discriminant cannot be resolved.
  --no-color         Never colour the text report. NO_COLOR does the same.
  --write-baseline <file>  Record current findings as accepted.
  --baseline <file>  Report and fail only on findings not in the baseline.
  --                 Treat every later argument as a path, even if it starts with a hyphen.
  -v, --version      Print the Codepact version and exit.
  -h, --help         Show this message.

Exit codes:
  0  no errors (and no warnings when --strict is set)
  1  a finding failed the run, a required enum was missing, or --fail-on-unresolved found an unresolved discriminant
  2  the tool could not run (bad arguments, unreadable file)
`

function validateFormat(value) {
	if (!VALID_FORMATS.has(value)) {
		throw new Error(`Unknown format: ${value} (expected text, json, markdown, or github)`)
	}
	return value
}

function parseArguments(argv) {
	const options = {
		paths: [],
		json: false,
		markdown: false,
		summary: false,
		noColor: false,
		format: null,
		out: null,
		config: null,
		exclude: [],
		maxFindings: null,
		strict: false,
		quiet: false,
		requireEnums: false,
		failOnUnresolved: false,
		baseline: null,
		writeBaseline: null,
		version: false,
		help: false,
	}

	for (let i = 0; i < argv.length; i++) {
		const argument = argv[i]
		switch (argument) {
			case "-h":
			case "--help":
				options.help = true
				break
			case "-v":
			case "--version":
				options.version = true
				break
			case "--json":
				options.json = true
				break
			case "--markdown":
				options.markdown = true
				break
			case "--summary":
				options.summary = true
				break
			case "--format": {
				const value = argv[++i]
				if (!value || value.startsWith("-")) throw new Error("--format requires a format name")
				options.format = validateFormat(value)
				break
			}
			case "--no-color":
				options.noColor = true
				break
			case "--require-enums":
				options.requireEnums = true
				break
			case "--strict":
				options.strict = true
				break
			case "--fail-on-unresolved":
				options.failOnUnresolved = true
				break
			case "--quiet":
				options.quiet = true
				break
			case "--baseline":
				options.baseline = argv[++i]
				if (!options.baseline || options.baseline.startsWith("-")) throw new Error("--baseline requires a file path")
				break
			case "--write-baseline":
				options.writeBaseline = argv[++i]
				if (!options.writeBaseline || options.writeBaseline.startsWith("-")) throw new Error("--write-baseline requires a file path")
				break
			case "--out":
				options.out = argv[++i]
				if (!options.out) throw new Error("--out requires a file path")
				break
			case "--":
				// everything after -- is a path, even when it looks like a flag
				for (const rest of argv.slice(i + 1)) options.paths.push(rest)
				i = argv.length
				break
			case "--exclude": {
				const value = argv[++i]
				if (!value) throw new Error("--exclude requires a directory name or glob")
				options.exclude.push(value)
				break
			}
			case "--max-findings": {
				const value = argv[++i]
				if (!/^[1-9]\d*$/.test(value ?? "")) throw new Error("--max-findings requires a positive integer")
				options.maxFindings = Number(value)
				break
			}
			case "--config":
				options.config = argv[++i]
				if (!options.config) throw new Error("--config requires a file path")
				break
			default:
				if (argument.startsWith("--format=")) {
					const value = argument.slice("--format=".length)
					if (!value) throw new Error("--format requires a format name")
					options.format = validateFormat(value)
					break
				}
				if (argument.startsWith("-")) throw new Error(`Unknown option: ${argument}`)
				options.paths.push(argument)
		}
	}

	if (options.baseline && options.writeBaseline) throw new Error("--baseline and --write-baseline cannot be combined")
	if (options.out && (options.writeBaseline || options.baseline)) {
		const baselineFile = options.writeBaseline || options.baseline
		let same = resolve(options.out) === resolve(baselineFile)
		try {
			const canonical = (path) => join(realpathSync(dirname(resolve(path))), basename(path))
			same ||= canonical(options.out) === canonical(baselineFile)
			const a = statSync(options.out)
			const b = statSync(baselineFile)
			same ||= a.dev === b.dev && a.ino === b.ino
		} catch (error) {
			if (error.code !== "ENOENT") throw error
		}
		if (same) throw new Error("--out and the baseline must use different files")
	}
	if (options.json && options.markdown) {
		throw new Error("--json and --markdown cannot be combined")
	}
	if (options.format && (options.json || options.markdown)) {
		throw new Error("--format cannot be combined with --json or --markdown")
	}
	if (options.summary && (options.json || options.markdown || options.format)) {
		throw new Error("--summary cannot be combined with --json, --markdown, or --format")
	}
	if (options.paths.length === 0) options.paths.push(".")

	return options
}

function withPathError(operation, path, callback) {
	try {
		return callback()
	} catch (error) {
		throw new Error(`Unable to ${operation} "${path}": ${error.message}`, { cause: error })
	}
}

function directoryMatches(path, patterns) {
	const normalized = path.replaceAll("\\", "/")
	return patterns.some((pattern) => {
		const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*")
		return new RegExp(`(^|/)${escaped}(/|$)`).test(normalized)
	})
}

function collectRustFiles(root, excludes = []) {
	const found = []
	const stack = [root]

	while (stack.length > 0) {
		const current = stack.pop()
		const stats = withPathError("inspect", current, () => statSync(current))

		if (stats.isDirectory()) {
			if (directoryMatches(current, excludes)) continue
			for (const entry of withPathError("read directory", current, () => readdirSync(current))) {
				if (SKIPPED_DIRECTORIES.has(entry)) continue
				stack.push(join(current, entry))
			}
			continue
		}

		if (current.endsWith(".rs")) found.push(current)
	}

	return found.sort()
}

function main() {
	const options = parseArguments(process.argv.slice(2))

	if (options.help) {
		process.stdout.write(USAGE)
		return 0
	}

	if (options.version) {
		process.stdout.write(`${VERSION}\n`)
		return 0
	}

	// Validate the output target before scanning or writing anything, so an
	// invalid --out cannot leave side effects such as a created baseline file.
	if (options.out && statSync(options.out, { throwIfNoEntry: false })?.isDirectory()) {
		throw new Error(`--out requires a file path. "${options.out}" is a directory.`)
	}

	const config = options.config ? loadConfig(options.config) : {}

	// Resolve the working directory once so both sides of relative() use the
	// same symlink-resolved prefix.  On macOS, process.cwd() may return a path
	// under /var while realpathSync returns the same location under /private/var,
	// which would make relative() emit a long ../../../ chain instead of a
	// tidy workspace-relative path.
	const cwd = realpathSync(process.cwd())

	// Deduplicate by resolved real path (following symlinks) so overlapping or
	// repeated scan targets never double-count enums or collide with themselves,
	// while keeping the first-seen relative path for display.
	const seenFiles = new Set()
	const enums = []
	const misplaced = []
	for (const path of options.paths) {
		for (const file of collectRustFiles(path, options.exclude)) {
			const canonical = withPathError("resolve", file, () => realpathSync(file))
			if (seenFiles.has(canonical)) continue
			seenFiles.add(canonical)
			const source = withPathError("read", file, () => readFileSync(file, "utf8"))
			const parsed = parseContractErrorItems(source, relative(cwd, canonical) || file)
			enums.push(...parsed.enums)
			misplaced.push(...parsed.misplaced)
		}
	}

	let findings = analyze(enums, config, misplaced)
	let baselineStatus = null
	if (options.writeBaseline) {
		const baseline = createBaseline(findings)
		try {
			writeFileSync(options.writeBaseline, JSON.stringify(baseline, null, 2) + "\n", { flag: "wx" })
		} catch (error) {
			if (error.code === "EEXIST") {
				throw new Error(`Baseline file "${options.writeBaseline}" already exists; remove it before writing a new baseline.`, { cause: error })
			}
			throw error
		}
		baselineStatus = { written: baseline.findings.length, accepted: 0, stale: [] }
	} else if (options.baseline) {
		const text = withPathError("read baseline", options.baseline, () => readFileSync(options.baseline, "utf8"))
		const baseline = withPathError("parse baseline", options.baseline, () => JSON.parse(text))
		const result = compareBaseline(findings, baseline)
		findings = result.findings
		baselineStatus = { accepted: result.accepted, stale: result.stale }
	}

	const format = options.format ?? (options.json ? "json" : options.markdown ? "markdown" : null)
	const emitGithub = !options.summary && (format === "github" || (format === null && process.env.GITHUB_ACTIONS === "true"))
	const counts = summarize(findings)
	// Only the printed list is capped; counts and the exit code use every finding.
	const { maxFindings } = options
	const listed = maxFindings === null ? findings : findings.slice(0, maxFindings)
	const omitted = findings.length - listed.length

	// Colour is for a person at a terminal: never for files, pipes or other formats.
	const color = (format === null || format === "text") && !options.noColor && !options.out && process.env.NO_COLOR === undefined && process.stdout.isTTY === true

	let output
	if (format === "json") output = JSON.stringify({ version: VERSION, enums, findings, ...(baselineStatus ? { baseline: baselineStatus } : {}) }, null, 2)
	if (options.summary) output = `${enums.length} enum(s), ${counts.errors} error(s), ${counts.warnings} warning(s).`
	else if (format === "json") output = JSON.stringify({ enums, findings: listed, ...(omitted > 0 ? { omittedFindings: omitted } : {}), ...(baselineStatus ? { baseline: baselineStatus } : {}) }, null, 2)
	else {
		output = format === "markdown" ? toMarkdown(enums, findings, { maxFindings }) : toText(enums, findings, { maxFindings, color })
		if (baselineStatus) {
			if (!options.quiet || !isText) {
				const message = `Baseline: ${baselineStatus.accepted} accepted, ${baselineStatus.stale.length} stale` +
					(baselineStatus.written === undefined ? "." : `; ${baselineStatus.written} recorded.`)
				output += `\n\n${message}`
			}
			for (const identity of baselineStatus.stale) process.stderr.write(`Stale: ${JSON.stringify(identity)}\n`)
		}
	}

	const annotations = emitGithub && listed.length > 0 ? toGithubAnnotations(listed) : ""
	if (options.out) {
		writeFileSync(options.out, `${output}\n`)
		if (annotations) process.stdout.write(`${annotations}\n`)
	} else {
		const rendered = annotations ? `${output}\n\n${annotations}` : output
		process.stdout.write(`${rendered}\n`)
	}

	if (options.requireEnums && enums.length === 0) {
		console.error(`No #[contracterror] enums found in ${options.paths.join(", ")}`)
		return 1
	}

	const unresolved = enums.reduce(
		(count, declaration) => count + declaration.variants.filter((variant) => variant.valueState === "unresolved").length,
		0,
	)
	const failed =
		counts.errors > 0 ||
		(options.strict && counts.warnings > 0) ||
		(options.failOnUnresolved && unresolved > 0)
	return !options.writeBaseline && failed ? 1 : 0
}

try {
	process.exit(main())
} catch (error) {
	process.stderr.write(`codepact: ${error.message}\n`)
	process.exit(2)
}
