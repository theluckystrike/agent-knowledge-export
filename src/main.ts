import { Modal, Notice, Plugin, TFile, normalizePath } from 'obsidian';
import type { SponsorsManager } from './license/index';
import { createGitHubSponsors, redrawKeepFocus } from './license/github-obsidian';
import { setupHello } from './hello/index';
import WHATS_NEW from './whats-new.json';
import {
	compileKnowledgePack,
	normalizeFolderPath,
	sanitizeBaseFilename,
	type CompilePackResult,
	type VaultNote,
} from './engine';
import { parseCustomScrubRules } from './scrubber';
import { KnowledgeExporterModal } from './modal';
import {
	PLUGIN_ID,
	SPONSORS,
	UPGRADE_COMMAND_ID,
	UPGRADE_COMMAND_NAME,
	bindPro,
	bindWhatPro,
	isPro,
	onProChange,
	openUpgradePage,
	proNotice,
	resetPro,
} from './pro';
import {
	AgentKnowledgeExportSettingTab,
	DEFAULT_SETTINGS,
	normalizeSettings,
	type AgentKnowledgeExportSettings,
} from './settings';
import { openWhatPro } from './what-pro';

export default class AgentKnowledgeExportPlugin extends Plugin {
	settings: AgentKnowledgeExportSettings = { ...DEFAULT_SETTINGS };
	pro: SponsorsManager | null = null;
	private readonly openModals = new Set<Modal>();

	async onload(): Promise<void> {
		setupHello(this, WHATS_NEW);
		await this.loadSettings();

		const pro = createGitHubSponsors(this.app, this.manifest.id, SPONSORS, this);
		pro.init();
		this.pro = pro;
		bindPro(pro);
		bindWhatPro(() => this.openWhatPro());

		const settingTab = new AgentKnowledgeExportSettingTab(this);
		this.addSettingTab(settingTab);
		this.register(
			onProChange(() => {
				if (settingTab.containerEl.isConnected) {
					redrawKeepFocus(settingTab);
				}
			}),
		);

		this.addRibbonIcon('file-output', 'Open agent knowledge exporter', () => {
			this.openExporterModal();
		});

		this.addCommand({
			id: 'open-knowledge-exporter',
			name: 'Open knowledge exporter',
			callback: () => {
				this.openExporterModal();
			},
		});

		this.addCommand({
			id: 'export-active-folder-markdown',
			name: 'Export active folder as Markdown bundle',
			callback: () => {
				void this.exportActiveFolderMarkdown();
			},
		});

		this.addCommand({
			id: 'what-pro-adds',
			name: 'What Pro adds',
			callback: () => {
				this.openWhatPro();
			},
		});

		this.addCommand({
			id: UPGRADE_COMMAND_ID,
			name: UPGRADE_COMMAND_NAME,
			callback: () => {
				openUpgradePage('command');
			},
		});
	}

	onunload(): void {
		for (const modal of [...this.openModals]) {
			modal.close();
		}
		this.openModals.clear();
		resetPro();
		this.pro = null;
	}

	openExporterModal(): void {
		const modal = new KnowledgeExporterModal(this);
		const origClose = modal.onClose.bind(modal);
		modal.onClose = (): void => {
			this.openModals.delete(modal);
			origClose();
		};
		this.openModals.add(modal);
		modal.open();
	}

	openWhatPro(): void {
		const modal = openWhatPro(this.app, this.pro, this.manifest.id || PLUGIN_ID, this.manifest.name);
		const origClose = modal.onClose.bind(modal);
		modal.onClose = (): void => {
			this.openModals.delete(modal);
			origClose();
		};
		this.openModals.add(modal);
	}

	requireProFormats(): boolean {
		if (isPro()) return true;
		proNotice('Multi-target AI pack formats');
		return false;
	}

	requireProScrubbing(): boolean {
		if (isPro()) return true;
		proNotice('Secret and PII scrubbing');
		return false;
	}

	requireProProfiles(): boolean {
		if (isPro()) return true;
		proNotice('Reusable export profiles');
		return false;
	}

	requireProManifest(): boolean {
		if (isPro()) return true;
		proNotice('Deterministic SHA-256 manifests');
		return false;
	}

