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
		expect(parsePropertyLink("[Twitter](https://twitter.com)")).toEqual({
			label: "Twitter",
			href: "https://twitter.com",
		});
	});

	test("parses bare http/https URLs", () => {
		expect(parsePropertyLink("https://pixiv.net")).toEqual({
			label: "https://pixiv.net",
			href: "https://pixiv.net",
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
					"[Twitter](https://twitter.com)",
					"[Pixiv](https://pixiv.net)",
				],
			},
		});
		const container = createListPropertyDOM("links", ["Twitter", "Pixiv"]);

		const processor = new PropertiesProcessor(plugin);
		await processor.processContainer(container, file);

		expect(addFavicon).toHaveBeenCalledTimes(2);
		const icons = container.querySelectorAll("img.link-favicon");
		expect(icons).toHaveLength(2);
		expect((icons[0] as HTMLImageElement).dataset.target).toBe(
			"https://twitter.com/",
		);
		expect((icons[1] as HTMLImageElement).dataset.target).toBe(
			"https://pixiv.net/",
		);
	});

	test("adds a favicon to a single-value bare URL property", async () => {
		const { plugin, file, addFavicon } = createMockPlugin({
			frontmatter: {
				homepage: "https://baraag.net",
			},
		});
		const container = createSinglePropertyDOM(
			"homepage",
			"https://baraag.net",
		);

		const processor = new PropertiesProcessor(plugin);
		await processor.processContainer(container, file);

		expect(addFavicon).toHaveBeenCalledTimes(1);
		expect(container.querySelectorAll("img.link-favicon")).toHaveLength(1);
	});

	test("skips links marked with |nofavicon and notes containing no-favicon", async () => {
		const { plugin, file, addFavicon } = createMockPlugin({
			frontmatter: {
				links: ["[X|nofavicon](https://x.com)"],
			},
		});
		const container = createListPropertyDOM("links", ["X|nofavicon"]);

		const processor = new PropertiesProcessor(plugin);
		await processor.processContainer(container, file);
		expect(addFavicon).not.toHaveBeenCalled();

		const skippedNote = createMockPlugin({
			filePath: "Templates/no-favicon-template.md",
			frontmatter: {
				links: ["[Pixiv](https://pixiv.net)"],
			},
		});
		const skippedContainer = createListPropertyDOM("links", ["Pixiv"]);
		await new PropertiesProcessor(skippedNote.plugin).processContainer(
			skippedContainer,
			skippedNote.file,
		);
		expect(skippedNote.addFavicon).not.toHaveBeenCalled();
	});

	test("does not add duplicate favicons on repeated runs or pre-existing icons", async () => {
		const { plugin, file, addFavicon } = createMockPlugin({
			frontmatter: {
				links: ["[X](https://x.com)"],
			},
		});
		const container = createListPropertyDOM("links", ["X"]);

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
