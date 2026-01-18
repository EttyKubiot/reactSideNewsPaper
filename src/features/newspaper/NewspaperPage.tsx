import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  Divider,
  MenuItem,
  Paper,
  Select,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { BaseDirectory, copyFile, mkdir, readDir, readFile, readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { invoke } from "@tauri-apps/api/core";
import { appConfigDir, join } from "@tauri-apps/api/path";
import { open } from "@tauri-apps/plugin-dialog";
import { useSelector } from "react-redux";
import type { RootState } from "../../store/Store";
import {
  GAMES_DATA_ROOT,
  SCENES_ROOT,
  gameNewspaperDraftsRoot,
  gamePlayerSelectionsPath,
  sceneFolderPath,
} from "../../config/paths";
import { parseJsonlLines } from "./parseJsonl";
import { ensureGameRuntimeFolders } from "../../utils/ensureGameRuntimeFolders";

type DraftItem = {
  id: string;
  sceneName?: string;
  subHeadline: string;
  body: string;
  imageRelPath?: string;
  imageUrl?: string;
};

type NewspaperDraft = {
  id: string;
  createdAtIso: string;
  newspaperName: string;
  issueNumber?: string;
  tagline?: string;
  mainHeadline: string;
  mainText: string;
  styles?: {
    masthead?: HeadingStyle;
    mainHeadline?: HeadingStyle;
    subHeadline?: HeadingStyle;
  };
  items: Array<{
    id: string;
    sceneName?: string;
    subHeadline: string;
    body: string;
    imageRelPath?: string;
  }>;
};

type HeadingStyle = {
  fontFamily: string;
  fontSizePx: number;
  fontWeight: number;
  color: string;
};

type BodyStyle = {
  fontFamily: string;
  fontSizePx: number;
  fontWeight: number;
  color: string;
  lineHeight: number;
};

const FONT_OPTIONS: Array<{ label: string; value: string }> = [
  { label: "מערכת", value: "system-ui" },
  { label: "Segoe UI", value: '"Segoe UI"' },
  { label: "Arial", value: "Arial" },
  { label: "Heebo (Google)", value: '"Heebo"' },
  { label: "Assistant (Google)", value: '"Assistant"' },
  { label: "Rubik (Google)", value: '"Rubik"' },
  { label: "Alef (Google)", value: '"Alef"' },
  { label: "Noto Sans Hebrew (Google)", value: '"Noto Sans Hebrew"' },
  { label: "Roboto (Google)", value: '"Roboto"' },
];

const FONT_WEIGHTS_BY_FAMILY: Record<string, number[]> = {
  // Conservative lists to match commonly available OS/font files.
  // If we later bundle variable fonts, we can expand these.
  ["system-ui"]: [400, 500, 600, 700],
  ['"Segoe UI"']: [300, 400, 600, 700],
  ["Arial"]: [400, 700],
  ['"Heebo"']: [100, 200, 300, 400, 500, 600, 700, 800, 900],
  ['"Assistant"']: [200, 300, 400, 500, 600, 700, 800],
  ['"Rubik"']: [300, 400, 500, 600, 700, 800, 900],
  ['"Alef"']: [400, 700],
  ['"Noto Sans Hebrew"']: [100, 200, 300, 400, 500, 600, 700, 800, 900],
  ["Roboto"]: [100, 300, 400, 500, 700, 900],
};

function allowedWeightsForFont(fontFamily: string): number[] {
  return FONT_WEIGHTS_BY_FAMILY[fontFamily] ?? [300, 400, 500, 600, 700, 800, 900];
}

function normalizeWeight(fontFamily: string, weight: number): number {
  const allowed = allowedWeightsForFont(fontFamily);
  if (allowed.includes(weight)) return weight;
  // Choose nearest allowed weight (or fallback to last)
  let best = allowed[allowed.length - 1] ?? 400;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const w of allowed) {
    const d = Math.abs(w - weight);
    if (d < bestDist) {
      best = w;
      bestDist = d;
    }
  }
  return best;
}

const DEFAULT_STYLES = {
  masthead: { fontFamily: "system-ui", fontSizePx: 44, fontWeight: 900, color: "#111111" } satisfies HeadingStyle,
  mainHeadline: { fontFamily: "system-ui", fontSizePx: 34, fontWeight: 900, color: "#111111" } satisfies HeadingStyle,
  subHeadline: { fontFamily: "system-ui", fontSizePx: 18, fontWeight: 800, color: "#111111" } satisfies HeadingStyle,
  lead: { fontFamily: "system-ui", fontSizePx: 16, fontWeight: 650, color: "#111111", lineHeight: 1.55 } satisfies BodyStyle,
  body: { fontFamily: "system-ui", fontSizePx: 14, fontWeight: 400, color: "#111111", lineHeight: 1.65 } satisfies BodyStyle,
} as const;

const DEFAULT_MAIN_HEADLINE_PLACEHOLDER = "כותרת ראשית";

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

function asString(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}

function asNumber(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

function guessSceneName(obj: Record<string, unknown>): string | undefined {
  return (
    asString(obj.sceneName) ||
    asString(obj.scene) ||
    asString(obj.level) ||
    asString(obj.stage)
  );
}

function guessCaption(obj: Record<string, unknown>): string {
  return (
    asString(obj.caption) ||
    asString(obj.text) ||
    asString(obj.label) ||
    ""
  );
}

function guessBody(obj: Record<string, unknown>): string {
  return asString(obj.body) || asString(obj.paragraph) || asString(obj.content) || "";
}

function guessImageRelPath(gameId: string, obj: Record<string, unknown>): string | undefined {
  const explicit = asString(obj.imageRelPath) || asString(obj.imagePath) || asString(obj.image);
  if (explicit) return explicit;

  const sceneName = guessSceneName(obj);
  const imageFile = asString(obj.imageFile) || asString(obj.fileName) || asString(obj.file);
  if (sceneName && imageFile) {
    return `${sceneFolderPath(gameId, sceneName, "images")}/${imageFile}`;
  }

  return undefined;
}

async function relToUrl(relPath: string): Promise<string> {
  const isAbs = /^[a-zA-Z]:[\\/]/.test(relPath) || relPath.startsWith("\\\\");
  const bytes = await (async () => {
    try {
      return await readFile(relPath, { baseDir: BaseDirectory.AppConfig });
    } catch (e) {
      if (!isAbs) throw e;
      return await readFile(relPath);
    }
  })();
  const ext = getFileExt(relPath);
  const mime =
    ext === "png"
      ? "image/png"
      : ext === "jpg" || ext === "jpeg"
        ? "image/jpeg"
        : ext === "webp"
          ? "image/webp"
          : "application/octet-stream";

  const blob = new Blob([bytes], { type: mime });
  return URL.createObjectURL(blob);
}

function nowId() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function getFileExt(path: string): string {
  const cleaned = path.replace(/\\/g, "/");
  const base = cleaned.split("/").pop() ?? cleaned;
  const idx = base.lastIndexOf(".");
  if (idx === -1) return "png";
  return base.slice(idx + 1).toLowerCase() || "png";
}

function splitToParagraphs(text: string): string[] {
  const normalized = (text ?? "").replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];
  return normalized
    .split(/\n\s*\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
}

function toHebrewNumeral(n: number): string {
  // Uses Hebrew letter numerals with geresh/gershayim.
  // Special cases: 15,16 => ט"ו, ט"ז (avoid י"ה/י"ו).
  const GERESH = "\u05F3"; // ׳
  const GERSHAYIM = "\u05F4"; // ״
  if (!Number.isFinite(n) || n <= 0) return "";

  const onesMap: Record<number, string> = {
    1: "א",
    2: "ב",
    3: "ג",
    4: "ד",
    5: "ה",
    6: "ו",
    7: "ז",
    8: "ח",
    9: "ט",
  };
  const tensMap: Record<number, string> = {
    10: "י",
    20: "כ",
    30: "ל",
    40: "מ",
    50: "נ",
    60: "ס",
    70: "ע",
    80: "פ",
    90: "צ",
  };
  const hundredsMap: Record<number, string> = {
    100: "ק",
    200: "ר",
    300: "ש",
    400: "ת",
  };

  const letters: string[] = [];
  let value = Math.floor(n);

  // Hundreds (including 500-900 as combinations of 400 + ...)
  while (value >= 400) {
    letters.push(hundredsMap[400]);
    value -= 400;
  }
  if (value >= 100) {
    const h = Math.floor(value / 100) * 100;
    if (hundredsMap[h]) {
      letters.push(hundredsMap[h]);
      value -= h;
    }
  }

  // 15/16 special cases
  if (value === 15) {
    letters.push("ט", "ו");
    value = 0;
  } else if (value === 16) {
    letters.push("ט", "ז");
    value = 0;
  }

  // Tens
  if (value >= 10) {
    const t = Math.floor(value / 10) * 10;
    if (tensMap[t]) {
      letters.push(tensMap[t]);
      value -= t;
    }
  }

  // Ones
  if (value > 0 && onesMap[value]) {
    letters.push(onesMap[value]);
  }

  if (letters.length === 0) return "";
  if (letters.length === 1) return `${letters[0]}${GERESH}`;
  return `${letters.slice(0, -1).join("")}${GERSHAYIM}${letters[letters.length - 1]}`;
}

function formatHebrewDate(d: Date): string {
  const fallback = () =>
    d.toLocaleDateString("he-IL", {
      year: "numeric",
      month: "long",
      day: "numeric",
    });

  try {
    const fmt = new Intl.DateTimeFormat("he-IL-u-ca-hebrew", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    });
    const parts = fmt.formatToParts(d);

    const weekday = parts.find((p) => p.type === "weekday")?.value?.trim() ?? "";
    const month = parts.find((p) => p.type === "month")?.value?.trim() ?? "";
    const dayRaw = parts.find((p) => p.type === "day")?.value?.trim() ?? "";
    const yearRaw = parts.find((p) => p.type === "year")?.value?.trim() ?? "";

    const dayNum = Number((dayRaw.match(/\d+/) ?? [""])[0]);
    const yearNum = Number((yearRaw.match(/\d+/) ?? [""])[0]);

    const day = Number.isFinite(dayNum) && dayNum > 0 ? toHebrewNumeral(dayNum) : dayRaw;
    // Hebrew years are typically written without the thousands (e.g., 5786 => תשפ"ו)
    const yearShort = Number.isFinite(yearNum) && yearNum > 0 ? yearNum % 1000 : NaN;
    const year = Number.isFinite(yearShort) && yearShort > 0 ? toHebrewNumeral(yearShort) : yearRaw;

    const monthWithBet = month ? `ב${month}` : "";
    const core = [day, monthWithBet, year].filter(Boolean).join(" ");

    // Prefer "weekday, ..." when weekday exists
    if (weekday && core) return `${weekday}, ${core}`;
    return core || fallback();
  } catch {
    return fallback();
  }
}

