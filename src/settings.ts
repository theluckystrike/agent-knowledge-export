import { PluginSettingTab, type SettingDefinitionItem } from 'obsidian';
import {
	proValueCardSettingItem,
	sponsorsSettingItemsWithWhatPro,
} from './license/github-obsidian';
import { helloSettingItems } from './hello/settings';
import {
	DEFAULT_NOTEBOOKLM_MAX_TOKENS,
	DEFAULT_NOTEBOOKLM_MAX_WORDS,
	MIN_SPLIT_LIMIT,
	type ExportFormat,
	type ExportProfile,
	type SourceMode,
} from './engine';
import { PLUGIN_ID, PRO_UI, isPro } from './pro';
import type AgentKnowledgeExportPlugin from './main';

export interface AgentKnowledgeExportSettings {
	defaultSourceMode: SourceMode;
	defaultFormat: ExportFormat;
	includeSubfolders: boolean;
	includeFrontmatter: boolean;
	inlineOneHopLinks: boolean;
	exportFolder: string;
	defaultBaseFilename: string;
	notebookLmMaxWords: number;
	notebookLmMaxTokens: number;
	scrubSecretsByDefault: boolean;
	scrubEmails: boolean;
	customScrubRules: string;
	includeManifestByDefault: boolean;
	profiles: ExportProfile[];
}

export const DEFAULT_SETTINGS: AgentKnowledgeExportSettings = {
	defaultSourceMode: 'folder',
	defaultFormat: 'markdown',
	includeSubfolders: true,
	includeFrontmatter: true,
	inlineOneHopLinks: false,
	exportFolder: 'AI Knowledge Packs',
	defaultBaseFilename: 'knowledge-bundle',
	notebookLmMaxWords: DEFAULT_NOTEBOOKLM_MAX_WORDS,
	notebookLmMaxTokens: DEFAULT_NOTEBOOKLM_MAX_TOKENS,
	scrubSecretsByDefault: false,
	scrubEmails: true,
	customScrubRules: '',
	includeManifestByDefault: false,
	profiles: [],
};

const VALID_MODES: ReadonlySet<string> = new Set(['folder', 'tag', 'moc']);
const VALID_FORMATS: ReadonlySet<string> = new Set([
	'markdown',
	'anthropic-xml',
	'notebooklm-split',
	'openai-jsonl',
]);

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
	const num = typeof value === 'number' ? value : Number(value);
	if (!Number.isFinite(num)) return fallback;
	return Math.min(max, Math.max(min, Math.round(num)));
}

function normalizeProfiles(raw: unknown): ExportProfile[] {
	if (!Array.isArray(raw)) return [];
	const result: ExportProfile[] = [];
	const seen = new Set<string>();
	for (const item of raw) {
		if (!item || typeof item !== 'object') continue;
		const rec = item as Record<string, unknown>;
		const id = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : '';
		const name = typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : '';
		if (!id || !name || seen.has(id)) continue;
		seen.add(id);
		const sourceMode: SourceMode =
			typeof rec.sourceMode === 'string' && VALID_MODES.has(rec.sourceMode)
				? (rec.sourceMode as SourceMode)
				: 'folder';
		const format: ExportFormat =
			typeof rec.format === 'string' && VALID_FORMATS.has(rec.format)
				? (rec.format as ExportFormat)
				: 'markdown';
		result.push({
			id,
			name,
			sourceMode,
			sourceValue: typeof rec.sourceValue === 'string' ? rec.sourceValue : '',
			includeSubfolders: typeof rec.includeSubfolders === 'boolean' ? rec.includeSubfolders : true,
			format,
			includeFrontmatter: typeof rec.includeFrontmatter === 'boolean' ? rec.includeFrontmatter : true,
			inlineOneHopLinks: typeof rec.inlineOneHopLinks === 'boolean' ? rec.inlineOneHopLinks : false,
			scrubSecrets: typeof rec.scrubSecrets === 'boolean' ? rec.scrubSecrets : false,
			includeManifest: typeof rec.includeManifest === 'boolean' ? rec.includeManifest : false,
			maxWordsPerPart: clampInt(rec.maxWordsPerPart, DEFAULT_NOTEBOOKLM_MAX_WORDS, MIN_SPLIT_LIMIT, 2_000_000),
			maxTokensPerPart: clampInt(rec.maxTokensPerPart, DEFAULT_NOTEBOOKLM_MAX_TOKENS, MIN_SPLIT_LIMIT, 2_000_000),
		});
	}
	return result;
}

