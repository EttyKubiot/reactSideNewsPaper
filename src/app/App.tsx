import { useEffect, useState } from "react";
import "./App.css";
import LoadGamesOnStart from "../features/games/LoadGamesOnStart";
import QuestionListPage from "../features/scenes/QuestionListPage";
import { setupDefaultGameIfNeeded } from "../utils/setupDefaultGame";
import TopBar from "../components/layout/TopBar";
import { useSelector } from "react-redux";
import type { RootState } from "../store/Store";
import { ensureGameRuntimeFolders } from "../utils/ensureGameRuntimeFolders";
import NewspaperPage from "../features/newspaper/NewspaperPage";

function App() {
  useEffect(() => {
    setupDefaultGameIfNeeded();
  }, []);

  const currentGame = useSelector((state: RootState) => state.uploads.currentGame);
  const [activePage, setActivePage] = useState<"scenes" | "newspaper">("scenes");

  useEffect(() => {
    if (!currentGame) return;
    ensureGameRuntimeFolders(currentGame).catch((e) => console.warn("failed to ensure runtime folders", e));
  }, [currentGame]);

  return (
    <>
      <LoadGamesOnStart />
      <TopBar activePage={activePage} onChangePage={setActivePage} />
      {activePage === "scenes" ? <QuestionListPage /> : <NewspaperPage />}
    </>
  );
}

export default App;

