import { Modal, Notice } from 'obsidian';
import { renderProValueCard } from './license/github-obsidian';
import {
	MIN_SPLIT_LIMIT,
	compileKnowledgePack,
	extractTagsFromContent,
	normalizeFolderPath,
	type CompilePackResult,
	type ExportFormat,
	type ExportProfile,
	type SourceMode,
	type VaultNote,
} from './engine';
import { parseCustomScrubRules } from './scrubber';
import { PLUGIN_ID, PRO_UI, isPro, onProChange } from './pro';
import type AgentKnowledgeExportPlugin from './main';

export class KnowledgeExporterModal extends Modal {
	private plugin: AgentKnowledgeExportPlugin;
	private notes: VaultNote[] = [];
	private folders: string[] = [];
	private tags: string[] = [];
	private mocNotes: string[] = [];

	private sourceMode: SourceMode;
	private sourceValue: string;
	private sourceValueExplicit: boolean;
	private selectedProfileId = '';
	private includeSubfolders: boolean;
	private format: ExportFormat;
	private includeFrontmatter: boolean;
	private inlineOneHopLinks: boolean;
	private scrubSecrets: boolean;
	private includeManifest: boolean;
	private maxWordsPerPart: number;
	private maxTokensPerPart: number;
	private baseFilename: string;
	private lastResult: CompilePackResult | null = null;
	private stopProWatch: (() => void) | null = null;
	private disposed = false;
	private loaded = false;

	constructor(plugin: AgentKnowledgeExportPlugin, initialSource?: { mode?: SourceMode; value?: string }) {
		super(plugin.app);
		this.plugin = plugin;
		const s = plugin.settings;
		this.sourceMode = initialSource?.mode ?? s.defaultSourceMode;
		this.sourceValue = initialSource?.value ?? '';
		this.sourceValueExplicit = initialSource?.value !== undefined;
		this.includeSubfolders = s.includeSubfolders;
		this.format = isPro() ? s.defaultFormat : 'markdown';
		this.includeFrontmatter = s.includeFrontmatter;
		this.inlineOneHopLinks = s.inlineOneHopLinks;
		this.scrubSecrets = isPro() ? s.scrubSecretsByDefault : false;
		this.includeManifest = isPro() ? s.includeManifestByDefault : false;
		this.maxWordsPerPart = s.notebookLmMaxWords;
		this.maxTokensPerPart = s.notebookLmMaxTokens;
		this.baseFilename = s.defaultBaseFilename;
	}

	onOpen(): void {
		this.disposed = false;
		this.loaded = false;
		this.modalEl.addClass('ake-modal');
		this.titleEl.setText('Agent knowledge exporter');
		this.stopProWatch?.();
		this.stopProWatch = onProChange(() => {
			if (this.disposed || !this.loaded) return;
			if (!isPro()) {
				this.format = 'markdown';
				this.scrubSecrets = false;
				this.includeManifest = false;
			}
			this.renderBody();
		});
		void this.loadVaultNotes();
	}

	onClose(): void {
		this.disposed = true;
		this.stopProWatch?.();
		this.stopProWatch = null;
		this.contentEl.empty();
	}

	private async loadVaultNotes(): Promise<void> {
		this.contentEl.empty();
		this.contentEl.createEl('p', { text: 'Scanning vault notes...', cls: 'ake-loading' });
		try {
			this.notes = await this.plugin.collectVaultNotes();
		} catch (error) {
			if (this.disposed) return;
			this.contentEl.empty();
			this.contentEl.createEl('p', {
				text: `Failed to scan vault notes: ${error instanceof Error ? error.message : String(error)}`,
				cls: 'ake-loading',
			});
			return;
		}
		if (this.disposed) return;
		this.loaded = true;

		const folderSet = new Set<string>(['']);
		const tagSet = new Set<string>();
		const mocList: string[] = [];

		for (const note of this.notes) {
			const folder = normalizeFolderPath(note.folder);
			if (folder) {
				const parts = folder.split('/');
				let acc = '';
				for (const part of parts) {
					acc = acc ? `${acc}/${part}` : part;
					folderSet.add(acc);
				}
			}
			const noteTags = note.tags ?? extractTagsFromContent(note.content);
			for (const t of noteTags) tagSet.add(t);
			mocList.push(note.path);
		}

		this.folders = [...folderSet].sort((a, b) => a.localeCompare(b));
		this.tags = [...tagSet].sort((a, b) => a.localeCompare(b));
		this.mocNotes = mocList.sort((a, b) => a.localeCompare(b));

		this.ensureValidSourceValue();
		this.renderBody();
	}

