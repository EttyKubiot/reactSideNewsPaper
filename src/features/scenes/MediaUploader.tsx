import { useCallback, useEffect, useMemo, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { appConfigDir, extname, join } from "@tauri-apps/api/path";
import { ask, confirm, open } from "@tauri-apps/plugin-dialog";
import { BaseDirectory, copyFile, mkdir, readDir, stat, writeFile } from "@tauri-apps/plugin-fs";
import { Button, CircularProgress, IconButton, Stack, Tooltip, Typography } from "@mui/material";
import { AddRounded } from "@mui/icons-material";
import { sceneFolderPath } from "../../config/paths";
import { compressImageFromTauriPath } from "../../utils/compressImageFromPath";

type SceneFolderType = "images" | "audio" | "videos";
type UploadKind = "image" | "audio" | "video";

type FfmpegDiagnostic = {
  bundled_candidates: string[];
  found_bundled: string | null;
  path_available: boolean;
  path_version: string | null;
};

export type MediaUploaderProps = {
  baseName: string;
  sceneName: string;
  currentGame: string;
  folderType: SceneFolderType;
  uploadKind: UploadKind;
  extensions: readonly string[];
  label: string;
  tooltip: string;
  color: "primary" | "warning" | "info";
  Icon: React.ElementType;
  onUploadSuccess: (type: "text" | "image" | "audio" | "video", filePath: string) => void;
  compact?: boolean;
};

function escapeRegExp(s: string) {
  return s.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&");
}

function normalizeExtension(ext: string, fallbackWithoutDot: string) {
  const trimmed = (ext || "").trim();
  if (trimmed.length === 0) return `.${fallbackWithoutDot}`;
  return trimmed.startsWith(".") ? trimmed : `.${trimmed}`;
}

function imageOutputForExtension(ext: string): { extension: string; mime: "image/jpeg" | "image/png" } {
  const lower = (ext || "").toLowerCase();
  if (lower === ".png") return { extension: ".png", mime: "image/png" };
  if (lower === ".jpg" || lower === ".jpeg") return { extension: ".jpg", mime: "image/jpeg" };
  return { extension: ".jpg", mime: "image/jpeg" };
}

function videoOutputForExtension(): { extension: string } {
  // Keep Unity-friendly format.
  return { extension: ".mp4" };
}

async function nextAvailableFileName(folder: string, baseName: string, extension: string) {
  const entries = await readDir(folder, { baseDir: BaseDirectory.AppConfig });
  const names = entries.map((e) => e.name || "").filter(Boolean);
  const base = baseName;
  const re = new RegExp(`^${escapeRegExp(base)}_(\\d+)\\.[^.]+$`);
  const indexFromName = (n: string) => {
    const m = n.match(re);
    return m ? parseInt(m[1], 10) : n.startsWith(base + ".") ? 1 : 0;
  };

  let nextIdx = names.reduce((max, n) => Math.max(max, indexFromName(n)), 0) + 1;
  let candidate = `${base}_${nextIdx}${extension}`;
  const nameSet = new Set(names);
  while (nameSet.has(candidate)) {
    nextIdx += 1;
    candidate = `${base}_${nextIdx}${extension}`;
  }
  return candidate;
}

export default function MediaUploader({
  baseName,
  sceneName,
  currentGame,
  folderType,
  uploadKind,
  extensions,
  label,
  tooltip,
  color,
  Icon,
  onUploadSuccess,
  compact,
}: MediaUploaderProps) {
  const [isBusy, setIsBusy] = useState(false);
  const [ffmpegDiag, setFfmpegDiag] = useState<FfmpegDiagnostic | null>(null);

  useEffect(() => {
    const setup = async () => {
      if (!currentGame) return;
      const folder = sceneFolderPath(currentGame, sceneName, folderType);
      await mkdir(folder, { baseDir: BaseDirectory.AppConfig, recursive: true });
    };
    setup();
  }, [currentGame, folderType, sceneName]);

  useEffect(() => {
    if (uploadKind !== "video") {
      setFfmpegDiag(null);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const diag = await invoke<FfmpegDiagnostic>("ffmpeg_diagnostic");
        if (!cancelled) setFfmpegDiag(diag);
      } catch {
        if (!cancelled) setFfmpegDiag({ bundled_candidates: [], found_bundled: null, path_available: false, path_version: null });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [uploadKind]);

  const ffmpegAvailable = useMemo(() => {
    if (!ffmpegDiag) return null;
    return Boolean(ffmpegDiag.found_bundled || ffmpegDiag.path_available);
  }, [ffmpegDiag]);

  const ffmpegTooltip = useMemo(() => {
    if (uploadKind !== "video") return tooltip;
    if (!ffmpegDiag) return `${tooltip} (בודק דחיסה...)`;
    if (ffmpegDiag.found_bundled) return `${tooltip} (דחיסה זמינה: bundled)`;
    if (ffmpegDiag.path_available) return `${tooltip} (דחיסה זמינה: PATH)`;
    return `${tooltip} (דחיסה לא זמינה)`;
  }, [ffmpegDiag, tooltip, uploadKind]);

  const handleUpload = useCallback(async () => {
    if (isBusy) return;
    setIsBusy(true);
    try {
      const selected = await open({
        multiple: false,
        filters: [{ name: label, extensions: [...extensions] }],
      });
      if (!selected) return;
      if (!currentGame) {
        console.error(`❌ currentGame is missing when uploading ${uploadKind}`);
        return;
      }

      const sourcePath = Array.isArray(selected) ? selected[0] : selected;
      const folder = sceneFolderPath(currentGame, sceneName, folderType);

      const rawExt = await extname(sourcePath);
      const normalizedExt = normalizeExtension(rawExt, String(extensions[0] ?? "bin"));

      const { extension: outputVideoExt } = uploadKind === "video" ? videoOutputForExtension() : { extension: normalizedExt };
      const { extension: outputImageExt, mime } =
        uploadKind === "image"
          ? imageOutputForExtension(normalizedExt)
          : { extension: normalizedExt, mime: "image/jpeg" as const };

      let shouldTranscodeVideo = false;
      if (uploadKind === "video") {
        const heavyBytes = 80 * 1024 * 1024;
        let videoBytes: number | undefined;

        try {
          const info = await stat(sourcePath);
          videoBytes = typeof info.size === "number" ? info.size : undefined;
        } catch (e) {
          console.warn("Could not stat selected video file:", e);
        }

        const isHeavyOrUnknown = videoBytes === undefined || videoBytes > heavyBytes;
        if (isHeavyOrUnknown) {
          const sizeLabel =
            videoBytes === undefined ? "(לא הצלחתי לקרוא את הגודל)" : `(${(videoBytes / (1024 * 1024)).toFixed(1)}MB)`;

          shouldTranscodeVideo = await ask(
            `הוידאו שבחרת גדול מאוד ${sizeLabel}. לדחוס אותו אוטומטית לפני שמירה?\n\n(דחיסה ל-MP4 H.264, הקטנה עד 1920px)`,
            { title: "וידאו כבד", kind: "warning" },
          );

          if (!shouldTranscodeVideo) {
            const ok = await confirm(
              `להמשיך בלי דחיסה? זה עלול להכביד על המשחק ביוניטי.`,
              { title: "וידאו כבד", kind: "warning" },
            );
            if (!ok) return;
          }
        }
      }

      const extension =
        uploadKind === "video" ? (shouldTranscodeVideo ? outputVideoExt : normalizedExt) : uploadKind === "image" ? outputImageExt : normalizedExt;

      const fileName = await nextAvailableFileName(folder, baseName, extension);
      const targetPath = `${folder}/${fileName}`;

      if (uploadKind === "video" && shouldTranscodeVideo) {
        try {
          const diag = await invoke<FfmpegDiagnostic>("ffmpeg_diagnostic");
          const available = Boolean(diag.found_bundled || diag.path_available);
          if (!available) {
            const ok = await confirm(
              `דחיסת וידאו לא זמינה כרגע (ffmpeg חסר).\n\nכדי שזה יעבוד בסביבה מקומית: שים ffmpeg.exe ב-src-tauri/resources/ffmpeg/ffmpeg.exe או התקן ffmpeg ל-PATH.\n\nלהמשיך ולהעלות את הוידאו המקורי כמות שהוא?`,
              { title: "דחיסת וידאו", kind: "warning" },
            );
            if (!ok) return;
            throw new Error("ffmpeg not available");
          }

          console.log("⏳ Transcoding video via ffmpeg... This may take a while.");
          const outRel = await invoke<string>("transcode_video_to_app_config", {
            sourcePath,
            destRelPath: targetPath,
            maxWidthOrHeight: 1920,
            crf: 23,
          });

          // keep the old debug logs (helps when diagnosing preview issues)
          const appConfig = await appConfigDir();
          const fullPath = await join(appConfig, outRel);
          const apiPath = convertFileSrc(fullPath);
          console.log(`✅ ${uploadKind} transcoded:`, outRel, "🔗", apiPath);

          onUploadSuccess(uploadKind, outRel);
          return;
        } catch (e) {
          console.warn("Video transcode failed, falling back to original copy:", e);
          // If we reached here, we already asked permission to continue in the "not available" case.
          // Otherwise, ask now.
          if (String(e).includes("ffmpeg not available")) {
            // fall through to copyFile
          } else {
            const ok = await confirm(
              `דחיסת הוידאו נכשלה. להעלות את הוידאו המקורי כמות שהוא?`,
              { title: "דחיסת וידאו", kind: "warning" },
            );
            if (!ok) return;
          }
        }
      }

      if (uploadKind !== "image") {
        await copyFile(sourcePath, targetPath, { toPathBaseDir: BaseDirectory.AppConfig });
      } else {
        // Avoid heavy raw camera images in Unity: downscale + recompress when needed.
        // Strategy: if the selected file is already small, keep it; otherwise, compress.
        let wrote = false;
        try {
          const ONE_MB = 1024 * 1024;
          const info = await stat(sourcePath);
          const bytes = typeof info.size === "number" ? info.size : 0;
          const shouldCompress = bytes >= ONE_MB;

          if (shouldCompress) {
            const compressed = await compressImageFromTauriPath(sourcePath, {
              maxSizeMB: 2,
              maxWidthOrHeight: 2048,
              initialQuality: 0.85,
              fileType: mime,
            });

            const data = new Uint8Array(await compressed.arrayBuffer());
            await writeFile(targetPath, data, { baseDir: BaseDirectory.AppConfig });
            wrote = true;
          }
        } catch (e) {
          console.warn("Image compression failed, falling back to copyFile:", e);
        }

        if (!wrote) {
          await copyFile(sourcePath, targetPath, { toPathBaseDir: BaseDirectory.AppConfig });
        }
      }

      // keep the old debug logs (helps when diagnosing preview issues)
      const appConfig = await appConfigDir();
      const fullPath = await join(appConfig, targetPath);
      const apiPath = convertFileSrc(fullPath);
      console.log(`✅ ${uploadKind} saved:`, targetPath, "🔗", apiPath);

      onUploadSuccess(uploadKind, targetPath);
    } catch (error) {
      console.error(`❌ upload failed (${uploadKind}):`, error);
    } finally {
      setIsBusy(false);
    }
  }, [baseName, currentGame, extensions, folderType, isBusy, label, onUploadSuccess, sceneName, uploadKind]);

  if (compact) {
    return (
      <Tooltip title={ffmpegTooltip} arrow>
        <IconButton
          onClick={handleUpload}
          color={color}
          size="small"
          disabled={isBusy}
          sx={{
            border: 1,
            borderColor: "divider",
            bgcolor: "background.paper",
            "&:hover": { bgcolor: "action.hover" },
          }}
        >
          {isBusy ? <CircularProgress size={16} /> : <AddRounded fontSize="small" />}
        </IconButton>
      </Tooltip>
    );
  }

  return (
    <Stack spacing={1} alignItems="flex-start">
      <Stack direction="row" alignItems="center" gap={1}>
        <Icon color={color} fontSize="small" />
        <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
          {tooltip}
        </Typography>
      </Stack>
      {uploadKind === "video" && (
        <Typography variant="caption" color="text.secondary">
          דחיסת וידאו: {ffmpegAvailable === null ? "בודק..." : ffmpegAvailable ? "זמינה" : "לא זמינה"}
          {ffmpegDiag?.found_bundled ? " (bundled)" : ffmpegDiag?.path_available ? " (PATH)" : ""}
        </Typography>
      )}
      <Button
        onClick={handleUpload}
        variant="outlined"
        size="small"
        startIcon={isBusy ? <CircularProgress size={16} /> : <AddRounded />}
        disabled={isBusy}
        sx={{ borderRadius: 2, textTransform: "none" }}
      >
        בחר {label}
      </Button>
    </Stack>
  );
}
