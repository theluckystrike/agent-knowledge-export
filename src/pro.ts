// Pro facade through GitHub Sponsors + /pro/go attribution links.
// product.yaml pro: holds the same values; fx check compares them.
import type { SponsorsConfig, SponsorsManager } from './license/index';
import { proValueCardUrl, showProNoticeWithWhatPro } from './license/github-obsidian';
import type { Notice } from 'obsidian';

export const PLUGIN_ID = 'agent-knowledge-export';
export const PRO_LABEL = 'Pro';
export const UPGRADE_COMMAND_ID = 'upgrade-to-pro';
export const UPGRADE_COMMAND_NAME = `Upgrade to ${PRO_LABEL}`;

export const SPONSORS: SponsorsConfig = {
	// Public client id of the seller's OAuth App (device flow on, no client secret anywhere).
	clientId: 'Ov23lic5UPGPZqhBlBGg',
	sponsorLogin: 'theluckystrike',
	minMonthlyUsd: 5,
	oneTimeUsd: 15,
	// 0 = a one-time sponsorship turns Pro on for life.
	oneTimeMonths: 0,
	// Read-only profile access: the sponsorship tier fields need it. No repository or write access.
	scope: 'read:user',
};

export const PRO_UI = {
	proSummary:
		'Pro adds Anthropic XML document packs, NotebookLM size-split bundles under word or token ceilings, OpenAI JSONL exports, secret and PII scrubbing, reusable named export profiles, and deterministic SHA-256 manifests.',
	priceText: 'Sponsor $5 a month, or $15 once. When you have paid $15 in total, Pro stays on.',
};

type ProListener = () => void;

let manager: SponsorsManager | null = null;
let unbindManager: (() => void) | null = null;
let whatPro: (() => void) | null = null;
const listeners = new Set<ProListener>();

/** True when Pro features are active. Reads cached state and never sends a network request. */
export function isPro(): boolean {
	return manager?.isPro() ?? false;
}

/** Subscribes to Pro state changes and returns a cleanup callback. */
export function onProChange(cb: ProListener): () => void {
	listeners.add(cb);
	return () => {
		listeners.delete(cb);
	};
}

/** Connects the facade to the plugin's GitHub Sponsors manager. */
export function bindPro(pro: SponsorsManager): void {
	unbindManager?.();
	manager = pro;
	unbindManager = pro.onChange(() => {
		for (const cb of [...listeners]) cb();
	});
}

/** Connects the callback that opens the What Pro adds modal from Pro notices. */
export function bindWhatPro(open: (() => void) | null): void {
	whatPro = open;
}

/** Disconnects the manager and listeners on plugin unload. */
export function resetPro(): void {
	unbindManager?.();
	unbindManager = null;
	manager = null;
	whatPro = null;
	listeners.clear();
}

/** Shows the shared Pro notice with the Sponsor button and the What Pro adds link. */
export function proNotice(lead: string): Notice | null {
	return showProNoticeWithWhatPro(manager, lead, () => whatPro?.());
}

/** Builds a clean /pro/go?p=agent-knowledge-export&s=<surface> URL. */
export function proGoUrl(surface: string): string {
	return proValueCardUrl(PLUGIN_ID, surface);
}

/** Opens the attributed /pro/go upgrade page in the system browser. */
export function openUpgradePage(surface = 'command'): string {
	const url = proGoUrl(surface);
	window.open(url);
	return url;
}
