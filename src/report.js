/** Output formats for the registry and its findings. */

import { summarize } from "./analyze.js"

const SEVERITY_COLOURS = { error: "\x1b[31m", warning: "\x1b[33m" }
const RESET = "\x1b[0m"

/**
 * Human readable output for a terminal.
 *
 * `maxFindings` caps the findings listed; the counts always cover all of them.
 * `color` paints the severity label red for errors and yellow for warnings. The
 * caller decides when that is appropriate, so it is off by default.
 *
 * @param {import("./parse.js").ErrorEnum[]} enums
 * @param {import("./analyze.js").Finding[]} findings
 * @param {{ maxFindings?: number | null, color?: boolean }} [options]
 */
export function toText(enums, findings, { maxFindings = null, color = false, summary = true } = {}) {
	const listed = maxFindings === null ? findings : findings.slice(0, maxFindings)
	const omitted = findings.length - listed.length
	const lines = []

	if (enums.length === 0 && findings.length === 0) {
		return "No #[contracterror] enums found."
	}

	for (const declaration of enums) {
		lines.push(`${declaration.name}  (${declaration.file}:${declaration.line})`)
		for (const variant of declaration.variants) {
			const code = variant.value === null ? (variant.valueState === "unresolved" ? "unresolved" : "implicit") : String(variant.value)
			lines.push(`  ${code.padStart(8)}  ${variant.name}`)
		}
		lines.push("")
	}

	const unresolved = enums.flatMap((declaration) => declaration.variants).filter((variant) => variant.valueState === "unresolved").length
	if (unresolved > 0) lines.push(`${unresolved} explicit discriminant(s) could not be resolved and were not checked.`, "")

	for (const finding of listed) {
		const colour = color ? SEVERITY_COLOURS[finding.severity] : undefined
		const severity = colour ? `${colour}${finding.severity}${RESET}` : finding.severity
		lines.push(`${severity}: ${finding.file}:${finding.line}  [${finding.rule}]`)
		lines.push(`  ${finding.message}`)
	}

	if (!summary) return lines.join("\n").trimEnd()

	const counts = summarize(findings)
	lines.push("")
	lines.push(
		`${enums.length} enum(s), ${counts.errors} error(s), ${counts.warnings} warning(s).${omitted > 0 ? ` ${omitted} finding(s) omitted.` : ""}`,
	)

	return lines.join("\n")
}

/**
 * Escape and normalize a value for safe inclusion inside a Markdown table cell.
 *
 * Line breaks (`\r\n`, `\r`, `\n`) are collapsed to single spaces and
 * backslashes (`\`) and pipes (`|`) are backslash-escaped so unusual file
 * paths or finding messages cannot break table rows or split columns.
 *
 * @param {string} value
 */
function escapeMarkdownCell(value) {
	return String(value)
		.replace(/\r\n|\r|\n/g, " ")
		.replace(/\\/g, "\\\\")
		.replace(/\|/g, "\\|")
}

/**
 * Normalize a value rendered inside backticks within a Markdown table cell.
 *
 * @param {string} value
 */
function escapeMarkdownCodeCell(value) {
	return String(value)
		.replace(/\r\n|\r|\n/g, " ")
		.replace(/\|/g, "\\|")
}

/**
 * Markdown suitable for committing as a generated error-code registry.
 *
 * Table cells collapse line breaks (`\r\n`, `\r`, `\n`) to single spaces and
 * escape backslashes (`\`) and pipes (`|`) without modifying underlying data.
 * `maxFindings` caps the findings listed and notes how many were omitted.
 *
 * @param {import("./parse.js").ErrorEnum[]} enums
 * @param {import("./analyze.js").Finding[]} findings
 * @param {{ maxFindings?: number | null }} [options]
 */
export function toMarkdown(enums, findings, { maxFindings = null } = {}) {
	const listed = maxFindings === null ? findings : findings.slice(0, maxFindings)
	const omitted = findings.length - listed.length
	const lines = ["# Contract error registry", ""]

	if (enums.length === 0) {
		lines.push("No `#[contracterror]` enums found.", "")
		if (findings.length === 0) return lines.join("\n").trimEnd()
	}

	lines.push("| Code | Enum | Variant | Source |")
	lines.push("| ---: | --- | --- | --- |")

	const rows = []
	for (const declaration of enums) {
		for (const variant of declaration.variants) {
			rows.push({
				value: variant.value,
				code: variant.value === null ? (variant.valueState === "unresolved" ? "_unresolved_" : "_implicit_") : String(variant.value),
				enumName: declaration.name,
				variant: variant.name,
				source: `${declaration.file}:${variant.line}`,
			})
		}
	}

	rows.sort((a, b) => {
		if (a.value === null) return 1
		if (b.value === null) return -1
		return a.value - b.value
	})

	for (const row of rows) {
		lines.push(
			`| ${row.code} | \`${escapeMarkdownCodeCell(row.enumName)}\` | \`${escapeMarkdownCodeCell(row.variant)}\` | ${escapeMarkdownCell(row.source)} |`,
		)
	}

	lines.push("")
	const unresolved = enums.flatMap((declaration) => declaration.variants).filter((variant) => variant.valueState === "unresolved").length
	if (unresolved > 0) lines.push(`${unresolved} explicit discriminant(s) could not be resolved and were not checked.`, "")
	lines.push("## Findings")
	lines.push("")

	if (findings.length === 0) {
		lines.push(unresolved > 0 ? "No issues found in resolved codes." : "No issues found.")
	} else {
		lines.push("| Severity | Rule | Location | Detail |")
		lines.push("| --- | --- | --- | --- |")
		for (const finding of listed) {
			lines.push(
				`| ${escapeMarkdownCell(finding.severity)} | \`${escapeMarkdownCodeCell(finding.rule)}\` | ${escapeMarkdownCell(`${finding.file}:${finding.line}`)} | ${escapeMarkdownCell(finding.message)} |`,
			)
		}
		if (omitted > 0) lines.push("", `${omitted} finding(s) omitted.`)
	}

	return lines.join("\n")
}

/**
 * Escape workflow command message data per GitHub Actions rules.
 *
 * `%` must be escaped before `\r` and `\n` so escaped sequences are not
 * double-escaped.
 *
 * @param {string} value
 */
function escapeCommandData(value) {
	return String(value)
		.replace(/%/g, "%25")
		.replace(/\r/g, "%0D")
		.replace(/\n/g, "%0A")
}

/**
 * Escape workflow command property values (`file`, `line`) per GitHub Actions rules.
 *
 * @param {string | number} value
 */
function escapeCommandProperty(value) {
	return escapeCommandData(value)
		.replace(/:/g, "%3A")
		.replace(/,/g, "%2C")
}

/**
 * GitHub Actions workflow commands (`::error` / `::warning`) so findings
 * render inline on pull request diffs.
 *
 * @param {import("./analyze.js").Finding[]} findings
 */
export function toGithubAnnotations(findings) {
	if (findings.length === 0) return ""

	return findings
		.map((finding) => {
			const command = finding.severity === "error" ? "error" : "warning"
			const properties = []
			if (finding.file !== undefined && finding.file !== null && finding.file !== "") {
				properties.push(`file=${escapeCommandProperty(finding.file)}`)
			}
			if (finding.line !== undefined && finding.line !== null) {
				properties.push(`line=${escapeCommandProperty(finding.line)}`)
			}
			const metadata = properties.length > 0 ? ` ${properties.join(",")}` : ""
			return `::${command}${metadata}::${escapeCommandData(finding.message ?? "")}`
		})
		.join("\n")
}
