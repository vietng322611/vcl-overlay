import type ZEngine from "@fukutotojido/z-engine";
import { loadPoolData } from "../data/poolLoader";
import type { BeatmapInfo, Data } from "../types";
import type BeatmapHandler from "./BeatmapHandler";
import type MappoolHandler from "./MappoolHandler";
import type ScoreHandler from "./ScoreHandler";

export type FormatMode = "auto" | "1v1" | "2v2";

export interface PoolMapItem {
	teamsize?: number;
	pick?: string;
	mod?: string;
	id?: number;
}

export default class FormatHandler {
	engine: ZEngine;
	scoreHandler: ScoreHandler;
	beatmapHandler: BeatmapHandler;
	mappoolHandler?: MappoolHandler;

	mode: FormatMode = "auto";
	is1v1 = false;

	// Stack 2 1440x540 clients on the left.
	// Infos lives in the 480px info column on the right.
	readonly cutoutTopY = 100;
	readonly oneVOneClientHeight = 1080 / 2;
	readonly oneVOneClientWidth = Math.round(
		this.oneVOneClientHeight * (8 / 3),
	);

	poolMapInfo: Map<string, PoolMapItem> = new Map();
	backgroundElement: HTMLElement | null = null;
	badgeElement: HTMLElement | null = null;

	constructor(
		engine: ZEngine,
		scoreHandler: ScoreHandler,
		beatmapHandler: BeatmapHandler,
	) {
		this.engine = engine;
		this.scoreHandler = scoreHandler;
		this.beatmapHandler = beatmapHandler;

		this.backgroundElement = document.querySelector("#background");
		this.badgeElement = document.querySelector("#formatStatusBadge");

		this.loadSavedSettings();
		this.initDataJson();
		this.setupUI();

		this.beatmapHandler.addBeatmapChangeListener((md5, id) => {
			this.checkCurrentBeatmap(md5, id);
		});

		// Initial evaluation
		this.checkCurrentBeatmap(
			this.beatmapHandler.currentMapMd5,
			this.beatmapHandler.currentMapId,
		);
	}

	loadSavedSettings() {
		const savedMode = localStorage.getItem("vcl_format_mode");
		if (savedMode === "auto" || savedMode === "1v1" || savedMode === "2v2") {
			this.mode = savedMode;
		}
	}

	async initDataJson() {
		const json = await loadPoolData();
		if (!json) return;
		this.parseDataJson(json);
		this.checkCurrentBeatmap(
			this.beatmapHandler.currentMapMd5,
			this.beatmapHandler.currentMapId,
		);
	}

	parseDataJson(json: Data) {
		this.poolMapInfo.clear();
		const registerEntry = (
			key: string,
			val: Record<string, unknown> | BeatmapInfo | { info: BeatmapInfo },
		) => {
			const rawVal = val as Record<string, unknown>;
			const info = (rawVal?.info || rawVal || {}) as Partial<BeatmapInfo>;
			const item: PoolMapItem = {
				teamsize: typeof info.teamsize === "number" ? info.teamsize : undefined,
				pick: info.pick,
				mod: info.mod,
				id: Number(info.id || 0),
			};
			if (key) {
				this.poolMapInfo.set(key.toLowerCase(), item);
			}
			if (item.id && item.id > 0) {
				this.poolMapInfo.set(item.id.toString(), item);
			}
		};

		for (const pool of [json?.main, json?.extra]) {
			if (!pool) continue;
			if (Array.isArray(pool)) {
				for (const entry of pool) {
					if ("md5" in entry && typeof entry.md5 === "string") {
						registerEntry(entry.md5, entry);
					} else {
						for (const [k, v] of Object.entries(entry)) {
							registerEntry(k, v as BeatmapInfo);
						}
					}
				}
			} else if (typeof pool === "object") {
				for (const [k, v] of Object.entries(pool)) {
					registerEntry(k, v);
				}
			}
		}
	}

