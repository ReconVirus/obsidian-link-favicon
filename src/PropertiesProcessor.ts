import { MarkdownView, TFile } from "obsidian";
import { providers } from "./provider";
import FaviconPlugin from "./main";

interface ParsedPropertyLink {
	label: string;
	href: string;
}

const MARKDOWN_LINK_RE = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/;
const BARE_URL_RE = /^https?:\/\/\S+$/;

export function parsePropertyLink(raw: unknown): ParsedPropertyLink | null {
	if (typeof raw !== "string") return null;
	const trimmed = raw.trim();

	const mdMatch = trimmed.match(MARKDOWN_LINK_RE);
	if (mdMatch) {
		return { label: mdMatch[1], href: mdMatch[2] };
	}

	if (BARE_URL_RE.test(trimmed)) {
		return { label: trimmed, href: trimmed };
	}

	return null;
}

export class PropertiesProcessor {
	private plugin: FaviconPlugin;
	private observer: MutationObserver | null = null;
	private debounceTimer: number | null = null;

	constructor(plugin: FaviconPlugin) {
		this.plugin = plugin;
	}

	start(): void {
		// Minimal test mocks (e.g. test/issue-50-color-inversion-theme-change.test.ts) omit workspace.on and metadataCache.on
		const workspace = this.plugin.app.workspace;
		if (workspace && typeof workspace.on === "function") {
			this.plugin.registerEvent(
				workspace.on("file-open", () => {
					this.scheduleProcess();
				}),
			);
			this.plugin.registerEvent(
				workspace.on("layout-change", () => {
					this.scheduleProcess();
				}),
			);
		}

		const metadataCache = this.plugin.app.metadataCache;
		if (metadataCache && typeof metadataCache.on === "function") {
			this.plugin.registerEvent(
				metadataCache.on("changed", (file) => {
					const active = this.plugin.app.workspace?.getActiveFile?.();
					if (active && active.path === file.path) {
						this.scheduleProcess();
					}
				}),
			);
		}

		const rootBody =
			typeof activeDocument !== "undefined"
				? activeDocument.body
				: undefined;
		if (rootBody) {
			this.observer = new MutationObserver(() => {
				this.scheduleProcess();
			});
			this.observer.observe(rootBody, {
				childList: true,
				subtree: true,
			});
		}

		this.scheduleProcess();
	}

	stop(): void {
		if (this.debounceTimer !== null) {
			window.clearTimeout(this.debounceTimer);
			this.debounceTimer = null;
		}
		this.observer?.disconnect();
		this.observer = null;
	}

	private scheduleProcess(): void {
		if (this.debounceTimer !== null) {
			window.clearTimeout(this.debounceTimer);
		}
		this.debounceTimer = window.setTimeout(() => {
			this.debounceTimer = null;
			void this.processActiveView();
		}, 75);
	}

	async processActiveView(): Promise<void> {
		const view =
			this.plugin.app.workspace?.getActiveViewOfType?.(MarkdownView);
		const file = view?.file;
		if (!view || !file) return;

		await this.processContainer(view.containerEl, file);
	}

	async processContainer(
		containerEl: HTMLElement,
		file: TFile,
	): Promise<void> {
		if (file.path.contains("no-favicon")) return;

		const metadataContainer = containerEl.querySelector(
			".metadata-container",
		);
		if (!metadataContainer) return;

		const frontmatter =
			this.plugin.app.metadataCache?.getFileCache(file)?.frontmatter;
		if (!frontmatter) return;

		let provider = providers[this.plugin.settings.provider];
		let fallbackProvider = providers[this.plugin.settings.fallbackProvider];

		const providerName: unknown = frontmatter["favicon-provider"];
		const fallbackProviderName: unknown =
			frontmatter["fallback-favicon-provider"];
		if (typeof providerName === "string" && providers[providerName]) {
			provider = providers[providerName];
		}
		if (
			typeof fallbackProviderName === "string" &&
			providers[fallbackProviderName]
		) {
			fallbackProvider = providers[fallbackProviderName];
		}
		if (!provider || !fallbackProvider) return;

		const propRows =
			metadataContainer.querySelectorAll<HTMLElement>(
				".metadata-property",
			);
		for (let i = 0; i < propRows.length; i++) {
			const row = propRows[i];
			const key = row.dataset.propertyKey;
			if (!key || !(key in frontmatter)) continue;

			const rawValue: unknown = frontmatter[key];
			const rawItems: unknown[] = Array.isArray(rawValue)
				? rawValue
				: [rawValue];
			const parsed = rawItems.map(parsePropertyLink);
			if (!parsed.some(Boolean)) continue;

			const pills =
				row.querySelectorAll<HTMLElement>(".multi-select-pill");
			if (pills.length > 0) {
				for (let j = 0; j < pills.length; j++) {
					const pill = pills[j];
					const entry = parsed[j];
					if (!entry) continue;

					const target =
						pill.querySelector<HTMLElement>(
							".multi-select-pill-content",
						) ?? pill;
					await this.decorateTarget(
						target,
						entry,
						provider,
						fallbackProvider,
					);
				}
				continue;
			}

			const firstEntry = parsed.find(
				(item): item is ParsedPropertyLink => item !== null,
			);
			if (!firstEntry) continue;
			const singleTarget =
				row.querySelector<HTMLElement>("a.external-link") ??
				row.querySelector<HTMLElement>(".metadata-property-value");
			if (singleTarget) {
				await this.decorateTarget(
					singleTarget,
					firstEntry,
					provider,
					fallbackProvider,
				);
			}
		}
	}

	private async decorateTarget(
		target: HTMLElement,
		entry: ParsedPropertyLink,
		provider: (typeof providers)[string],
		fallbackProvider: (typeof providers)[string],
	): Promise<void> {
    if (target.dataset.favicon === "true" || target.querySelector(".link-favicon")) return;
		if (entry.label.includes("|nofavicon")) return;

		target.dataset.favicon = "true";

		const icon = await this.plugin
			.getIcon(entry.href, provider)
			.catch(() => "");
		const fallbackIcon = await this.plugin
			.getIcon(entry.href, fallbackProvider)
			.catch(() => "");
		const url = this.plugin.iconAdder.constructURL(entry.href);
		if (!url) return;

		try {
			await this.plugin.iconAdder.addFavicon(
				target,
				icon,
				fallbackIcon,
				url,
			);
		} catch (e) {
			console.error(e);
		}
	}
}