function escapeHtml(s: string): string {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function TextParagraphs({ text, className }: { text: string; className: string }) {
  const paragraphs = splitToParagraphs(text);
  if (paragraphs.length === 0) return null;

  return (
    <>
      {paragraphs.map((p, idx) => (
        <p key={idx} className={className}>
          {p}
        </p>
      ))}
    </>
  );
}

export default function NewspaperPage() {
  const currentGame = useSelector((state: RootState) => state.uploads.currentGame);

  const imageUrlCacheRef = useRef<Map<string, string>>(new Map());
  useEffect(() => {
    return () => {
      for (const url of imageUrlCacheRef.current.values()) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
      }
      imageUrlCacheRef.current.clear();
    };
  }, []);

  const resolveImageUrl = useCallback(async (relPath: string): Promise<string> => {
    const cached = imageUrlCacheRef.current.get(relPath);
    if (cached) return cached;
    const url = await relToUrl(relPath);
    imageUrlCacheRef.current.set(relPath, url);
    return url;
  }, []);

  const [rawCount, setRawCount] = useState<number>(0);
  const [items, setItems] = useState<DraftItem[]>([]);
  const [title, setTitle] = useState<string>("");
  const [mainHeadline, setMainHeadline] = useState<string>("");
  const [mainText, setMainText] = useState<string>("");

  const [issueNumber, setIssueNumber] = useState<string>("1");
  const [tagline, setTagline] = useState<string>("");
  const hebrewDateText = useMemo(() => formatHebrewDate(new Date()), []);

  const [mastheadStyle, setMastheadStyle] = useState<HeadingStyle>(DEFAULT_STYLES.masthead);
  const [mainHeadlineStyle, setMainHeadlineStyle] = useState<HeadingStyle>(DEFAULT_STYLES.mainHeadline);
  const [subHeadlineStyle, setSubHeadlineStyle] = useState<HeadingStyle>(DEFAULT_STYLES.subHeadline);
  const [leadStyle, setLeadStyle] = useState<BodyStyle>(DEFAULT_STYLES.lead);
  const [bodyStyle, setBodyStyle] = useState<BodyStyle>(DEFAULT_STYLES.body);
  const [error, setError] = useState<string>("");
  const [info, setInfo] = useState<string>("");

  const [repaginateTick, setRepaginateTick] = useState(0);

  const [activeTextTarget, setActiveTextTarget] = useState<
    "masthead" | "lead" | "subHeadline" | "body"
  >("lead");

  const [draftFiles, setDraftFiles] = useState<string[]>([]);
  const [activeDraftFile, setActiveDraftFile] = useState<string>("");

  // Keep weights valid for the chosen font families (prevents confusing "800/900" that have no effect).
  useEffect(() => {
    setMastheadStyle((p) => {
      const w = normalizeWeight(p.fontFamily, p.fontWeight);
      return w === p.fontWeight ? p : { ...p, fontWeight: w };
    });
  }, [mastheadStyle.fontFamily]);

  useEffect(() => {
    setMainHeadlineStyle((p) => {
      const w = normalizeWeight(p.fontFamily, p.fontWeight);
      return w === p.fontWeight ? p : { ...p, fontWeight: w };
    });
  }, [mainHeadlineStyle.fontFamily]);

  useEffect(() => {
    setSubHeadlineStyle((p) => {
      const w = normalizeWeight(p.fontFamily, p.fontWeight);
      return w === p.fontWeight ? p : { ...p, fontWeight: w };
    });
  }, [subHeadlineStyle.fontFamily]);

  useEffect(() => {
    setLeadStyle((p) => {
      const w = normalizeWeight(p.fontFamily, p.fontWeight);
      return w === p.fontWeight ? p : { ...p, fontWeight: w };
    });
  }, [leadStyle.fontFamily]);

  useEffect(() => {
    setBodyStyle((p) => {
      const w = normalizeWeight(p.fontFamily, p.fontWeight);
      return w === p.fontWeight ? p : { ...p, fontWeight: w };
    });
  }, [bodyStyle.fontFamily]);

  const measureRootRef = useRef<HTMLDivElement | null>(null);
  const pageRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [activePageIndex, setActivePageIndex] = useState(0);
  const [measureReady, setMeasureReady] = useState(false);
  const repaginateRafRef = useRef<number | null>(null);

  type PageLayout = {
    pageIndex: number;
    right: DraftItem[];
    left: DraftItem[];
    remainingRightPx: number;
    remainingLeftPx: number;
  };

  const [pages, setPages] = useState<PageLayout[]>([]);

  const MM_TO_PX = 96 / 25.4;
  const PAGE_W_MM = 210;
  const PAGE_H_MM = 297;
  const PAGE_W_PX = PAGE_W_MM * MM_TO_PX;
  const PAGE_H_PX = PAGE_H_MM * MM_TO_PX;
  // More newspaper-like margins/gutters. Keep these in sync with CSS below.
  const PAGE_PADDING_MM = 14;
  const COL_GAP_MM = 6;
  const ARTICLE_GAP_MM = 3;

  const PAGE_PADDING_PX = PAGE_PADDING_MM * MM_TO_PX;
  const COL_GAP_PX = COL_GAP_MM * MM_TO_PX;
  const ARTICLE_GAP_PX = ARTICLE_GAP_MM * MM_TO_PX;
  const PHOTO_MAX_H_PX = 220;

  const applyCssVarsToEl = useCallback(
    (el: HTMLElement) => {
      el.style.setProperty("--masthead-font", mastheadStyle.fontFamily);
      el.style.setProperty("--masthead-size", `${mastheadStyle.fontSizePx}px`);
      el.style.setProperty("--masthead-weight", String(mastheadStyle.fontWeight));
      el.style.setProperty("--masthead-color", mastheadStyle.color);

      el.style.setProperty("--main-headline-font", mainHeadlineStyle.fontFamily);
      el.style.setProperty("--main-headline-size", `${mainHeadlineStyle.fontSizePx}px`);
      el.style.setProperty("--main-headline-weight", String(mainHeadlineStyle.fontWeight));
      el.style.setProperty("--main-headline-color", mainHeadlineStyle.color);

      el.style.setProperty("--subhead-font", subHeadlineStyle.fontFamily);
      el.style.setProperty("--subhead-size", `${subHeadlineStyle.fontSizePx}px`);
      el.style.setProperty("--subhead-weight", String(subHeadlineStyle.fontWeight));
      el.style.setProperty("--subhead-color", subHeadlineStyle.color);

      el.style.setProperty("--lead-font", leadStyle.fontFamily);
      el.style.setProperty("--lead-size", `${leadStyle.fontSizePx}px`);
      el.style.setProperty("--lead-weight", String(leadStyle.fontWeight));
      el.style.setProperty("--lead-color", leadStyle.color);
      el.style.setProperty("--lead-line", String(leadStyle.lineHeight));

      el.style.setProperty("--body-font", bodyStyle.fontFamily);
      el.style.setProperty("--body-size", `${bodyStyle.fontSizePx}px`);
      el.style.setProperty("--body-weight", String(bodyStyle.fontWeight));
      el.style.setProperty("--body-color", bodyStyle.color);
      el.style.setProperty("--body-line", String(bodyStyle.lineHeight));
    },
    [bodyStyle, leadStyle, mainHeadlineStyle, mastheadStyle, subHeadlineStyle]
  );

  const paginateArticles = useCallback(() => {
    const host = measureRootRef.current;
    const allArticles = items.slice(1);

    if (!host) return;

    // Prepare hidden measurement host
    host.innerHTML = "";
    host.style.width = `${PAGE_W_PX}px`;
    host.style.padding = `${PAGE_PADDING_PX}px`;
    applyCssVarsToEl(host);

    const innerW = PAGE_W_PX - PAGE_PADDING_PX * 2;
    const colW = (innerW - COL_GAP_PX) / 2;

    const measureHeight = (html: string, widthPx: number) => {
      const el = document.createElement("div");
      el.style.width = `${widthPx}px`;
      el.innerHTML = html;
      host.appendChild(el);
      const h = el.getBoundingClientRect().height;
      host.removeChild(el);
      return h;
    };

    const firstHeaderH = measureHeight(
      `<div class="masthead">
        <div class="masthead-name">${escapeHtml(title || "")}</div>
        <div class="masthead-meta">
          <span>${escapeHtml(hebrewDateText)}</span>
          <span class="dot">•</span>
          <span>גיליון ${escapeHtml(issueNumber || "1")}</span>
          ${tagline?.trim() ? `<span class="dot">•</span><span class="masthead-slogan">${escapeHtml(tagline.trim())}</span>` : ""}
        </div>
      </div>`,
      innerW
    );

    const otherHeaderH = measureHeight(
      `<div class="page-header"><div class="page-title">${escapeHtml(title || "")}</div><div class="page-meta">עמוד 2</div></div>`,
      innerW
    );

    const mainStoryH = measureHeight(
      `<div class="main-story"><div class="main-story-inner">
        ${items[0]?.imageUrl ? `<div class="photo-placeholder"></div>` : ""}
        <p class="subhead">${escapeHtml(items[0]?.subHeadline || "")}</p>
        <p class="lead">${escapeHtml(splitToParagraphs(mainText).join("\n\n") || "")}</p>
      </div></div>`,
      innerW
    );

    const pageInnerH = PAGE_H_PX - PAGE_PADDING_PX * 2;
    const firstPageColumnsH = Math.max(80, pageInnerH - firstHeaderH - mainStoryH - 12);
    const otherPageColumnsH = Math.max(80, pageInnerH - otherHeaderH - 12);

    const measureArticle = (it: DraftItem) => {
      const sub = escapeHtml(it.subHeadline || "");
      const body = splitToParagraphs(it.body)
        .map((p) => `<p class="body">${escapeHtml(p)}</p>`)
        .join("");
      const img = it.imageUrl ? `<div class="photo-placeholder"></div>` : "";
      return measureHeight(
        `<div class="article">${img}<p class="subhead">${sub}</p>${body}</div>`,
        colW
      );
    };

    const out: PageLayout[] = [];
    let pageIndex = 0;
    let colH = firstPageColumnsH;
    let usedRight = 0;
    let usedLeft = 0;
    let right: DraftItem[] = [];
    let left: DraftItem[] = [];

    const pushPage = () => {
      out.push({
        pageIndex,
        right,
        left,
        remainingRightPx: Math.max(0, colH - usedRight),
        remainingLeftPx: Math.max(0, colH - usedLeft),
      });
      pageIndex += 1;
      colH = otherPageColumnsH;
      usedRight = 0;
      usedLeft = 0;
      right = [];
      left = [];
    };

    for (const it of allArticles) {
      const h = measureArticle(it) + ARTICLE_GAP_PX;

      // Fill right column first (RTL)
      if (usedRight + h <= colH) {
        right.push(it);
        usedRight += h;
        continue;
      }

      if (usedLeft + h <= colH) {
        left.push(it);
        usedLeft += h;
        continue;
      }

      // New page
      pushPage();
      // Place on new page (right col)
      if (h <= colH) {
        right.push(it);
        usedRight += h;
      } else {
        // If an article is taller than a column, still place it to avoid infinite loops.
        right.push(it);
        usedRight = colH;
      }
    }

    // Always have at least one page (even if there are no articles)
    out.push({
      pageIndex,
      right,
      left,
      remainingRightPx: Math.max(0, colH - usedRight),
      remainingLeftPx: Math.max(0, colH - usedLeft),
    });

    setPages(out);
  }, [applyCssVarsToEl, hebrewDateText, issueNumber, items, mainHeadline, mainText, tagline, title]);

  const schedulePaginate = useCallback(() => {
    if (repaginateRafRef.current != null) {
      cancelAnimationFrame(repaginateRafRef.current);
    }
    repaginateRafRef.current = requestAnimationFrame(() => {
      repaginateRafRef.current = null;
      paginateArticles();
    });
  }, [paginateArticles]);

  const setMeasureEl = useCallback(
    (el: HTMLDivElement | null) => {
      measureRootRef.current = el;
      setMeasureReady(!!el);
    },
    []
  );

  useEffect(() => {
    if (!measureReady) return;
    paginateArticles();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measureReady]);

  useEffect(() => {
    if (!measureReady) return;
    schedulePaginate();
  }, [measureReady, schedulePaginate, title, issueNumber, tagline, mainHeadline, mainText, items.length, mastheadStyle, mainHeadlineStyle, subHeadlineStyle, leadStyle, bodyStyle]);

  useEffect(() => {
    if (!measureReady) return;
    schedulePaginate();
  }, [measureReady, repaginateTick, schedulePaginate]);

  useEffect(() => {
    if (!measureReady) return;
    let raf = 0;
    const onResize = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => schedulePaginate());
    };
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
    };
  }, [measureReady, schedulePaginate]);

  useEffect(() => {
    // Keep active page index in range
    setActivePageIndex((p) => clamp(p, 0, Math.max(0, pages.length - 1)));
  }, [pages.length]);

  const scrollToPage = useCallback(
    (idx: number) => {
      const next = clamp(idx, 0, Math.max(0, pages.length - 1));
      const el = pageRefs.current[next];
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      setActivePageIndex(next);
    },
    [pages.length]
  );

  useEffect(() => {
    if (pages.length <= 1) return;
    const els = pageRefs.current.filter(Boolean) as HTMLDivElement[];
    if (els.length === 0) return;

    const io = new IntersectionObserver(
      (entries) => {
        // Choose the page with the highest visibility ratio
        let best: { idx: number; ratio: number } | null = null;
        for (const e of entries) {
          const idx = Number((e.target as HTMLElement).dataset.pageIndex ?? "0");
          const ratio = e.intersectionRatio;
          if (!best || ratio > best.ratio) best = { idx, ratio };
        }
        if (best && best.ratio > 0.2) setActivePageIndex(best.idx);
      },
      { threshold: [0.2, 0.4, 0.6, 0.8] }
    );

    for (const el of els) io.observe(el);
    return () => io.disconnect();
  }, [pages.length]);

  const selectionsPath = useMemo(() => {
    if (!currentGame) return "";
    return gamePlayerSelectionsPath(currentGame);
  }, [currentGame]);

  const draftsRoot = useMemo(() => {
    if (!currentGame) return "";
    return gameNewspaperDraftsRoot(currentGame);
  }, [currentGame]);

  const refreshDraftList = useCallback(async () => {
    if (!currentGame) return;
    try {
      const entries = await readDir(draftsRoot, { baseDir: BaseDirectory.AppConfig });
      const files = entries
        .filter((e) => !e.isDirectory && e.name)
        .map((e) => String(e.name))
        .filter((n) => n.toLowerCase().endsWith(".json"))
        .sort()
        .reverse();
      setDraftFiles(files);
    } catch {
      setDraftFiles([]);
    }
  }, [currentGame, draftsRoot]);


  const loadSelections = useCallback(async () => {
    if (!currentGame) {
      setError("בחר משחק כדי לטעון דאטה");
      setItems([]);
      return;
    }

    setError("");
    setInfo("");

    try {
      const raw = await readTextFile(selectionsPath, { baseDir: BaseDirectory.AppConfig });
      const parsed = parseJsonlLines(raw);
      setRawCount(parsed.length);

      const mapped = parsed
        .map((v, idx) => {
          if (!v || typeof v !== "object") return null;
          const obj = v as Record<string, unknown>;

          const sceneName = guessSceneName(obj);
          const subHeadline = guessCaption(obj);
          const body = guessBody(obj);
          const imageRelPath = guessImageRelPath(currentGame, obj);
          const ts = asNumber(obj.ts) || asNumber(obj.timestamp);

          const item: DraftItem = {
            id: `${ts ?? idx}`,
            sceneName,
            subHeadline,
            body,
            imageRelPath,
          };

          return { item, ts: ts ?? idx };
        })
        .filter((x): x is { item: DraftItem; ts: number } => !!x);

      // Use the last 12 events by default (easy newspaper size)
      // Sort-by-ts avoids cases where Unity wrote lines out of order.
      const sortedByTs = [...mapped].sort((a, b) => a.ts - b.ts);
      const last12 = sortedByTs.slice(-12).map((x) => x.item);

      // Main story = newest item (by ts). Remaining items become regular articles.
      const mainSource = last12[last12.length - 1];
      const articlesSource = last12.slice(0, -1);

      const combinedItems: DraftItem[] = mainSource ? [mainSource, ...articlesSource] : [];

      // Resolve image URLs in parallel
      const withUrls = await Promise.all(
        combinedItems.map(async (it) => {
          if (!it.imageRelPath) return it;
          try {
            const url = await resolveImageUrl(it.imageRelPath);
            return { ...it, imageUrl: url };
          } catch {
            return it;
          }
        })
      );

      setItems(withUrls);
      if (!title) setTitle("העיתון של היום");
      setIssueNumber((p) => (p ? p : "1"));

      // Put the main story caption into the main headline (unless user already edited the headline).
      const mainCaption = mainSource?.subHeadline?.trim() ?? "";
      const shouldAutoSetHeadline = !mainHeadline || mainHeadline.trim() === "" || mainHeadline.trim() === DEFAULT_MAIN_HEADLINE_PLACEHOLDER;
      if (shouldAutoSetHeadline) {
        setMainHeadline(mainCaption || DEFAULT_MAIN_HEADLINE_PLACEHOLDER);
      }

      if (!mainText) {
        const first = withUrls[0];
        const combined = [first?.body].filter(Boolean).join("\n").trim();
        setMainText(combined || "כאן יופיע טקסט הכתבה הראשית. אפשר לערוך לפני הדפסה.");
      }

      // Debug/helpful info: show where we loaded from and newest ts.
      try {
        const base = await appConfigDir();
        const abs = await join(base, selectionsPath);
        const newestTs = sortedByTs[sortedByTs.length - 1]?.ts;
        setInfo(
          `נטענו בחירות שחקנים (${parsed.length}) מ: ${abs}${newestTs != null ? ` | newest ts: ${newestTs}` : ""}`
        );
      } catch {
        setInfo("נטענו בחירות שחקנים והופקה טיוטה ראשונית");
      }
    } catch (e) {
      console.warn(e);
      setError("לא הצלחתי לקרוא את selections.jsonl (בדוק שהתיקייה קיימת ושנשמר דאטה במהלך המשחק)");
      setItems([]);
      setRawCount(0);
    }
  }, [currentGame, mainHeadline, mainText, selectionsPath, title]);

  const newspaperStyleVars = useMemo(
    () =>
      ({
        ["--masthead-font" as never]: mastheadStyle.fontFamily,
        ["--masthead-size" as never]: `${mastheadStyle.fontSizePx}px`,
        ["--masthead-weight" as never]: String(mastheadStyle.fontWeight),
        ["--masthead-color" as never]: mastheadStyle.color,

        ["--main-headline-font" as never]: mainHeadlineStyle.fontFamily,
        ["--main-headline-size" as never]: `${mainHeadlineStyle.fontSizePx}px`,
        ["--main-headline-weight" as never]: String(mainHeadlineStyle.fontWeight),
        ["--main-headline-color" as never]: mainHeadlineStyle.color,

        ["--subhead-font" as never]: subHeadlineStyle.fontFamily,
        ["--subhead-size" as never]: `${subHeadlineStyle.fontSizePx}px`,
        ["--subhead-weight" as never]: String(subHeadlineStyle.fontWeight),
        ["--subhead-color" as never]: subHeadlineStyle.color,

        ["--lead-font" as never]: leadStyle.fontFamily,
        ["--lead-size" as never]: `${leadStyle.fontSizePx}px`,
        ["--lead-weight" as never]: String(leadStyle.fontWeight),
        ["--lead-color" as never]: leadStyle.color,
        ["--lead-line" as never]: String(leadStyle.lineHeight),

        ["--body-font" as never]: bodyStyle.fontFamily,
        ["--body-size" as never]: `${bodyStyle.fontSizePx}px`,
        ["--body-weight" as never]: String(bodyStyle.fontWeight),
        ["--body-color" as never]: bodyStyle.color,
        ["--body-line" as never]: String(bodyStyle.lineHeight),
      }) as React.CSSProperties,
    [bodyStyle, leadStyle, mainHeadlineStyle, mastheadStyle, subHeadlineStyle]
  );

  const createMockRuntimeData = useCallback(async () => {
    if (!currentGame) return;
    setError("");
    setInfo("");

    try {
      await ensureGameRuntimeFolders(currentGame);

      const scenesRoot = `${GAMES_DATA_ROOT}/${currentGame}/${SCENES_ROOT}`;
      let sceneNames: string[] = [];
      try {
        const entries = await readDir(scenesRoot, { baseDir: BaseDirectory.AppConfig });
        sceneNames = entries
          .filter((e) => e.isDirectory && e.name)
          .map((e) => String(e.name))
          .sort();
      } catch {
        sceneNames = [];
      }

      let pickScenes = sceneNames.filter((n) => /^Level\d+$/i.test(n)).slice(0, 6);
      if (pickScenes.length === 0) {
        pickScenes = ["Level1", "Level2", "Level3", "Level4", "Level5", "Level6"];
      }

      // Collect any available images from any scene (so mock data can show images even
      // if some scenes are missing image files).
      const globalImages: string[] = [];
      for (const sceneName of sceneNames) {
        try {
          const imgEntries = await readDir(sceneFolderPath(currentGame, sceneName, "images"), { baseDir: BaseDirectory.AppConfig });
          const files = imgEntries
            .filter((e) => !e.isDirectory && e.name)
            .map((e) => String(e.name))
            .filter((n) => /\.(png|jpe?g)$/i.test(n));
          for (const f of files) {
            globalImages.push(`${sceneFolderPath(currentGame, sceneName, "images")}/${f}`);
          }
        } catch {
          // ignore
        }
      }
      const now = Date.now();

      const lines: string[] = [];
      for (let i = 0; i < pickScenes.length; i++) {
        const sceneName = pickScenes[i];
        await mkdir(sceneFolderPath(currentGame, sceneName, "images"), { baseDir: BaseDirectory.AppConfig, recursive: true });

        let imageRelPath: string | undefined;
        try {
          const imgEntries = await readDir(sceneFolderPath(currentGame, sceneName, "images"), { baseDir: BaseDirectory.AppConfig });
          const files = imgEntries
            .filter((e) => !e.isDirectory && e.name)
            .map((e) => String(e.name))
            .filter((n) => /\.(png|jpe?g)$/i.test(n));
          const existing = files[0];
          if (existing) {
            imageRelPath = `${sceneFolderPath(currentGame, sceneName, "images")}/${existing}`;
          }
        } catch {
          imageRelPath = undefined;
        }

        // If this scene has no images, copy one from anywhere we can find.
        if (!imageRelPath && globalImages.length > 0) {
          const src = globalImages[i % globalImages.length];
          const ext = getFileExt(src);
          const dest = `${sceneFolderPath(currentGame, sceneName, "images")}/${crypto.randomUUID()}.${ext}`;
          try {
            await copyFile(src, dest, {
              fromPathBaseDir: BaseDirectory.AppConfig,
              toPathBaseDir: BaseDirectory.AppConfig,
            });
            imageRelPath = dest;
          } catch {
            // ignore
          }
        }

        const obj: Record<string, unknown> = {
          ts: now + i * 1000,
          sceneName,
          caption: "כותרת משנה",
          body: "פסקת תוכן לדוגמה. כאן אפשר לשים טקסט קצר שמדמה כתבה בעיתון.",
        };
        if (imageRelPath) obj.imageRelPath = imageRelPath;

        lines.push(JSON.stringify(obj));
      }

      if (lines.length === 0) {
        // Fallback if no scenes exist yet
        lines.push(
          JSON.stringify({ ts: now, sceneName: "Level0", caption: "כותרת משנה לדוגמה", body: "פסקת תוכן לדוגמה (אין סצנות קיימות עדיין)" })
        );
      }

      await writeTextFile(selectionsPath, `${lines.join("\n")}\n`, { baseDir: BaseDirectory.AppConfig });
      setInfo("נוצר דאטה דמה מחדש (selections.jsonl)");
      await loadSelections();
    } catch (e) {
      console.warn(e);
      setError("שגיאה ביצירת דאטה דמה");
    }
  }, [currentGame, loadSelections, selectionsPath]);

  const loadDraft = useCallback(
    async (fileName: string) => {
      if (!currentGame || !fileName) return;
      setError("");
      setInfo("");
      try {
        const raw = await readTextFile(`${draftsRoot}/${fileName}`, { baseDir: BaseDirectory.AppConfig });
        const parsed = JSON.parse(raw) as NewspaperDraft;

        setTitle(parsed.newspaperName ?? "");
        setIssueNumber(parsed.issueNumber ?? "1");
        setTagline(parsed.tagline ?? "");
        setMainHeadline(parsed.mainHeadline ?? "");
        setMainText(parsed.mainText ?? "");

        setMastheadStyle(parsed.styles?.masthead ?? DEFAULT_STYLES.masthead);
        setMainHeadlineStyle(parsed.styles?.mainHeadline ?? DEFAULT_STYLES.mainHeadline);
        setSubHeadlineStyle(parsed.styles?.subHeadline ?? DEFAULT_STYLES.subHeadline);

        // Backward-compatible defaults (older drafts won't have these)
        setLeadStyle(DEFAULT_STYLES.lead);
        setBodyStyle(DEFAULT_STYLES.body);

        const enriched = await Promise.all(
          (parsed.items ?? []).map(async (it) => {
            const item: DraftItem = {
              id: String(it.id ?? crypto.randomUUID()),
              sceneName: it.sceneName,
              subHeadline: it.subHeadline ?? "",
              body: it.body ?? "",
              imageRelPath: it.imageRelPath,
            };
            if (item.imageRelPath) {
              try {
                item.imageUrl = await resolveImageUrl(item.imageRelPath);
              } catch {
                // ignore
              }
            }
            return item;
          })
        );

        setItems(enriched);
        setActiveDraftFile(fileName);
        setInfo(`נטענה טיוטה: ${fileName}`);
      } catch (e) {
        console.warn(e);
        setError("שגיאה בטעינת טיוטה");
      }
    },
    [currentGame, draftsRoot]
  );

  const saveDraft = useCallback(async () => {
    if (!currentGame) return;
    setError("");
    setInfo("");

    try {
      await mkdir(draftsRoot, { baseDir: BaseDirectory.AppConfig, recursive: true });

      const draft: NewspaperDraft = {
        id: nowId(),
        createdAtIso: new Date().toISOString(),
        newspaperName: title || "עיתון",
        issueNumber: issueNumber || "1",
        tagline: tagline || "",
        mainHeadline: mainHeadline || "כותרת ראשית",
        mainText: mainText || "",
        styles: {
          masthead: mastheadStyle,
          mainHeadline: mainHeadlineStyle,
          subHeadline: subHeadlineStyle,
        },
        items: items.map((it) => ({
          id: it.id,
          sceneName: it.sceneName,
          subHeadline: it.subHeadline,
          body: it.body,
          imageRelPath: it.imageRelPath,
        })),
      };

      const fileName = `draft_${draft.id}.json`;
      await writeTextFile(`${draftsRoot}/${fileName}`, JSON.stringify(draft, null, 2), {
        baseDir: BaseDirectory.AppConfig,
      });

      setActiveDraftFile(fileName);
      await refreshDraftList();
      setInfo(`הטיוטה נשמרה: ${fileName}`);
    } catch (e) {
      console.warn(e);
      setError("שגיאה בשמירת טיוטה");
    }
  }, [currentGame, draftsRoot, issueNumber, items, mainHeadline, mainHeadlineStyle, mainText, mastheadStyle, refreshDraftList, subHeadlineStyle, tagline, title]);

  const onPrint = useCallback(() => {
    window.print();
  }, []);

  const replaceImageForItem = useCallback(
    async (itemId: string) => {
      if (!currentGame) return;

      const picked = await open({
        title: "בחר תמונה",
        multiple: false,
        directory: false,
        filters: [{ name: "Image", extensions: ["png", "jpg", "jpeg"] }],
      });

      if (!picked || Array.isArray(picked)) return;

      const ext = getFileExt(picked);
      const fileName = `${crypto.randomUUID()}.${ext}`;

      const assetsDir = `${draftsRoot}/assets`;
      const destRelPath = `${assetsDir}/${fileName}`;

      try {
        await mkdir(assetsDir, { baseDir: BaseDirectory.AppConfig, recursive: true });
        const rel = await invoke<string>("copy_file_to_app_config", {
          sourcePath: picked,
          destRelPath,
        });

        const url = await resolveImageUrl(rel);
        setItems((prev) => prev.map((p) => (p.id === itemId ? { ...p, imageRelPath: rel, imageUrl: url } : p)));
      } catch (e) {
        console.warn(e);
        setError("שגיאה בהחלפת תמונה");
      }
    },
    [currentGame, draftsRoot, resolveImageUrl]
  );

  const clearImageForItem = useCallback((itemId: string) => {
    setItems((prev) => prev.map((p) => (p.id === itemId ? { ...p, imageRelPath: undefined, imageUrl: undefined } : p)));
  }, []);

  const moveArticle = useCallback((itemId: string, dir: -1 | 1) => {
    setItems((prev) => {
      if (prev.length <= 2) return prev;
      const idx = prev.findIndex((p) => p.id === itemId);
      if (idx < 1) return prev; // keep main story at index 0
      const next = idx + dir;
      if (next < 1 || next >= prev.length) return prev;
      const copy = [...prev];
      const tmp = copy[idx];
      copy[idx] = copy[next];
      copy[next] = tmp;
      return copy;
    });
    setRepaginateTick((t) => t + 1);
  }, []);

  const addArticle = useCallback(
    async () => {
      // Requires an existing draft (items[0] is the main story).
      if (items.length === 0) return;

      const id = crypto.randomUUID();
      const newItem: DraftItem = {
        id,
        sceneName: "Manual",
        subHeadline: "כותרת משנה",
        body: "גוף כתבה חדש. אפשר לערוך כאן את התוכן.",
      };

      setItems((prev) => {
        if (prev.length === 0) return prev;
        return [prev[0], ...prev.slice(1), newItem];
      });

      setRepaginateTick((t) => t + 1);

      // Prompt for an image right away; canceling is OK.
      await replaceImageForItem(id);
    },
    [items.length, replaceImageForItem]
  );

  useEffect(() => {
    refreshDraftList().catch(() => undefined);
  }, [refreshDraftList]);

  return (
    <Box display="flex" justifyContent="center" padding={{ xs: 2, md: 3 }}>
      <Box width="100%" maxWidth="1200px">
        <style>{`
          @media print {
            .no-print { display: none !important; }
            .print-only { display: block !important; }
            body { background: white !important; }
            .newspaper-shell { box-shadow: none !important; border: none !important; }
            /* Use explicit inner padding on the page itself for consistent, WYSIWYG margins */
            @page { size: A4; margin: 0; }
            .newspaper-shell { padding: 0 !important; }

            .page {
              box-shadow: none !important;
              border: none !important;
              margin: 0 !important;
              break-after: page;
              page-break-after: always;
            }
          }

          .print-only { display: block; }

          .selectable { cursor: pointer; }
          .selected {
            outline: 2px solid rgba(30, 41, 91, 0.55);
            outline-offset: 3px;
            border-radius: 6px;
          }

          .floating-style-panel {
            position: fixed;
            right: 16px;
            left: auto;
            bottom: 16px;
            z-index: 1300;
            width: min(560px, calc(100vw - 32px));
          }

          .main-story-inner,
          .article {
            position: relative;
          }

          .media-toolbar {
            position: static;
            z-index: 5;
            display: flex;
            gap: 6px;
            padding: 6px;
            border-radius: 10px;
            background: rgba(255,255,255,0.92);
            border: 1px solid rgba(0,0,0,0.10);
            box-shadow: 0 10px 24px rgba(0,0,0,0.10);
            margin-bottom: 8px;
          }

          /* RTL: prefer right side when available */
          .newspaper .media-toolbar {
            justify-content: flex-end;
          }

          .screen-preview {
            margin-top: 12px;
            padding: 12px;
            border: 1px dashed rgba(0,0,0,0.22);
            border-radius: 10px;
            background: rgba(0,0,0,0.02);
          }

          .screen-preview .photo {
            max-height: 260px;
            object-fit: cover;
          }

          .newspaper-shell {
            background: #fff;
            border: 1px solid rgba(0,0,0,0.08);
          }

          .newspaper {
            direction: rtl;
            font-family: system-ui, -apple-system, "Segoe UI", Roboto, Arial, "Noto Sans Hebrew", "Noto Sans", sans-serif;
            color: #111;
          }

          .measure-root {
            position: absolute;
            left: -99999px;
            top: 0;
            visibility: hidden;
            pointer-events: none;
          }

          .pages {
            display: flex;
            flex-direction: column;
            gap: 16px;
          }

          .page {
            width: 210mm;
            height: 297mm;
            margin: 0 auto;
            background: white;
            border: 1px solid rgba(0,0,0,0.10);
            box-shadow: 0 8px 30px rgba(0,0,0,0.10);
            border-radius: 10px;
            overflow: hidden;
          }

          .page-inner {
            height: 100%;
            padding: ${PAGE_PADDING_MM}mm;
            display: flex;
            flex-direction: column;
            gap: 10px;
          }

          .page-header {
            display: flex;
            justify-content: space-between;
            align-items: baseline;
            gap: 10px;
            border-bottom: 1px solid rgba(0,0,0,0.16);
            padding-bottom: 6px;
          }

          .page-title {
            font-weight: 900;
            letter-spacing: 0.3px;
          }

          .page-meta {
            font-size: 12px;
            color: rgba(0,0,0,0.65);
          }

          .page-space {
            font-size: 12px;
            color: rgba(0,0,0,0.65);
          }

          .page-columns {
            flex: 1;
            min-height: 0;
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: ${COL_GAP_MM}mm;
            align-items: start;
          }

          .col {
            min-height: 0;
            overflow: hidden;
            display: flex;
            flex-direction: column;
            gap: 10px;
          }

          .photo-placeholder {
            width: 100%;
            height: 220px;
            border-radius: 6px;
            border: 1px solid rgba(0,0,0,0.12);
            background: linear-gradient(135deg, rgba(0,0,0,0.04), rgba(0,0,0,0.02));
            margin-bottom: 8px;
          }

          .masthead {
            text-align: center;
            border-bottom: 2px solid #111;
            padding-bottom: 6mm;
            margin-bottom: 6mm;
          }

          .masthead-name {
            font-family: var(--masthead-font, system-ui);
            font-size: clamp(40px, 7.2vw, var(--masthead-size, 64px));
            font-weight: var(--masthead-weight, 900);
            color: var(--masthead-color, #111);
            line-height: 1.02;
            letter-spacing: 0.6px;
            margin: 0;
          }

          .masthead-meta {
            margin-top: 6px;
            display: flex;
            justify-content: center;
            align-items: baseline;
            gap: 10px;
            flex-wrap: wrap;
            font-size: 13px;
            color: rgba(0,0,0,0.72);
          }

          .masthead-meta .dot {
            color: rgba(0,0,0,0.38);
          }

          .masthead-slogan {
            font-weight: 650;
            color: rgba(0,0,0,0.78);
          }

          .grid {
            display: block;
          }

          .main-story {
            border-bottom: 1px solid rgba(0,0,0,0.25);
            padding-bottom: 16px;
            break-inside: avoid;
            page-break-inside: avoid;
          }

          .main-story-inner {
            display: block;
          }

          .headline {
            font-family: var(--main-headline-font, system-ui);
            font-size: clamp(22px, 5.2vw, var(--main-headline-size, 34px));
            font-weight: var(--main-headline-weight, 900);
            color: var(--main-headline-color, #111);
            line-height: 1.1;
            margin: 0 0 8px 0;
          }

          .lead {
            font-family: var(--lead-font, system-ui);
            font-size: var(--lead-size, 16px);
            font-weight: var(--lead-weight, 650);
            color: var(--lead-color, #111);
            line-height: var(--lead-line, 1.55);
            margin: 0 0 10px 0;
            text-align: justify;
            text-justify: inter-word;
            white-space: pre-line;
          }

          .para {
            font-family: var(--body-font, system-ui);
            font-size: calc(var(--body-size, 14px) + 1px);
            font-weight: var(--body-weight, 400);
            color: var(--body-color, #111);
            line-height: calc(var(--body-line, 1.65) + 0.05);
            margin: 0 0 10px 0;
            text-align: justify;
            text-justify: inter-word;
            white-space: pre-line;
          }

          .article {
            border-top: 1px solid rgba(0,0,0,0.18);
            padding-top: 10px;
            break-inside: avoid;
            page-break-inside: avoid;
          }

          .columns {
            column-count: 2;
            column-gap: 18px;
          }

          .columns > .article {
            display: inline-block;
            width: 100%;
          }

          .article .subhead {
            font-family: var(--subhead-font, system-ui);
            font-size: clamp(14px, 3.8vw, var(--subhead-size, 18px));
            font-weight: var(--subhead-weight, 800);
            color: var(--subhead-color, #111);
            margin: 0 0 8px 0;
            border-right: 4px solid rgba(0,0,0,0.22);
            padding-right: 10px;
          }

          .article .body {
            font-family: var(--body-font, system-ui);
            font-size: var(--body-size, 14px);
            font-weight: var(--body-weight, 400);
            color: var(--body-color, #111);
            line-height: var(--body-line, 1.65);
            margin: 0 0 8px 0;
            text-align: justify;
            text-justify: inter-word;
            white-space: pre-line;
          }

          .photo {
            width: 100%;
            border-radius: 6px;
            border: 1px solid rgba(0,0,0,0.12);
            display: block;
            max-height: 220px;
            object-fit: contain;
            background: rgba(0,0,0,0.03);
          }

          .photo-caption {
            font-size: 12px;
            color: #333;
            margin-top: 6px;
          }

          @media (max-width: 780px) {
            .page { width: 100%; height: auto; border-radius: 8px; }
            .page-inner { padding: 16px; }
            .page-columns { grid-template-columns: 1fr; }
            .masthead { margin-bottom: 12px; }
            .main-story { padding-bottom: 12px; }
            .article .subhead { border-right-width: 3px; padding-right: 8px; }
            .lead { font-size: 15px; }
            .para { font-size: 14px; }
            .floating-style-panel { left: 12px; right: 12px; width: auto; }
            .media-toolbar { position: static; margin-bottom: 8px; box-shadow: none; }
          }
        `}</style>

        <div ref={setMeasureEl} className="newspaper measure-root" />

        {items.length > 0 ? (
          <Paper
            className="floating-style-panel no-print"
            elevation={10}
            sx={{
              p: 2,
              borderRadius: 3,
             
              border: "1px solid rgba(0,0,0,0.08)",
              background: "rgba(255,255,255,0.92)",
              backdropFilter: "blur(8px)",
            }}
          >
            <Stack spacing={1.25}>
              <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between">
                <Typography variant="subtitle2" sx={{ fontWeight: 900, color: "#1E295B" }}>
                  עיצוב טקסט
                </Typography>

                <TextField
                  select
                  size="small"
                  label="בחר טקסט"
                  value={activeTextTarget}
                  onChange={(e) => setActiveTextTarget(e.target.value as any)}
                  sx={{ width: 200 }}
                  InputLabelProps={{ shrink: true }}
                >
                  <MenuItem value="masthead">שם העיתון</MenuItem>
                  <MenuItem value="lead">טקסט ראשי</MenuItem>
                  <MenuItem value="subHeadline">כותרת משנה</MenuItem>
                  <MenuItem value="body">גוף כתבה</MenuItem>
                </TextField>
              </Stack>

              <Box
                sx={{
                  display: "grid",
                  // One row: (RTL visual order) Font | Size | Weight | Color
                  // We place the font field last so it appears on the right in CSS grid.
                  gridTemplateColumns: { xs: "1fr", sm: "96px 130px 96px 1fr" },
                  gap: 1,
                  alignItems: "center",
                }}
              >
                <TextField
                  size="small"
                  label="צבע"
                  type="color"
                  InputLabelProps={{ shrink: true }}
                  value={
                    activeTextTarget === "masthead"
                      ? mastheadStyle.color
                        : activeTextTarget === "subHeadline"
                          ? subHeadlineStyle.color
                          : activeTextTarget === "lead"
                            ? leadStyle.color
                            : bodyStyle.color
                  }
                  onChange={(e) => {
                    const c = e.target.value;
                    if (activeTextTarget === "masthead") setMastheadStyle((p) => ({ ...p, color: c }));
                    else if (activeTextTarget === "subHeadline") setSubHeadlineStyle((p) => ({ ...p, color: c }));
                    else if (activeTextTarget === "lead") setLeadStyle((p) => ({ ...p, color: c }));
                    else setBodyStyle((p) => ({ ...p, color: c }));
                  }}
                  fullWidth
                  sx={{ "& input": { padding: "10px" } }}
                />

                <TextField
                  select
                  size="small"
                  label="משקל"
                  value={(() => {
                    const ff =
                      activeTextTarget === "masthead"
                        ? mastheadStyle.fontFamily
                          : activeTextTarget === "subHeadline"
                            ? subHeadlineStyle.fontFamily
                            : activeTextTarget === "lead"
                              ? leadStyle.fontFamily
                              : bodyStyle.fontFamily;
                    const w =
                      activeTextTarget === "masthead"
                        ? mastheadStyle.fontWeight
                          : activeTextTarget === "subHeadline"
                            ? subHeadlineStyle.fontWeight
                            : activeTextTarget === "lead"
                              ? leadStyle.fontWeight
                              : bodyStyle.fontWeight;
                    return normalizeWeight(ff, w);
                  })()}
                  onChange={(e) => {
                    const w = Number(e.target.value);
                    if (activeTextTarget === "masthead") setMastheadStyle((p) => ({ ...p, fontWeight: w }));
                    else if (activeTextTarget === "subHeadline") setSubHeadlineStyle((p) => ({ ...p, fontWeight: w }));
                    else if (activeTextTarget === "lead") setLeadStyle((p) => ({ ...p, fontWeight: w }));
                    else setBodyStyle((p) => ({ ...p, fontWeight: w }));
                  }}
                  InputLabelProps={{ shrink: true }}
                >
                  {(() => {
                    const ff =
                      activeTextTarget === "masthead"
                        ? mastheadStyle.fontFamily
                          : activeTextTarget === "subHeadline"
                            ? subHeadlineStyle.fontFamily
                            : activeTextTarget === "lead"
                              ? leadStyle.fontFamily
                              : bodyStyle.fontFamily;
                    return allowedWeightsForFont(ff).map((w) => (
                      <MenuItem key={w} value={w}>
                        {w}
                      </MenuItem>
                    ));
                  })()}
                </TextField>

                <TextField
                  size="small"
                  label="גודל"
                  type="number"
                  InputLabelProps={{ shrink: true }}
                  value={
                    activeTextTarget === "masthead"
                      ? mastheadStyle.fontSizePx
                        : activeTextTarget === "subHeadline"
                          ? subHeadlineStyle.fontSizePx
                          : activeTextTarget === "lead"
                            ? leadStyle.fontSizePx
                            : bodyStyle.fontSizePx
                  }
                  onChange={(e) => {
                    const n = Number(e.target.value || 0);
                    if (activeTextTarget === "masthead") setMastheadStyle((p) => ({ ...p, fontSizePx: clamp(n, 18, 90) }));
                    else if (activeTextTarget === "subHeadline") setSubHeadlineStyle((p) => ({ ...p, fontSizePx: clamp(n, 12, 40) }));
                    else if (activeTextTarget === "lead") setLeadStyle((p) => ({ ...p, fontSizePx: clamp(n, 12, 28) }));
                    else setBodyStyle((p) => ({ ...p, fontSizePx: clamp(n, 10, 24) }));
                  }}
                  fullWidth
                  sx={{ "& input": { textAlign: "center" } }}
                />

                <TextField
                  select
                  size="small"
                  label="פונט"
                  value={
                    activeTextTarget === "masthead"
                      ? mastheadStyle.fontFamily
                        : activeTextTarget === "subHeadline"
                          ? subHeadlineStyle.fontFamily
                          : activeTextTarget === "lead"
                            ? leadStyle.fontFamily
                            : bodyStyle.fontFamily
                  }
                  onChange={(e) => {
                    const v = String(e.target.value);
                    if (activeTextTarget === "masthead") {
                      setMastheadStyle((p) => ({ ...p, fontFamily: v, fontWeight: normalizeWeight(v, p.fontWeight) }));
                    } else if (activeTextTarget === "subHeadline") {
                      setSubHeadlineStyle((p) => ({ ...p, fontFamily: v, fontWeight: normalizeWeight(v, p.fontWeight) }));
                    } else if (activeTextTarget === "lead") {
                      setLeadStyle((p) => ({ ...p, fontFamily: v, fontWeight: normalizeWeight(v, p.fontWeight) }));
                    } else {
                      setBodyStyle((p) => ({ ...p, fontFamily: v, fontWeight: normalizeWeight(v, p.fontWeight) }));
                    }
                  }}
                  InputLabelProps={{ shrink: true }}
                  fullWidth
                >
                  {FONT_OPTIONS.map((o) => (
                    <MenuItem key={o.value} value={o.value}>
                      {o.label}
                    </MenuItem>
                  ))}
                </TextField>
              </Box>

              {activeTextTarget === "lead" || activeTextTarget === "body" ? (
                <TextField
                  size="small"
                  label="גובה שורה"
                  type="number"
                  InputLabelProps={{ shrink: true }}
                  inputProps={{ step: 0.05 }}
                  value={activeTextTarget === "lead" ? leadStyle.lineHeight : bodyStyle.lineHeight}
                  onChange={(e) => {
                    const lh = clamp(Number(e.target.value || 0), 1.2, 2.2);
                    if (activeTextTarget === "lead") setLeadStyle((p) => ({ ...p, lineHeight: lh }));
                    else setBodyStyle((p) => ({ ...p, lineHeight: lh }));
                  }}
                  sx={{ maxWidth: 260, "& input": { textAlign: "center" } }}
                />
              ) : null}
            </Stack>
          </Paper>
        ) : null}

        <Paper sx={{ p: 2.5, borderRadius: 3, mb: 2 }} className="no-print">
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} alignItems={{ sm: "center" }} justifyContent="space-between">
            <Typography variant="h6" sx={{ fontWeight: 800, color: "#1E295B" }}>
              עיתון (מתוך דאטה של שחקנים)
            </Typography>

            <Stack direction="row" spacing={1} flexWrap="wrap" justifyContent="flex-end">
              <Chip
                label={`עמוד ${Math.min(activePageIndex + 1, Math.max(1, pages.length))} / ${Math.max(1, pages.length)}`}
                variant="outlined"
                sx={{ alignSelf: "center" }}
              />
              <Button variant="outlined" onClick={() => scrollToPage(activePageIndex - 1)} disabled={pages.length <= 1 || activePageIndex <= 0}>
                עמוד קודם
              </Button>
              <Button variant="outlined" onClick={() => scrollToPage(activePageIndex + 1)} disabled={pages.length <= 1 || activePageIndex >= pages.length - 1}>
                עמוד הבא
              </Button>

              <Button variant="outlined" onClick={loadSelections} disabled={!currentGame}>
                רענן מהמשחק
              </Button>
              <Button variant="outlined" onClick={createMockRuntimeData} disabled={!currentGame}>
                צור דאטה דמה
              </Button>
              <Button
                variant="contained"
                onClick={addArticle}
                disabled={items.length === 0}
                sx={{ backgroundColor: "#1E295B", "&:hover": { backgroundColor: "#151d44" } }}
              >
                + הוסף כתבה
              </Button>
              <Button variant="contained" onClick={saveDraft} disabled={!currentGame} sx={{ backgroundColor: "#1CB89C", "&:hover": { backgroundColor: "#159a82" } }}>
                שמור טיוטה
              </Button>
              <Button variant="outlined" onClick={onPrint} disabled={items.length === 0}>
                הדפס
              </Button>
            </Stack>
          </Stack>

          <Divider sx={{ my: 2 }} />

          <Stack spacing={1.5}>
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} alignItems={{ sm: "center" }}>
              <Chip label={currentGame ? `משחק: ${currentGame}` : "לא נבחר משחק"} color={currentGame ? "success" : "default"} />
              <Chip label={`שורות שנקראו: ${rawCount}`} />

              <Box sx={{ flex: 1 }} />

              <Select
                size="small"
                value={activeDraftFile}
                displayEmpty
                onChange={(e) => loadDraft(String(e.target.value))}
                sx={{ minWidth: 220 }}
              >
                <MenuItem value="">
                  <em>טען טיוטה שמורה…</em>
                </MenuItem>
                {draftFiles.map((f) => (
                  <MenuItem key={f} value={f}>
                    {f}
                  </MenuItem>
                ))}
              </Select>
            </Stack>

            {error ? <Alert severity="error">{error}</Alert> : null}
            {info ? <Alert severity="success">{info}</Alert> : null}
          </Stack>
        </Paper>

        <Box className="pages">
          {items.length === 0 ? (
            <Paper sx={{ p: 3, borderRadius: 3 }} className="newspaper-shell">
              <Typography variant="body1" color="text.secondary" sx={{ textAlign: "center", py: 4 }}>
                אין עדיין פריטים לעיתון. לחץ "צור דאטה דמה" או "רענן מהמשחק".
              </Typography>
            </Paper>
          ) : (
            pages.map((p) => (
              <div
                key={p.pageIndex}
                ref={(el) => {
                  pageRefs.current[p.pageIndex] = el;
                }}
                data-page-index={p.pageIndex}
                className="page newspaper"
                style={newspaperStyleVars}
              >
                <div className="page-inner">
                  {p.pageIndex === 0 ? (
                    <div className="masthead">
                      <div
                        className={`selectable${activeTextTarget === "masthead" ? " selected" : ""}`}
                        onClick={() => setActiveTextTarget("masthead")}
                      >
                        <TextField
                          variant="standard"
                          value={title}
                          onChange={(e) => setTitle(e.target.value)}
                          placeholder="שם העיתון"
                          fullWidth
                          InputProps={{ disableUnderline: true }}
                          sx={{
                            "& .MuiInputBase-input": {
                              fontFamily: "var(--masthead-font, system-ui)",
                              fontSize: "clamp(40px, 7.2vw, var(--masthead-size, 64px))",
                              fontWeight: "var(--masthead-weight, 900)",
                              color: "var(--masthead-color, #111)",
                              lineHeight: 1.02,
                              letterSpacing: "0.6px",
                              padding: 0,
                              textAlign: "center",
                            },
                          }}
                        />
                      </div>

                      <div className="masthead-meta">
                        <span>{hebrewDateText}</span>
                        <span className="dot">•</span>
                        <span>
                          גיליון{" "}
                          <TextField
                            variant="standard"
                            value={issueNumber}
                            onChange={(e) => setIssueNumber(e.target.value.replace(/[^0-9]/g, ""))}
                            placeholder="1"
                            InputProps={{ disableUnderline: true }}
                            sx={{
                              width: 44,
                              "& .MuiInputBase-input": {
                                padding: 0,
                                textAlign: "center",
                                fontWeight: 800,
                                color: "rgba(0,0,0,0.78)",
                              },
                            }}
                          />
                        </span>
                        <span className="dot">•</span>
                        <TextField
                          variant="standard"
                          value={tagline}
                          onChange={(e) => setTagline(e.target.value)}
                          placeholder="סלוגן (אופציונלי)"
                          InputProps={{ disableUnderline: true }}
                          sx={{
                            minWidth: 220,
                            "& .MuiInputBase-input": {
                              padding: 0,
                              textAlign: "center",
                              fontWeight: 650,
                              color: "rgba(0,0,0,0.78)",
                            },
                          }}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="page-header">
                      <div className="page-title">
                        <TextField
                          variant="standard"
                          value={title}
                          onChange={(e) => setTitle(e.target.value)}
                          placeholder="שם העיתון"
                          fullWidth
                          InputProps={{ disableUnderline: true }}
                          sx={{
                            maxWidth: 520,
                            "& .MuiInputBase-input": { fontWeight: 900, padding: 0 },
                          }}
                        />
                      </div>
                      <div className="page-meta">עמוד {p.pageIndex + 1}</div>
                    </div>
                  )}

                  {p.pageIndex === 0 ? (
                    <div className="main-story">
                      <div className="main-story-inner">
                        <Box className="media-toolbar no-print">
                          <Button size="small" variant="outlined" onClick={() => items[0] && replaceImageForItem(items[0].id)}>
                            החלף תמונה
                          </Button>
                          <Button size="small" variant="text" color="error" onClick={() => items[0] && clearImageForItem(items[0].id)}>
                            הסר
                          </Button>
                        </Box>

                        {items[0]?.imageUrl ? (
                          <img
                            className="photo"
                            src={items[0].imageUrl}
                            alt={items[0].subHeadline || "main-photo"}
                            onLoad={() => schedulePaginate()}
                          />
                        ) : null}

                        <div
                          className={`selectable${activeTextTarget === "subHeadline" ? " selected" : ""}`}
                          onClick={() => {
                            setActiveTextTarget("subHeadline");
                          }}
                        >
                          <TextField
                            variant="standard"
                            value={items[0]?.subHeadline ?? ""}
                            onChange={(e) => {
                              const v = e.target.value;
                              const id = items[0]?.id;
                              if (!id) return;
                              setItems((prev) => prev.map((p2) => (p2.id === id ? { ...p2, subHeadline: v } : p2)));
                            }}
                            placeholder="כותרת משנה"
                            fullWidth
                            InputProps={{ disableUnderline: true }}
                            sx={{
                              "& .MuiInputBase-input": {
                                fontFamily: "var(--subhead-font, system-ui)",
                                fontSize: "clamp(14px, 3.8vw, var(--subhead-size, 18px))",
                                fontWeight: "var(--subhead-weight, 800)",
                                color: "var(--subhead-color, #111)",
                                padding: 0,
                              },
                            }}
                          />
                        </div>

                        <div
                          className={`selectable${activeTextTarget === "lead" ? " selected" : ""}`}
                          onClick={() => {
                            setActiveTextTarget("lead");
                          }}
                        >
                          <TextField
                            variant="standard"
                            value={mainText}
                            onChange={(e) => setMainText(e.target.value)}
                            placeholder="טקסט כתבה ראשית"
                            fullWidth
                            multiline
                            minRows={4}
                            InputProps={{ disableUnderline: true }}
                            sx={{
                              "& .MuiInputBase-input": {
                                fontFamily: "var(--lead-font, system-ui)",
                                fontSize: "var(--lead-size, 16px)",
                                fontWeight: "var(--lead-weight, 650)",
                                color: "var(--lead-color, #111)",
                                lineHeight: "var(--lead-line, 1.55)",
                                padding: 0,
                                whiteSpace: "pre-line",
                                textAlign: "justify",
                              },
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  ) : null}

                  <div className="page-columns">
                    <div className="col">
                      {p.right.map((it) => (
                        <div key={it.id} className="article">
                          <Box className="media-toolbar no-print">
                            <Button size="small" variant="outlined" onClick={() => replaceImageForItem(it.id)}>
                              החלף תמונה
                            </Button>
                            <Button
                              size="small"
                              variant="text"
                              onClick={() => moveArticle(it.id, -1)}
                              disabled={items.findIndex((x) => x.id === it.id) <= 1}
                            >
                              למעלה
                            </Button>
                            <Button
                              size="small"
                              variant="text"
                              onClick={() => moveArticle(it.id, 1)}
                              disabled={(() => {
                                const idx = items.findIndex((x) => x.id === it.id);
                                return idx < 0 || idx >= items.length - 1;
                              })()}
                            >
                              למטה
                            </Button>
                            <Button size="small" variant="text" color="error" onClick={() => clearImageForItem(it.id)}>
                              הסר
                            </Button>
                          </Box>

                          {it.imageUrl ? (
                            <img
                              className="photo"
                              src={it.imageUrl}
                              alt={it.subHeadline || "photo"}
                              onLoad={() => schedulePaginate()}
                            />
                          ) : null}

                          <div
                            className={`selectable${activeTextTarget === "subHeadline" ? " selected" : ""}`}
                            onClick={() => {
                              setActiveTextTarget("subHeadline");
                            }}
                          >
                            <TextField
                              variant="standard"
                              value={it.subHeadline}
                              onChange={(e) => {
                                const v = e.target.value;
                                setItems((prev) => prev.map((p2) => (p2.id === it.id ? { ...p2, subHeadline: v } : p2)));
                              }}
                              placeholder="כותרת משנה"
                              fullWidth
                              InputProps={{ disableUnderline: true }}
                              sx={{
                                "& .MuiInputBase-input": {
                                  fontFamily: "var(--subhead-font, system-ui)",
                                  fontSize: "clamp(14px, 3.8vw, var(--subhead-size, 18px))",
                                  fontWeight: "var(--subhead-weight, 800)",
                                  color: "var(--subhead-color, #111)",
                                  padding: 0,
                                },
                              }}
                            />
                          </div>

                          <div
                            className={`selectable${activeTextTarget === "body" ? " selected" : ""}`}
                            onClick={() => {
                              setActiveTextTarget("body");
                            }}
                          >
                            <TextField
                              variant="standard"
                              value={it.body}
                              onChange={(e) => {
                                const v = e.target.value;
                                setItems((prev) => prev.map((p2) => (p2.id === it.id ? { ...p2, body: v } : p2)));
                              }}
                              placeholder="גוף כתבה"
                              fullWidth
                              multiline
                              minRows={3}
                              InputProps={{ disableUnderline: true }}
                              sx={{
                                "& .MuiInputBase-input": {
                                  fontFamily: "var(--body-font, system-ui)",
                                  fontSize: "var(--body-size, 14px)",
                                  fontWeight: "var(--body-weight, 400)",
                                  color: "var(--body-color, #111)",
                                  lineHeight: "var(--body-line, 1.65)",
                                  padding: 0,
                                  whiteSpace: "pre-line",
                                  textAlign: "justify",
                                },
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="col">
                      {p.left.map((it) => (
                        <div key={it.id} className="article">
                          <Box className="media-toolbar no-print">
                            <Button size="small" variant="outlined" onClick={() => replaceImageForItem(it.id)}>
                              החלף תמונה
                            </Button>
                            <Button
                              size="small"
                              variant="text"
                              onClick={() => moveArticle(it.id, -1)}
                              disabled={items.findIndex((x) => x.id === it.id) <= 1}
                            >
                              למעלה
                            </Button>
                            <Button
                              size="small"
                              variant="text"
                              onClick={() => moveArticle(it.id, 1)}
                              disabled={(() => {
                                const idx = items.findIndex((x) => x.id === it.id);
                                return idx < 0 || idx >= items.length - 1;
                              })()}
                            >
                              למטה
                            </Button>
                            <Button size="small" variant="text" color="error" onClick={() => clearImageForItem(it.id)}>
                              הסר
                            </Button>
                          </Box>

                          {it.imageUrl ? (
                            <img
                              className="photo"
                              src={it.imageUrl}
                              alt={it.subHeadline || "photo"}
                              onLoad={() => schedulePaginate()}
                            />
                          ) : null}

                          <div
                            className={`selectable${activeTextTarget === "subHeadline" ? " selected" : ""}`}
                            onClick={() => {
                              setActiveTextTarget("subHeadline");
                            }}
                          >
                            <TextField
                              variant="standard"
                              value={it.subHeadline}
                              onChange={(e) => {
                                const v = e.target.value;
                                setItems((prev) => prev.map((p2) => (p2.id === it.id ? { ...p2, subHeadline: v } : p2)));
                              }}
                              placeholder="כותרת משנה"
                              fullWidth
                              InputProps={{ disableUnderline: true }}
                              sx={{
                                "& .MuiInputBase-input": {
                                  fontFamily: "var(--subhead-font, system-ui)",
                                  fontSize: "clamp(14px, 3.8vw, var(--subhead-size, 18px))",
                                  fontWeight: "var(--subhead-weight, 800)",
                                  color: "var(--subhead-color, #111)",
                                  padding: 0,
                                },
                              }}
                            />
                          </div>

                          <div
                            className={`selectable${activeTextTarget === "body" ? " selected" : ""}`}
                            onClick={() => {
                              setActiveTextTarget("body");
                            }}
                          >
                            <TextField
                              variant="standard"
                              value={it.body}
                              onChange={(e) => {
                                const v = e.target.value;
                                setItems((prev) => prev.map((p2) => (p2.id === it.id ? { ...p2, body: v } : p2)));
                              }}
                              placeholder="גוף כתבה"
                              fullWidth
                              multiline
                              minRows={3}
                              InputProps={{ disableUnderline: true }}
                              sx={{
                                "& .MuiInputBase-input": {
                                  fontFamily: "var(--body-font, system-ui)",
                                  fontSize: "var(--body-size, 14px)",
                                  fontWeight: "var(--body-weight, 400)",
                                  color: "var(--body-color, #111)",
                                  lineHeight: "var(--body-line, 1.65)",
                                  padding: 0,
                                  whiteSpace: "pre-line",
                                  textAlign: "justify",
                                },
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                 
                </div>
              </div>
            ))
          )}
        </Box>
      </Box>
    </Box>
  );
}