	private ensureValidSourceValue(): void {
		if (this.sourceMode === 'folder') {
			if (this.sourceValueExplicit && this.folders.includes(this.sourceValue)) {
				return;
			}
			const active = this.plugin.app.workspace.getActiveFile();
			if (!this.sourceValueExplicit && !this.sourceValue && active?.parent) {
				const activeFolder = normalizeFolderPath(active.parent.path);
				if (this.folders.includes(activeFolder)) {
					this.sourceValue = activeFolder;
					return;
				}
			}
			if (!this.folders.includes(this.sourceValue)) {
				this.sourceValue = this.folders.find((f) => f !== '') ?? '';
			}
		} else if (this.sourceMode === 'tag') {
			if (!this.tags.includes(this.sourceValue)) {
				this.sourceValue = this.tags[0] ?? '';
			}
		} else {
			if (this.sourceValueExplicit && this.mocNotes.includes(this.sourceValue)) {
				return;
			}
			const active = this.plugin.app.workspace.getActiveFile();
			if (!this.sourceValueExplicit && !this.sourceValue && active && this.mocNotes.includes(active.path)) {
				this.sourceValue = active.path;
				return;
			}
			if (!this.mocNotes.includes(this.sourceValue)) {
				this.sourceValue = this.mocNotes[0] ?? '';
			}
		}
	}

	private compileCurrent(): CompilePackResult {
		const pro = isPro();
		const effectiveFormat: ExportFormat = pro ? this.format : 'markdown';
		const effectiveScrub = pro && this.scrubSecrets;
		const effectiveManifest = pro && this.includeManifest;

		const result = compileKnowledgePack({
			notes: this.notes,
			sourceMode: this.sourceMode,
			sourceValue: this.sourceValue,
			includeSubfolders: this.includeSubfolders,
			format: effectiveFormat,
			includeFrontmatter: this.includeFrontmatter,
			inlineOneHopLinks: this.inlineOneHopLinks,
			scrubSecrets: effectiveScrub,
			scrubEmails: this.plugin.settings.scrubEmails,
			customScrubRules: parseCustomScrubRules(this.plugin.settings.customScrubRules),
			includeManifest: effectiveManifest,
			maxWordsPerPart: this.maxWordsPerPart,
			maxTokensPerPart: this.maxTokensPerPart,
			baseFilename: this.baseFilename,
			isPro: pro,
		});
		this.lastResult = result;
		return result;
	}

