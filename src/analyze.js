/**
 * Rules applied to parsed `#[contracterror]` enums.
 *
 * Every finding carries a stable `rule` id so that a project can silence a rule
 * it does not care about without silencing the whole tool.
 */

/**
 * @typedef {object} Finding
 * @property {string} rule
 * @property {"error"|"warning"} severity
 * @property {string} file
 * @property {number} line
 * @property {string} [enum]
 * @property {string} [variant]
 * @property {string[]} identity Stable, line-independent finding identity.
 * @property {string} message
 */

export const RULES = [
	{
		id: "empty-enum",
		severity: "warning",
		summary: "A contract error enum has no variants.",
	},
	{
		id: "attribute-misplaced",
		severity: "error",
		summary: "The contracterror attribute is attached to a non-enum item.",
	},
	{
		id: "code-out-of-range",
		severity: "error",
		summary: "A discriminant cannot cross the Soroban u32 host boundary.",
	},
	{
		id: "duplicate-discriminant",
		severity: "error",
		summary: "Two variants of the same enum are assigned the same numeric code.",
	},
	{
		id: "code-collision",
		severity: "error",
		summary: "Two different error enums define the same numeric code.",
	},
	{
		id: "range-violation",
		severity: "error",
		summary: "A variant falls outside the range declared for its enum in the config file.",
	},
	{
		id: "range-overlap",
		severity: "warning",
		summary: "Two error enums occupy overlapping numeric ranges.",
	},
	{
		id: "implicit-discriminant",
		severity: "warning",
		summary: "A variant has no explicit discriminant, so its code depends on declaration order.",
	},
]

/**
 * @param {import("./parse.js").ErrorEnum[]} enums
 * @param {{ignore?: string[], ranges?: Record<string, [number, number]>}} [config]
 * @returns {Finding[]}
 */
