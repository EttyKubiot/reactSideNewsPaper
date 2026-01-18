import { BaseDirectory, exists, mkdir, writeTextFile } from "@tauri-apps/plugin-fs";
import {
  gameNewspaperDraftsRoot,
  gamePlayerDataRoot,
  gamePlayerSelectionsPath,
} from "../config/paths";

export async function ensureGameRuntimeFolders(gameId: string) {
  if (!gameId) return;

  await mkdir(gamePlayerDataRoot(gameId), {
    baseDir: BaseDirectory.AppConfig,
    recursive: true,
  });

  await mkdir(gameNewspaperDraftsRoot(gameId), {
    baseDir: BaseDirectory.AppConfig,
    recursive: true,
  });

  // Ensure selections file exists (JSONL). Unity can append, and admin can read.
  const selectionsPath = gamePlayerSelectionsPath(gameId);
  const hasFile = await exists(selectionsPath, { baseDir: BaseDirectory.AppConfig });
  if (!hasFile) {
    await writeTextFile(selectionsPath, "", { baseDir: BaseDirectory.AppConfig });
  }
}
