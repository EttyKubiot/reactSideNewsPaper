import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  Box,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  TextField,
  Typography,
  Paper,
  Stack,
  Chip,
  Divider,
} from "@mui/material";
import { AudiotrackOutlined, DeleteOutline, ImageOutlined, SaveOutlined, VideocamOutlined } from "@mui/icons-material";
import { BaseDirectory, writeTextFile, readTextFile, readDir, mkdir, remove } from "@tauri-apps/plugin-fs";

import { convertFileSrc } from "@tauri-apps/api/core";
import { appConfigDir, join } from "@tauri-apps/api/path";
import { sceneJsonPath, sceneFolderPath, sceneUnityJsonPath } from "../../config/paths";
import MediaUploader from "./MediaUploader";
import MediaPreviewCard, { type MediaPreviewKind } from "./MediaPreviewCard";
import {
  getUnityJsonTemplate,
  isLevel2Template,
  isLevel4Template,
  isLevel6Template,
  type Level4UnityJson,
  type Level6UnityJson,
} from "./unityJsonTemplates";

interface Props {
  open: boolean;
  onClose: () => void;
  currentGame: string | null;
  sceneName: string;
  onSaved?: (sceneName: string) => void;
  // sceneType is derived from scene.json; no prop needed
}

export default function SceneContentModal({ open, onClose, currentGame, sceneName, onSaved }: Props) {
  const LEVEL2_RESERVED_FIRST = "USER_INPUT";
  const extractImageNumberFromPath = useCallback((filePath: string): string | null => {
    // MediaUploader targetPath example: <...>/images/<sceneName>_<n>.<ext>
    const fileName = String(filePath ?? "")
      .replace(/\\/g, "/")
      .split("/")
      .pop();
    if (!fileName) return null;

    // Prefer pattern _<n>.<ext>, but also accept _<n> without dot (legacy)
    const m = fileName.match(/_(\d+)\.[^.]+$/) ?? fileName.match(/_(\d+)/);
    return m ? m[1] : null;
  }, []);

  const handleDeleteFile = async (type: "images" | "audio" | "videos", fileName: string) => {
    if (!currentGame || !sceneName) return;
    const folder = sceneFolderPath(currentGame, sceneName, type);
    try {
      await remove(`${folder}/${fileName}`, { baseDir: BaseDirectory.AppConfig });
      loadExisting();
    } catch (e) {
      console.error("שגיאה במחיקה", e);
    }
  };
  const [text, setText] = useState("");
  const [lastFilePath, setLastFilePath] = useState<string>("");
  const [sceneType, setSceneType] = useState<number>(5);
  const [filesList, setFilesList] = useState<{ audio: string[]; images: string[]; videos: string[]; text: string[] }>({ audio: [], images: [], videos: [], text: [] });
  
  const [previews, setPreviews] = useState<{ images: { name: string; url: string }[]; audio: { name: string; url: string }[]; videos: { name: string; url: string }[] }>({ images: [], audio: [], videos: [] });

  const [level2Questions, setLevel2Questions] = useState<string[]>([]);
  const [level4Data, setLevel4Data] = useState<Level4UnityJson | null>(null);
  const [level6Data, setLevel6Data] = useState<Level6UnityJson | null>(null);
  const [isSavingUnityJson, setIsSavingUnityJson] = useState(false);
  const [unityJsonError, setUnityJsonError] = useState<string>("");

  const availableImageNumbers = useMemo(() => {
    const getIndex = (fileName: string) => {
      // MediaUploader naming: <sceneName>_<n>.<ext>
      // Also support legacy/broken filenames like <sceneName>_<n>jpg (missing dot)
      const base = String(fileName ?? "").trim();
      if (!base) return null;

      const lastToken = base.includes("_") ? base.split("_").pop() ?? base : base;
      const m = lastToken.match(/^(\d+)/);
      return m ? m[1] : null;
    };

    const indices = filesList.images.map(getIndex).filter((v): v is string => !!v);
    const unique = Array.from(new Set(indices));
    unique.sort((a, b) => Number(a) - Number(b));
    return unique;
  }, [filesList.images]);

  type PreviewItem = { name: string; url: string };

  const mediaSections = useMemo(
    () =>
      [
        {
          key: "images" as const,
          title: "תמונות",
          color: "primary" as const,
          accent: "primary.main" as const,
          Icon: ImageOutlined,
          extensions: ["png", "jpg", "jpeg"] as const,
          label: "תמונה",
          tooltip: "הוספת תמונה",
          items: previews.images as PreviewItem[],
          emptyText: "אין תמונות",
          previewKind: "image" as MediaPreviewKind,
          card: { width: 140 },
          uploader: { folderType: "images" as const, uploadKind: "image" as const },
        },
        {
          key: "audio" as const,
          title: "אודיו",
          color: "warning" as const,
          accent: "warning.main" as const,
          Icon: AudiotrackOutlined,
          extensions: ["mp3", "wav", "ogg"] as const,
          label: "אודיו",
          tooltip: "הוספת אודיו",
          items: previews.audio as PreviewItem[],
          emptyText: "אין אודיו",
          previewKind: "audio" as MediaPreviewKind,
          card: { width: 260, maxWidth: "100%" as const },
          uploader: { folderType: "audio" as const, uploadKind: "audio" as const },
        },
        {
          key: "videos" as const,
          title: "וידאו",
          color: "info" as const,
          accent: "info.main" as const,
          Icon: VideocamOutlined,
          extensions: ["mp4", "webm", "mov"] as const,
          label: "וידאו",
          tooltip: "הוספת וידאו",
          items: previews.videos as PreviewItem[],
          emptyText: "אין וידאו",
          previewKind: "video" as MediaPreviewKind,
          card: { width: 220 },
          uploader: { folderType: "videos" as const, uploadKind: "video" as const },
        },
      ] as const,
    [previews.audio, previews.images, previews.videos]
  );

  function handleUploadSuccess(_type: "text" | "image" | "audio" | "video", path: string) {
    setLastFilePath(path);
    if (_type === "image") setSceneType(2);
    if (_type === "audio") setSceneType(3);
    if (_type === "video") setSceneType(4);
    // refresh previews after upload
    loadExisting();
  }

  async function handleSave() {
    if (!currentGame) return;
    type SceneData =
      | { type: "text"; text: string }
      | { type: "image"; file: string }
      | { type: "audio"; file: string }
      | { type: "video"; file: string }
      | { type: "transition" };
    let data: SceneData = { type: "transition" };
    if (sceneType === 1) {
      data = { type: "text", text };
    } else if (sceneType === 2) {
      data = { type: "image", file: lastFilePath };
    } else if (sceneType === 3) {
      data = { type: "audio", file: lastFilePath };
    } else if (sceneType === 4) {
      data = { type: "video", file: lastFilePath };
    } else if (sceneType === 5) {
      data = { type: "transition" };
    }
    await writeTextFile(sceneJsonPath(currentGame, sceneName), JSON.stringify(data, null, 2), {
      baseDir: BaseDirectory.AppConfig,
    });
    onSaved?.(sceneName);
    onClose();
  }

  const ensureSceneStructure = useCallback(async () => {
    if (!currentGame || !sceneName) return;
    try {
      for (const t of ["audio", "images", "videos", "text"] as const) {
        const folder = sceneFolderPath(currentGame, sceneName, t);
        await mkdir(folder, { baseDir: BaseDirectory.AppConfig, recursive: true });
      }
    } catch {
      // silent on failure here; uploaders also ensure their own folders
    }
  }, [currentGame, sceneName]);

  const loadUnityJson = useCallback(async () => {
    if (!currentGame || !sceneName) return;
    setUnityJsonError("");

    // Reset state for non-matching levels
    if (sceneName !== "Level2") setLevel2Questions([]);
    if (sceneName !== "Level4") setLevel4Data(null);
    if (sceneName !== "Level6") setLevel6Data(null);

    try {
      const raw = await readTextFile(sceneUnityJsonPath(currentGame, sceneName), { baseDir: BaseDirectory.AppConfig });
      const parsed: unknown = JSON.parse(raw);

      if (sceneName === "Level2") {
        if (isLevel2Template(parsed)) {
          const qs = parsed.questions;
          setLevel2Questions(qs[0] === LEVEL2_RESERVED_FIRST ? qs.slice(1) : qs);
        } else {
          setLevel2Questions([]);
        }
        return;
      }

      if (sceneName === "Level4") {
        if (isLevel4Template(parsed)) setLevel4Data(parsed);
        else setLevel4Data(null);
        return;
      }

      if (sceneName === "Level6") {
        if (isLevel6Template(parsed)) setLevel6Data(parsed);
        else setLevel6Data(null);
        return;
      }
    } catch {
      const template = getUnityJsonTemplate(sceneName);

      if (sceneName === "Level2") {
        if (template && isLevel2Template(template)) {
          const qs = template.questions;
          setLevel2Questions(qs[0] === LEVEL2_RESERVED_FIRST ? qs.slice(1) : qs);
        }
        else setLevel2Questions([]);
      }

      if (sceneName === "Level4") {
        if (template && isLevel4Template(template)) setLevel4Data(template);
        else setLevel4Data(null);
      }

      if (sceneName === "Level6") {
        if (template && isLevel6Template(template)) setLevel6Data(template);
        else setLevel6Data(null);
      }
    }
  }, [currentGame, sceneName]);

  const loadExisting = useCallback(async () => {
    if (!currentGame || !sceneName) return;
    // Make sure the folders exist before reading
    await ensureSceneStructure();
    // read scene.json
    try {
      const json = await readTextFile(sceneJsonPath(currentGame, sceneName), { baseDir: BaseDirectory.AppConfig });
      const parsed = JSON.parse(json);
      if (parsed.type === "text") { setSceneType(1); setText(parsed.text || ""); }
      else if (parsed.type === "image") { setSceneType(2); setLastFilePath(parsed.file || ""); }
      else if (parsed.type === "audio") { setSceneType(3); setLastFilePath(parsed.file || ""); }
      else if (parsed.type === "video") { setSceneType(4); setLastFilePath(parsed.file || ""); }
      else { setSceneType(5); }
    } catch {
      setSceneType(5);
    }

    // list current files in scene subfolders
    try {
      const audio = await readDir(sceneFolderPath(currentGame, sceneName, "audio"), { baseDir: BaseDirectory.AppConfig });
      const images = await readDir(sceneFolderPath(currentGame, sceneName, "images"), { baseDir: BaseDirectory.AppConfig });
      const videos = await readDir(sceneFolderPath(currentGame, sceneName, "videos"), { baseDir: BaseDirectory.AppConfig });
      const textFiles = await readDir(sceneFolderPath(currentGame, sceneName, "text"), { baseDir: BaseDirectory.AppConfig });
      const sortByIndex = (arr: string[]) => {
        const idx = (n: string) => {
          const m = n.match(/_(\d+)\.[^.]+$/);
          return m ? parseInt(m[1], 10) : Number.MAX_SAFE_INTEGER;
        };
        return arr.slice().sort((a, b) => {
          const ia = idx(a);
          const ib = idx(b);
          if (ia !== ib) return ia - ib;
          return a.localeCompare(b);
        });
      };
      setFilesList({
        audio: sortByIndex(audio.map(f => f.name || "").filter(Boolean)),
        images: sortByIndex(images.map(f => f.name || "").filter(Boolean)),
        videos: sortByIndex(videos.map(f => f.name || "").filter(Boolean)),
        text: sortByIndex(textFiles.map(f => f.name || "").filter(Boolean)),
      });
    } catch {
      // ignore
    }
  }, [currentGame, sceneName, ensureSceneStructure])

  useEffect(() => {
    const run = async () => {
      if (open) {
        await loadExisting();
        await loadUnityJson();
      }
    };
    run();
  }, [open, loadExisting, loadUnityJson]);

  useEffect(() => {
    const buildPreviews = async () => {
      if (!currentGame || !sceneName) { setPreviews({ images: [], audio: [], videos: [] }); return; }
      const base = await appConfigDir();
      const makeUrls = async (type: "images" | "audio" | "videos", names: string[]) => {
        const folder = sceneFolderPath(currentGame, sceneName, type);
        const items: { name: string; url: string }[] = [];
        for (const n of names) {
          const full = await join(base, folder, n);
          items.push({ name: n, url: convertFileSrc(full) });
        }
        return items;
      };
      const images = await makeUrls("images", filesList.images);
      const audio = await makeUrls("audio", filesList.audio);
      const videos = await makeUrls("videos", filesList.videos);
      setPreviews({ images, audio, videos });
    };
    buildPreviews();
  }, [filesList, currentGame, sceneName]);

  return (
    <>
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="md">
      <DialogTitle sx={{ pb: 1 }}>
        <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
          <Box>
            <Typography sx={{ fontSize: "1.15rem", fontWeight: 700 }}>תוכן הסצנה</Typography>
            <Typography variant="caption" color="text.secondary">סצנה: {sceneName}</Typography>
          </Box>
          {currentGame && <Chip size="small" color="secondary" label={currentGame} />}
        </Stack>
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {mediaSections.map((section) => (
            <Paper
              key={section.key}
              variant="outlined"
              sx={{
                p: 2,
                borderRadius: 2,
                position: "relative",
                bgcolor: "background.paper",
                "&:before": {
                  content: '""',
                  position: "absolute",
                  top: 10,
                  bottom: 10,
                  right: 8,
                  width: 4,
                  borderRadius: 999,
                  bgcolor: section.accent,
                  opacity: 0.45,
                },
              }}
            >
              <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ pr: 2 }}>
                <Stack direction="row" alignItems="center" gap={1}>
                  <section.Icon color={section.color} />
                  <Typography sx={{ fontWeight: 700 }}>{section.title}</Typography>
                  <Chip size="small" variant="outlined" label={`${section.items.length}`} />
                </Stack>
                {currentGame ? (
                  <MediaUploader
                    baseName={sceneName}
                    sceneName={sceneName}
                    currentGame={currentGame}
                    folderType={section.uploader.folderType}
                    uploadKind={section.uploader.uploadKind}
                    extensions={section.extensions}
                    label={section.label}
                    tooltip={section.tooltip}
                    color={section.color}
                    Icon={section.Icon}
                    onUploadSuccess={handleUploadSuccess}
                    compact
                  />
                ) : (
                  <Typography variant="caption" color="error">
                    יש לבחור משחק כדי להעלות
                  </Typography>
                )}
              </Stack>

              <Divider sx={{ my: 1.5 }} />

              <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1.25 }}>
                {section.items.length === 0 ? (
                  <Typography variant="body2" color="text.secondary">
                    {section.emptyText}
                  </Typography>
                ) : (
                  section.items.map((p) => (
                    <MediaPreviewCard
                      key={p.name}
                      kind={section.previewKind}
                      name={p.name}
                      url={p.url}
                      width={section.card.width}
                      maxWidth={"maxWidth" in section.card ? section.card.maxWidth : undefined}
                      onDelete={() => handleDeleteFile(section.key, p.name)}
                    />
                  ))
                )}
              </Box>
            </Paper>
          ))}

          {sceneName === "Level2" && (
            <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
              <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
                <Box>
                  <Typography sx={{ fontWeight: 800 }}>טקסטים – שאלות</Typography>
                  <Typography variant="caption" color="text.secondary">
                    ערוך את השאלות שיופיעו בסצנה
                  </Typography>
                </Box>
                <Button
                  variant="contained"
                  size="small"
                  startIcon={<SaveOutlined />}
                  disabled={!currentGame || isSavingUnityJson}
                  onClick={async () => {
                    if (!currentGame) return;
                    setIsSavingUnityJson(true);
                    setUnityJsonError("");
                    try {
                      await mkdir(sceneFolderPath(currentGame, sceneName, "text"), { baseDir: BaseDirectory.AppConfig, recursive: true });
                      await writeTextFile(
                        sceneUnityJsonPath(currentGame, sceneName),
                        JSON.stringify({ questions: [LEVEL2_RESERVED_FIRST, ...level2Questions] }, null, 2),
                        { baseDir: BaseDirectory.AppConfig }
                      );
                    } catch (e) {
                      console.error("שגיאה בשמירת טקסטים", e);
                      setUnityJsonError("שגיאה בשמירה. בדוק הרשאות/קבצים ונסה שוב.");
                    } finally {
                      setIsSavingUnityJson(false);
                    }
                  }}
                >
                  שמור טקסטים
                </Button>
              </Stack>

              {unityJsonError && (
                <Typography variant="body2" color="error" sx={{ mt: 1 }}>
                  {unityJsonError}
                </Typography>
              )}

              <Divider sx={{ my: 2 }} />

              <Stack spacing={1.25}>
                {level2Questions.map((q, idx) => (
                  <Stack key={idx} direction="row" alignItems="center" gap={1}>
                    <Typography sx={{ minWidth: 26, fontWeight: 800 }} color="text.secondary">
                      {idx + 1}
                    </Typography>
                    <TextField
                      value={q}
                      onChange={(e) => {
                        const next = level2Questions.slice();
                        next[idx] = e.target.value;
                        setLevel2Questions(next);
                      }}
                      size="small"
                      fullWidth
                      placeholder={"כתוב שאלה..."}
                    />
                    <Button
                      variant="text"
                      color="error"
                      size="small"
                      startIcon={<DeleteOutline />}
                      onClick={() => setLevel2Questions(level2Questions.filter((_, i) => i !== idx))}
                      sx={{ whiteSpace: "nowrap" }}
                    >
                      מחק
                    </Button>
                  </Stack>
                ))}

                <Stack direction="row" gap={1}>
                  <Button variant="outlined" size="small" onClick={() => setLevel2Questions([...level2Questions, ""])}>
                    הוסף שאלה
                  </Button>
                  <Button
                    variant="outlined"
                    size="small"
                    onClick={() => {
                      const template = getUnityJsonTemplate(sceneName);
                      if (template && isLevel2Template(template)) {
                        const qs = template.questions;
                        setLevel2Questions(qs[0] === LEVEL2_RESERVED_FIRST ? qs.slice(1) : qs);
                      }
                    }}
                  >
                    שחזר ברירת מחדל
                  </Button>
                </Stack>
              </Stack>
            </Paper>
          )}

          {sceneName === "Level4" && level4Data && (
            <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
              <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
                <Box>
                  <Typography sx={{ fontWeight: 800 }}>טקסטים – טריוויה + מערכות</Typography>
                  <Typography variant="caption" color="text.secondary">
                    ערוך את התוכן שיופיע בסצנה
                  </Typography>
                </Box>
                <Button
                  variant="contained"
                  size="small"
                  startIcon={<SaveOutlined />}
                  disabled={!currentGame || isSavingUnityJson}
                  onClick={async () => {
                    if (!currentGame) return;
                    setIsSavingUnityJson(true);
                    setUnityJsonError("");
                    try {
                      await mkdir(sceneFolderPath(currentGame, sceneName, "text"), { baseDir: BaseDirectory.AppConfig, recursive: true });
                      await writeTextFile(sceneUnityJsonPath(currentGame, sceneName), JSON.stringify(level4Data, null, 2), {
                        baseDir: BaseDirectory.AppConfig,
                      });
                    } catch (e) {
                      console.error("שגיאה בשמירת טקסטים", e);
                      setUnityJsonError("שגיאה בשמירה. בדוק הרשאות/קבצים ונסה שוב.");
                    } finally {
                      setIsSavingUnityJson(false);
                    }
                  }}
                >
                  שמור טקסטים
                </Button>
              </Stack>

              {unityJsonError && (
                <Typography variant="body2" color="error" sx={{ mt: 1 }}>
                  {unityJsonError}
                </Typography>
              )}

              <Divider sx={{ my: 2 }} />

              <Stack spacing={2}>
                {/* Trivia */}
                <Box>
                  <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
                    <Typography sx={{ fontWeight: 800 }}>שאלות טריוויה</Typography>
                    <Button
                      variant="outlined"
                      size="small"
                      onClick={() =>
                        setLevel4Data({
                          ...level4Data,
                          triviaItems: [
                            ...level4Data.triviaItems,
                            { questionText: "", answers: ["", ""], correctIndex: 0 },
                          ],
                        })
                      }
                    >
                      הוסף שאלה
                    </Button>
                  </Stack>

                  <Stack spacing={1.5} sx={{ mt: 1.25 }}>
                    {level4Data.triviaItems.map((item, idx) => (
                      <Paper key={idx} variant="outlined" sx={{ p: 1.5, borderRadius: 2 }}>
                        <Stack spacing={1}>
                          <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
                            <Typography sx={{ fontWeight: 800 }}>שאלה {idx + 1}</Typography>
                            <Button
                              variant="text"
                              color="error"
                              size="small"
                              startIcon={<DeleteOutline />}
                              onClick={() =>
                                setLevel4Data({
                                  ...level4Data,
                                  triviaItems: level4Data.triviaItems.filter((_, i) => i !== idx),
                                })
                              }
                            >
                              מחק
                            </Button>
                          </Stack>

                          <TextField
                            label="questionText"
                            value={item.questionText}
                            onChange={(e) => {
                              const next = level4Data.triviaItems.slice();
                              next[idx] = { ...next[idx], questionText: e.target.value };
                              setLevel4Data({ ...level4Data, triviaItems: next });
                            }}
                            size="small"
                            fullWidth
                          />

                          <Stack spacing={1}>
                            <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
                              <Typography sx={{ fontWeight: 700 }} color="text.secondary">
                                answers
                              </Typography>
                              <Button
                                variant="outlined"
                                size="small"
                                onClick={() => {
                                  const next = level4Data.triviaItems.slice();
                                  const answers = [...next[idx].answers, ""];
                                  const correctIndex = Math.min(next[idx].correctIndex, Math.max(0, answers.length - 1));
                                  next[idx] = { ...next[idx], answers, correctIndex };
                                  setLevel4Data({ ...level4Data, triviaItems: next });
                                }}
                              >
                                הוסף תשובה
                              </Button>
                            </Stack>

                            {item.answers.map((ans, aIdx) => (
                              <Stack key={aIdx} direction="row" alignItems="center" gap={1}>
                                <TextField
                                  value={ans}
                                  onChange={(e) => {
                                    const next = level4Data.triviaItems.slice();
                                    const answers = next[idx].answers.slice();
                                    answers[aIdx] = e.target.value;
                                    const correctIndex = Math.min(next[idx].correctIndex, Math.max(0, answers.length - 1));
                                    next[idx] = { ...next[idx], answers, correctIndex };
                                    setLevel4Data({ ...level4Data, triviaItems: next });
                                  }}
                                  size="small"
                                  fullWidth
                                  label={`Answer ${aIdx + 1}`}
                                />
                                <Button
                                  variant="text"
                                  color="error"
                                  size="small"
                                  onClick={() => {
                                    const next = level4Data.triviaItems.slice();
                                    const answers = next[idx].answers.filter((_, i) => i !== aIdx);
                                    const correctIndex = Math.min(next[idx].correctIndex, Math.max(0, answers.length - 1));
                                    next[idx] = { ...next[idx], answers, correctIndex };
                                    setLevel4Data({ ...level4Data, triviaItems: next });
                                  }}
                                >
                                  מחק
                                </Button>
                              </Stack>
                            ))}
                          </Stack>

                          <TextField
                            label="correctIndex"
                            type="number"
                            value={item.correctIndex}
                            onChange={(e) => {
                              const raw = Number(e.target.value);
                              const next = level4Data.triviaItems.slice();
                              const max = Math.max(0, next[idx].answers.length - 1);
                              const correctIndex = Number.isFinite(raw) ? Math.min(Math.max(0, raw), max) : 0;
                              next[idx] = { ...next[idx], correctIndex };
                              setLevel4Data({ ...level4Data, triviaItems: next });
                            }}
                            size="small"
                            helperText={`0..${Math.max(0, item.answers.length - 1)}`}
                          />
                        </Stack>
                      </Paper>
                    ))}
                  </Stack>
                </Box>

                <Divider />

                {/* Protocol */}
                <Box>
                  <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
                    <Typography sx={{ fontWeight: 800 }}>מערכות</Typography>
                    <Button
                      variant="outlined"
                      size="small"
                      onClick={() =>
                        setLevel4Data({
                          ...level4Data,
                          protocolActs: [...level4Data.protocolActs, { actName: "", roles: [] }],
                        })
                      }
                    >
                      הוסף מערכה
                    </Button>
                  </Stack>

                  <Stack spacing={1.5} sx={{ mt: 1.25 }}>
                    {level4Data.protocolActs.map((act, actIdx) => (
                      <Paper key={actIdx} variant="outlined" sx={{ p: 1.5, borderRadius: 2 }}>
                        <Stack spacing={1}>
                          <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
                            <Typography sx={{ fontWeight: 800 }}>מערכה {actIdx + 1}</Typography>
                            <Button
                              variant="text"
                              color="error"
                              size="small"
                              startIcon={<DeleteOutline />}
                              onClick={() =>
                                setLevel4Data({
                                  ...level4Data,
                                  protocolActs: level4Data.protocolActs.filter((_, i) => i !== actIdx),
                                })
                              }
                            >
                              מחק
                            </Button>
                          </Stack>

                          <TextField
                            label="actName"
                            value={act.actName}
                            onChange={(e) => {
                              const nextActs = level4Data.protocolActs.slice();
                              nextActs[actIdx] = { ...nextActs[actIdx], actName: e.target.value };
                              setLevel4Data({ ...level4Data, protocolActs: nextActs });
                            }}
                            size="small"
                            fullWidth
                          />

                          <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
                            <Typography sx={{ fontWeight: 700 }} color="text.secondary">
                              roles
                            </Typography>
                            <Button
                              variant="outlined"
                              size="small"
                              onClick={() => {
                                const nextActs = level4Data.protocolActs.slice();
                                const roles = [...nextActs[actIdx].roles, { roleTitle: "", scriptLine: "" }];
                                nextActs[actIdx] = { ...nextActs[actIdx], roles };
                                setLevel4Data({ ...level4Data, protocolActs: nextActs });
                              }}
                            >
                              הוסף תפקיד
                            </Button>
                          </Stack>

                          <Stack spacing={1}>
                            {act.roles.map((role, roleIdx) => (
                              <Paper key={roleIdx} variant="outlined" sx={{ p: 1.25, borderRadius: 2, bgcolor: "background.paper" }}>
                                <Stack spacing={1}>
                                  <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
                                    <Typography sx={{ fontWeight: 700 }}>תפקיד {roleIdx + 1}</Typography>
                                    <Button
                                      variant="text"
                                      color="error"
                                      size="small"
                                      onClick={() => {
                                        const nextActs = level4Data.protocolActs.slice();
                                        const roles = nextActs[actIdx].roles.filter((_, i) => i !== roleIdx);
                                        nextActs[actIdx] = { ...nextActs[actIdx], roles };
                                        setLevel4Data({ ...level4Data, protocolActs: nextActs });
                                      }}
                                    >
                                      מחק
                                    </Button>
                                  </Stack>

                                  <TextField
                                    label="roleTitle"
                                    value={role.roleTitle}
                                    onChange={(e) => {
                                      const nextActs = level4Data.protocolActs.slice();
                                      const roles = nextActs[actIdx].roles.slice();
                                      roles[roleIdx] = { ...roles[roleIdx], roleTitle: e.target.value };
                                      nextActs[actIdx] = { ...nextActs[actIdx], roles };
                                      setLevel4Data({ ...level4Data, protocolActs: nextActs });
                                    }}
                                    size="small"
                                    fullWidth
                                  />

                                  <TextField
                                    label="scriptLine"
                                    value={role.scriptLine}
                                    onChange={(e) => {
                                      const nextActs = level4Data.protocolActs.slice();
                                      const roles = nextActs[actIdx].roles.slice();
                                      roles[roleIdx] = { ...roles[roleIdx], scriptLine: e.target.value };
                                      nextActs[actIdx] = { ...nextActs[actIdx], roles };
                                      setLevel4Data({ ...level4Data, protocolActs: nextActs });
                                    }}
                                    size="small"
                                    fullWidth
                                    multiline
                                    minRows={2}
                                  />
                                </Stack>
                              </Paper>
                            ))}
                          </Stack>
                        </Stack>
                      </Paper>
                    ))}
                  </Stack>
                </Box>

                <Stack direction="row" gap={1}>
                  <Button
                    variant="outlined"
                    size="small"
                    onClick={() => {
                      const template = getUnityJsonTemplate(sceneName);
                      if (template && isLevel4Template(template)) setLevel4Data(template);
                    }}
                  >
                    שחזר ברירת מחדל
                  </Button>
                </Stack>
              </Stack>
            </Paper>
          )}

          {sceneName === "Level6" && level6Data && (
            <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
              <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
                <Box>
                  <Typography sx={{ fontWeight: 800 }}>טקסטים – תרחישים</Typography>
                  <Typography variant="caption" color="text.secondary">
                    לכל תרחיש: כותרת + תמונה נכונה + תמונות הטעיה
                  </Typography>
                </Box>
                <Button
                  variant="contained"
                  size="small"
                  startIcon={<SaveOutlined />}
                  disabled={!currentGame || isSavingUnityJson}
                  onClick={async () => {
                    if (!currentGame) return;
                    setIsSavingUnityJson(true);
                    setUnityJsonError("");
                    try {
                      const cleaned = {
                        scenarios: level6Data.scenarios.map((s) => {
                          const correctImageName = String(s.correctImageName ?? "").trim();
                          const decoys = (s.decoyImageNames ?? [])
                            .map((n) => String(n ?? "").trim())
                            .filter(Boolean)
                            .filter((n, i, arr) => arr.indexOf(n) === i)
                            .filter((n) => n !== correctImageName);
                          return {
                            headline: String(s.headline ?? "").trim(),
                            correctImageName,
                            decoyImageNames: decoys,
                          };
                        }),
                      };

                      await mkdir(sceneFolderPath(currentGame, sceneName, "text"), { baseDir: BaseDirectory.AppConfig, recursive: true });
                      await writeTextFile(sceneUnityJsonPath(currentGame, sceneName), JSON.stringify(cleaned, null, 2), {
                        baseDir: BaseDirectory.AppConfig,
                      });
                    } catch (e) {
                      console.error("שגיאה בשמירת טקסטים", e);
                      setUnityJsonError("שגיאה בשמירה. בדוק הרשאות/קבצים ונסה שוב.");
                    } finally {
                      setIsSavingUnityJson(false);
                    }
                  }}
                >
                  שמור טקסטים
                </Button>
              </Stack>

              {unityJsonError && (
                <Typography variant="body2" color="error" sx={{ mt: 1 }}>
                  {unityJsonError}
                </Typography>
              )}

              <Divider sx={{ my: 2 }} />

              {availableImageNumbers.length === 0 && (
                <Typography variant="body2" color="text.secondary">
                  עדיין לא הועלו תמונות לסצנה. העלה תמונות ואז תוכל לבחור מספרי תמונות נכונה/הטעיה.
                </Typography>
              )}

              <Stack spacing={1.5}>
                <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
                  <Typography sx={{ fontWeight: 800 }}>תרחישים</Typography>
                  <Button
                    variant="outlined"
                    size="small"
                    onClick={() =>
                      setLevel6Data({
                        scenarios: [
                          ...level6Data.scenarios,
                          { headline: "", correctImageName: "", decoyImageNames: ["", ""] },
                        ],
                      })
                    }
                  >
                    הוסף תרחיש
                  </Button>
                </Stack>

                {level6Data.scenarios.map((s, idx) => (
                  <Paper key={idx} variant="outlined" sx={{ p: 1.5, borderRadius: 2 }}>
                    <Stack spacing={1}>
                      <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
                        <Typography sx={{ fontWeight: 800 }}>תרחיש {idx + 1}</Typography>
                        <Button
                          variant="text"
                          color="error"
                          size="small"
                          startIcon={<DeleteOutline />}
                          onClick={() => setLevel6Data({ scenarios: level6Data.scenarios.filter((_, i) => i !== idx) })}
                        >
                          מחק
                        </Button>
                      </Stack>

                      <TextField
                        label="headline"
                        value={s.headline}
                        onChange={(e) => {
                          const next = level6Data.scenarios.slice();
                          next[idx] = { ...next[idx], headline: e.target.value };
                          setLevel6Data({ scenarios: next });
                        }}
                        size="small"
                        fullWidth
                      />

                      <Stack direction="row" alignItems="center" gap={1}>
                        <FormControl size="small" sx={{ minWidth: 220, flex: 1 }}>
                          <InputLabel id={`level6-correct-${idx}`}>תמונה נכונה</InputLabel>
                          <Select
                            labelId={`level6-correct-${idx}`}
                            label="תמונה נכונה"
                            value={s.correctImageName}
                            onChange={(e) => {
                              const next = level6Data.scenarios.slice();
                              next[idx] = { ...next[idx], correctImageName: String(e.target.value) };
                              setLevel6Data({ scenarios: next });
                            }}
                          >
                            <MenuItem value="">לא נבחר</MenuItem>
                            {availableImageNumbers.map((n) => (
                              <MenuItem key={n} value={n}>
                                {n}
                              </MenuItem>
                            ))}
                          </Select>
                        </FormControl>

                        {currentGame && (
                          <MediaUploader
                            baseName={sceneName}
                            sceneName={sceneName}
                            currentGame={currentGame}
                            folderType="images"
                            uploadKind="image"
                            extensions={["png", "jpg", "jpeg"]}
                            label="תמונה"
                            tooltip="העלה תמונה חדשה"
                            color="primary"
                            Icon={ImageOutlined}
                            compact
                            onUploadSuccess={(_type, path) => {
                              // Keep the Level6 editor flow: upload -> refresh list -> auto-select
                              loadExisting();
                              const n = extractImageNumberFromPath(path);
                              if (!n) return;
                              setLevel6Data((prev) => {
                                if (!prev) return prev;
                                const scenarios = prev.scenarios.slice();
                                scenarios[idx] = { ...scenarios[idx], correctImageName: n };
                                return { ...prev, scenarios };
                              });
                            }}
                          />
                        )}
                      </Stack>

                      <Divider />

                      <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
                        <Typography sx={{ fontWeight: 700 }} color="text.secondary">
                          תמונות הטעיה
                        </Typography>
                        <Button
                          variant="outlined"
                          size="small"
                          onClick={() => {
                            const next = level6Data.scenarios.slice();
                            next[idx] = { ...next[idx], decoyImageNames: [...next[idx].decoyImageNames, ""] };
                            setLevel6Data({ scenarios: next });
                          }}
                        >
                          הוסף הטעיה
                        </Button>
                      </Stack>

                      <Stack spacing={1}>
                        {s.decoyImageNames.map((name, dIdx) => (
                          <Stack key={dIdx} direction="row" alignItems="center" gap={1}>
                            <FormControl size="small" sx={{ minWidth: 220, flex: 1 }}>
                              <InputLabel id={`level6-decoy-${idx}-${dIdx}`}>תמונת הטעיה {dIdx + 1}</InputLabel>
                              <Select
                                labelId={`level6-decoy-${idx}-${dIdx}`}
                                label={`תמונת הטעיה ${dIdx + 1}`}
                                value={name}
                                onChange={(e) => {
                                  const next = level6Data.scenarios.slice();
                                  const decoys = next[idx].decoyImageNames.slice();
                                  decoys[dIdx] = String(e.target.value);
                                  next[idx] = { ...next[idx], decoyImageNames: decoys };
                                  setLevel6Data({ scenarios: next });
                                }}
                              >
                                <MenuItem value="">לא נבחר</MenuItem>
                                {availableImageNumbers
                                  .filter((n) => n !== s.correctImageName)
                                  .map((n) => (
                                    <MenuItem key={n} value={n}>
                                      {n}
                                    </MenuItem>
                                  ))}
                              </Select>
                            </FormControl>

                            {currentGame && (
                              <MediaUploader
                                baseName={sceneName}
                                sceneName={sceneName}
                                currentGame={currentGame}
                                folderType="images"
                                uploadKind="image"
                                extensions={["png", "jpg", "jpeg"]}
                                label="תמונה"
                                tooltip={`העלה תמונת הטעיה ${dIdx + 1}`}
                                color="primary"
                                Icon={ImageOutlined}
                                compact
                                onUploadSuccess={(_type, path) => {
                                  loadExisting();
                                  const n = extractImageNumberFromPath(path);
                                  if (!n) return;
                                  setLevel6Data((prev) => {
                                    if (!prev) return prev;
                                    const scenarios = prev.scenarios.slice();
                                    const scenario = { ...scenarios[idx] };
                                    const decoys = scenario.decoyImageNames.slice();
                                    decoys[dIdx] = n;
                                    scenario.decoyImageNames = decoys;
                                    scenarios[idx] = scenario;
                                    return { ...prev, scenarios };
                                  });
                                }}
                              />
                            )}

                            <Button
                              variant="text"
                              color="error"
                              size="small"
                              onClick={() => {
                                const next = level6Data.scenarios.slice();
                                const decoys = next[idx].decoyImageNames.filter((_, i) => i !== dIdx);
                                next[idx] = { ...next[idx], decoyImageNames: decoys };
                                setLevel6Data({ scenarios: next });
                              }}
                            >
                              מחק
                            </Button>
                          </Stack>
                        ))}
                      </Stack>
                    </Stack>
                  </Paper>
                ))}

                <Stack direction="row" gap={1}>
                  <Button
                    variant="outlined"
                    size="small"
                    onClick={() => {
                      const template = getUnityJsonTemplate(sceneName);
                      if (template && isLevel6Template(template)) setLevel6Data(template);
                    }}
                  >
                    שחזר ברירת מחדל
                  </Button>
                </Stack>
              </Stack>
            </Paper>
          )}

          {sceneType === 1 && (
            <TextField
              fullWidth
              multiline
              label="תוכן טקסט"
              value={text}
              onChange={(e) => setText(e.target.value)}
              margin="normal"
              InputLabelProps={{ style: { direction: "rtl", textAlign: "right" } }}
              inputProps={{ style: { direction: "rtl", textAlign: "right" } }}
            />
          )}
          {/* uploaders now shown in sections above */}
          {sceneType === 5 && null}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Box display="flex" justifyContent="space-between" width="100%" px={1}>
          <Button onClick={onClose} variant="outlined" size="small" sx={{ borderRadius: 2, textTransform: "none" }}>
            ביטול
          </Button>
          <Button
            onClick={handleSave}
            variant="contained"
            size="small"
            startIcon={<SaveOutlined />}
            sx={{ borderRadius: 2, textTransform: "none" }}
          >
            שמירה
          </Button>
        </Box>
      </DialogActions>
    </Dialog>
    </>
  );
}
