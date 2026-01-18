import { Box, IconButton, Paper, Stack, Tooltip, Typography } from "@mui/material";
import { DeleteOutline } from "@mui/icons-material";

export type MediaPreviewKind = "image" | "audio" | "video";

export type MediaPreviewCardProps = {
  kind: MediaPreviewKind;
  name: string;
  url: string;
  onDelete: () => void;
  width: number;
  maxWidth?: string | number;
};

export default function MediaPreviewCard({ kind, name, url, onDelete, width, maxWidth }: MediaPreviewCardProps) {
  if (kind === "image") {
    return (
      <Paper
        variant="outlined"
        sx={{
          width,
          maxWidth,
          borderRadius: 2,
          overflow: "hidden",
          position: "relative",
          borderColor: "divider",
          bgcolor: "background.paper",
        }}
      >
        <Box sx={{ p: 1, pb: 0.5 }}>
          <Box
            sx={{
              width: "100%",
              aspectRatio: "4 / 3",
              borderRadius: 1.5,
              overflow: "hidden",
              bgcolor: "action.hover",
            }}
          >
            <img
              src={url}
              alt={name}
              style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
            />
          </Box>
        </Box>

        <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ px: 1, pb: 1 }}>
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ maxWidth: 96, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
            title={name}
          >
            {name}
          </Typography>
          <Tooltip title="מחיקה">
            <IconButton
              size="small"
              color="error"
              onClick={onDelete}
              sx={{
                bgcolor: "background.paper",
                border: 1,
                borderColor: "divider",
                "&:hover": { bgcolor: "action.hover" },
              }}
            >
              <DeleteOutline fontSize="small" />
            </IconButton>
          </Tooltip>
        </Stack>
      </Paper>
    );
  }

  if (kind === "audio") {
    return (
      <Paper
        variant="outlined"
        sx={{
          width,
          maxWidth,
          p: 1.25,
          borderRadius: 2,
          borderColor: "divider",
          bgcolor: "background.paper",
        }}
      >
        <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
          <Typography variant="body2" sx={{ fontWeight: 600, flex: 1, minWidth: 0 }} noWrap title={name}>
            {name}
          </Typography>
          <Tooltip title="מחיקה">
            <IconButton size="small" color="error" onClick={onDelete}>
              <DeleteOutline fontSize="small" />
            </IconButton>
          </Tooltip>
        </Stack>
        <Box sx={{ pt: 0.75 }}>
          <audio src={url} controls style={{ width: "100%" }} />
        </Box>
      </Paper>
    );
  }

  // video
  return (
    <Paper
      variant="outlined"
      sx={{
        width,
        maxWidth,
        borderRadius: 2,
        overflow: "hidden",
        borderColor: "divider",
        bgcolor: "background.paper",
      }}
    >
      <Box sx={{ p: 1 }}>
        <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
          <Typography variant="caption" color="text.secondary" sx={{ flex: 1, minWidth: 0 }} noWrap title={name}>
            {name}
          </Typography>
          <Tooltip title="מחיקה">
            <IconButton size="small" color="error" onClick={onDelete}>
              <DeleteOutline fontSize="small" />
            </IconButton>
          </Tooltip>
        </Stack>
        <Box sx={{ pt: 0.75 }}>
          <video src={url} controls style={{ width: "100%", borderRadius: 8 }} />
        </Box>
      </Box>
    </Paper>
  );
}
