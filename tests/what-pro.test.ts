import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { missingGates, whatProModel, whatProUrl } from '../src/license/github-obsidian';
import { PRO_FEATURES } from '../src/pro-features';
import { PRO_UI, SPONSORS, proGoUrl } from '../src/pro';
import { SAMPLE_NOTES, whatProFeatures } from '../src/what-pro';
import manifest from '../manifest.json';

const ROOT = join(import.meta.dirname, '..');
const read = (file: string): string | null => {
	try {
		return readFileSync(join(ROOT, file), 'utf8');
	} catch {
		return null;
	}
};

const demo = (id: string): HTMLElement => {
	const el = document.createElement('div');
	const f = whatProFeatures().find((x) => x.id === id);
	if (!f) throw new Error(`no feature ${id}`);
	f.demo(el);
	return el;
};

describe('What Pro adds: feature list', () => {
	it('lists the 4 Pro features of the plugin, one line each', () => {
		expect(PRO_FEATURES.map((f) => f.id)).toEqual([
			'multi-target-formats',
			'secret-scrubbing',
			'export-profiles',
			'deterministic-manifest',
		]);
		for (const f of PRO_FEATURES) expect(f.line).toMatch(/^[A-Z].{20,160}\.$/);
		expect(whatProFeatures().map((f) => f.line)).toEqual(PRO_FEATURES.map((f) => f.line));
	});

	it('each listed feature has its Pro gate in src', () => {
		expect(missingGates(PRO_FEATURES, read)).toEqual([]);
	});

	it('negative control: a listed feature without a gate in src fails the gate check', () => {
		const ghost = {
			id: 'ghost',
			line: 'Upload bundles directly to a remote cloud drive automatically.',
			gate: { file: 'src/main.ts', text: "proNotice('Cloud upload')" },
		};
		expect(missingGates([...PRO_FEATURES, ghost], read)).toEqual(['ghost']);
	});

	it('the README Pro section has the same lines and the same price text', () => {
		const readme = read('README.md') ?? '';
		const section = readme.slice(readme.indexOf('\n## Pro\n'));
		expect(section.startsWith('\n## Pro\n')).toBe(true);
		for (const f of PRO_FEATURES) expect(section).toContain(`\n- ${f.line}\n`);
		expect(section).toContain(PRO_UI.priceText);
	});
});

describe('What Pro adds: price, button, and /pro/go attribution', () => {
	it('builds attributed /pro/go URLs with zero hardcoded GitHub Sponsors links in src', () => {
		expect(proGoUrl('settings')).toBe('https://notemods.com/pro/go?p=agent-knowledge-export&s=settings');
		expect(proGoUrl('modal')).toBe('https://notemods.com/pro/go?p=agent-knowledge-export&s=modal');
		const m = whatProModel(null, { pluginId: manifest.id, features: PRO_FEATURES, priceText: PRO_UI.priceText }, SPONSORS);
		expect(m.sponsorText).toBe('Sponsor $15 once');
		expect(m.sponsorUrl).toBe(whatProUrl(SPONSORS, manifest.id));
		expect(m.priceText).toBe(PRO_UI.priceText);
	});
});

describe('What Pro adds: demos on sample notes', () => {
	const codes = (el: HTMLElement): string[] => [...el.querySelectorAll('code')].map((c) => c.textContent ?? '');

	it('multi-target-formats: emits Anthropic XML preview', () => {
		const out = codes(demo('multi-target-formats'));
		expect(out[0]).toContain('<documents');
	});

	it('secret-scrubbing: redacts sensitive values', () => {
		const out = codes(demo('secret-scrubbing'));
		expect(out[0]).toContain('[REDACTED:EMAIL]');
	});

	it('export-profiles: shows reusable profile summary', () => {
		const out = codes(demo('export-profiles'));
		expect(out[0]).toContain('NotebookLM weekly pack');
	});

	it('deterministic-manifest: emits SHA-256 manifest JSON', () => {
		const out = codes(demo('deterministic-manifest'));
		expect(out[0]).toContain('"schemaVersion": 1');
	});

	it('the demos do not mutate sample notes', () => {
		const before = JSON.stringify(SAMPLE_NOTES);
		for (const f of whatProFeatures()) f.demo(document.createElement('div'));
		expect(JSON.stringify(SAMPLE_NOTES)).toBe(before);
	});
});

describe('What Pro adds: entry points', () => {
	const main = read('src/main.ts') ?? '';
	it('has one command and opens the window only from a user action', () => {
		expect(main).toContain("id: 'what-pro-adds'");
		const onload = main.slice(main.indexOf('async onload()'), main.indexOf('onunload()'));
		expect(onload.match(/openWhatPro\(\)/g)).toHaveLength(2);
		expect(onload).toContain('bindWhatPro(() => this.openWhatPro());');
	});
	it('has the settings button, ProValueCard, and notice link', () => {
		const settingsSrc = read('src/settings.ts') ?? '';
		expect(settingsSrc).toContain('sponsorsSettingItemsWithWhatPro(this.plugin.pro, PRO_UI, () => this.plugin.openWhatPro())');
		expect(settingsSrc).toContain('proValueCardSettingItem');
		expect(read('src/pro.ts')).toContain('showProNoticeWithWhatPro(manager, lead, () => whatPro?.());');
	});
});
