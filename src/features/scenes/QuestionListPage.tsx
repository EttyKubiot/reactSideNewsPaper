import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import { RootState } from "../../store/Store";
import SceneContentModal from "./SceneContentModal";
import {
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Divider,
  IconButton,
  Paper,
  Stack,
  Tooltip,
  Typography,
} from "@mui/material";
import { BaseDirectory, mkdir, readDir, readTextFile, remove, writeTextFile } from "@tauri-apps/plugin-fs";
import { GAMES_DATA_ROOT, SCENES_ROOT, sceneFolderPath, sceneJsonPath, sceneUnityJsonPath } from "../../config/paths";
import { getUnityJsonTemplate } from "./unityJsonTemplates";
import { ENABLE_ADMIN } from "../../config/featureFlags";
import {
  AddRounded,
  AudiotrackOutlined,
  DeleteOutline,
  EditOutlined,
  HelpOutlineOutlined,
  ImageOutlined,
  TextFieldsOutlined,
  VideogameAssetOutlined,
  VideocamOutlined,
} from "@mui/icons-material";

type SceneKind = "text" | "image" | "audio" | "video" | "transition" | "unknown";

type SceneMeta = {
  name: string;
  kind: SceneKind;
};

function sortSceneNames(names: string[]) {
  const idx = (name: string) => {
    const m = name.match(/^Level(\d+)$/);
    return m ? Number(m[1]) : Number.POSITIVE_INFINITY;
  };
  return names
    .slice()
    .sort((a, b) => {
      const ia = idx(a);
      const ib = idx(b);
      if (ia !== ib) return ia - ib;
      return a.localeCompare(b);
    });
}