	setupUI() {
		// Radio buttons for formatMode
		const radios = document.querySelectorAll<HTMLInputElement>(
			'input[name="formatMode"]',
		);
		radios.forEach((radio) => {
			if (radio.value === this.mode) {
				radio.checked = true;
			}
			radio.addEventListener("change", () => {
				if (radio.checked) {
					this.setMode(radio.value as FormatMode);
				}
			});
		});
	}

	setMode(mode: FormatMode) {
		this.mode = mode;
		localStorage.setItem("vcl_format_mode", mode);
		this.checkCurrentBeatmap(
			this.beatmapHandler.currentMapMd5,
			this.beatmapHandler.currentMapId,
		);
	}

	checkCurrentBeatmap(md5?: string, id?: number) {
		const cleanMd5 = (
			md5 ||
			this.beatmapHandler.currentMapMd5 ||
			""
		).toLowerCase();
		const numId = id ?? this.beatmapHandler.currentMapId;

		let item: PoolMapItem | undefined;
		if (cleanMd5 && this.poolMapInfo.has(cleanMd5)) {
			item = this.poolMapInfo.get(cleanMd5);
		} else if (numId && numId > 0 && this.poolMapInfo.has(numId.toString())) {
			item = this.poolMapInfo.get(numId.toString());
		} else if (this.mappoolHandler) {
			const found = this.mappoolHandler.beatmapContainers.get(cleanMd5);
			if (found) {
				item = {
					teamsize: found.teamsize,
					pick: found.pick,
					mod: found.mod,
					id: found.data.id,
				};
			}
		}

		if (this.mode === "1v1") {
			this.applyFormat(true, "Forced 1v1");
		} else if (this.mode === "2v2") {
			this.applyFormat(false, "Forced 2v2");
		} else {
			// Auto mode: detect based on teamsize from pool
			const is1v1Map = item?.teamsize === 1;
			const label = item?.pick
				? `${item.pick} (TS${item.teamsize ?? 2})`
				: is1v1Map
					? "Auto 1v1"
					: "Auto 2v2";
			this.applyFormat(is1v1Map, label);
		}
	}

	applyFormat(is1v1: boolean, label: string) {
		this.is1v1 = is1v1;
		document.querySelector("#app")?.classList.toggle("format-1v1", is1v1);
		this.scoreHandler.set1v1(is1v1);
		this.updateClipPath();
		this.updateBadge(is1v1, label);
	}

	updateBadge(is1v1: boolean, label: string) {
		if (!this.badgeElement) return;

		this.badgeElement.textContent = is1v1 ? `1v1 - ${label}` : `2v2 - ${label}`;
		if (is1v1) {
			this.badgeElement.className =
				"px-2 py-0.5 text-xs font-semibold rounded bg-custom-side-left/20 text-custom-side-left border border-custom-side-left/40";
		} else {
			this.badgeElement.className =
				"px-2 py-0.5 text-xs font-semibold rounded bg-surface-0 border border-surface-1 text-subtext-0";
		}
	}

	updateClipPath(showMappool?: boolean) {
		if (!this.backgroundElement) return;

		const mappoolVisible =
			showMappool !== undefined
				? showMappool
				: (this.mappoolHandler?.showMappool ?? false);

		// Info collumn slide out when open mappool
		document
			.querySelector("#app")
			?.classList.toggle("mappool-open", mappoolVisible);

		const topY = this.cutoutTopY;
		// Every state emits the same 8 vertices in the same order, otherwise
		// clip-path cannot interpolate and the format switch would snap
		const poly = (pts: [string, string][]) =>
			`polygon(${pts.map((p) => p.join(" ")).join(", ")})`;
		const W = "100%";
		const edgeX =
			!mappoolVisible && this.is1v1 ? `${this.oneVOneClientWidth}px` : "0%";
		const innerX = !mappoolVisible && !this.is1v1 ? "0%" : W;

		this.backgroundElement.style.clipPath = poly([
			[edgeX, "0%"],
			[W, "0%"],
			[W, `${topY}px`],
			[innerX, `${topY}px`],
			[innerX, "820px"],
			[W, "820px"],
			[W, "100%"],
			[edgeX, "100%"],
		]);
	}
}
