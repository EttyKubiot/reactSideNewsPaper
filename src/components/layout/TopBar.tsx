import React, { useCallback } from "react";
import { Box, Button, ButtonGroup, Typography } from "@mui/material";
import GameSelector from "../../features/games/GameSelector";
import { useSelector, useDispatch } from "react-redux";
import type { RootState } from "../../store/Store";
import { addGame, setCurrentGame } from "../../store/UploadsSlice";
import { save, open } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";

type Props = {
  activePage: "scenes" | "newspaper";
  onChangePage: (page: "scenes" | "newspaper") => void;
};

const TopBar: React.FC<Props> = ({ activePage, onChangePage }) => {
  const dispatch = useDispatch();
  const currentGame = useSelector((state: RootState) => state.uploads.currentGame);
  const games = useSelector((state: RootState) => state.uploads.games);

  const onExport = useCallback(async () => {
    if (!currentGame) {
      alert("בחר משחק לפני ייצוא");
      return;
    }
    try {
      const outputPath = await save({
        title: "ייצוא משחק (ZIP)",
        defaultPath: `${currentGame}.zip`,
        filters: [{ name: "Game Package", extensions: ["zip"] }],
      });

      if (!outputPath) return;

      await invoke<string>("export_game_package", {
        gameId: currentGame,
        outputZipPath: outputPath,
      });
      alert("המשחק יוצא בהצלחה");
    } catch (err) {
      console.error(err);
      alert("שגיאה בייצוא המשחק");
    }
  }, [currentGame]);

  const onImport = useCallback(async () => {
    try {
      const zipPath = await open({
        title: "ייבוא משחק (ZIP)",
        multiple: false,
        directory: false,
        filters: [{ name: "Game Package", extensions: ["zip"] }],
      });

      if (!zipPath || Array.isArray(zipPath)) return;

      const importedGameId = await invoke<string>("import_game_package", {
        zipPath,
      });

      if (!games.includes(importedGameId)) {
        dispatch(addGame(importedGameId));
      }
      dispatch(setCurrentGame(importedGameId));
      alert(`המשחק יובא בהצלחה: ${importedGameId}`);
    } catch (err) {
      console.error(err);
      alert("שגיאה בייבוא המשחק");
    }
  }, [dispatch, games]);

  return (
    <>
      <Box
        sx={{
          backgroundColor: "#f5f5f5",
          borderRadius: "16px",
          padding: "16px 20px",
          marginBottom: "24px",
          boxShadow: 2,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          maxWidth: "900px",
          marginInline: "auto",
          gap: 2,
        }}
      >
        <Typography
          variant="h6"
          sx={{
            fontWeight: "600",
            color: "#1E295B",
            textAlign: "center",
          }}
        >
          מערכת ליצירת משחק בהתאמה אישית
        </Typography>

        <Box
          sx={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "center",
            alignItems: "stretch",
            gap: 2,
            width: "100%",
          }}
        >
          <Box
            sx={{
              backgroundColor: "#ffffff",
              borderRadius: "16px",
              padding: "12px 16px",
              minWidth: 260,
              flex: 1,
              boxShadow: 1,
              display: "flex",
              alignItems: "center",
              gap: 2,
              flexWrap: "wrap",
              justifyContent: "center",
            }}
          >
            <ButtonGroup variant="outlined" sx={{ direction: "ltr" }}>
              <Button
                variant={activePage === "scenes" ? "contained" : "outlined"}
                onClick={() => onChangePage("scenes")}
                sx={{ borderRadius: "20px", textTransform: "none" }}
              >
                תוכן משחק
              </Button>
              <Button
                variant={activePage === "newspaper" ? "contained" : "outlined"}
                onClick={() => onChangePage("newspaper")}
                sx={{ borderRadius: "20px", textTransform: "none" }}
              >
                עיתון
              </Button>
            </ButtonGroup>
          </Box>

          <Box
            sx={{
              backgroundColor: "#ffffff",
              borderRadius: "16px",
              padding: "12px 16px",
              minWidth: 260,
              flex: 1,
              boxShadow: 1,
              display: "flex",
              alignItems: "center",
              gap: 2,
              flexWrap: "wrap",
              justifyContent: "center",
            }}
          >
            <GameSelector />
          </Box>

          <Box
            sx={{
              backgroundColor: "#ffffff",
              borderRadius: "16px",
              padding: "12px 16px",
              minWidth: 260,
              flex: 1,
              boxShadow: 1,
              display: "flex",
              alignItems: "center",
              gap: 1.5,
              flexWrap: "wrap",
              justifyContent: "center",
            }}
          >
            <Button
              variant="outlined"
              onClick={onImport}
              sx={{
                borderRadius: "20px",
                textTransform: "none",
              }}
            >
              ייבוא משחק
            </Button>
            <Button
              variant="contained"
              onClick={onExport}
              disabled={!currentGame}
              sx={{
                borderRadius: "20px",
                backgroundColor: "#1CB89C",
                textTransform: "none",
                "&:hover": { backgroundColor: "#159a82" },
              }}
            >
              ייצוא משחק
            </Button>
          </Box>
        </Box>
      </Box>
    </>
  );
};

export default TopBar;