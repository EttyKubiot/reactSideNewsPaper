import { useCallback, useEffect, useState } from "react";
import { Dialog, DialogTitle, DialogContent, DialogActions, Button, Box, FormControl, InputLabel, Select, MenuItem, Typography } from "@mui/material";
import { BaseDirectory, mkdir, writeTextFile } from "@tauri-apps/plugin-fs";
import { sceneFolderPath, sceneJsonPath, sceneUnityJsonPath } from "../../config/paths";
import { getUnityJsonTemplate } from "./unityJsonTemplates";

interface Props {
  open: boolean;
  onClose: () => void;
  currentGame: string | null;
  onSceneCreated: (sceneName: string) => void;
}

// scene types: 1=text, 2=image, 3=audio, 4=video, 5=transition
export default function SceneCreateModal({ open, onClose, currentGame, onSceneCreated }: Props) {
  const [availableScenes, setAvailableScenes] = useState<string[]>([]);
  const [selectedScene, setSelectedScene] = useState<string>("");

  function toHebrewLabel(levelName: string) {
    const n = Number(levelName.replace("Level", ""));
    return `סצנה ${n}`;
  }

  const refreshScenes = useCallback(async () => {
    // Fixed list: Level0 .. Level6, displayed in Hebrew.
    const levels = Array.from({ length: 7 }, (_, i) => `Level${i}`);
    setAvailableScenes(levels);
    setSelectedScene(levels[0]);
  }, []);

  async function ensureSceneStructure(sceneName: string) {
    if (!currentGame) return;
    for (const type of ["audio", "images", "text", "videos"] as const) {
      const folder = sceneFolderPath(currentGame, sceneName, type);
      try {
        await mkdir(folder, { baseDir: BaseDirectory.AppConfig, recursive: true });
      } catch {
        // ignore
      }
    }
    // create scene.json if missing (default transition)
    try {
      await writeTextFile(sceneJsonPath(currentGame, sceneName), JSON.stringify({ type: "transition" }, null, 2), {
        baseDir: BaseDirectory.AppConfig,
      });
    } catch {
      // ignore
    }

    const template = getUnityJsonTemplate(sceneName);
    if (template) {
      try {
        await writeTextFile(sceneUnityJsonPath(currentGame, sceneName), JSON.stringify(template, null, 2), {
          baseDir: BaseDirectory.AppConfig,
        });
      } catch {
        // ignore
      }
    }
  }

  async function handleNext() {
    if (!selectedScene) return;
    if (currentGame) {
      await ensureSceneStructure(selectedScene);
    } else {
      alert("יש לבחור משחק לפני פתיחת תוכן סצנה");
      return;
    }
    onSceneCreated(selectedScene);
  }

  useEffect(() => {
    const run = async () => {
      if (open) {
        await refreshScenes();
      }
    };
    run();
  }, [open, refreshScenes]);

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>
        <Typography sx={{ fontSize: "1.25rem", fontWeight: "bold" }}>הגדרת סצנה</Typography>
      </DialogTitle>
      <DialogContent>
        <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <FormControl fullWidth variant="outlined">
            <InputLabel id="scene-select-label" shrink>בחר סצנה</InputLabel>
            <Select
              labelId="scene-select-label"
              id="scene-select"
              label="בחר סצנה"
              value={selectedScene}
              onChange={(e) => setSelectedScene(String(e.target.value))}
              size="small"
              renderValue={(value) => toHebrewLabel(String(value))}
            >
              {availableScenes.map(s => (
                <MenuItem key={s} value={s}>{toHebrewLabel(s)}</MenuItem>
              ))}
            </Select>
          </FormControl>
        </Box>
      </DialogContent>
      <DialogActions>
        <Box display="flex" justifyContent="center" gap="10px" width="100%">
          <Button onClick={onClose} sx={{ borderRadius: "20px", color: "#1E295B" }} variant="outlined">ביטול</Button>
          <Button onClick={handleNext} sx={{ borderRadius: "20px", backgroundColor: "#1E295B", color: "white" }} variant="contained">המשך</Button>
        </Box>
      </DialogActions>
    </Dialog>
  );
}