/** Normalizes persisted settings safely against missing or out-of-range fields. */
export function normalizeSettings(saved: Partial<AgentKnowledgeExportSettings> | null | undefined): AgentKnowledgeExportSettings {
	const s = saved ?? {};
	return {
		defaultSourceMode:
			typeof s.defaultSourceMode === 'string' && VALID_MODES.has(s.defaultSourceMode)
				? s.defaultSourceMode
				: DEFAULT_SETTINGS.defaultSourceMode,
		defaultFormat:
			typeof s.defaultFormat === 'string' && VALID_FORMATS.has(s.defaultFormat)
				? s.defaultFormat
				: DEFAULT_SETTINGS.defaultFormat,
		includeSubfolders: typeof s.includeSubfolders === 'boolean' ? s.includeSubfolders : DEFAULT_SETTINGS.includeSubfolders,
		includeFrontmatter: typeof s.includeFrontmatter === 'boolean' ? s.includeFrontmatter : DEFAULT_SETTINGS.includeFrontmatter,
		inlineOneHopLinks: typeof s.inlineOneHopLinks === 'boolean' ? s.inlineOneHopLinks : DEFAULT_SETTINGS.inlineOneHopLinks,
		exportFolder: typeof s.exportFolder === 'string' ? s.exportFolder.trim() : DEFAULT_SETTINGS.exportFolder,
		defaultBaseFilename:
			typeof s.defaultBaseFilename === 'string' && s.defaultBaseFilename.trim()
				? s.defaultBaseFilename.trim()
				: DEFAULT_SETTINGS.defaultBaseFilename,
		notebookLmMaxWords: clampInt(s.notebookLmMaxWords, DEFAULT_NOTEBOOKLM_MAX_WORDS, MIN_SPLIT_LIMIT, 2_000_000),
		notebookLmMaxTokens: clampInt(s.notebookLmMaxTokens, DEFAULT_NOTEBOOKLM_MAX_TOKENS, MIN_SPLIT_LIMIT, 2_000_000),
		scrubSecretsByDefault:
			typeof s.scrubSecretsByDefault === 'boolean' ? s.scrubSecretsByDefault : DEFAULT_SETTINGS.scrubSecretsByDefault,
		scrubEmails: typeof s.scrubEmails === 'boolean' ? s.scrubEmails : DEFAULT_SETTINGS.scrubEmails,
		customScrubRules: typeof s.customScrubRules === 'string' ? s.customScrubRules : DEFAULT_SETTINGS.customScrubRules,
		includeManifestByDefault:
			typeof s.includeManifestByDefault === 'boolean'
				? s.includeManifestByDefault
				: DEFAULT_SETTINGS.includeManifestByDefault,
		profiles: normalizeProfiles(s.profiles),
	};
}

export class AgentKnowledgeExportSettingTab extends PluginSettingTab {
	plugin: AgentKnowledgeExportPlugin;

