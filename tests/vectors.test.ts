import { describe, expect, it } from 'vitest';
import vectors from './vectors/agent-knowledge-export.json';
import { compileKnowledgePack, type CompilePackInput } from '../src/engine';

interface VectorExpected {
	includedPaths?: string[];
	fileCount?: number;
	filenames?: string[];
	inlinedCount?: number;
	redactionCount?: number;
	invalidCustomRules?: string[];
	hasManifest?: boolean;
	requiresProReason?: string;
	outputContains?: string[];
	outputNotContains?: string[];
}

interface VectorCase {
	name: string;
	args: [CompilePackInput];
	expected: VectorExpected;
}

describe('golden vectors (agent-knowledge-export.json)', () => {
	const cases = vectors.cases as VectorCase[];

	it('has at least 20 golden test cases', () => {
		expect(cases.length).toBeGreaterThanOrEqual(20);
	});

	for (const c of cases) {
		it(c.name, () => {
			const [input] = c.args;
			const result = compileKnowledgePack(input);

			if (c.expected.requiresProReason !== undefined) {
				expect(result.requiresProReason).toBe(c.expected.requiresProReason);
			}
			if (c.expected.includedPaths !== undefined) {
				expect(result.notes.map((n) => n.path)).toEqual(c.expected.includedPaths);
			}
			if (c.expected.fileCount !== undefined) {
				expect(result.files).toHaveLength(c.expected.fileCount);
			}
			if (c.expected.filenames !== undefined) {
				expect(result.files.map((f) => f.filename)).toEqual(c.expected.filenames);
			}
			if (c.expected.inlinedCount !== undefined) {
				expect(result.inlinedCount).toBe(c.expected.inlinedCount);
			}
			if (c.expected.redactionCount !== undefined) {
				expect(result.redactionCount).toBe(c.expected.redactionCount);
			}
			if (c.expected.invalidCustomRules !== undefined) {
				expect(result.invalidCustomRules).toEqual(c.expected.invalidCustomRules);
			}
			if (c.expected.hasManifest !== undefined) {
				expect(Boolean(result.manifest && result.manifestJson)).toBe(c.expected.hasManifest);
				if (c.expected.hasManifest) {
					expect(result.manifest?.packSha256).toMatch(/^[a-f0-9]{64}$/);
				}
			}
			for (const needle of c.expected.outputContains ?? []) {
				expect(result.primaryOutput).toContain(needle);
			}
			for (const forbidden of c.expected.outputNotContains ?? []) {
				expect(result.primaryOutput).not.toContain(forbidden);
			}
		});
	}
});
