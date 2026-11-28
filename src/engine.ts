// Pure-TypeScript zero-network AI Knowledge Pack compiler.
// Supports Folder, Tag, and MOC selection, 1-hop wikilink inlining (skipping code fences,
// cycle-protected), Markdown TOC bundles (Free), and Anthropic XML, NotebookLM size-split,
// OpenAI JSONL, secret/PII scrubbing, and deterministic SHA-256 manifests (Pro).
import { scrubText, type CustomScrubRule } from './scrubber';
import { sha256Hex } from './sha256';

export type SourceMode = 'folder' | 'tag' | 'moc';
export type ExportFormat = 'markdown' | 'anthropic-xml' | 'notebooklm-split' | 'openai-jsonl';

export const DEFAULT_NOTEBOOKLM_MAX_WORDS = 100_000;
export const DEFAULT_NOTEBOOKLM_MAX_TOKENS = 120_000;
export const MIN_SPLIT_LIMIT = 50;

export interface VaultNote {
	path: string;
	basename: string;
	folder: string;
	content: string;
	tags?: readonly string[];
}

export interface ExportProfile {
	id: string;
	name: string;
	sourceMode: SourceMode;
	sourceValue: string;
	includeSubfolders: boolean;
	format: ExportFormat;
	includeFrontmatter: boolean;
	inlineOneHopLinks: boolean;
	scrubSecrets: boolean;
	includeManifest: boolean;
	maxWordsPerPart: number;
	maxTokensPerPart: number;
}

export interface CompilePackInput {
	notes: readonly VaultNote[];
	sourceMode: SourceMode;
	sourceValue: string;
	includeSubfolders?: boolean;
	format: ExportFormat;
	includeFrontmatter?: boolean;
	inlineOneHopLinks?: boolean;
	scrubSecrets?: boolean;
	scrubEmails?: boolean;
	customScrubRules?: readonly CustomScrubRule[];
	includeManifest?: boolean;
	maxWordsPerPart?: number;
	maxTokensPerPart?: number;
	baseFilename?: string;
	isPro: boolean;
}

export interface CompiledNoteEntry {
	path: string;
	basename: string;
	title: string;
	tags: string[];
	words: number;
	tokens: number;
	sha256: string;
	inlinedLinks: string[];
	body: string;
}

export interface PackFileOutput {
	filename: string;
	mimeType: string;
	content: string;
	words: number;
	tokens: number;
	sha256: string;
	notePaths: string[];
}

export interface PackManifestEntry {
	path: string;
	title: string;
	words: number;
	tokens: number;
	sha256: string;
	inlinedLinks: string[];
}

export interface PackManifest {
	schemaVersion: 1;
	format: ExportFormat;
	sourceMode: SourceMode;
	sourceValue: string;
	totalFiles: number;
	totalWords: number;
	totalTokens: number;
	redactionCount: number;
	packSha256: string;
	outputFiles: Array<{ filename: string; words: number; tokens: number; sha256: string }>;
	notes: PackManifestEntry[];
}

export interface CompilePackResult {
	format: ExportFormat;
	sourceMode: SourceMode;
	sourceValue: string;
	requiresProReason?: string;
	notes: CompiledNoteEntry[];
	files: PackFileOutput[];
	manifest?: PackManifest;
	manifestJson?: string;
	primaryOutput: string;
	totalFiles: number;
	totalWords: number;
	totalTokens: number;
	redactionCount: number;
	redactionsByType: Record<string, number>;
	invalidCustomRules: string[];
	inlinedCount: number;
}