const QuestionListPage: React.FC = () => {
  const currentGame = useSelector((state: RootState) => state.uploads.currentGame);
  // editing questions modal removed in scene flow
  const [isSceneContentOpen, setIsSceneContentOpen] = useState(false);
  const [activeSceneName, setActiveSceneName] = useState<string>("");
  const [lastEditedSceneName, setLastEditedSceneName] = useState<string>("");

  const [sceneNamePendingDelete, setSceneNamePendingDelete] = useState<string>("");
  const [isDeletingScene, setIsDeletingScene] = useState(false);

  const [sceneNames, setSceneNames] = useState<string[]>([]);
  const scenesRootPath = useMemo(() => (currentGame ? `${GAMES_DATA_ROOT}/${currentGame}/${SCENES_ROOT}` : ""), [currentGame]);

  const refreshSceneNames = useCallback(async () => {
    if (!currentGame) {
      setSceneNames([]);
      return;
    }
    try {
      const entries = await readDir(scenesRootPath, { baseDir: BaseDirectory.AppConfig });
      const dirs = entries.filter((e) => e.isDirectory && e.name).map((e) => String(e.name));
      setSceneNames(sortSceneNames(dirs));
    } catch {
      // scenes folder missing or not readable yet
      setSceneNames([]);
    }
  }, [currentGame, scenesRootPath]);

  useEffect(() => {
    refreshSceneNames();
  }, [refreshSceneNames]);
  const toHebrewLabel = useCallback((sceneName: string) => {
    const n = Number(sceneName.replace("Level", ""));
    return `סצנה ${Number.isFinite(n) ? n : sceneName}`;
  }, []);

  const parseSceneKind = useCallback((raw: unknown): SceneKind => {
    if (!raw || typeof raw !== "object") return "unknown";
    const t = (raw as { type?: unknown }).type;
    if (t === "text" || t === "image" || t === "audio" || t === "video" || t === "transition") return t;
    return "unknown";
  }, []);

  const [sceneMeta, setSceneMeta] = useState<SceneMeta[]>([]);

  const refreshSceneMeta = useCallback(async () => {
    if (!currentGame) {
      setSceneMeta([]);
      return;
    }
    const items = await Promise.all(
      sceneNames.map(async (name): Promise<SceneMeta> => {
        try {
          const json = await readTextFile(sceneJsonPath(currentGame, name), { baseDir: BaseDirectory.AppConfig });
          try {
            const parsed = JSON.parse(json);
            return { name, kind: parseSceneKind(parsed) };
          } catch {
            // file exists but invalid JSON
            return { name, kind: "unknown" };
          }
        } catch {
          // missing file is a valid initial state; treat as default transition
          return { name, kind: "transition" };
        }
      })
    );
    setSceneMeta(items);
  }, [currentGame, parseSceneKind, sceneNames]);

  useEffect(() => {
    refreshSceneMeta();
  }, [refreshSceneMeta]);

  const ensureSceneStructure = useCallback(
    async (sceneName: string) => {
      if (!currentGame) return;
      for (const type of ["audio", "images", "text", "videos"] as const) {
        const folder = sceneFolderPath(currentGame, sceneName, type);
        try {
          await mkdir(folder, { baseDir: BaseDirectory.AppConfig, recursive: true });
        } catch {
          // ignore
        }
      }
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
    },
    [currentGame]
  );

  const handleAddScene = useCallback(async () => {
    if (!ENABLE_ADMIN) return;
    if (!currentGame) return;
    // Determine next LevelN
    const indexes = sceneNames
      .map((n) => {
        const m = n.match(/^Level(\d+)$/);
        return m ? Number(m[1]) : null;
      })
      .filter((n): n is number => n !== null);
    const nextIndex = indexes.length ? Math.max(...indexes) + 1 : 0;
    const newScene = `Level${nextIndex}`;

    // Ensure scenes root exists
    try {
      await mkdir(scenesRootPath, { baseDir: BaseDirectory.AppConfig, recursive: true });
    } catch {
      // ignore
    }

    await ensureSceneStructure(newScene);
    await refreshSceneNames();
    await refreshSceneMeta();
    setActiveSceneName(newScene);
    setIsSceneContentOpen(true);
  }, [currentGame, ensureSceneStructure, refreshSceneMeta, refreshSceneNames, sceneNames, scenesRootPath]);

  useEffect(() => {
    if (!lastEditedSceneName) return;
    const el = document.getElementById(`scene-row-${lastEditedSceneName}`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [lastEditedSceneName, sceneMeta]);

  const openSceneEditor = useCallback((sceneName: string) => {
    setActiveSceneName(sceneName);
    setIsSceneContentOpen(true);
  }, []);

  const sceneRootPath = useCallback(
    (sceneName: string) => (currentGame ? `${GAMES_DATA_ROOT}/${currentGame}/${SCENES_ROOT}/${sceneName}` : ""),
    [currentGame]
  );

  const requestDeleteScene = useCallback((sceneName: string) => {
    setSceneNamePendingDelete(sceneName);
  }, []);

  const confirmDeleteScene = useCallback(async () => {
    if (!currentGame || !sceneNamePendingDelete) return;
    const targetScene = sceneNamePendingDelete;
    setIsDeletingScene(true);
    try {
      await remove(sceneRootPath(targetScene), { baseDir: BaseDirectory.AppConfig, recursive: true });
      await refreshSceneNames();
      await refreshSceneMeta();

      if (activeSceneName === targetScene) {
        setIsSceneContentOpen(false);
        setActiveSceneName("");
      }
      if (lastEditedSceneName === targetScene) {
        setLastEditedSceneName("");
      }

      setSceneNamePendingDelete("");
    } catch (error) {
      console.warn("שגיאה במחיקת סצנה:", error);
    } finally {
      setIsDeletingScene(false);
    }
  }, [activeSceneName, currentGame, lastEditedSceneName, refreshSceneMeta, refreshSceneNames, sceneNamePendingDelete, sceneRootPath]);

  const kindUi = useCallback((kind: SceneKind) => {
    switch (kind) {
      case "text":
        return { label: "טקסט", color: "primary" as const, icon: <TextFieldsOutlined fontSize="small" color="primary" /> };
      case "image":
        return { label: "תמונה", color: "primary" as const, icon: <ImageOutlined fontSize="small" color="primary" /> };
      case "audio":
        return { label: "אודיו", color: "warning" as const, icon: <AudiotrackOutlined fontSize="small" color="warning" /> };
      case "video":
        return { label: "וידאו", color: "info" as const, icon: <VideocamOutlined fontSize="small" color="info" /> };
      case "transition":
        return { label: "", color: "default" as const, icon: <VideogameAssetOutlined fontSize="small" sx={{ color: "secondary.main" }} /> };
      default:
        return { label: "לא הוגדר", color: "default" as const, icon: <HelpOutlineOutlined fontSize="small" sx={{ color: "error.main" }} /> };
    }
  }, []);

  return (
    <Box display="flex" justifyContent="center" alignItems="center" padding="20px">
      <Box
        width="100%"
        maxWidth="800px"
        padding="20px"
        borderRadius="12px"
        boxShadow="0 4px 8px rgba(0, 0, 0, 0.1)"
        bgcolor="background.paper"
      >
        <Stack spacing={1.5}>
          <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
            <Box>
              <Typography sx={{ fontSize: "1.15rem", fontWeight: 800 }}>סצנות</Typography>
              <Typography variant="caption" color="text.secondary">
                בחר סצנה כדי לערוך את התוכן שלה
              </Typography>
            </Box>
            <Stack direction="row" alignItems="center" gap={1}>
              {currentGame ? <Chip size="small" color="secondary" label={currentGame} /> : <Chip size="small" label="לא נבחר משחק" />}
              {ENABLE_ADMIN ? (
                <Button
                  size="small"
                  variant="contained"
                  startIcon={<AddRounded />}
                  onClick={handleAddScene}
                  disabled={!currentGame}
                  sx={{ borderRadius: 2, textTransform: "none" }}
                >
                  הוסף סצנה
                </Button>
              ) : null}
            </Stack>
          </Stack>

          <Divider />

          <Stack spacing={1}>
            {sceneMeta.length === 0 ? (
              <Typography variant="body2" color="text.secondary">
                בחר משחק כדי לראות סצנות
              </Typography>
            ) : (
              sceneMeta.map((s) => {
                const ui = kindUi(s.kind);
                const isHighlighted = s.name === lastEditedSceneName;
                return (
                  <Paper
                    key={s.name}
                    id={`scene-row-${s.name}`}
                    variant="outlined"
                    sx={{
                      p: 1.25,
                      borderRadius: 2,
                      borderColor: isHighlighted ? "secondary.main" : "divider",
                      bgcolor: isHighlighted ? "action.hover" : "background.paper",
                      cursor: currentGame ? "pointer" : "default",
                      userSelect: "none",
                      '&:hover': currentGame ? { bgcolor: "action.selected" } : undefined,
                    }}
                    onClick={currentGame ? () => openSceneEditor(s.name) : undefined}
                  >
                    <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
                      <Stack direction="row" alignItems="center" gap={1} sx={{ minWidth: 0 }}>
                        {ui.icon}
                        <Typography sx={{ fontWeight: 800 }} noWrap>
                          {toHebrewLabel(s.name)}
                        </Typography>
                        {ui.label ? (
                          <Chip size="small" label={ui.label} color={ui.color} variant={ui.color === "default" ? "outlined" : "filled"} />
                        ) : null}
                        {isHighlighted && <Chip size="small" color="secondary" variant="outlined" label="נשמר" />}
                      </Stack>
                      <Stack direction="row" alignItems="center" gap={0.5}>
                        <Tooltip title="מחק סצנה">
                          <IconButton
                            size="small"
                            color="error"
                            onClick={(e) => {
                              e.stopPropagation();
                              requestDeleteScene(s.name);
                            }}
                          >
                            <DeleteOutline fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title="עריכה">
                          <IconButton
                            size="small"
                            color="secondary"
                            onClick={(e) => {
                              e.stopPropagation();
                              openSceneEditor(s.name);
                            }}
                          >
                            <EditOutlined fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      </Stack>
                    </Stack>
                  </Paper>
                );
              })
            )}
          </Stack>
        </Stack>

        <Dialog
          open={Boolean(sceneNamePendingDelete)}
          onClose={() => (isDeletingScene ? null : setSceneNamePendingDelete(""))}
          maxWidth="xs"
          fullWidth
        >
          <DialogTitle sx={{ fontWeight: 900 }}>מחק סצנה?</DialogTitle>
          <DialogContent>
            <DialogContentText>
              הפעולה תמחק את כל התיקייה של {sceneNamePendingDelete} (כולל קבצי תמונות/וידאו/אודיו).
            </DialogContentText>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setSceneNamePendingDelete("")} disabled={isDeletingScene} sx={{ textTransform: "none" }}>
              ביטול
            </Button>
            <Button
              variant="contained"
              color="error"
              onClick={confirmDeleteScene}
              disabled={isDeletingScene}
              sx={{ textTransform: "none", borderRadius: 2 }}
            >
              מחק
            </Button>
          </DialogActions>
        </Dialog>

        <SceneContentModal
          open={isSceneContentOpen}
          onClose={() => setIsSceneContentOpen(false)}
          currentGame={currentGame}
          sceneName={activeSceneName}
          onSaved={async (sceneName) => {
            setLastEditedSceneName(sceneName);
            await refreshSceneMeta();
          }}
        />
      </Box>
    </Box>
  );
};

export default QuestionListPage;