	constructor(plugin: AgentKnowledgeExportPlugin) {
		super(plugin.app, plugin);
		this.plugin = plugin;
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		const proActive = isPro();
		return [
			...helloSettingItems(),
			{
				name: 'Default source mode',
				desc: 'Choose whether the exporter starts on a vault folder, a tag, or a MOC note.',
				control: {
					type: 'dropdown',
					key: 'defaultSourceMode',
					defaultValue: DEFAULT_SETTINGS.defaultSourceMode,
					options: {
						folder: 'Folder',
						tag: 'Tag',
						moc: 'MOC note',
					},
				},
			},
			{
				name: 'Default export format',
				desc: proActive
					? 'Select the default output format for exported knowledge packs.'
					: 'Markdown is free. Anthropic XML, NotebookLM split, and OpenAI JSONL require Pro.',
				control: {
					type: 'dropdown',
					key: 'defaultFormat',
					defaultValue: DEFAULT_SETTINGS.defaultFormat,
					options: {
						markdown: 'Markdown knowledge bundle (Free)',
						'anthropic-xml': proActive ? 'Anthropic XML documents' : 'Anthropic XML documents (Pro)',
						'notebooklm-split': proActive ? 'NotebookLM size-split bundle' : 'NotebookLM size-split bundle (Pro)',
						'openai-jsonl': proActive ? 'OpenAI JSONL pack' : 'OpenAI JSONL pack (Pro)',
					},
				},
			},
			{
				name: 'Include subfolders',
				desc: 'Include notes in nested subfolders when exporting a folder.',
				control: {
					type: 'toggle',
					key: 'includeSubfolders',
					defaultValue: DEFAULT_SETTINGS.includeSubfolders,
				},
			},
			{
				name: 'Include YAML frontmatter',
				desc: 'Keep each note YAML frontmatter block inside the exported bundle.',
				control: {
					type: 'toggle',
					key: 'includeFrontmatter',
					defaultValue: DEFAULT_SETTINGS.includeFrontmatter,
				},
			},
			{
				name: 'Inline 1-hop wikilinks',
				desc: 'Append 1-hop linked notes (skipping code fences and guarding against cycles).',
				control: {
					type: 'toggle',
					key: 'inlineOneHopLinks',
					defaultValue: DEFAULT_SETTINGS.inlineOneHopLinks,
				},
			},
			{
				name: 'Vault export folder',
				desc: 'Folder inside your vault where exported knowledge packs are saved.',
				control: {
					type: 'text',
					key: 'exportFolder',
					defaultValue: DEFAULT_SETTINGS.exportFolder,
					placeholder: 'AI Knowledge Packs',
				},
			},
			{
				name: 'Default base filename',
				desc: 'Base filename used when saving packs (without extension).',
				control: {
					type: 'text',
					key: 'defaultBaseFilename',
					defaultValue: DEFAULT_SETTINGS.defaultBaseFilename,
					placeholder: 'knowledge-bundle',
				},
			},
			{
				name: 'NotebookLM max words per part',
				desc: proActive
					? 'Maximum word ceiling per split file when exporting NotebookLM bundles.'
					: 'Maximum word ceiling per split file when exporting NotebookLM bundles (Pro).',
				control: {
					type: 'text',
					key: 'notebookLmMaxWords',
					defaultValue: String(DEFAULT_SETTINGS.notebookLmMaxWords),
					placeholder: '100000',
				},
			},
			{
				name: 'NotebookLM max tokens per part',
				desc: proActive
					? 'Maximum token estimate ceiling per split file when exporting NotebookLM bundles.'
					: 'Maximum token estimate ceiling per split file when exporting NotebookLM bundles (Pro).',
				control: {
					type: 'text',
					key: 'notebookLmMaxTokens',
					defaultValue: String(DEFAULT_SETTINGS.notebookLmMaxTokens),
					placeholder: '120000',
				},
			},
			{
				name: 'Scrub secrets and PII by default',
				desc: proActive
					? 'Automatically redact API keys, bearer tokens, private keys, and emails before export.'
					: 'Automatically redact API keys, bearer tokens, private keys, and emails before export (Pro).',
				control: {
					type: 'toggle',
					key: 'scrubSecretsByDefault',
					defaultValue: DEFAULT_SETTINGS.scrubSecretsByDefault,
				},
			},
			{
				name: 'Scrub email addresses',
				desc: proActive
					? 'Also redact email addresses when secret scrubbing is enabled.'
					: 'Also redact email addresses when secret scrubbing is enabled (Pro).',
				control: {
					type: 'toggle',
					key: 'scrubEmails',
					defaultValue: DEFAULT_SETTINGS.scrubEmails,
				},
			},
			{
				name: 'Custom scrub regex rules',
				desc: proActive
					? 'One rule per line as LABEL=regex or a plain regex pattern.'
					: 'One rule per line as LABEL=regex or a plain regex pattern (Pro).',
				control: {
					type: 'textarea',
					key: 'customScrubRules',
					defaultValue: DEFAULT_SETTINGS.customScrubRules,
					placeholder: 'INTERNAL_ID=ACME-[0-9]{5}',
				},
			},
			{
				name: 'Generate SHA-256 manifest by default',
				desc: proActive
					? 'Save a deterministic JSON manifest with per-file and pack SHA-256 hashes alongside exports.'
					: 'Save a deterministic JSON manifest with per-file and pack SHA-256 hashes alongside exports (Pro).',
				control: {
					type: 'toggle',
					key: 'includeManifestByDefault',
					defaultValue: DEFAULT_SETTINGS.includeManifestByDefault,
				},
			},
			...(proActive
				? []
				: [
						proValueCardSettingItem({
							pluginId: PLUGIN_ID,
							surface: 'settings',
							detail: PRO_UI.proSummary,
						}),
					]),
			...(this.plugin.pro
				? sponsorsSettingItemsWithWhatPro(this.plugin.pro, PRO_UI, () => this.plugin.openWhatPro())
				: []),
		];
	}

