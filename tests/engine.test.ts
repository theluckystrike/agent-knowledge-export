import { describe, expect, it } from 'vitest';
import {
	compileKnowledgePack,
	escapeXml,
	estimateTokens,
	estimateWords,
	extractWikilinks,
	type VaultNote,
} from '../src/engine';
import { parseCustomScrubRules, scrubText } from '../src/scrubber';
import { sha256Hex } from '../src/sha256';

const SAMPLE_VAULT: VaultNote[] = [
	{
		path: 'Knowledge/MOC.md',
		basename: 'MOC',
		folder: 'Knowledge',
		content:
			'---\ntags: [ai, moc]\n---\n# Knowledge MOC\n\nSee [[Knowledge/Architecture|Arch]] and [[Knowledge/Runbook#Deploy]].\n\n```md\n[[Knowledge/SecretIgnore]]\n```\n\nInline `[[Knowledge/SecretIgnore]]` should not link.',
	},
	{
		path: 'Knowledge/Architecture.md',
		basename: 'Architecture',
		folder: 'Knowledge',
		content:
			'---\ntags: [ai, design]\n---\nArchitecture links back to [[Knowledge/MOC]] and uses <xml> & "quotes".',
	},
	{
		path: 'Knowledge/Runbook.md',
		basename: 'Runbook',
		folder: 'Knowledge',
		content:
			'---\ntags: [ai, ops]\n---\nBearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature\nEmail: ops@acme.example\nKey: ' +
			'sk-proj-' +
			'1234567890abcdef1234',
	},
	{
		path: 'Knowledge/SecretIgnore.md',
		basename: 'SecretIgnore',
		folder: 'Knowledge',
		content: 'Only referenced inside code fences.',
	},
	{
		path: 'Archive/Old.md',
		basename: 'Old',
		folder: 'Archive',
		content: 'Old archive note #legacy',
	},
];

describe('pure-TS SHA-256', () => {
	it('matches standard FIPS 180-4 test vectors', () => {
		expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
		expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
		expect(sha256Hex('hello world')).toBe('b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9');
	});
});

describe('wikilink extraction and code-fence skipping', () => {
	it('ignores wikilinks inside backtick fences, tilde fences, and inline code', () => {
		const md = [
			'Real [[Alpha]] and [[Beta|Display]] and [[Gamma#Part]].',
			'```ts',
			'const x = "[[InsideBackticks]]";',
			'```',
			'~~~markdown',
			'[[InsideTildes]]',
			'~~~',
			'Inline `[[InsideInline]]` and embed ![[Image.png]].',
		].join('\n');
		expect(extractWikilinks(md)).toEqual(['Alpha', 'Beta', 'Gamma']);
	});
});

describe('XML escaping and control character stripping', () => {
	it('escapes all 5 XML entities and removes illegal XML 1.0 control chars', () => {
		const raw = `A & B < C > "D" 'E'\u0000\u0007\u001F\nOK`;
		expect(escapeXml(raw)).toBe('A &amp; B &lt; C &gt; &quot;D&quot; &apos;E&apos;\nOK');
	});
});

describe('secret and PII scrubbing', () => {
	it('redacts PEM private keys, JWTs, API keys, Google API keys, emails, and custom rules', () => {
		const input = [
			'-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA\n-----END RSA PRIVATE KEY-----',
			'Authorization: Bearer supersecretvalue123456',
			'Token: ' + 'sk-ant-' + 'abcdef1234567890',
			'Google: ' + 'AIza' + 'SyD-9x8y7z6w5v4u3t2s1r0q9p8o7n6m5l4',
			'Contact: dev@notemods.example',
			'Project: PRJ-4455',
		].join('\n');
		const rules = parseCustomScrubRules('# comment\nPROJECT=PRJ-[0-9]{4}\n[bad');
		const res = scrubText(input, { enabled: true, scrubSecrets: true, scrubEmails: true, customRules: rules });
		expect(res.redactionCount).toBe(6);
		expect(res.invalidCustomRules).toEqual(['[bad']);
		expect(res.text).toContain('[REDACTED:PRIVATE_KEY]');
		expect(res.text).toContain('Bearer [REDACTED:BEARER_TOKEN]');
		expect(res.text).toContain('[REDACTED:API_KEY]');
		expect(res.text).toContain('[REDACTED:GOOGLE_API_KEY]');
		expect(res.text).toContain('[REDACTED:EMAIL]');
		expect(res.text).toContain('[REDACTED:PROJECT]');
	});
});