	async loadSettings(): Promise<void> {
		const raw = (await this.loadData()) as Partial<AgentKnowledgeExportSettings> | null;
		this.settings = normalizeSettings(raw);
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	async collectVaultNotes(): Promise<VaultNote[]> {
		const exportFolder = normalizeFolderPath(this.settings.exportFolder);
		const exportLower = exportFolder.toLowerCase();
		const exportPrefixLower = exportLower ? `${exportLower}/` : '';
		const files = this.app.vault
			.getMarkdownFiles()
			.slice()
			.sort((a, b) => a.path.localeCompare(b.path));
		const notes: VaultNote[] = [];
		for (const file of files) {
			const normalizedLower = file.path.replace(/\\/g, '/').toLowerCase();
			if (exportPrefixLower && (normalizedLower.startsWith(exportPrefixLower) || normalizedLower === exportLower)) {
				continue;
			}
			const content = await this.app.vault.cachedRead(file);
			// Skip generated bundles saved at vault root so repeat exports never self-ingest.
			if (
				/^---\r?\npack_format:\s*(?:markdown|anthropic-xml|notebooklm-split|openai-jsonl)\r?\n/.test(content) ||
				/^# NotebookLM Source Pack \(Part \d+ of \d+\)\r?\n/.test(content)
			) {
				continue;
			}
			const folder = file.parent ? normalizeFolderPath(file.parent.path) : '';
			notes.push({
				path: file.path,
				basename: file.basename,
				folder,
				content,
			});
		}
		return notes;
	}

	async writePackToVault(result: CompilePackResult, baseFilename: string): Promise<string[]> {
		const exportFolder = normalizeFolderPath(this.settings.exportFolder);
		if (exportFolder) {
			await this.ensureFolder(exportFolder);
		}
		const written: string[] = [];
		for (const file of result.files) {
			const targetPath = normalizePath(exportFolder ? `${exportFolder}/${file.filename}` : file.filename);
			await this.writeOrUpdateFile(targetPath, file.content);
			written.push(targetPath);
		}
		if (result.manifestJson) {
			const safeBase = sanitizeBaseFilename(baseFilename);
			const manifestName = `${safeBase}.manifest.json`;
			const manifestPath = normalizePath(exportFolder ? `${exportFolder}/${manifestName}` : manifestName);
			await this.writeOrUpdateFile(manifestPath, result.manifestJson);
			written.push(manifestPath);
		}
		return written;
	}

	private async ensureFolder(folderPath: string): Promise<void> {
		const parts = normalizePath(folderPath).split('/').filter(Boolean);
		let current = '';
		for (const part of parts) {
			current = current ? `${current}/${part}` : part;
			if (!this.app.vault.getAbstractFileByPath(current)) {
				await this.app.vault.createFolder(current);
			}
		}
	}

	private async writeOrUpdateFile(path: string, content: string): Promise<void> {
		const existing = this.app.vault.getAbstractFileByPath(path);
		if (existing instanceof TFile) {
			await this.app.vault.modify(existing, content);
		} else if (existing) {
			throw new Error(`Cannot write file at "${path}" because a folder already exists there.`);
		} else {
			await this.app.vault.create(path, content);
		}
	}

	private async exportActiveFolderMarkdown(): Promise<void> {
		try {
			const active = this.app.workspace.getActiveFile();
			const folder = active?.parent ? normalizeFolderPath(active.parent.path) : '';
			const notes = await this.collectVaultNotes();
			const pro = isPro();
			const result = compileKnowledgePack({
				notes,
				sourceMode: 'folder',
				sourceValue: folder,
				includeSubfolders: this.settings.includeSubfolders,
				format: 'markdown',
				includeFrontmatter: this.settings.includeFrontmatter,
				inlineOneHopLinks: this.settings.inlineOneHopLinks,
				scrubSecrets: pro && this.settings.scrubSecretsByDefault,
				scrubEmails: this.settings.scrubEmails,
				customScrubRules: parseCustomScrubRules(this.settings.customScrubRules),
				includeManifest: pro && this.settings.includeManifestByDefault,
				baseFilename: this.settings.defaultBaseFilename,
				isPro: pro,
			});
			if (result.totalFiles === 0) {
				new Notice('No Markdown notes found in the active folder.');
				return;
			}
			const written = await this.writePackToVault(result, this.settings.defaultBaseFilename);
			const extra = written.length > 1 ? ` (+${written.length - 1} manifest)` : '';
			new Notice(
				`Exported ${result.totalFiles} note${result.totalFiles === 1 ? '' : 's'} (~${result.totalTokens.toLocaleString()} tokens) to ${written[0]}${extra}.`,
			);
		} catch (error) {
			new Notice(`Export failed: ${error instanceof Error ? error.message : String(error)}`);
		}
	}
}

export const NOTEMODS_TIER2_META = { cutoff: '2026-12-04T00:00:00Z', oneTimeTier: 690565, monthlyTier: 690564, oneTimeUsd: 29, monthlyUsd: 9 };
