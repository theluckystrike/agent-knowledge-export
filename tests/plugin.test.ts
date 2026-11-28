import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, normalizeSettings } from '../src/settings';
import { MIN_SPLIT_LIMIT } from '../src/engine';

describe('Agent Knowledge Export settings normalization', () => {
	it('returns defaults for null or empty saved data', () => {
		expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
		expect(normalizeSettings({})).toEqual(DEFAULT_SETTINGS);
	});

	it('clamps NotebookLM ceilings and rejects invalid enum values', () => {
		const norm = normalizeSettings({
			defaultSourceMode: 'invalid' as unknown as 'folder',
			defaultFormat: 'invalid' as unknown as 'markdown',
			notebookLmMaxWords: 5,
			notebookLmMaxTokens: 99_000_000,
			defaultBaseFilename: '   ',
		});
		expect(norm.defaultSourceMode).toBe('folder');
		expect(norm.defaultFormat).toBe('markdown');
		expect(norm.notebookLmMaxWords).toBe(MIN_SPLIT_LIMIT);
		expect(norm.notebookLmMaxTokens).toBe(2_000_000);
		expect(norm.defaultBaseFilename).toBe('knowledge-bundle');
	});

	it('normalizes and deduplicates saved export profiles', () => {
		const norm = normalizeSettings({
			profiles: [
				{
					id: 'p1',
					name: 'Weekly AI Pack',
					sourceMode: 'folder',
					sourceValue: 'Knowledge',
					includeSubfolders: true,
					format: 'anthropic-xml',
					includeFrontmatter: false,
					inlineOneHopLinks: true,
					scrubSecrets: true,
					includeManifest: true,
					maxWordsPerPart: 1000,
					maxTokensPerPart: 1500,
				},
				{
					id: 'p1',
					name: 'Duplicate ID',
					sourceMode: 'folder',
					sourceValue: 'Other',
					includeSubfolders: false,
					format: 'markdown',
					includeFrontmatter: true,
					inlineOneHopLinks: false,
					scrubSecrets: false,
					includeManifest: false,
					maxWordsPerPart: 500,
					maxTokensPerPart: 500,
				},
			],
		});
		expect(norm.profiles).toHaveLength(1);
		expect(norm.profiles[0]?.name).toBe('Weekly AI Pack');
	});
});