	private renderBody(): void {
		const { contentEl } = this;
		contentEl.empty();
		const proActive = isPro();

		// 1. Source & Format controls grid
		const grid = contentEl.createDiv({ cls: 'ake-controls-grid' });

		// Source mode
		const modeField = grid.createDiv({ cls: 'ake-field' });
		modeField.createEl('label', { text: 'Source type', cls: 'ake-label' });
		const modeSelect = modeField.createEl('select', { cls: 'dropdown ake-source-mode-select' });
		const modeOptions: Array<[SourceMode, string]> = [
			['folder', 'Folder'],
			['tag', 'Tag'],
			['moc', 'MOC note'],
		];
		for (const [val, label] of modeOptions) {
			const opt = modeSelect.createEl('option', { text: label, value: val });
			if (val === this.sourceMode) opt.selected = true;
		}
		modeSelect.addEventListener('change', () => {
			this.sourceMode = modeSelect.value as SourceMode;
			this.sourceValue = '';
			this.sourceValueExplicit = false;
			this.ensureValidSourceValue();
			this.renderBody();
		});

		// Source value
		const valueField = grid.createDiv({ cls: 'ake-field' });
		valueField.createEl('label', {
			text: this.sourceMode === 'folder' ? 'Folder' : this.sourceMode === 'tag' ? 'Tag' : 'MOC note',
			cls: 'ake-label',
		});
		const valueSelect = valueField.createEl('select', { cls: 'dropdown ake-source-value-select' });
		const choices =
			this.sourceMode === 'folder'
				? this.folders.map((f) => ({ value: f, label: f === '' ? '(Vault root)' : f }))
				: this.sourceMode === 'tag'
					? this.tags.map((t) => ({ value: t, label: `#${t}` }))
					: this.mocNotes.map((p) => ({ value: p, label: p }));
		if (choices.length === 0) {
			valueSelect.createEl('option', { text: 'No matching items in vault', value: '' });
		} else {
			for (const c of choices) {
				const opt = valueSelect.createEl('option', { text: c.label, value: c.value });
				if (c.value === this.sourceValue) opt.selected = true;
			}
		}
		valueSelect.addEventListener('change', () => {
			this.sourceValue = valueSelect.value;
			this.sourceValueExplicit = true;
			this.refreshPreview();
		});

		// Output format
		const formatField = grid.createDiv({ cls: 'ake-field' });
		formatField.createEl('label', { text: 'Export format', cls: 'ake-label' });
		const formatSelect = formatField.createEl('select', { cls: 'dropdown ake-format-select' });
		const formatOptions: Array<[ExportFormat, string]> = [
			['markdown', 'Markdown bundle (Free)'],
			['anthropic-xml', proActive ? 'Anthropic XML documents' : 'Anthropic XML documents (Pro)'],
			['notebooklm-split', proActive ? 'NotebookLM size-split bundle' : 'NotebookLM size-split bundle (Pro)'],
			['openai-jsonl', proActive ? 'OpenAI JSONL pack' : 'OpenAI JSONL pack (Pro)'],
		];
		for (const [val, label] of formatOptions) {
			const opt = formatSelect.createEl('option', { text: label, value: val });
			if (val === this.format) opt.selected = true;
		}
		formatSelect.addEventListener('change', () => {
			const next = formatSelect.value as ExportFormat;
			if (next !== 'markdown' && !this.plugin.requireProFormats()) {
				formatSelect.value = 'markdown';
				this.format = 'markdown';
				this.refreshPreview();
				return;
			}
			this.format = next;
			this.renderBody();
		});

		// Base filename
		const nameField = grid.createDiv({ cls: 'ake-field' });
		nameField.createEl('label', { text: 'Bundle filename', cls: 'ake-label' });
		const nameInput = nameField.createEl('input', {
			type: 'text',
			cls: 'ake-filename-input',
			value: this.baseFilename,
			placeholder: 'knowledge-bundle',
		});
		nameInput.addEventListener('input', () => {
			this.baseFilename = nameInput.value.trim() || 'knowledge-bundle';
			this.refreshPreview();
		});

		// 2. Options checkboxes
		const togglesRow = contentEl.createDiv({ cls: 'ake-toggles-row' });

		if (this.sourceMode === 'folder') {
			this.addCheckbox(togglesRow, 'Include subfolders', this.includeSubfolders, 'ake-toggle-subfolders', (checked) => {
				this.includeSubfolders = checked;
				this.refreshPreview();
			});
		}

		this.addCheckbox(togglesRow, 'Include frontmatter', this.includeFrontmatter, 'ake-toggle-frontmatter', (checked) => {
			this.includeFrontmatter = checked;
			this.refreshPreview();
		});

		this.addCheckbox(togglesRow, 'Inline 1-hop wikilinks', this.inlineOneHopLinks, 'ake-toggle-inline', (checked) => {
			this.inlineOneHopLinks = checked;
			this.refreshPreview();
		});

		this.addCheckbox(
			togglesRow,
			proActive ? 'Scrub secrets and PII' : 'Scrub secrets and PII (Pro)',
			this.scrubSecrets,
			'ake-toggle-scrub',
			(checked, inputEl) => {
				if (checked && !this.plugin.requireProScrubbing()) {
					inputEl.checked = false;
					this.scrubSecrets = false;
					return;
				}
				this.scrubSecrets = checked;
				this.refreshPreview();
			},
		);

		this.addCheckbox(
			togglesRow,
			proActive ? 'Include SHA-256 manifest' : 'Include SHA-256 manifest (Pro)',
			this.includeManifest,
			'ake-toggle-manifest',
			(checked, inputEl) => {
				if (checked && !this.plugin.requireProManifest()) {
					inputEl.checked = false;
					this.includeManifest = false;
					return;
				}
				this.includeManifest = checked;
				this.refreshPreview();
			},
		);

		// 3. NotebookLM split limits (only shown for notebooklm-split)
		if (this.format === 'notebooklm-split' && proActive) {
			const splitRow = contentEl.createDiv({ cls: 'ake-split-row' });
			const wordsWrap = splitRow.createDiv({ cls: 'ake-field' });
			wordsWrap.createEl('label', { text: 'Max words per part', cls: 'ake-label' });
			const wordsInput = wordsWrap.createEl('input', {
				type: 'number',
				cls: 'ake-split-words-input',
				value: String(this.maxWordsPerPart),
			});
			wordsInput.min = String(MIN_SPLIT_LIMIT);
			wordsInput.addEventListener('input', () => {
				const parsed = Number(wordsInput.value);
				if (Number.isFinite(parsed) && parsed >= MIN_SPLIT_LIMIT) {
					this.maxWordsPerPart = Math.round(parsed);
					this.refreshPreview();
				}
			});

			const tokensWrap = splitRow.createDiv({ cls: 'ake-field' });
			tokensWrap.createEl('label', { text: 'Max tokens per part', cls: 'ake-label' });
			const tokensInput = tokensWrap.createEl('input', {
				type: 'number',
				cls: 'ake-split-tokens-input',
				value: String(this.maxTokensPerPart),
			});
			tokensInput.min = String(MIN_SPLIT_LIMIT);
			tokensInput.addEventListener('input', () => {
				const parsed = Number(tokensInput.value);
				if (Number.isFinite(parsed) && parsed >= MIN_SPLIT_LIMIT) {
					this.maxTokensPerPart = Math.round(parsed);
					this.refreshPreview();
				}
			});
		}

		// 4. Reusable Export Profiles bar (Pro)
		const profileRow = contentEl.createDiv({ cls: 'ake-profiles-row' });
		const profileSelect = profileRow.createEl('select', { cls: 'dropdown ake-profile-select' });
		profileSelect.createEl('option', {
			text: proActive ? 'Load export profile...' : 'Export profiles (Pro)...',
			value: '',
		});
		for (const p of this.plugin.settings.profiles) {
			const opt = profileSelect.createEl('option', { text: p.name, value: p.id });
			if (p.id === this.selectedProfileId) opt.selected = true;
		}
		profileSelect.addEventListener('change', () => {
			this.selectedProfileId = profileSelect.value;
			if (!profileSelect.value) {
				this.renderBody();
				return;
			}
			if (!this.plugin.requireProProfiles()) {
				profileSelect.value = '';
				this.selectedProfileId = '';
				return;
			}
			const chosen = this.plugin.settings.profiles.find((p) => p.id === profileSelect.value);
			if (chosen) this.applyProfile(chosen);
		});

		const profileNameInput = profileRow.createEl('input', {
			type: 'text',
			cls: 'ake-profile-name-input',
			placeholder: 'New profile name',
		});

		const saveProfileBtn = profileRow.createEl('button', {
			text: proActive ? 'Save profile' : 'Save profile (Pro)',
			cls: 'ake-profile-save-btn',
		});
		saveProfileBtn.addEventListener('click', () => {
			if (!this.plugin.requireProProfiles()) return;
			const name = profileNameInput.value.trim();
			if (!name) {
				new Notice('Enter a profile name first.');
				return;
			}
			void this.saveCurrentProfile(name);
		});

		if (proActive && this.selectedProfileId && this.plugin.settings.profiles.some((p) => p.id === this.selectedProfileId)) {
			const deleteProfileBtn = profileRow.createEl('button', {
				text: 'Delete profile',
				cls: 'mod-warning ake-profile-delete-btn',
			});
			deleteProfileBtn.addEventListener('click', () => {
				if (!this.plugin.requireProProfiles()) return;
				void this.deleteSelectedProfile();
			});
		}

		// 5. Live metrics bar
		contentEl.createDiv({ cls: 'ake-metrics' });

		// 6. Preview textarea
		const previewArea = contentEl.createEl('textarea', {
			cls: 'ake-preview',
			attr: { readonly: 'true', rows: '14', 'aria-label': 'Knowledge pack preview' },
		});
		previewArea.spellcheck = false;

		// 7. Action buttons
		const actions = contentEl.createDiv({ cls: 'ake-actions' });
		const copyBtn = actions.createEl('button', { text: 'Copy bundle', cls: 'mod-cta ake-copy-btn' });
		copyBtn.addEventListener('click', () => {
			void this.copyBundle();
		});

		const saveBtn = actions.createEl('button', { text: 'Save to vault', cls: 'ake-save-btn' });
		saveBtn.addEventListener('click', () => {
			void this.saveBundleToVault();
		});

		// 8. Contextual Pro value card when free
		if (!proActive) {
			const proWrap = contentEl.createDiv({ cls: 'ake-pro-card-wrap' });
			renderProValueCard(proWrap, {
				pluginId: PLUGIN_ID,
				surface: 'modal',
				detail: PRO_UI.proSummary,
			});
		}

		this.refreshPreview();
	}

