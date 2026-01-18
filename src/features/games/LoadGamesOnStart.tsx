import { useEffect } from "react";
import { useDispatch } from "react-redux";
import { readDir, BaseDirectory, exists } from "@tauri-apps/plugin-fs";
import { setGames } from "../../store/UploadsSlice";
import { GAMES_UPLOAD_ROOT, SCENES_ROOT } from "../../config/paths";

function LoadGamesOnStart() {
  const dispatch = useDispatch();

 useEffect(() => {
  async function loadGames() {
    try {
      const entries = await readDir(GAMES_UPLOAD_ROOT, { baseDir: BaseDirectory.AppConfig });

      const candidateNames = entries
        .filter((e) => e.isDirectory && e.name)
        .map((e) => String(e.name))
        .filter((n) => !n.startsWith("."));

      // Only keep folders that look like a game folder:
      // it must contain the scenes/ subfolder. This avoids stray folders like "runtime"
      // accidentally created under the root.
      const folders = (
        await Promise.all(
          candidateNames.map(async (name) => {
            const hasScenes = await exists(`${GAMES_UPLOAD_ROOT}/${name}/${SCENES_ROOT}`, {
              baseDir: BaseDirectory.AppConfig,
            });
            return hasScenes ? name : null;
          })
        )
      )
        .filter((n): n is string => !!n)
        .sort((a, b) => a.localeCompare(b));

      dispatch(setGames(folders));
    } catch (err) {
      console.error("❌ שגיאה בטעינת המשחקים:", err);
    }
  }

  loadGames();
}, [dispatch]);

  return null;
}

export default LoadGamesOnStart;
