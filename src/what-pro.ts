// "What Pro adds" for this plugin: each Pro line in pro-features.ts with an interactive demo
// that runs the real pack compiler on in-memory sample notes. Never reads or writes vault files.
import type { App } from 'obsidian';
import type { SponsorsManager } from './license/index';
import { demoText, showWhatProAdds, type WhatProDemoFeature, type WhatProModal } from './license/github-obsidian';
import { compileKnowledgePack, type ExportProfile, type VaultNote } from './engine';
import { PRO_FEATURES } from './pro-features';
import { PRO_UI, SPONSORS } from './pro';

/** Sample notes for the in-window Pro demos. They live only in memory. */
export const SAMPLE_NOTES: readonly VaultNote[] = [
	{
		path: 'Knowledge/MOC.md',
		basename: 'MOC',
		folder: 'Knowledge',
		content:
			'---\ntags: [ai, architecture]\n---\n# Agent Knowledge MOC\n\nCore notes: [[Knowledge/Memory Design]] and [[Knowledge/API Runbook]].\nContact: ops@acme-vault.local.',
		tags: ['ai', 'architecture'],
	},
	{
		path: 'Knowledge/Memory Design.md',
		basename: 'Memory Design',
		folder: 'Knowledge',
		content:
			'---\ntags: [ai, memory]\n---\nEpisodic notes consolidate into evergreen summaries. Links back to [[Knowledge/MOC]].\nSample key: sk-demo1234567890abcdef.',
		tags: ['ai', 'memory'],
	},
	{
		path: 'Knowledge/API Runbook.md',
		basename: 'API Runbook',
		folder: 'Knowledge',
		content:
			'---\ntags: [ai, ops]\n---\nUses Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature for staging checks.',
		tags: ['ai', 'ops'],
	},
];

const SAMPLE_PROFILE: ExportProfile = {
	id: 'notebooklm-weekly',
	name: 'NotebookLM weekly pack (scrubbed)',
	sourceMode: 'folder',
	sourceValue: 'Knowledge',
	includeSubfolders: true,
	format: 'notebooklm-split',
	includeFrontmatter: false,
	inlineOneHopLinks: true,
	scrubSecrets: true,
	includeManifest: true,
	maxWordsPerPart: 80,
	maxTokensPerPart: 120,
};

const DEMOS: Record<string, (el: HTMLElement) => void> = {
	'multi-target-formats': (el) => {
		const xml = compileKnowledgePack({
			notes: SAMPLE_NOTES,
			sourceMode: 'folder',
			sourceValue: 'Knowledge',
			format: 'anthropic-xml',
			isPro: true,
		});
		const split = compileKnowledgePack({
			notes: SAMPLE_NOTES,
			sourceMode: 'folder',
			sourceValue: 'Knowledge',
			format: 'notebooklm-split',
			maxWordsPerPart: 55,
			maxTokensPerPart: 90,
			isPro: true,
		});
		const jsonl = compileKnowledgePack({
			notes: SAMPLE_NOTES,
			sourceMode: 'folder',
			sourceValue: 'Knowledge',
			format: 'openai-jsonl',
			isPro: true,
		});
		demoText(
			el,
			`Anthropic XML (${xml.files.length} file), NotebookLM split (${split.files.length} parts), OpenAI JSONL (${jsonl.notes.length} records):`,
			xml.primaryOutput.slice(0, 240),
		);
	},
	'secret-scrubbing': (el) => {
		const res = compileKnowledgePack({
			notes: SAMPLE_NOTES,
			sourceMode: 'folder',
			sourceValue: 'Knowledge',
			format: 'markdown',
			scrubSecrets: true,
			scrubEmails: true,
			isPro: true,
		});
		demoText(
			el,
			`Scrubbed ${res.redactionCount} sensitive values before export:`,
			res.primaryOutput.slice(res.primaryOutput.indexOf('## Knowledge/MOC.md'), res.primaryOutput.indexOf('## Knowledge/MOC.md') + 260),
		);
	},
	'export-profiles': (el) => {
		demoText(
			el,
			'Reusable export profile loaded in one click:',
			`${SAMPLE_PROFILE.name} | source=${SAMPLE_PROFILE.sourceMode}:${SAMPLE_PROFILE.sourceValue} | format=${SAMPLE_PROFILE.format} | scrub=${SAMPLE_PROFILE.scrubSecrets}`,
		);
	},
	'deterministic-manifest': (el) => {
		const res = compileKnowledgePack({
			notes: SAMPLE_NOTES,
			sourceMode: 'folder',
			sourceValue: 'Knowledge',
			format: 'openai-jsonl',
			includeManifest: true,
			isPro: true,
		});
		demoText(
			el,
			`Deterministic manifest (packSha256: ${res.manifest?.packSha256.slice(0, 16)}...):`,
			(res.manifestJson ?? '').slice(0, 260),
		);
	},
};

export function whatProFeatures(): WhatProDemoFeature[] {
	return PRO_FEATURES.map((f) => ({
		...f,
		demo: DEMOS[f.id] ?? ((el: HTMLElement) => void el.createEl('p', { text: f.line })),
	}));
}

export function openWhatPro(app: App, pro: SponsorsManager | null, pluginId: string, pluginName: string): WhatProModal {
	return showWhatProAdds(app, pro, { pluginId, pluginName, features: whatProFeatures(), priceText: PRO_UI.priceText }, SPONSORS);
}