	private addCheckbox(
		parent: HTMLElement,
		label: string,
		initial: boolean,
		cls: string,
		onChange: (checked: boolean, inputEl: HTMLInputElement) => void,
	): void {
		const wrap = parent.createEl('label', { cls: 'ake-checkbox-label' });
		const input = wrap.createEl('input', { type: 'checkbox', cls });
		input.checked = initial;
		wrap.createSpan({ text: label });
		input.addEventListener('change', () => onChange(input.checked, input));
	}

	private refreshPreview(): void {
		const result = this.compileCurrent();
		const metricsEl = this.contentEl.querySelector('.ake-metrics');
		const previewEl = this.contentEl.querySelector<HTMLTextAreaElement>('.ake-preview');

		if (metricsEl) {
			const partsText = result.files.length > 1 ? ` · ${result.files.length} parts` : '';
			const inlineText = result.inlinedCount > 0 ? ` · ${result.inlinedCount} inlined` : '';
			const scrubText = result.redactionCount > 0 ? ` · ${result.redactionCount} redacted` : '';
			const manifestText = result.manifest ? ` · manifest ready` : '';
			const invalidRulesText =
				result.invalidCustomRules.length > 0
					? ` · ${result.invalidCustomRules.length} invalid regex skipped`
					: '';
			metricsEl.setText(
				`${result.totalFiles} files · ${result.totalWords.toLocaleString()} words · ~${result.totalTokens.toLocaleString()} tokens${partsText}${inlineText}${scrubText}${manifestText}${invalidRulesText}`,
			);
		}

		if (previewEl) {
			previewEl.value = result.primaryOutput;
		}
	}

