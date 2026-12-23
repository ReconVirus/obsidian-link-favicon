import { describe, expect, test, vi } from "vitest";
import type FaviconPlugin from "../src/main";
import {
	PropertiesProcessor,
	parsePropertyLink,
} from "../src/PropertiesProcessor";

type ProcessContainerFile = Parameters<
	PropertiesProcessor["processContainer"]
>[1];

interface MockSetupOptions {
	filePath?: string;
	frontmatter: Record<string, unknown>;
}

function createMockPlugin(options: MockSetupOptions) {
	const file = {
		path: options.filePath ?? "Tag Types/Creator/keihh.md",
	} as ProcessContainerFile;

	const addFavicon = vi.fn(
		(target: HTMLElement, _icon: unknown, _fallback: unknown, url: URL) => {
			const img = document.createElement("img");
			img.className = "link-favicon";
			img.dataset.target = url.href;
			target.prepend(img);
			return Promise.resolve();
		},
	);

	const getIcon = vi.fn((href: string) =>
		Promise.resolve(`data:image/png;base64,${btoa(href)}`),
	);

	const plugin = {
		settings: {
			provider: "duckduckgo",
			fallbackProvider: "google",
		},
		app: {
			metadataCache: {
				getFileCache: vi.fn((targetFile: ProcessContainerFile) =>
					targetFile.path === file.path
						? { frontmatter: options.frontmatter }
						: null,
				),
			},
		},
		getIcon,
		iconAdder: {
			constructURL: vi.fn((href: string) => {
				try {
					return new URL(href);
				} catch {
					return null;
				}
			}),
			addFavicon,
		},
	} as unknown as FaviconPlugin;

	return { plugin, file, addFavicon, getIcon };
}

function createListPropertyDOM(key: string, labels: string[]): HTMLElement {
	const container = document.createElement("div");
	const metadataContainer = document.createElement("div");
	metadataContainer.className = "metadata-container";

	const row = document.createElement("div");
	row.className = "metadata-property";
	row.dataset.propertyKey = key;

	for (const label of labels) {
		const pill = document.createElement("div");
		pill.className = "multi-select-pill";

		const content = document.createElement("span");
		content.className = "multi-select-pill-content";
		content.textContent = label;

		pill.appendChild(content);
		row.appendChild(pill);
	}

	metadataContainer.appendChild(row);
	container.appendChild(metadataContainer);
	return container;
}

function createSinglePropertyDOM(key: string, text: string): HTMLElement {
	const container = document.createElement("div");
	const metadataContainer = document.createElement("div");
	metadataContainer.className = "metadata-container";

	const row = document.createElement("div");
	row.className = "metadata-property";
	row.dataset.propertyKey = key;

	const valueEl = document.createElement("div");
	valueEl.className = "metadata-property-value";
	valueEl.textContent = text;

	row.appendChild(valueEl);
	metadataContainer.appendChild(row);
	container.appendChild(metadataContainer);
	return container;
}

describe("parsePropertyLink", () => {
	test("parses Markdown link strings inside YAML lists", () => {
		expect(parsePropertyLink("[Obsidian](https://obsidian.md)")).toEqual({
			label: "Obsidian",
			href: "https://obsidian.md",
		});
	});

	test("parses bare http/https URLs", () => {
		expect(parsePropertyLink("https://github.com")).toEqual({
			label: "https://github.com",
			href: "https://github.com",
		});
	});

	test("ignores wikilinks, plain text, and non-strings", () => {
		expect(parsePropertyLink("[[Creator]]")).toBeNull();
		expect(parsePropertyLink("active")).toBeNull();
		expect(parsePropertyLink(42)).toBeNull();
	});
});

describe("PropertiesProcessor", () => {
	test("adds favicons to Markdown link items in a list property", async () => {
		const { plugin, file, addFavicon } = createMockPlugin({
			frontmatter: {
				links: [
					"[Obsidian](https://obsidian.md)",
					"[GitHub](https://github.com)",
				],
			},
		});
		const container = createListPropertyDOM("links", ["Obsidian", "GitHub"]);

		const processor = new PropertiesProcessor(plugin);
		await processor.processContainer(container, file);

		expect(addFavicon).toHaveBeenCalledTimes(2);
		const icons = container.querySelectorAll("img.link-favicon");
		expect(icons).toHaveLength(2);
		expect((icons[0] as HTMLImageElement).dataset.target).toBe(
			"https://obsidian.md/",
		);
		expect((icons[1] as HTMLImageElement).dataset.target).toBe(
			"https://github.com/",
		);
	});

	test("adds a favicon to a single-value bare URL property", async () => {
		const { plugin, file, addFavicon } = createMockPlugin({
			frontmatter: {
				homepage: "https://reddit.com",
			},
		});
		const container = createSinglePropertyDOM(
			"homepage",
			"https://reddit.com",
		);

		const processor = new PropertiesProcessor(plugin);
		await processor.processContainer(container, file);

		expect(addFavicon).toHaveBeenCalledTimes(1);
		expect(container.querySelectorAll("img.link-favicon")).toHaveLength(1);
	});

	test("skips links marked with |nofavicon and notes containing no-favicon", async () => {
		const { plugin, file, addFavicon } = createMockPlugin({
			frontmatter: {
				links: ["[Google|nofavicon](https://google.com)"],
			},
		});
		const container = createListPropertyDOM("links", ["Google|nofavicon"]);

		const processor = new PropertiesProcessor(plugin);
		await processor.processContainer(container, file);
		expect(addFavicon).not.toHaveBeenCalled();

		const skippedNote = createMockPlugin({
			filePath: "Templates/no-favicon-template.md",
			frontmatter: {
				links: ["[GitHub](https://github.com)"],
			},
		});
		const skippedContainer = createListPropertyDOM("links", ["GitHub"]);
		await new PropertiesProcessor(skippedNote.plugin).processContainer(
			skippedContainer,
			skippedNote.file,
		);
		expect(skippedNote.addFavicon).not.toHaveBeenCalled();
	});

	test("does not add duplicate favicons on repeated runs or pre-existing icons", async () => {
		const { plugin, file, addFavicon } = createMockPlugin({
			frontmatter: {
				links: ["[Google](https://google.com)"],
			},
		});
		const container = createListPropertyDOM("links", ["Google"]);

		const processor = new PropertiesProcessor(plugin);
		await processor.processContainer(container, file);
		await processor.processContainer(container, file);

		expect(addFavicon).toHaveBeenCalledTimes(1);
		expect(container.querySelectorAll("img.link-favicon")).toHaveLength(1);

		const existingImg = document.createElement("img");
		existingImg.className = "link-favicon";
		const content = container.querySelector<HTMLElement>(
			".multi-select-pill-content",
		)!;
		delete content.dataset.favicon;
		content.prepend(existingImg);

		await processor.processContainer(container, file);
		expect(addFavicon).toHaveBeenCalledTimes(1);
	});
});