/** Normalizes CRLF and lone CR line endings to LF. */
export function normalizeNewlines(text: string): string {
	return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

/** Normalizes a vault folder path (slashes, no leading/trailing slashes). */
export function normalizeFolderPath(folder: string): string {
	const cleaned = folder.replace(/\\/g, '/').trim().replace(/^\/+|\/+$/g, '');
	return cleaned === '/' || cleaned === '.' ? '' : cleaned;
}

/** Normalizes a tag to lowercase without a leading '#'. */
export function normalizeTag(tag: string): string {
	return tag.trim().replace(/^#+/, '').toLowerCase();
}

/** Splits YAML frontmatter from body safely (handles CRLF and empty frontmatter). */
export function splitFrontmatter(raw: string): { frontmatter: string | null; body: string } {
	const text = normalizeNewlines(raw);
	if (!text.startsWith('---\n') && text !== '---') {
		return { frontmatter: null, body: text };
	}
	const match = text.match(/^---\n(?:([\s\S]*?)\n)?---(?:\n|$)/);
	if (!match) {
		return { frontmatter: null, body: text };
	}
	const fm = match[1] ?? '';
	const body = text.slice(match[0].length);
	return { frontmatter: fm, body };
}

/** Extracts inline and frontmatter tags from note content if not already supplied. */
export function extractTagsFromContent(raw: string): string[] {
	const found = new Set<string>();
	const { frontmatter, body } = splitFrontmatter(raw);
	if (frontmatter) {
		const lines = frontmatter.split('\n');
		let inTagsBlock = false;
		for (const line of lines) {
			const inlineMatch = line.match(/^tags?\s*:\s*\[([^\]]*)\]/i);
			if (inlineMatch) {
				inTagsBlock = false;
				for (const item of inlineMatch[1]!.split(',')) {
					const t = normalizeTag(item.trim().replace(/^['"]|['"]$/g, ''));
					if (t) found.add(t);
				}
				continue;
			}
			const scalarMatch = line.match(/^tags?\s*:\s*(\S.*)$/i);
			if (scalarMatch) {
				inTagsBlock = false;
				for (const item of scalarMatch[1]!.split(/[,\s]+/)) {
					const t = normalizeTag(item.trim().replace(/^['"]|['"]$/g, ''));
					if (t) found.add(t);
				}
				continue;
			}
			if (/^tags?\s*:\s*$/i.test(line)) {
				inTagsBlock = true;
				continue;
			}
			if (inTagsBlock) {
				const listItem = line.match(/^\s*-\s+(.+)$/);
				if (listItem) {
					const t = normalizeTag(listItem[1]!.trim().replace(/^['"]|['"]$/g, ''));
					if (t) found.add(t);
				} else if (/^\S/.test(line)) {
					inTagsBlock = false;
				}
			}
		}
	}

	// Scan body outside fenced code blocks and inline code for #tags.
	for (const segment of splitCodeSegments(body)) {
		if (segment.isCode) continue;
		const re = /(^|[\s([,])#([A-Za-z][A-Za-z0-9_/-]*)/g;
		let m: RegExpExecArray | null;
		while ((m = re.exec(segment.text)) !== null) {
			const tag = normalizeTag(m[2]!);
			if (tag) found.add(tag);
		}
	}

	return [...found].sort((a, b) => a.localeCompare(b));
}

export interface TextSegment {
	text: string;
	isCode: boolean;
}

/** Splits Markdown text into code (fenced blocks & inline code) and prose segments. */
export function splitCodeSegments(markdown: string): TextSegment[] {
	const text = normalizeNewlines(markdown);
	const lines = text.split('\n');
	const segments: TextSegment[] = [];
	let proseBuffer: string[] = [];
	let codeBuffer: string[] = [];
	let activeFenceChar: '`' | '~' | null = null;
	let activeFenceLen = 0;

	const flushProse = (): void => {
		if (proseBuffer.length === 0) return;
		const chunk = proseBuffer.join('\n');
		proseBuffer = [];
		// Split inline code spans inside prose.
		let i = 0;
		let normalStart = 0;
		while (i < chunk.length) {
			if (chunk[i] === '`') {
				let tickLen = 0;
				while (i + tickLen < chunk.length && chunk[i + tickLen] === '`') tickLen += 1;
				const close = chunk.indexOf('`'.repeat(tickLen), i + tickLen);
				if (close !== -1) {
					if (i > normalStart) {
						segments.push({ text: chunk.slice(normalStart, i), isCode: false });
					}
					segments.push({ text: chunk.slice(i, close + tickLen), isCode: true });
					i = close + tickLen;
					normalStart = i;
					continue;
				}
				i += tickLen;
				continue;
			}
			i += 1;
		}
		if (normalStart < chunk.length) {
			segments.push({ text: chunk.slice(normalStart), isCode: false });
		}
	};

	const flushCode = (): void => {
		if (codeBuffer.length === 0) return;
		segments.push({ text: codeBuffer.join('\n'), isCode: true });
		codeBuffer = [];
	};

	for (let idx = 0; idx < lines.length; idx++) {
		const line = lines[idx]!;
		const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})/);

		if (activeFenceChar === null) {
			if (fenceMatch) {
				const marker = fenceMatch[1]!;
				const ch = marker[0] as '`' | '~';
				const rest = line.slice(line.indexOf(marker) + marker.length);
				// Backtick info strings cannot contain backticks per CommonMark.
				if (ch === '~' || !rest.includes('`')) {
					flushProse();
					activeFenceChar = ch;
					activeFenceLen = marker.length;
					codeBuffer.push(line);
					continue;
				}
			}
			proseBuffer.push(line);
		} else {
			codeBuffer.push(line);
			const closeMatch = line.match(/^\s{0,3}(`{3,}|~{3,})\s*$/);
			if (
				closeMatch &&
				closeMatch[1]![0] === activeFenceChar &&
				closeMatch[1]!.length >= activeFenceLen
			) {
				flushCode();
				activeFenceChar = null;
				activeFenceLen = 0;
			}
		}
	}

	flushProse();
	flushCode();

	return segments;
}

/** Extracts wikilink targets outside fenced code blocks and inline code. */
export function extractWikilinks(markdown: string): string[] {
	const links: string[] = [];
	const seen = new Set<string>();
	for (const seg of splitCodeSegments(markdown)) {
		if (seg.isCode) continue;
		const re = /(!?)\[\[([^\]\n]+)\]\]/g;
		let m: RegExpExecArray | null;
		while ((m = re.exec(seg.text)) !== null) {
			const isEmbed = m[1] === '!';
			if (isEmbed) continue;
			const rawTarget = m[2]!.split('|')[0]!.split('#')[0]!.trim();
			if (!rawTarget) continue;
			const key = rawTarget.toLowerCase();
			if (!seen.has(key)) {
				seen.add(key);
				links.push(rawTarget);
			}
		}
	}
	return links;
}

/** Counts words deterministically. */
export function estimateWords(text: string): number {
	const trimmed = text.trim();
	if (!trimmed) return 0;
	return trimmed.split(/\s+/).length;
}

/** Deterministic token estimate (~4 characters per token, minimum 1 for non-empty text). */
export function estimateTokens(text: string): number {
	const normalized = normalizeNewlines(text);
	if (!normalized.trim()) return 0;
	return Math.max(1, Math.ceil(normalized.length / 4));
}

/** Resolves a wikilink target against vault notes by exact path, .md path, or basename. */
export function resolveWikilinkTarget(
	target: string,
	byPath: ReadonlyMap<string, VaultNote>,
	byBasename: ReadonlyMap<string, VaultNote>,
): VaultNote | null {
	const cleaned = target.replace(/\\/g, '/').trim().replace(/^\/+/, '');
	if (!cleaned) return null;
	const lower = cleaned.toLowerCase();
	const exact = byPath.get(lower);
	if (exact) return exact;
	if (!lower.endsWith('.md')) {
		const withExt = byPath.get(`${lower}.md`);
		if (withExt) return withExt;
	}
	const base = lower.split('/').pop()!.replace(/\.md$/i, '');
	return byBasename.get(base) ?? null;
}

function buildNoteIndexes(notes: readonly VaultNote[]): {
	byPath: Map<string, VaultNote>;
	byBasename: Map<string, VaultNote>;
} {
	const sorted = [...notes].sort((a, b) => a.path.localeCompare(b.path));
	const byPath = new Map<string, VaultNote>();
	const byBasename = new Map<string, VaultNote>();
	for (const note of sorted) {
		byPath.set(note.path.toLowerCase(), note);
		const baseKey = note.basename.toLowerCase();
		if (!byBasename.has(baseKey)) {
			byBasename.set(baseKey, note);
		}
	}
	return { byPath, byBasename };
}

/** Selects notes by Folder, Tag, or MOC note in deterministic order. */
export function selectNotes(
	notes: readonly VaultNote[],
	sourceMode: SourceMode,
	sourceValue: string,
	includeSubfolders = true,
): VaultNote[] {
	const sorted = [...notes].sort((a, b) => a.path.localeCompare(b.path));

	if (sourceMode === 'folder') {
		const targetFolder = normalizeFolderPath(sourceValue);
		return sorted.filter((note) => {
			const noteFolder = normalizeFolderPath(note.folder);
			if (targetFolder === '') {
				return includeSubfolders ? true : noteFolder === '';
			}
			if (noteFolder === targetFolder) return true;
			return includeSubfolders && noteFolder.startsWith(`${targetFolder}/`);
		});
	}

	if (sourceMode === 'tag') {
		const targetTag = normalizeTag(sourceValue);
		if (!targetTag) return [];
		return sorted.filter((note) => {
			const noteTags = note.tags ? note.tags.map(normalizeTag) : extractTagsFromContent(note.content);
			return noteTags.some((t) => t === targetTag || t.startsWith(`${targetTag}/`));
		});
	}

	// MOC note mode: root MOC note first, then its outgoing wikilinks in document order.
	const { byPath, byBasename } = buildNoteIndexes(sorted);
	const mocNote = resolveWikilinkTarget(sourceValue, byPath, byBasename);
	if (!mocNote) return [];

	const selected: VaultNote[] = [mocNote];
	const visited = new Set<string>([mocNote.path.toLowerCase()]);
	for (const link of extractWikilinks(mocNote.content)) {
		const resolved = resolveWikilinkTarget(link, byPath, byBasename);
		if (!resolved) continue;
		const key = resolved.path.toLowerCase();
		if (!visited.has(key)) {
			visited.add(key);
			selected.push(resolved);
		}
	}
	return selected;
}

/**
 * Inlines 1-hop wikilinks from a note body, skipping fenced code blocks and inline code,
 * and guarding against circular links or duplicate inlines.
 */
function inlineOneHopForNote(
	note: VaultNote,
	body: string,
	byPath: ReadonlyMap<string, VaultNote>,
	byBasename: ReadonlyMap<string, VaultNote>,
	includeFrontmatter: boolean,
): { content: string; inlinedPaths: string[] } {
	const links = extractWikilinks(body);
	const visited = new Set<string>([note.path.toLowerCase()]);
	const inlinedBlocks: string[] = [];
	const inlinedPaths: string[] = [];

	for (const target of links) {
		const linked = resolveWikilinkTarget(target, byPath, byBasename);
		if (!linked) continue;
		const key = linked.path.toLowerCase();
		if (visited.has(key)) continue;
		visited.add(key);
		inlinedPaths.push(linked.path);
		const linkedContent = includeFrontmatter
			? normalizeNewlines(linked.content).trim()
			: splitFrontmatter(linked.content).body.trim();
		inlinedBlocks.push(
			`> [!quote] Inlined 1-hop link: ${linked.path}\n` +
				linkedContent
					.split('\n')
					.map((line) => (line.length > 0 ? `> ${line}` : '>'))
					.join('\n'),
		);
	}

	if (inlinedBlocks.length === 0) {
		return { content: body, inlinedPaths: [] };
	}

	const separator = body.endsWith('\n') ? '\n' : '\n\n';
	return {
		content: `${body}${separator}### Linked references (1-hop)\n\n${inlinedBlocks.join('\n\n')}`,
		inlinedPaths,
	};
}

/** Escapes XML 1.0 text and strips illegal XML control characters. */
export function escapeXml(text: string): string {
	// Strip XML 1.0 illegal control characters (0x00-0x08, 0x0B-0x0C, 0x0E-0x1F).
	let cleaned = '';
	for (let i = 0; i < text.length; i++) {
		const code = text.charCodeAt(i);
		if (
			(code >= 0x00 && code <= 0x08) ||
			code === 0x0b ||
			code === 0x0c ||
			(code >= 0x0e && code <= 0x1f)
		) {
			continue;
		}
		cleaned += text[i]!;
	}
	return cleaned
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&apos;');
}

function encodeObsidianHeadingAnchor(heading: string): string {
	return encodeURIComponent(heading);
}

/** Sanitizes a user-provided base filename to a safe single-segment filename stem. */
export function sanitizeBaseFilename(base?: string): string {
	const cleaned = (base ?? 'knowledge-bundle')
		.trim()
		.replace(/\.[^/.]+$/, '')
		.replace(/[^A-Za-z0-9._-]+/g, '-')
		.replace(/^-+|-+$/g, '');
	return cleaned || 'knowledge-bundle';
}

function formatMarkdownBundle(
	entries: readonly CompiledNoteEntry[],
	sourceMode: SourceMode,
	sourceValue: string,
	baseName: string,
	redactionCount: number,
): PackFileOutput {
	const totalWords = entries.reduce((sum, e) => sum + e.words, 0);
	const totalTokens = entries.reduce((sum, e) => sum + e.tokens, 0);

	const headerLines = [
		'---',
		`pack_format: markdown`,
		`source_mode: ${sourceMode}`,
		`source_value: ${JSON.stringify(sourceValue)}`,
		`note_count: ${entries.length}`,
		`word_count: ${totalWords}`,
		`estimated_tokens: ${totalTokens}`,
		`redactions: ${redactionCount}`,
		'---',
		'',
		'# Agent Knowledge Bundle',
		'',
		'## Table of Contents',
		'',
	];

	if (entries.length === 0) {
		headerLines.push('_No notes matched the selected source._', '');
	} else {
		entries.forEach((entry, i) => {
			const anchor = encodeObsidianHeadingAnchor(entry.path);
			headerLines.push(
				`${i + 1}. [${entry.path}](#${anchor}) (${entry.words} words, ~${entry.tokens} tokens)`,
			);
		});
		headerLines.push('');
	}

	const sections = entries.map((entry) => {
		const metaLine = entry.tags.length > 0 ? `Tags: ${entry.tags.map((t) => `#${t}`).join(', ')}\n\n` : '';
		return `## ${entry.path}\n\n${metaLine}${entry.body.trim()}\n`;
	});

	const content = `${headerLines.join('\n')}${sections.join('\n---\n\n')}`.trimEnd() + '\n';
	return {
		filename: `${baseName}.md`,
		mimeType: 'text/markdown',
		content,
		words: estimateWords(content),
		tokens: estimateTokens(content),
		sha256: sha256Hex(content),
		notePaths: entries.map((e) => e.path),
	};
}

function formatAnthropicXml(
	entries: readonly CompiledNoteEntry[],
	sourceMode: SourceMode,
	sourceValue: string,
	baseName: string,
): PackFileOutput {
	const lines: string[] = [
		`<documents source_mode="${escapeXml(sourceMode)}" source_value="${escapeXml(sourceValue)}" count="${entries.length}">`,
	];

	entries.forEach((entry, idx) => {
		lines.push(`  <document index="${idx + 1}">`);
		lines.push(`    <source>${escapeXml(entry.path)}</source>`);
		lines.push(
			`    <metadata words="${entry.words}" tokens="${entry.tokens}" sha256="${entry.sha256}" tags="${escapeXml(entry.tags.join(','))}" />`,
		);
		lines.push(`    <document_content>${escapeXml(entry.body.trim())}</document_content>`);
		lines.push('  </document>');
	});

	lines.push('</documents>');
	const content = `${lines.join('\n')}\n`;
	return {
		filename: `${baseName}.xml`,
		mimeType: 'application/xml',
		content,
		words: estimateWords(content),
		tokens: estimateTokens(content),
		sha256: sha256Hex(content),
		notePaths: entries.map((e) => e.path),
	};
}

function splitOversizedSection(
	header: string,
	body: string,
	maxWords: number,
	maxTokens: number,
): string[] {
	const chunks: string[] = [];
	const paragraphs = body.split(/\n{2,}/);
	let current = header;

	const fits = (candidate: string): boolean =>
		estimateWords(candidate) <= maxWords && estimateTokens(candidate) <= maxTokens;

	for (const para of paragraphs) {
		const trimmed = para.trim();
		if (!trimmed) continue;
		const next = current ? `${current}\n\n${trimmed}` : trimmed;
		if (fits(next)) {
			current = next;
			continue;
		}
		if (current !== header && current.trim().length > 0) {
			chunks.push(current.trim());
			current = header;
		}
		const withHeader = `${header}\n\n${trimmed}`;
		if (fits(withHeader)) {
			current = withHeader;
			continue;
		}
		// Paragraph itself exceeds limit: try line boundaries first, then word boundaries.
		const lines = trimmed.split('\n');
		let lineBuf = header;
		for (const line of lines) {
			const candidateLine = lineBuf === header ? `${lineBuf}\n\n${line}` : `${lineBuf}\n${line}`;
			if (fits(candidateLine)) {
				lineBuf = candidateLine;
				continue;
			}
			if (lineBuf !== header) {
				chunks.push(lineBuf.trim());
				lineBuf = header;
			}
			const singleLine = `${header}\n\n${line}`;
			if (fits(singleLine)) {
				lineBuf = singleLine;
				continue;
			}
			// Single line exceeds limit: split by words cleanly.
			const words = line.split(/\s+/);
			let wordBuf = header;
			for (const word of words) {
				const candidate = wordBuf === header ? `${wordBuf}\n\n${word}` : `${wordBuf} ${word}`;
				if (fits(candidate) || wordBuf === header) {
					wordBuf = candidate;
				} else {
					chunks.push(wordBuf.trim());
					wordBuf = `${header}\n\n${word}`;
				}
			}
			lineBuf = wordBuf;
		}
		current = lineBuf;
	}

	if (current.trim().length > 0) {
		chunks.push(current.trim());
	}
	return chunks;
}

function formatNotebookLmSplit(
	entries: readonly CompiledNoteEntry[],
	baseName: string,
	maxWordsInput: number,
	maxTokensInput: number,
): PackFileOutput[] {
	const maxWords = Math.max(MIN_SPLIT_LIMIT, Math.floor(maxWordsInput));
	const maxTokens = Math.max(MIN_SPLIT_LIMIT, Math.floor(maxTokensInput));
	const headerOverheadWords = 12;
	const headerOverheadTokens = 24;
	const bodyWordBudget = Math.max(20, maxWords - headerOverheadWords);
	const bodyTokenBudget = Math.max(20, maxTokens - headerOverheadTokens);

	interface DraftPart {
		blocks: string[];
		notePaths: string[];
		words: number;
		tokens: number;
	}

	const parts: DraftPart[] = [];
	let current: DraftPart = { blocks: [], notePaths: [], words: 0, tokens: 0 };

	const pushCurrent = (): void => {
		if (current.blocks.length > 0) {
			parts.push(current);
			current = { blocks: [], notePaths: [], words: 0, tokens: 0 };
		}
	};

	for (const entry of entries) {
		const sectionHeader = `## ${entry.path}`;
		const fullSection = `${sectionHeader}\n\n${entry.body.trim()}`;
		const sectionWords = estimateWords(fullSection);
		const sectionTokens = estimateTokens(fullSection);

		if (sectionWords <= bodyWordBudget && sectionTokens <= bodyTokenBudget) {
			const combinedBlocks = [...current.blocks, fullSection];
			const combinedText = combinedBlocks.join('\n\n---\n\n');
			if (
				current.blocks.length > 0 &&
				(estimateWords(combinedText) > bodyWordBudget || estimateTokens(combinedText) > bodyTokenBudget)
			) {
				pushCurrent();
			}
			current.blocks.push(fullSection);
			if (!current.notePaths.includes(entry.path)) current.notePaths.push(entry.path);
			const joined = current.blocks.join('\n\n---\n\n');
			current.words = estimateWords(joined);
			current.tokens = estimateTokens(joined);
		} else {
			pushCurrent();
			const subChunks = splitOversizedSection(
				sectionHeader,
				entry.body.trim(),
				bodyWordBudget,
				bodyTokenBudget,
			);
			for (const chunk of subChunks) {
				parts.push({
					blocks: [chunk],
					notePaths: [entry.path],
					words: estimateWords(chunk),
					tokens: estimateTokens(chunk),
				});
			}
		}
	}
	pushCurrent();

	if (parts.length === 0) {
		const emptyContent = `# NotebookLM Source Pack (Part 1 of 1)\n\n_No notes matched the selected source._\n`;
		return [
			{
				filename: `${baseName}-part-01.md`,
				mimeType: 'text/markdown',
				content: emptyContent,
				words: estimateWords(emptyContent),
				tokens: estimateTokens(emptyContent),
				sha256: sha256Hex(emptyContent),
				notePaths: [],
			},
		];
	}

	const total = parts.length;
	return parts.map((part, idx) => {
		const num = String(idx + 1).padStart(2, '0');
		const content =
			`# NotebookLM Source Pack (Part ${idx + 1} of ${total})\n\n` +
			`${part.blocks.join('\n\n---\n\n')}\n`;
		return {
			filename: `${baseName}-part-${num}.md`,
			mimeType: 'text/markdown',
			content,
			words: estimateWords(content),
			tokens: estimateTokens(content),
			sha256: sha256Hex(content),
			notePaths: part.notePaths,
		};
	});
}

function formatOpenAiJsonl(entries: readonly CompiledNoteEntry[], baseName: string): PackFileOutput {
	const lines = entries.map((entry, idx) =>
		JSON.stringify({
			id: `doc-${String(idx + 1).padStart(4, '0')}`,
			path: entry.path,
			title: entry.title,
			tags: entry.tags,
			words: entry.words,
			tokens: entry.tokens,
			sha256: entry.sha256,
			inlinedLinks: entry.inlinedLinks,
			content: entry.body.trim(),
		}),
	);
	const content = lines.length > 0 ? `${lines.join('\n')}\n` : '';
	return {
		filename: `${baseName}.jsonl`,
		mimeType: 'application/x-ndjson',
		content,
		words: estimateWords(content),
		tokens: estimateTokens(content),
		sha256: sha256Hex(content),
		notePaths: entries.map((e) => e.path),
	};
}

/** Compiles a vault selection into an AI knowledge pack with Free/Pro tier enforcement. */
export function compileKnowledgePack(input: CompilePackInput): CompilePackResult {
	const includeSubfolders = input.includeSubfolders ?? true;
	const includeFrontmatter = input.includeFrontmatter ?? true;
	const inlineOneHopLinks = input.inlineOneHopLinks ?? false;
	const baseName = sanitizeBaseFilename(input.baseFilename);

	// Pro tier enforcement
	if (!input.isPro) {
		if (input.format !== 'markdown') {
			return {
				format: input.format,
				sourceMode: input.sourceMode,
				sourceValue: input.sourceValue,
				requiresProReason: `Multi-target AI format (${input.format}) requires Pro.`,
				notes: [],
				files: [],
				primaryOutput: '',
				totalFiles: 0,
				totalWords: 0,
				totalTokens: 0,
				redactionCount: 0,
				redactionsByType: {},
				invalidCustomRules: [],
				inlinedCount: 0,
			};
		}
		if (input.scrubSecrets) {
			return {
				format: input.format,
				sourceMode: input.sourceMode,
				sourceValue: input.sourceValue,
				requiresProReason: 'Secret and PII scrubbing before export requires Pro.',
				notes: [],
				files: [],
				primaryOutput: '',
				totalFiles: 0,
				totalWords: 0,
				totalTokens: 0,
				redactionCount: 0,
				redactionsByType: {},
				invalidCustomRules: [],
				inlinedCount: 0,
			};
		}
		if (input.includeManifest) {
			return {
				format: input.format,
				sourceMode: input.sourceMode,
				sourceValue: input.sourceValue,
				requiresProReason: 'Deterministic SHA-256 manifest export requires Pro.',
				notes: [],
				files: [],
				primaryOutput: '',
				totalFiles: 0,
				totalWords: 0,
				totalTokens: 0,
				redactionCount: 0,
				redactionsByType: {},
				invalidCustomRules: [],
				inlinedCount: 0,
			};
		}
	}

	const selected = selectNotes(input.notes, input.sourceMode, input.sourceValue, includeSubfolders);
	const { byPath, byBasename } = buildNoteIndexes(input.notes);

	let totalRedactions = 0;
	const redactionsByType: Record<string, number> = {};
	const invalidCustomRulesSet = new Set<string>();
	let inlinedCount = 0;

	const compiledNotes: CompiledNoteEntry[] = selected.map((note) => {
		const normalizedRaw = normalizeNewlines(note.content);
		const tags = note.tags
			? [...new Set(note.tags.map(normalizeTag).filter(Boolean))].sort((a, b) => a.localeCompare(b))
			: extractTagsFromContent(normalizedRaw);
		let workingBody = includeFrontmatter ? normalizedRaw : splitFrontmatter(normalizedRaw).body;

		let inlinedLinks: string[] = [];
		if (inlineOneHopLinks) {
			const inlined = inlineOneHopForNote(note, workingBody, byPath, byBasename, includeFrontmatter);
			workingBody = inlined.content;
			inlinedLinks = inlined.inlinedPaths;
			inlinedCount += inlinedLinks.length;
		}

		if (input.scrubSecrets) {
			const scrubbed = scrubText(workingBody, {
				enabled: true,
				scrubSecrets: true,
				scrubEmails: input.scrubEmails ?? true,
				customRules: input.customScrubRules,
			});
			workingBody = scrubbed.text;
			totalRedactions += scrubbed.redactionCount;
			for (const [k, v] of Object.entries(scrubbed.redactionsByType)) {
				redactionsByType[k] = (redactionsByType[k] ?? 0) + v;
			}
			for (const bad of scrubbed.invalidCustomRules) {
				invalidCustomRulesSet.add(bad);
			}
		}

		const trimmedBody = workingBody.trim();
		const words = estimateWords(trimmedBody);
		const tokens = estimateTokens(trimmedBody);
		const sha256 = sha256Hex(trimmedBody);

		return {
			path: note.path,
			basename: note.basename,
			title: note.basename,
			tags,
			words,
			tokens,
			sha256,
			inlinedLinks,
			body: trimmedBody,
		};
	});

	let files: PackFileOutput[];
	if (input.format === 'anthropic-xml') {
		files = [formatAnthropicXml(compiledNotes, input.sourceMode, input.sourceValue, baseName)];
	} else if (input.format === 'notebooklm-split') {
		files = formatNotebookLmSplit(
			compiledNotes,
			baseName,
			input.maxWordsPerPart ?? DEFAULT_NOTEBOOKLM_MAX_WORDS,
			input.maxTokensPerPart ?? DEFAULT_NOTEBOOKLM_MAX_TOKENS,
		);
	} else if (input.format === 'openai-jsonl') {
		files = [formatOpenAiJsonl(compiledNotes, baseName)];
	} else {
		files = [
			formatMarkdownBundle(
				compiledNotes,
				input.sourceMode,
				input.sourceValue,
				baseName,
				totalRedactions,
			),
		];
	}

	const totalWords = compiledNotes.reduce((sum, n) => sum + n.words, 0);
	const totalTokens = compiledNotes.reduce((sum, n) => sum + n.tokens, 0);

	let manifest: PackManifest | undefined;
	let manifestJson: string | undefined;
	if (input.includeManifest && input.isPro) {
		const packHashInput = files.map((f) => `${f.filename}:${f.sha256}`).join('\n');
		manifest = {
			schemaVersion: 1,
			format: input.format,
			sourceMode: input.sourceMode,
			sourceValue: input.sourceValue,
			totalFiles: compiledNotes.length,
			totalWords,
			totalTokens,
			redactionCount: totalRedactions,
			packSha256: sha256Hex(packHashInput),
			outputFiles: files.map((f) => ({
				filename: f.filename,
				words: f.words,
				tokens: f.tokens,
				sha256: f.sha256,
			})),
			notes: compiledNotes.map((n) => ({
				path: n.path,
				title: n.title,
				words: n.words,
				tokens: n.tokens,
				sha256: n.sha256,
				inlinedLinks: n.inlinedLinks,
			})),
		};
		manifestJson = `${JSON.stringify(manifest, null, 2)}\n`;
	}

	return {
		format: input.format,
		sourceMode: input.sourceMode,
		sourceValue: input.sourceValue,
		notes: compiledNotes,
		files,
		manifest,
		manifestJson,
		primaryOutput: files[0]?.content ?? '',
		totalFiles: compiledNotes.length,
		totalWords,
		totalTokens,
		redactionCount: totalRedactions,
		redactionsByType,
		invalidCustomRules: [...invalidCustomRulesSet],
		inlinedCount,
	};
}
