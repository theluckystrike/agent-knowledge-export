// Pure-TypeScript secret and PII scrubber (Pro).
// Avoids regex lookbehind for maximum WebKit/iOS compatibility.

export interface CustomScrubRule {
	label: string;
	pattern: string;
}

export interface ScrubOptions {
	enabled: boolean;
	scrubSecrets?: boolean;
	scrubEmails?: boolean;
	customRules?: readonly CustomScrubRule[];
}

export interface ScrubResult {
	text: string;
	redactionCount: number;
	redactionsByType: Record<string, number>;
	invalidCustomRules: string[];
}

interface BuiltinRule {
	label: string;
	regex: RegExp;
	replace: (match: string, ...groups: string[]) => string;
}

const SECRET_RULES: readonly BuiltinRule[] = [
	{
		label: 'PRIVATE_KEY',
		regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
		replace: () => '[REDACTED:PRIVATE_KEY]',
	},
	{
		label: 'BEARER_TOKEN',
		regex: /\b(Bearer\s+)([A-Za-z0-9._~+/-]{16,}=*)/gi,
		replace: (_m, prefix) => `${prefix}[REDACTED:BEARER_TOKEN]`,
	},
	{
		label: 'JWT',
		regex: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
		replace: () => '[REDACTED:JWT]',
	},
	{
		label: 'API_KEY',
		regex: /\bsk-ant-[A-Za-z0-9_-]{12,}\b/g,
		replace: () => '[REDACTED:API_KEY]',
	},
	{
		label: 'API_KEY',
		regex: /\bsk-(?:proj-)?[A-Za-z0-9_-]{16,}\b/g,
		replace: () => '[REDACTED:API_KEY]',
	},
	{
		label: 'GITHUB_TOKEN',
		regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g,
		replace: () => '[REDACTED:GITHUB_TOKEN]',
	},
	{
		label: 'GITHUB_TOKEN',
		regex: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
		replace: () => '[REDACTED:GITHUB_TOKEN]',
	},
	{
		label: 'AWS_KEY',
		regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
		replace: () => '[REDACTED:AWS_KEY]',
	},
	{
		label: 'GOOGLE_API_KEY',
		regex: /\bAIza[0-9A-Za-z_-]{30,}\b/g,
		replace: () => '[REDACTED:GOOGLE_API_KEY]',
	},
	{
		label: 'SLACK_TOKEN',
		regex: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g,
		replace: () => '[REDACTED:SLACK_TOKEN]',
	},
];

const EMAIL_RULE: BuiltinRule = {
	label: 'EMAIL',
	regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
	replace: () => '[REDACTED:EMAIL]',
};

const LABEL_RE = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/;

/** Parses newline-separated "LABEL=regex" or plain regex lines into custom scrub rules. */
export function parseCustomScrubRules(raw: string): CustomScrubRule[] {
	const rules: CustomScrubRule[] = [];
	let index = 0;
	for (const line of raw.split(/\r?\n/)) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith('#')) continue;
		index += 1;
		const eq = trimmed.indexOf('=');
		const candidate = eq > 0 ? trimmed.slice(0, eq).trim() : '';
		if (eq > 0 && LABEL_RE.test(candidate)) {
			const pattern = trimmed.slice(eq + 1).trim();
			if (pattern) rules.push({ label: candidate.toUpperCase(), pattern });
		} else {
			rules.push({ label: `CUSTOM_${index}`, pattern: trimmed });
		}
	}
	return rules;
}

/** Scrubs secrets, emails, and optional custom regex rules from text. */
export function scrubText(input: string, options: ScrubOptions): ScrubResult {
	if (!options.enabled || !input) {
		return { text: input, redactionCount: 0, redactionsByType: {}, invalidCustomRules: [] };
	}

	let text = input;
	let redactionCount = 0;
	const redactionsByType: Record<string, number> = {};
	const invalidCustomRules: string[] = [];

	const bump = (label: string): void => {
		redactionCount += 1;
		redactionsByType[label] = (redactionsByType[label] ?? 0) + 1;
	};

	const runRule = (rule: BuiltinRule): void => {
		const re = new RegExp(rule.regex.source, rule.regex.flags);
		text = text.replace(re, (...args) => {
			const match = String(args[0] ?? '');
			const groups = args.slice(1, -2).map((g) => (typeof g === 'string' ? g : ''));
			bump(rule.label);
			return rule.replace(match, ...groups);
		});
	};

	if (options.scrubSecrets !== false) {
		for (const rule of SECRET_RULES) {
			runRule(rule);
		}
	}

	if (options.scrubEmails !== false) {
		runRule(EMAIL_RULE);
	}

	for (const custom of options.customRules ?? []) {
		const pattern = custom.pattern.trim();
		if (!pattern) continue;
		const safeLabel = LABEL_RE.test(custom.label.trim()) ? custom.label.trim().toUpperCase() : 'CUSTOM';
		let re: RegExp;
		try {
			re = new RegExp(pattern, 'g');
		} catch {
			invalidCustomRules.push(pattern);
			continue;
		}
		text = text.replace(re, (match) => {
			if (!match) return match;
			bump(safeLabel);
			return `[REDACTED:${safeLabel}]`;
		});
	}

	return { text, redactionCount, redactionsByType, invalidCustomRules };
}
