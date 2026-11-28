import { browser, expect } from '@wdio/globals';
import { pluginId, reloadPlugin } from './load';

describe(`${pluginId} smoke test`, function () {
	it('is enabled and reloads with no console errors', async function () {
		const state = await reloadPlugin(pluginId);
		expect(state).toEqual({ enabled: true, reloaded: true, errors: [] });
	});

	it('renders the plugin settings tab with free controls, ProValueCard, and Pro section', async function () {
		const info = await browser.executeObsidian(async ({ app }, id) => {
			const setting = (app as unknown as {
				setting: { open(): void; openTabById(tabId: string): void; close(): void };
			}).setting;
			setting.open();
			setting.openTabById(id);
			try {
				for (let i = 0; i < 40; i++) {
					const el = activeDocument.querySelector('.modal.mod-settings .vertical-tab-content, .vertical-tab-content');
					const text = el?.textContent ?? '';
					const cta = el?.querySelector<HTMLAnchorElement>('.pf-pro-value-card-cta');
					if (text.includes('Default source mode') && text.includes('Pro') && cta) {
						return { text, ctaHref: cta.getAttribute('href') ?? '' };
					}
					await new Promise((r) => setTimeout(r, 100));
				}
				const el = activeDocument.querySelector('.modal.mod-settings .vertical-tab-content, .vertical-tab-content');
				const cta = el?.querySelector<HTMLAnchorElement>('.pf-pro-value-card-cta');
				return { text: el?.textContent ?? '', ctaHref: cta?.getAttribute('href') ?? '' };
			} finally {
				setting.close();
			}
		}, pluginId);

		expect(info.text).toContain('Default source mode');
		expect(info.text).toContain('Default export format');
		expect(info.text).toContain('Inline 1-hop wikilinks');
		expect(info.text).toContain('Pro');
		expect(info.ctaHref).toBe('https://notemods.com/pro/go?p=agent-knowledge-export&s=settings');
	});

	it('opens the knowledge exporter modal, previews a Markdown bundle, and switches to MOC mode with 1-hop inlining', async function () {
		await browser.executeObsidian(async ({ app }) => {
			const file = app.vault.getFileByPath('Knowledge/MOC.md');
			if (!file) throw new Error('Missing fixture Knowledge/MOC.md');
			const leaf = app.workspace.getLeaf(false);
			await leaf.openFile(file);
		});

		await browser.executeObsidianCommand(`${pluginId}:open-knowledge-exporter`);
		await browser.$('.modal.ake-modal .ake-preview').waitForExist({ timeout: 10000 });

		await browser.waitUntil(
			async () => {
				const preview = await browser.execute(() => {
					const el = document.querySelector<HTMLTextAreaElement>('.modal.ake-modal .ake-preview');
					return el?.value ?? '';
				});
				return preview.includes('# Agent Knowledge Bundle') && preview.includes('Knowledge/MOC.md');
			},
			{ timeout: 10000, timeoutMsg: 'Markdown bundle preview did not render' },
		);

		const folderState = await browser.execute(() => {
			const modal = document.querySelector('.modal.ake-modal');
			return {
				metrics: modal?.querySelector('.ake-metrics')?.textContent ?? '',
				proCardHref: modal?.querySelector<HTMLAnchorElement>('.pf-pro-value-card-cta')?.getAttribute('href') ?? '',
				preview: modal?.querySelector<HTMLTextAreaElement>('.ake-preview')?.value ?? '',
			};
		});
		expect(folderState.metrics).toContain('4 files');
		expect(folderState.metrics).toContain('tokens');
		expect(folderState.proCardHref).toBe('https://notemods.com/pro/go?p=agent-knowledge-export&s=modal');
		expect(folderState.preview).toContain('## Table of Contents');

		// Switch to MOC mode and enable 1-hop wikilink inlining
		await browser.execute(() => {
			const mode = document.querySelector<HTMLSelectElement>('.modal.ake-modal .ake-source-mode-select');
			if (!mode) throw new Error('Source mode select missing');
			mode.value = 'moc';
			mode.dispatchEvent(new Event('change', { bubbles: true }));
		});

		await browser.execute(() => {
			const inlineToggle = document.querySelector<HTMLInputElement>('.modal.ake-modal .ake-toggle-inline');
			if (!inlineToggle) throw new Error('Inline toggle missing');
			inlineToggle.checked = true;
			inlineToggle.dispatchEvent(new Event('change', { bubbles: true }));
		});

		await browser.waitUntil(
			async () => {
				const preview = await browser.execute(() => {
					const el = document.querySelector<HTMLTextAreaElement>('.modal.ake-modal .ake-preview');
					return el?.value ?? '';
				});
				return preview.includes('Inlined 1-hop link: Knowledge/Memory Design.md');
			},
			{ timeout: 10000, timeoutMsg: '1-hop inlined wikilinks did not appear' },
		);

		await browser.keys('Escape');
		await browser.$('.modal.ake-modal').waitForExist({ timeout: 5000, reverse: true });
	});

	it('exports Anthropic XML with secret scrubbing and SHA-256 manifest when Pro is active', async function () {
		await browser.executeObsidian(async ({ app }, id) => {
			interface Pro {
				opts: { http: unknown };
				refreshNow(): Promise<void>;
				signOut(): void;
			}
			const p = (app as unknown as { plugins: { plugins: Record<string, { pro: Pro }> } }).plugins.plugins[id]!;
			p.pro.opts.http = () =>
				Promise.resolve({
					status: 200,
					json: {
						data: {
							viewer: { login: 'e2e-pro' },
							user: {
								sponsorshipForViewerAsSponsor: {
									isActive: true,
									isOneTimePayment: false,
									tier: { name: '$5 a month', monthlyPriceInCents: 500 },
								},
							},
						},
					},
				});
			app.secretStorage.setSecret(`${id}-github-token`, 'gho_' + '0'.repeat(36));
			await p.pro.refreshNow();
		}, pluginId);

		try {
			await browser.executeObsidianCommand(`${pluginId}:open-knowledge-exporter`);
			await browser.$('.modal.ake-modal .ake-format-select').waitForExist({ timeout: 10000 });

			await browser.execute(() => {
				const fmt = document.querySelector<HTMLSelectElement>('.modal.ake-modal .ake-format-select');
				if (!fmt) throw new Error('Format select missing');
				fmt.value = 'anthropic-xml';
				fmt.dispatchEvent(new Event('change', { bubbles: true }));
			});

			await browser.execute(() => {
				const scrub = document.querySelector<HTMLInputElement>('.modal.ake-modal .ake-toggle-scrub');
				const manifest = document.querySelector<HTMLInputElement>('.modal.ake-modal .ake-toggle-manifest');
				if (scrub) {
					scrub.checked = true;
					scrub.dispatchEvent(new Event('change', { bubbles: true }));
				}
				if (manifest) {
					manifest.checked = true;
					manifest.dispatchEvent(new Event('change', { bubbles: true }));
				}
			});

			await browser.waitUntil(
				async () => {
					const preview = await browser.execute(() => {
						const el = document.querySelector<HTMLTextAreaElement>('.modal.ake-modal .ake-preview');
						return el?.value ?? '';
					});
					return preview.includes('<documents ') && preview.includes('[REDACTED:API_KEY]');
				},
				{ timeout: 10000, timeoutMsg: 'Anthropic XML scrubbed preview did not render' },
			);

			const proState = await browser.execute(() => {
				const modal = document.querySelector('.modal.ake-modal');
				return {
					metrics: modal?.querySelector('.ake-metrics')?.textContent ?? '',
					preview: modal?.querySelector<HTMLTextAreaElement>('.ake-preview')?.value ?? '',
				};
			});
			expect(proState.metrics).toContain('redacted');
			expect(proState.metrics).toContain('manifest ready');
			expect(proState.preview).toContain('[REDACTED:EMAIL]');
			expect(proState.preview).not.toContain('sk-ant-demo1234567890abcdef');

			await browser.keys('Escape');
			await browser.$('.modal.ake-modal').waitForExist({ timeout: 5000, reverse: true });
		} finally {
			await browser.executeObsidian(({ app }, id) => {
				const p = (app as unknown as { plugins: { plugins: Record<string, { pro: { signOut(): void } }> } }).plugins.plugins[id]!;
				p.pro.signOut();
			}, pluginId);
		}
	});
});
