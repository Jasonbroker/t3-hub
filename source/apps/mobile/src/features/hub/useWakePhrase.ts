import { useEffect, useEffectEvent } from "react";
import { AppState } from "react-native";
import { offline } from "./offline";

/** Android returns a boolean only. Never treat ambient audio as an answer or command. */
export function useWakePhrase(
  enabled: boolean,
  device: number,
  wake: () => void,
  failed: () => void,
) {
  const onWake = useEffectEvent(wake);
  const onFailed = useEffectEvent(failed);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- own one foreground microphone lease, ending it before any playback, command, or panel transition
  useEffect(() => {
    if (!enabled || !offline) return;
    const local = offline;
    let disposed = false;
    const visible = () => !disposed && AppState.currentState === "active";
    let timer: ReturnType<typeof setTimeout>;
    function arm() {
      if (!visible()) return;
      void local.waitForWake(device).then(
        (detected) => {
          if (!visible()) return;
          if (detected) onWake();
          else timer = setTimeout(arm, 250);
        },
        () => {
          if (visible()) onFailed();
        },
      );
    }
    // Leave a gap after the last utterance so the speaker cannot wake its own microphone.
    timer = setTimeout(arm, 500);
    return () => {
      disposed = true;
      clearTimeout(timer);
      local.cancelWake();
    };
  }, [device, enabled]);
}
