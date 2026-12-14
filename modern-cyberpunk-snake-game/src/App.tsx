import { useCallback, useState } from "react";
import MainMenu from "./components/MainMenu";
import GameScreen from "./components/GameScreen";
import { audio } from "./game/audio";
import type { Difficulty, GameMode } from "./game/store";

export default function App() {
  const [screen, setScreen] = useState<"menu" | "game">("menu");
  const [config, setConfig] = useState<{ mode: GameMode; difficulty: Difficulty }>({
    mode: "classic",
    difficulty: "classic",
  });

  const handleLaunch = useCallback((mode: GameMode, difficulty: Difficulty) => {
    audio.ensure();
    audio.startMusic();
    setConfig({ mode, difficulty });
    setScreen("game");
  }, []);

  const handleExit = useCallback(() => {
    audio.playUIMove();
    audio.setMusicDucked(false);
    setScreen("menu");
  }, []);

  return screen === "menu" ? (
    <MainMenu onLaunch={handleLaunch} />
  ) : (
    <GameScreen mode={config.mode} difficulty={config.difficulty} onExit={handleExit} />
  );
}
