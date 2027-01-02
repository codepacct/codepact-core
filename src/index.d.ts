/**
 * Codepact Core — error-code integrity analyzer for Soroban smart contracts.
 *
 * This module parses `#[contracterror]` enums from Rust source files and
 * validates that error codes follow the allocation convention.
 */

// ─── Parsed AST Types ──────────────────────────────────────────────────────

/** A single variant inside a `#[contracterror]` enum. */
export interface Variant {
  /** Variant name (e.g., `"AlreadyInitialized"`). */
  name: string;
  /** Discriminant value (e.g., `100`). */
  value: number;
  /** Whether this variant has an explicit discriminant. */
  hasDiscriminant: boolean;
  /** Line number in the source file. */
  line: number;
  /** Column number in the source file. */
  column: number;
  /** Raw expression text for the discriminant. */
  expression?: string;
}

/** A parsed `#[contracterror]` enum declaration. */
export interface ContractError {
  /** Enum name (e.g., `"TokenError"`). */
  name: string;
  /** Source file path. */
  file: string;
  /** Whether the enum is public. */
  isPublic: boolean;
  /** Line number of the enum declaration. */
  line: number;
  /** Column number of the enum declaration. */
  column: number;
  /** All variants in this enum. */
  variants: Variant[];
  /** The `#[contracterror]` attribute arguments (if any). */
  attributeArgs?: string;
  /** The `#[contracterror]` attribute span. */
  attributeSpan: { start: number; end: number };
  /** The enum body span. */
  bodySpan: { start: number; end: number };
}

// ─── Finding / Rule Types ──────────────────────────────────────────────────

/** A single finding produced by the analyzer. */
export interface Finding {
  /** Rule identifier (e.g., `"duplicate-code"`). */
  ruleId: string;
  /** Severity level. */
  severity: "error" | "warning" | "advice";
  /** Human-readable message. */
  message: string;
  /** Source file path. */
  file: string;
  /** Line number. */
  line: number;
  /** Column number. */
  column: number;
  /** Related enum name. */
  enumName?: string;
  /** Related variant name. */
  variantName?: string;
  /** The offending value (if applicable). */
  value?: number;
  /** Additional context data. */
  data?: Record<string, unknown>;
}

/** Summary of analysis results. */
export interface Summary {
  /** Total number of errors. */
  errors: number;
  /** Total number of warnings. */
  warnings: number;
  /** Total number of advice items. */
  advice: number;
  /** Total number of findings. */
  total: number;
}

// ─── Configuration Types ───────────────────────────────────────────────────

/** Error-code range configuration. */
export interface RangeConfig {
  /** Minimum allowed value. */
  min: number;
  /** Maximum allowed value. */
  max: number;
  /** Whether this range is exclusive. */
  exclusive?: boolean;
}

/** Full configuration for the analyzer. */
export interface Config {
  /** Per-enum error-code ranges. */
  ranges?: Record<string, RangeConfig>;
  /** Rules to ignore (by rule ID). */
  ignore?: string[];
  /** Whether to enforce strict mode. */
  strict?: boolean;
}

// ─── Baseline Types ────────────────────────────────────────────────────────

/** A baseline entry for suppressing known findings. */
export interface BaselineEntry {
  /** Rule identifier. */
  ruleId: string;
  /** Source file path. */
  file: string;
  /** Line number. */
  line: number;
  /** Column number. */
  column: number;
  /** Enum name. */
  enumName?: string;
  /** Variant name. */
  variantName?: string;
}

/** A complete baseline. */
export interface Baseline {
  /** Baseline entries. */
  entries: BaselineEntry[];
  /** Timestamp when the baseline was created. */
  createdAt?: string;
}

/** Result of comparing findings against a baseline. */
export interface BaselineComparison {
  /** Findings that are in the baseline (suppressed). */
  suppressed: Finding[];
  /** Findings that are NOT in the baseline (new). */
  new: Finding[];
  /** Baseline entries that no longer match any finding (stale). */
  stale: BaselineEntry[];
}

// ─── Public API ────────────────────────────────────────────────────────────

/**
 * Parse a Rust source file and extract all `#[contracterror]` enums.
 *
 * @param source - The Rust source code.
 * @param filename - The filename (for error messages).
 * @returns Array of parsed contract error enums.
 */
export declare function parseContractErrors(
  source: string,
  filename?: string,
): ContractError[];

/** A recognizable non-enum item bearing #[contracterror]. */
export interface MisplacedContractError {
  kind: string;
  name: string;
  file: string;
  line: number;
}

/** Parse enums and misplaced attributes from Rust source. */
export declare function parseContractErrorItems(
  source: string,
  filename?: string,
): { enums: ContractError[]; misplaced: MisplacedContractError[] };

/**
 * Analyze parsed enums and produce findings.
 *
 * @param enums - Parsed contract error enums.
 * @param config - Optional configuration.
 * @returns Array of findings.
 */
export declare function analyze(
  enums: ContractError[],
  config?: Config,
  misplaced?: MisplacedContractError[],
): Finding[];

/**
 * Summarize findings into counts by severity.
 *
 * @param findings - Array of findings.
 * @returns Summary with error/warning/advice counts.
 */
export declare function summarize(findings: Finding[]): Summary;

/**
 * Format findings as plain text.
 *
 * @param findings - Array of findings.
 * @returns Formatted text output.
 */
export declare function toText(findings: Finding[]): string;

/**
 * Format findings as Markdown.
 *
 * @param findings - Array of findings.
 * @returns Formatted Markdown output.
 */
export declare function toMarkdown(findings: Finding[]): string;

/**
 * Format findings as GitHub Actions annotations.
 *
 * @param findings - Array of findings.
 * @returns Array of annotation objects.
 */
export declare function toGithubAnnotations(
  findings: Finding[],
): Array<{
  level: "error" | "warning" | "notice";
  message: string;
  file: string;
  line: number;
  col?: number;
  title?: string;
}>;

/**
 * Generate blank comment templates for findings.
 *
 * @param findings - Array of findings.
 * @returns Comment templates keyed by finding location.
 */
export declare function blankComments(
  findings: Finding[],
): Record<string, string>;

/**
 * Create a baseline from findings.
 *
 * @param findings - Array of findings to baseline.
 * @returns Baseline object.
 */
export declare function createBaseline(findings: Finding[]): Baseline;

/**
 * Compare findings against a baseline.
 *
 * @param findings - Current findings.
 * @param baseline - Baseline to compare against.
 * @returns Comparison result with suppressed/new/stale entries.
 */
export declare function compareBaseline(
  findings: Finding[],
  baseline: Baseline,
): BaselineComparison;

/**
 * Load configuration from a file.
 *
 * @param configPath - Path to the configuration file.
 * @returns Parsed configuration.
 */
export declare function loadConfig(configPath: string): Config;

/**
 * Validate a configuration object.
 *
 * @param config - Configuration to validate.
 * @throws {Error} If the configuration is invalid.
 */
export declare function validateConfig(config: unknown): asserts config is Config;

/** All known rule identifiers. */
export declare const KNOWN_RULES: readonly string[];

/** All available rules. */
export declare const RULES: Record<
  string,
  { id: string; severity: string; description: string }
>;
