import { useDispatch, useSelector } from "react-redux";
import { RootState } from "../../store/Store";
import { BaseDirectory, mkdir } from "@tauri-apps/plugin-fs";
import { Box, Button, MenuItem, Select, Typography } from "@mui/material";
import { setCurrentGame, addGame } from "../../store/UploadsSlice";
import { GAMES_DATA_ROOT, SCENES_ROOT } from "../../config/paths";
import { ensureGameRuntimeFolders } from "../../utils/ensureGameRuntimeFolders";
import { useEffect } from "react";
import { ENABLE_ADMIN } from "../../config/featureFlags";

function GameSelector() {
  const dispatch = useDispatch();
  const currentGame = useSelector((state: RootState) => state.uploads.currentGame);
  const games = useSelector((state: RootState) => state.uploads.games);

  // איפוס currentGame אם אין משחקים
  useEffect(() => {
    if (games.length === 0 && currentGame) {
      dispatch(setCurrentGame(""));
    }
  }, [currentGame, dispatch, games.length]);

  async function createGame() {
    if (!ENABLE_ADMIN) {
      alert("אין הרשאה ליצור משחק בבניית לקוח");
      return;
    }
    const name = prompt("שם המשחק (אותיות קטנות באנגלית בלבד):", "");
    if (!name) return;

    const isValid = /^[a-z0-9_-]+$/.test(name);
    if (!isValid) {
      alert("השתמש באותיות קטנות באנגלית, מספרים, מקף או קו תחתון בלבד");
      return;
    }

    if (games.includes(name)) {
      alert("המשחק כבר קיים");
      return;
    }

    const newGamePath = `${GAMES_DATA_ROOT}/${name}`;
    try {
      await mkdir(newGamePath, { baseDir: BaseDirectory.AppConfig, recursive: true });
      await mkdir(`${newGamePath}/${SCENES_ROOT}`, { baseDir: BaseDirectory.AppConfig, recursive: true });
      await ensureGameRuntimeFolders(name);
      console.log(`📁 נוצרה תיקיה למשחק: ${newGamePath}`);
    } catch (err) {
      console.error("❌ שגיאה ביצירת תיקייה למשחק:", err);
      return;
    }

    dispatch(addGame(name));
    dispatch(setCurrentGame(name));
  }

  // תצוגה מינימלית אם אין משחקים
  if (games.length === 0) {
    return (
      <Box display="flex" justifyContent="center" mt={2}>
        {ENABLE_ADMIN ? (
          <Button
            variant="contained"
            onClick={createGame}
            sx={{
              borderRadius: "20px",
              backgroundColor: "#FBB116",
              color: "#fff",
              fontWeight: "bold",
              fontSize: "0.9rem",
              textTransform: "none",
              paddingX: 2.5,
            }}
          >
            🎮 צור משחק ראשון
          </Button>
        ) : (
          <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 700 }}>
            אין משחקים. יש לייבא משחק כדי להתחיל.
          </Typography>
        )}
      </Box>
    );
  }

  // תצוגה רגילה אם קיימים משחקים
  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        gap: 1.5,
        p: 1.5,
        minWidth: 260,
        flexWrap: "wrap",
        justifyContent: "center",
      }}
    >
      <Typography
        variant="body2"
        sx={{ fontWeight: "bold", color: "#1E295B", fontSize: "0.85rem", whiteSpace: "nowrap" }}
      >
        🎮 משחק נוכחי:
        <span style={{ color: "#1CB89C", marginInlineStart: 6 }}>
          {currentGame || "לא נבחר"}
        </span>
      </Typography>

      <Select
        value={currentGame || ""}
        onChange={(e) => dispatch(setCurrentGame(e.target.value))}
        displayEmpty
        size="small"
        sx={{
          minWidth: 130,
          borderRadius: "12px",
          backgroundColor: "#F0F4F8",
          fontSize: "0.85rem",
        }}
      >
        <MenuItem value="" disabled>
          בחר משחק
        </MenuItem>
        {games.map((g) => (
          <MenuItem key={g} value={g}>
            {g}
          </MenuItem>
        ))}
      </Select>

      {ENABLE_ADMIN ? (
        <Button
          variant="contained"
          onClick={createGame}
          size="small"
          sx={{
            borderRadius: "20px",
            backgroundColor: "#FBB116",
            color: "#fff",
            fontWeight: "bold",
            fontSize: "0.75rem",
            textTransform: "none",
            paddingX: 1.5,
            "&:hover": {
              backgroundColor: "#e0a500",
            },
          }}
        >
          משחק חדש
        </Button>
      ) : null}
    </Box>
  );
}

export default GameSelector;