describe('compileKnowledgePack formats and invariants', () => {
	it('splits oversized single notes in NotebookLM format while respecting word and token caps', () => {
		const longPara = Array.from({ length: 120 }, (_, i) => `word${i}`).join(' ');
		const res = compileKnowledgePack({
			notes: [{ path: 'Long.md', basename: 'Long', folder: '', content: longPara }],
			sourceMode: 'folder',
			sourceValue: '',
			format: 'notebooklm-split',
			maxWordsPerPart: 60,
			maxTokensPerPart: 400,
			isPro: true,
		});
		expect(res.files.length).toBeGreaterThanOrEqual(3);
		for (const file of res.files) {
			expect(estimateWords(file.content)).toBeLessThanOrEqual(60);
			expect(estimateTokens(file.content)).toBeLessThanOrEqual(400);
		}
	});

	it('produces valid parseable OpenAI JSONL with one record per line', () => {
		const res = compileKnowledgePack({
			notes: SAMPLE_VAULT,
			sourceMode: 'folder',
			sourceValue: 'Knowledge',
			format: 'openai-jsonl',
			isPro: true,
		});
		const lines = res.primaryOutput.trim().split('\n');
		expect(lines).toHaveLength(4);
		for (const line of lines) {
			const parsed = JSON.parse(line) as Record<string, unknown>;
			expect(typeof parsed.id).toBe('string');
			expect(typeof parsed.path).toBe('string');
			expect(typeof parsed.sha256).toBe('string');
			expect((parsed.sha256 as string).length).toBe(64);
		}
	});

	it('produces identical deterministic SHA-256 manifests for CRLF vs LF inputs', () => {
		const lfRes = compileKnowledgePack({
			notes: [{ path: 'Doc.md', basename: 'Doc', folder: '', content: 'Line A\nLine B\n' }],
			sourceMode: 'folder',
			sourceValue: '',
			format: 'markdown',
			includeManifest: true,
			isPro: true,
		});
		const crlfRes = compileKnowledgePack({
			notes: [{ path: 'Doc.md', basename: 'Doc', folder: '', content: 'Line A\r\nLine B\r\n' }],
			sourceMode: 'folder',
			sourceValue: '',
			format: 'markdown',
			includeManifest: true,
			isPro: true,
		});
		expect(lfRes.manifest?.packSha256).toBe(crlfRes.manifest?.packSha256);
		expect(lfRes.manifest?.notes[0]?.sha256).toBe(crlfRes.manifest?.notes[0]?.sha256);
	});

	it('emits Obsidian-compatible TOC heading anchors and parses quoted and singular YAML tags', () => {
		const res = compileKnowledgePack({
			notes: [
				{
					path: 'Knowledge/MOC.md',
					basename: 'MOC',
					folder: 'Knowledge',
					content: '---\ntags: ["ai", "memory"]\n---\nBody.',
				},
				{
					path: 'Knowledge/Single.md',
					basename: 'Single',
					folder: 'Knowledge',
					content: '---\ntag: a\n---\nSingle-char tag.',
				},
			],
			sourceMode: 'folder',
			sourceValue: 'Knowledge',
			format: 'markdown',
			isPro: false,
		});
		expect(res.primaryOutput).toContain('[Knowledge/MOC.md](#Knowledge%2FMOC.md)');
		expect(res.notes[0]?.tags).toEqual(['ai', 'memory']);
		expect(res.notes[1]?.tags).toEqual(['a']);
	});
});