export function analyze(enums, config = {}, misplaced = []) {
	const ignored = new Set(config.ignore ?? [])
	const findings = []
	const report = (finding) => {
		if (!ignored.has(finding.rule)) findings.push(finding)
	}

	for (const item of misplaced) {
		report({
			rule: "attribute-misplaced",
			severity: "error",
			file: item.file,
			line: item.line,
			identity: ["attribute-misplaced", item.file, item.kind, item.name],
			message: `#[contracterror] is attached to ${item.kind}${item.name ? ` ${item.name}` : ""}; it can only be used on an enum.`,
		})
	}

	for (const declaration of enums) {
		if (declaration.variants.length === 0) {
			report({
				rule: "empty-enum",
				identity: ["empty-enum", declaration.file, declaration.name],
				severity: "warning",
				file: declaration.file,
				line: declaration.line,
				enum: declaration.name,
				message: `${declaration.name} has no variants and cannot represent a failure. Add an error variant or remove the empty enum.`,
			})
		}
		const seen = new Map()

		for (const variant of declaration.variants) {
			if (variant.value === null) {
				if (variant.valueState === "unresolved") continue
				report({
					rule: "implicit-discriminant",
					identity: ["implicit-discriminant", declaration.file, declaration.name, variant.name],
					severity: "warning",
					file: declaration.file,
					line: variant.line,
					enum: declaration.name,
					variant: variant.name,
					message:
						`${declaration.name}::${variant.name} has no explicit discriminant. ` +
						"Its numeric code depends on declaration order, so inserting a variant " +
						"above it silently changes the code every client already depends on.",
				})
				continue
			}

			if (variant.value < 0 || variant.value > 0xffffffff) {
				report({
					rule: "code-out-of-range",
					severity: "error",
					file: declaration.file,
					line: variant.line,
					enum: declaration.name,
					variant: variant.name,
					identity: ["code-out-of-range", declaration.file, declaration.name, variant.name, String(variant.value)],
					message: `${declaration.name}::${variant.name} = ${variant.value} is outside the u32 range 0-4294967295.`,
				})
				continue
			}

			const previous = seen.get(variant.value)
			if (previous) {
				report({
					rule: "duplicate-discriminant",
					identity: ["duplicate-discriminant", declaration.file, declaration.name, variant.name, previous.name, String(variant.value)],
					severity: "error",
					file: declaration.file,
					line: variant.line,
					enum: declaration.name,
					variant: variant.name,
					message:
						`${declaration.name}::${variant.name} reuses code ${variant.value}, already ` +
						`assigned to ${declaration.name}::${previous.name} on line ${previous.line}. ` +
						"rustc rejects this with E0081.",
				})
				continue
			}

			seen.set(variant.value, variant)
		}
	}

	const spans = []
	for (const declaration of enums) {
		const values = declaration.variants
			.filter((variant) => variant.value !== null)
			.map((variant) => variant.value)
		if (values.length === 0) continue
		spans.push({
			declaration,
			min: Math.min(...values),
			max: Math.max(...values),
			values: new Set(values),
		})
	}

	for (let i = 0; i < spans.length; i++) {
		for (let j = i + 1; j < spans.length; j++) {
			const a = spans[i]
			const b = spans[j]
			if (a.max < b.min || b.max < a.min) continue

			const shared = [...a.values].filter((value) => b.values.has(value)).sort((x, y) => x - y)

			if (shared.length > 0) {
				const collidingVariant = b.declaration.variants.find((variant) => a.values.has(variant.value))
				report({
					rule: "code-collision",
					identity: ["code-collision", ...[a, b].map((span) => JSON.stringify([
						span.declaration.file, span.declaration.name,
						shared.map((value) => [String(value), span.declaration.variants.filter((v) => v.value === value).map((v) => v.name).sort()]),
					])).sort()],
					severity: "error",
					file: b.declaration.file,
					line: collidingVariant.line,
					enum: b.declaration.name,
					variant: collidingVariant.name,
					message:
						`${a.declaration.name} (${a.declaration.file}) and ${b.declaration.name} ` +
						`(${b.declaration.file}) both define code${shared.length > 1 ? "s" : ""} ` +
						`${shared.join(", ")}. A caller that only sees the numeric code cannot tell ` +
						"which contract rejected the call.",
				})
				continue
			}

			report({
				rule: "range-overlap",
				identity: ["range-overlap", ...[a, b].map((span) => JSON.stringify([
					span.declaration.file, span.declaration.name, span.min, span.max,
				])).sort()],
				severity: "warning",
				file: b.declaration.file,
				line: b.declaration.line,
				enum: b.declaration.name,
				message:
					`${a.declaration.name} occupies ${a.min}-${a.max} and ${b.declaration.name} ` +
					`occupies ${b.min}-${b.max}. The ranges overlap, so the next variant added to ` +
					"either enum is likely to collide.",
			})
		}
	}

	const declaredRanges = config.ranges ?? {}
	for (const span of spans) {
		const range = declaredRanges[span.declaration.name]
		if (!range) continue
		const [low, high] = range

		for (const variant of span.declaration.variants) {
			if (variant.value === null) continue
			if (variant.value >= low && variant.value <= high) continue
			report({
				rule: "range-violation",
				identity: ["range-violation", span.declaration.file, span.declaration.name, variant.name, String(variant.value), String(low), String(high)],
				severity: "error",
				file: span.declaration.file,
				line: variant.line,
				enum: span.declaration.name,
				variant: variant.name,
				message:
					`${span.declaration.name}::${variant.name} = ${variant.value} falls outside the ` +
					`range ${low}-${high} declared for ${span.declaration.name}.`,
			})
		}
	}

	return findings
}

/** @param {Finding[]} findings */
export function summarize(findings) {
	return {
		errors: findings.filter((finding) => finding.severity === "error").length,
		warnings: findings.filter((finding) => finding.severity === "warning").length,
	}
}
