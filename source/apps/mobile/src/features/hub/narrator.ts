import { DEFAULT_READ_ALOUD_SETTINGS, type ReadAloudSettings } from "@t3tools/contracts/readAloud";
import { readAloudController } from "../read-aloud/playback";

// Host synthesis is opt-in. Demo text and unconfigured clients always use Android.
// The Hub does not silently send a task from its board to a hosted speech API.
export function hubReadSettings(
  saved: ReadAloudSettings,
  localHostReady: boolean,
): ReadAloudSettings {
  if (localHostReady && saved.provider === "local" && saved.environmentId) {
    return { ...saved, backgroundPlayback: false, skipCodeBlocks: true };
  }
  const settings = saved.provider === "system" ? saved : DEFAULT_READ_ALOUD_SETTINGS;
  return {
    ...settings,
    provider: "system",
    language: settings.language === "auto" ? "zh-CN" : settings.language,
    backgroundPlayback: false,
    skipCodeBlocks: true,
  };
}

export function stopNarration(id: string) {
  if (readAloudController.getSnapshot().id === id) readAloudController.stop();
}

export async function narrate(id: string, text: string, settings: ReadAloudSettings) {
  let played = false;
  const unsubscribe = readAloudController.subscribe(() => {
    const state = readAloudController.getSnapshot();
    if (state.id === id && state.status === "playing") played = true;
  });
  try {
    await readAloudController.start(id, text, settings);
    const state = readAloudController.getSnapshot();
    if (state.id === id && state.status === "error") return "error";
    return played && state.status === "idle" ? "done" : "interrupted";
  } catch {
    return "error";
  } finally {
    unsubscribe();
  }
}