	getControlValue(key: string): unknown {
		if (key === 'notebookLmMaxWords') return String(this.plugin.settings.notebookLmMaxWords);
		if (key === 'notebookLmMaxTokens') return String(this.plugin.settings.notebookLmMaxTokens);
		return (this.plugin.settings as unknown as Record<string, unknown>)[key];
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		if (key === 'defaultSourceMode' && typeof value === 'string' && VALID_MODES.has(value)) {
			this.plugin.settings.defaultSourceMode = value as SourceMode;
		} else if (key === 'defaultFormat' && typeof value === 'string' && VALID_FORMATS.has(value)) {
			if (value !== 'markdown' && !this.plugin.requireProFormats()) {
				this.update();
				return;
			}
			this.plugin.settings.defaultFormat = value as ExportFormat;
		} else if (key === 'includeSubfolders' && typeof value === 'boolean') {
			this.plugin.settings.includeSubfolders = value;
		} else if (key === 'includeFrontmatter' && typeof value === 'boolean') {
			this.plugin.settings.includeFrontmatter = value;
		} else if (key === 'inlineOneHopLinks' && typeof value === 'boolean') {
			this.plugin.settings.inlineOneHopLinks = value;
		} else if (key === 'exportFolder' && typeof value === 'string') {
			this.plugin.settings.exportFolder = value;
		} else if (key === 'defaultBaseFilename' && typeof value === 'string') {
			this.plugin.settings.defaultBaseFilename = value;
		} else if (key === 'notebookLmMaxWords' && (typeof value === 'string' || typeof value === 'number')) {
			if (!this.plugin.requireProFormats()) {
				this.update();
				return;
			}
			const parsed = Number(value);
			if (Number.isFinite(parsed)) this.plugin.settings.notebookLmMaxWords = parsed;
		} else if (key === 'notebookLmMaxTokens' && (typeof value === 'string' || typeof value === 'number')) {
			if (!this.plugin.requireProFormats()) {
				this.update();
				return;
			}
			const parsed = Number(value);
			if (Number.isFinite(parsed)) this.plugin.settings.notebookLmMaxTokens = parsed;
		} else if (key === 'scrubSecretsByDefault' && typeof value === 'boolean') {
			if (value && !this.plugin.requireProScrubbing()) {
				this.update();
				return;
			}
			this.plugin.settings.scrubSecretsByDefault = value;
		} else if (key === 'scrubEmails' && typeof value === 'boolean') {
			if (!this.plugin.requireProScrubbing()) {
				this.update();
				return;
			}
			this.plugin.settings.scrubEmails = value;
		} else if (key === 'customScrubRules' && typeof value === 'string') {
			if (value.trim().length > 0 && !this.plugin.requireProScrubbing()) {
				this.update();
				return;
			}
			this.plugin.settings.customScrubRules = value;
		} else if (key === 'includeManifestByDefault' && typeof value === 'boolean') {
			if (value && !this.plugin.requireProManifest()) {
				this.update();
				return;
			}
			this.plugin.settings.includeManifestByDefault = value;
		}
		this.plugin.settings = normalizeSettings(this.plugin.settings);
		await this.plugin.saveSettings();
	}
}
