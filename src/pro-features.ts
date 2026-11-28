// The Pro features of this plugin, one line each. The "What Pro adds" window, the README Pro section and notemods.com
// use these lines word for word. Each gate is a text of the Pro check in src; tests/what-pro.test.ts checks it.
// No imports with code: tools and tests read this file as plain data.
import type { WhatProFeature } from './license/github-obsidian';

export const PRO_FEATURES: WhatProFeature[] = [
	{
		id: 'multi-target-formats',
		line: 'Export Anthropic XML document packs, NotebookLM size-split source bundles, and OpenAI JSONL packs.',
		gate: { file: 'src/main.ts', text: "proNotice('Multi-target AI pack formats')" },
	},
	{
		id: 'secret-scrubbing',
		line: 'Scrub API keys, bearer tokens, private keys, emails, and custom regex rules before export.',
		gate: { file: 'src/main.ts', text: "proNotice('Secret and PII scrubbing')" },
	},
	{
		id: 'export-profiles',
		line: 'Save and reuse named export profiles for recurring AI workflows.',
		gate: { file: 'src/main.ts', text: "proNotice('Reusable export profiles')" },
	},
	{
		id: 'deterministic-manifest',
		line: 'Generate deterministic JSON manifests with per-file and overall SHA-256 content hashes.',
		gate: { file: 'src/main.ts', text: "proNotice('Deterministic SHA-256 manifests')" },
	},
];
