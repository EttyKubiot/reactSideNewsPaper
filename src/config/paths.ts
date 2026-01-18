export const GAMES_UPLOAD_ROOT = "newspaper";
export const GAMES_DATA_ROOT = "newspaper";

// Runtime data saved during gameplay (Unity writes here; admin reads here)
export const RUNTIME_ROOT = "runtime";
export const PLAYER_DATA_ROOT = "player_data";
export const NEWSPAPER_DRAFTS_ROOT = "newspaper_drafts";
export const PLAYER_SELECTIONS_FILE = "selections.jsonl";

// Scenes structure under each game
export const SCENES_ROOT = "scenes";
export const SCENE_SUBFOLDERS = {
	audio: "audio",
	images: "images",
	text: "text",
	videos: "videos",
} as const;

export function sceneFolderPath(
	gameId: string,
	sceneName: string,
	type: keyof typeof SCENE_SUBFOLDERS
) {
	const sub = SCENE_SUBFOLDERS[type];
	return `${GAMES_DATA_ROOT}/${gameId}/${SCENES_ROOT}/${sceneName}/${sub}`;
}

export function sceneJsonPath(gameId: string, sceneName: string) {
	return `${GAMES_DATA_ROOT}/${gameId}/${SCENES_ROOT}/${sceneName}/scene.json`;
}

// Per-scene text content exported for Unity (schema varies per level)
export function sceneUnityJsonPath(gameId: string, sceneName: string) {
	return `${sceneFolderPath(gameId, sceneName, "text")}/content.json`;
}

export function gameRuntimeRoot(gameId: string) {
	return `${GAMES_DATA_ROOT}/${gameId}/${RUNTIME_ROOT}`;
}

export function gamePlayerDataRoot(gameId: string) {
	return `${gameRuntimeRoot(gameId)}/${PLAYER_DATA_ROOT}`;
}

export function gamePlayerSelectionsPath(gameId: string) {
	return `${gamePlayerDataRoot(gameId)}/${PLAYER_SELECTIONS_FILE}`;
}

export function gameNewspaperDraftsRoot(gameId: string) {
	return `${gameRuntimeRoot(gameId)}/${NEWSPAPER_DRAFTS_ROOT}`;
}