	private applyProfile(profile: ExportProfile): void {
		this.selectedProfileId = profile.id;
		this.sourceMode = profile.sourceMode;
		this.sourceValue = profile.sourceValue;
		this.sourceValueExplicit = true;
		this.includeSubfolders = profile.includeSubfolders;
		this.format = profile.format;
		this.includeFrontmatter = profile.includeFrontmatter;
		this.inlineOneHopLinks = profile.inlineOneHopLinks;
		this.scrubSecrets = profile.scrubSecrets;
		this.includeManifest = profile.includeManifest;
		this.maxWordsPerPart = profile.maxWordsPerPart;
		this.maxTokensPerPart = profile.maxTokensPerPart;
		this.ensureValidSourceValue();
		this.renderBody();
		new Notice(`Loaded export profile "${profile.name}".`);
	}

	private async saveCurrentProfile(name: string): Promise<void> {
		const slug = name
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '');
		const id = slug || `profile-${encodeURIComponent(name.toLowerCase()).slice(0, 40)}`;
		const profile: ExportProfile = {
			id,
			name,
			sourceMode: this.sourceMode,
			sourceValue: this.sourceValue,
			includeSubfolders: this.includeSubfolders,
			format: this.format,
			includeFrontmatter: this.includeFrontmatter,
			inlineOneHopLinks: this.inlineOneHopLinks,
			scrubSecrets: this.scrubSecrets,
			includeManifest: this.includeManifest,
			maxWordsPerPart: this.maxWordsPerPart,
			maxTokensPerPart: this.maxTokensPerPart,
		};
		const existing = this.plugin.settings.profiles.filter((p) => p.id !== id);
		this.plugin.settings.profiles = [...existing, profile];
		this.selectedProfileId = id;
		await this.plugin.saveSettings();
		if (this.disposed) return;
		this.renderBody();
		new Notice(`Saved export profile "${name}".`);
	}

	private async deleteSelectedProfile(): Promise<void> {
		const target = this.plugin.settings.profiles.find((p) => p.id === this.selectedProfileId);
		if (!target) return;
		this.plugin.settings.profiles = this.plugin.settings.profiles.filter((p) => p.id !== target.id);
		this.selectedProfileId = '';
		await this.plugin.saveSettings();
		if (this.disposed) return;
		this.renderBody();
		new Notice(`Deleted export profile "${target.name}".`);
	}

	private async copyBundle(): Promise<void> {
		const result = this.lastResult ?? this.compileCurrent();
		if (result.totalFiles === 0) {
			new Notice('No notes matched the current selection.');
			return;
		}
		const payload =
			result.files.length === 1
				? result.files[0]!.content
				: result.files.map((f) => `<!-- ${f.filename} -->\n${f.content}`).join('\n');
		try {
			await navigator.clipboard.writeText(payload);
			new Notice(
				`Copied ${result.totalFiles} note${result.totalFiles === 1 ? '' : 's'} (~${result.totalTokens.toLocaleString()} tokens) to clipboard.`,
			);
		} catch (error) {
			new Notice(`Clipboard copy failed: ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	private async saveBundleToVault(): Promise<void> {
		const result = this.lastResult ?? this.compileCurrent();
		if (result.totalFiles === 0) {
			new Notice('No notes matched the current selection.');
			return;
		}
		try {
			const written = await this.plugin.writePackToVault(result, this.baseFilename);
			new Notice(`Saved ${written.length} file${written.length === 1 ? '' : 's'} to ${written[0]}.`);
		} catch (error) {
			new Notice(`Save failed: ${error instanceof Error ? error.message : String(error)}`);
		}
	}
}
