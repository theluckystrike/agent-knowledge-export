# Agent Knowledge Export

Agent Knowledge Export compiles any vault folder, tag, or Map of Content (MOC) note into a clean AI knowledge pack. Preview the exact file count, word count, and token estimate before you copy the bundle to your clipboard or save it into your vault.

<img src="https://raw.githubusercontent.com/theluckystrike/agent-knowledge-export/HEAD/docs/agent-knowledge-export.gif" alt="Opening Agent knowledge exporter, switching to MOC mode with 1-hop wikilink inlining, and inspecting What Pro adds" width="720">

Payment is required for full access. Pro costs $15 one time or $5 a month: [Get Pro](https://notemods.com/pro/go?p=agent-knowledge-export&s=readme-top).

## Quick start

Run "Open knowledge exporter" from the command palette or click the file-output icon in the left ribbon. Choose a folder, tag, or MOC note, check the live file and token counts, and select "Copy bundle" or "Save to vault". To export the active folder right away without opening the modal, run "Export active folder as Markdown bundle".

## Features

### Folder, tag, and MOC note selection

Export notes from any vault folder (with optional subfolder recursion), any `#tag` in frontmatter or note text, or any MOC note plus its outgoing wikilinks in document order. The exporter works offline on both desktop and mobile (`isDesktopOnly: false`).

<img src="https://raw.githubusercontent.com/theluckystrike/agent-knowledge-export/HEAD/docs/exporter-modal.png" alt="The Agent knowledge exporter modal showing folder selection, live file and token estimates, and a Markdown Knowledge Bundle preview" width="720">

### Single-file Markdown bundle with TOC and 1-hop wikilink inlining

Every Free export produces a single `knowledge-bundle.md` file with a YAML metadata header, a Table of Contents with anchor links, and clean `## <path>` sections. Turn on 1-hop wikilink inlining to append linked notes automatically while skipping links inside fenced code blocks and inline code, with cycle protection so circular links never loop.

<img src="https://raw.githubusercontent.com/theluckystrike/agent-knowledge-export/HEAD/docs/moc-inline.png" alt="Switching source type to MOC note with 1-hop wikilink inlining enabled and code fences skipped" width="720">

### Multi-platform packs, secret scrubbing, profiles, and SHA-256 manifests (Pro)

Upgrade to Pro to export Anthropic XML `<documents>` packs with strict XML escaping, NotebookLM size-split Markdown bundles that stay under configurable word and token ceilings, and OpenAI JSONL structured packs. Turn on built-in secret and PII scrubbing to redact API keys, bearer tokens, private keys, emails, and custom regex rules before export. Save, load, and delete reusable named export profiles in the exporter modal, and write deterministic JSON manifests with per-file and overall SHA-256 content hashes.

<img src="https://raw.githubusercontent.com/theluckystrike/agent-knowledge-export/HEAD/docs/what-pro.png" alt="The What Pro adds window showing interactive demos for Anthropic XML, NotebookLM splitting, OpenAI JSONL, secret scrubbing, export profiles, and SHA-256 manifests" width="720">

## Install

1. Open "Settings -> Community plugins", select "Browse" and search for "Agent Knowledge Export".
2. Select "Install" and "Enable".

For manual installation, copy `main.js`, `manifest.json` and `styles.css` into `<vault>/.obsidian/plugins/agent-knowledge-export/` and enable the plugin. You need Obsidian 1.13.4 or later.

## Usage

1. Run "Open knowledge exporter" from the command palette or click the ribbon icon.
2. Select a source type: Folder, Tag, or MOC note.
3. Choose whether to include subfolders, keep YAML frontmatter, or inline 1-hop wikilinks.
4. Check the live file count, word count, and token estimate in the summary bar.
5. Select "Copy bundle" to copy the pack to your clipboard, or "Save to vault" to write it to your configured export folder.
6. With Pro active, switch formats to Anthropic XML, NotebookLM size-split bundle, or OpenAI JSONL, turn on secret and PII scrubbing, save named export profiles, or include a deterministic SHA-256 manifest.

## Settings

Open "Settings -> Agent Knowledge Export" to set your defaults. Choose whether the exporter starts on a folder, a tag, or a MOC note, and pick Markdown (Free) or a Pro format (Anthropic XML, NotebookLM split, or OpenAI JSONL).

You can toggle subfolder recursion, YAML frontmatter inclusion, and 1-hop wikilink inlining, and set the vault export folder and base filename used when saving bundles.

Pro settings let you configure NotebookLM word and token ceilings per part file, turn on automatic secret and PII scrubbing with custom `LABEL=regex` rules, and write a deterministic `.manifest.json` file with per-file and overall SHA-256 hashes.

## FAQ

### Does the exporter send my notes to an external server?

No. All note selection, wikilink inlining, formatting, scrubbing, and SHA-256 hashing run locally in Obsidian.

### Does it work on mobile?

Yes. The plugin uses pure TypeScript with no desktop-only APIs (`isDesktopOnly: false`).

### What happens if two notes link to each other during 1-hop inlining?

Each note tracks visited targets and skips self-links and duplicate links, so circular links never loop. Links inside fenced code blocks and inline code are also ignored.

### How does NotebookLM splitting handle a single very long note?

If a note exceeds your configured word or token ceiling, the compiler splits it at paragraph or word boundaries so every part file stays under the limit.

## Pro

The command "What Pro adds" shows each Pro feature with an interactive demo on sample notes.

<img src="https://raw.githubusercontent.com/theluckystrike/agent-knowledge-export/HEAD/docs/what-pro.png" alt="The What Pro adds window with interactive demos" width="720">

- Export Anthropic XML document packs, NotebookLM size-split source bundles, and OpenAI JSONL packs.
- Scrub API keys, bearer tokens, private keys, emails, and custom regex rules before export.
- Save and reuse named export profiles for recurring AI workflows.
- Generate deterministic JSON manifests with per-file and overall SHA-256 content hashes.

Sponsor $5 a month, or $15 once. When you have paid $15 in total, Pro stays on.

## More tools from the same developer

Try [145 offline VS Code extensions](https://vscode.zovo.one/) that each do one job without accounts or cloud sync.

## Support

Plugin page: [agent-knowledge-export](https://notemods.com/plugins/agent-knowledge-export/).

Report bugs in the issues, with your Obsidian version and a sample note if you can.

## Community

Questions, bugs or plugin ideas? Talk to me and other Obsidian users in [Zovo Chat](https://t.me/+k2MM-BIc7SQ5OWM0) on Telegram. It has a topic for these plugins. You can also open an issue here.

## Payment, account and network

The core features are free. Pro features need a GitHub Sponsors sponsorship of theluckystrike: $5 a month or more, or $15 once. A total payment of $15 meets the payment requirement for Pro without further payment. Sign-in and the checks below still apply. Your notes stay readable and editable with or without Pro.

[One payment turns on Pro in every NoteMods plugin](https://notemods.com/pro/).

GitHub handles the payment. Sponsor at https://notemods.com/pro/go?p=agent-knowledge-export&s=readme. You need no account for the free features. Pro needs the GitHub account that sponsors.

Until you select "Sign in with GitHub" in the settings, Agent Knowledge Export makes no network requests. Sign in uses the GitHub device flow. Agent Knowledge Export sends its public client ID and the scope `read:user` to `https://github.com/login/device/code` and shows you a code. While you enter the code at https://github.com/login/device, it asks `https://github.com/login/oauth/access_token` every few seconds to check the sign-in status. The scope permits profile reads only. GitHub needs this access to show the sponsorship tier. It grants no repository scope and no write access.

After sign in, Agent Knowledge Export sends one query to `https://api.github.com/graphql`. It checks if the signed-in account sponsors theluckystrike. It asks for the tier and the total payment to theluckystrike. The plugin reuses a successful check for 7 days. Failed checks can retry after 6 hours. Select Refresh to request an earlier check. It sends no note content, file names or other vault data, and it has no telemetry.

After a successful check, Pro can work offline for up to 14 days. Sign out or a negative sponsorship answer turns Pro off. The plugin stores the GitHub token through the secret storage API of Obsidian. It does not put the token in its saved settings or its local sponsorship data. The local storage of this device keeps your GitHub login, the tier and the time of the last check. Sign out clears the token. You can also revoke the access in your GitHub settings, under Applications.
