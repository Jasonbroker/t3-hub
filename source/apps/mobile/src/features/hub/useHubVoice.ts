import { hubCopy } from "./zh-CN";
import type { HubMachine } from "@t3tools/client-runtime/hub";
import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

import { readAloudController } from "../read-aloud/playback";
import { useReadAloudSettings } from "../read-aloud/useReadAloudSettings";
import { useGlobalVoiceInput } from "../voice-input/VoiceInputProvider";
import { useVoiceInputController } from "../voice-input/useVoiceInputController";
import { hubReadSettings, narrate, stopNarration } from "./narrator";
import { allowVoice, offline } from "./offline";
import type { DeskOptions } from "./HubScreen";

export function useHubVoice(
  ownerKey: string,
  onCommand: (text: string) => void,
  demo: boolean,
  machines: readonly HubMachine[],
  options: DeskOptions,
  conversation = false,
) {
  const global = useGlobalVoiceInput();
  const { session } = global;
  const [speaking, setSpeaking] = useState(false);
  const [error, setError] = useState("");
  const [prepared, setPrepared] = useState<boolean | null>(null);
  const [localPhase, setLocalPhase] = useState<"idle" | "preparing" | "recording">("idle");
  const [trial, setTrial] = useState(false);
  const [report, setReport] = useState("");
  const generation = useRef(0);
  const mounted = useRef(false);
  const listening = useRef(false);
  const authorizing = useRef(false);
  const trialActive = useRef(false);
  const [transcript, setTranscript] = useState<{ token: number; text: string } | null>(null);
  const saved = useReadAloudSettings();
  const settings = hubReadSettings(
    saved,
    !demo &&
      machines.some((host) => host.environmentId === saved.environmentId && host.state === "live"),
  );
  const playbackId = "hub-speech/" + ownerKey;
  // A local recognition failure must not silently route a room recording to a host.
  const useLocal = !!offline && (demo || !options.useHostVoice);
  const voice = useVoiceInputController({
    ownerKey,
    label: hubCopy.product,
    hidden: useLocal || demo,
    readDraftMessage: () => (listening.current ? "" : null),
    selection: { start: 0, end: 0 },
    onChangeSelection: () => {},
    onChangeDraftMessage: (text) => {
      if (!listening.current || AppState.currentState !== "active") return;
      listening.current = false;
      setTranscript({ token: generation.current, text });
    },
  });
  const { discard } = voice;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- prove the installed model can open before offering the microphone; no recording is started
  useEffect(() => {
    if (!offline) return;
    let active = true;
    void offline
      .prepare()
      .then((ready) => {
        if (active) setPrepared(ready);
      })
      .catch(() => {
        if (active) setPrepared(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function stopSpeech() {
    generation.current++;
    stopNarration(playbackId);
    setSpeaking(false);
  }

  function cancel() {
    listening.current = false;
    discard();
    offline?.cancel();
    setLocalPhase("idle");
    stopSpeech();
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- release normal voice input and pending playback when Android locks or the selected task changes
  useEffect(() => {
    mounted.current = true;
    const release = () => {
      listening.current = false;
      generation.current++;
      discard();
      offline?.cancel();
      stopNarration(playbackId);
    };
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") return;
      release();
      setSpeaking(false);
      setLocalPhase("idle");
    });
    return () => {
      mounted.current = false;
      subscription.remove();
      release();
      if (trialActive.current) {
        trialActive.current = false;
        offline?.endTrial();
      }
    };
  }, [discard, playbackId]);

  const isAvailable = useLocal ? prepared === true : !demo && voice.isAvailable;
  const isBusy = trial || global.isBusy || localPhase !== "idle";
  const phase = useLocal ? localPhase : voice.state.phase;

  // Android can pause the Activity for the permission sheet. Ask before arming
  // the conversation so its normal background cleanup cannot eat the first turn.
  async function authorizeConversation(begin: () => void) {
    if (authorizing.current || !mounted.current || isBusy || !isAvailable) return;
    authorizing.current = true;
    const granted = await allowVoice().catch(() => false);
    authorizing.current = false;
    if (!mounted.current || AppState.currentState !== "active") return;
    if (!granted) {
      setError(hubCopy.micDenied);
      return;
    }
    setError("");
    begin();
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- dispatch once both transcribers have released the microphone, so a spoken confirmation can play immediately
  useEffect(() => {
    if (!transcript || isBusy || generation.current !== transcript.token) return;
    generation.current++;
    if (AppState.currentState === "active") onCommand(transcript.text);
  }, [isBusy, onCommand, transcript]);

  function listen() {
    if (!mounted.current || !isAvailable || isBusy || AppState.currentState !== "active") return;
    offline?.cancelWake();
    setError("");
    stopSpeech();
    readAloudController.stop();
    if (!useLocal || !offline) {
      listening.current = true;
      voice.start();
      return;
    }
    const module = offline;
    const token = generation.current;
    setLocalPhase("preparing");
    void allowVoice()
      .then(async (allowed) => {
        if (generation.current !== token || AppState.currentState !== "active") return;
        if (!allowed) {
          setError(hubCopy.micDenied);
          return;
        }
        setLocalPhase("recording");
        const heard = conversation
          ? await module.listenConversation(options.microphone)
          : await module.listen(options.microphone);
        if (generation.current !== token || AppState.currentState !== "active") return;
        if (!heard.trim()) setError(conversation ? hubCopy.talkSilence : hubCopy.noSpeech);
        else setTranscript({ token, text: heard });
      })
      .catch((cause: unknown) => {
        if (generation.current !== token) return;
        const limit =
          typeof cause === "object" &&
          cause !== null &&
          "code" in cause &&
          cause.code === "speech_limit";
        setError(
          limit
            ? hubCopy.talkTooLong
            : options.microphone
              ? hubCopy.micUnavailable
              : hubCopy.busyMic,
        );
      })
      .finally(() => {
        if (generation.current === token) setLocalPhase("idle");
      });
  }

  const { audioLevels } = voice;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the upstream recorder has no end-of-utterance event; only end this workbench's own capture after speech followed by silence
  useEffect(() => {
    if (useLocal || phase !== "recording") return;
    const ownsCapture = () => listening.current && session.getSnapshot().ownerKey === ownerKey;
    if (!conversation) {
      const timeout = setTimeout(() => {
        if (ownsCapture()) void session.controller.stop();
      }, 9_000);
      return () => clearTimeout(timeout);
    }
    const started = Date.now();
    let lastVoice = 0;
    const timer = setInterval(() => {
      if (!ownsCapture()) return;
      const now = Date.now();
      // The upstream meter publishes normalized samples every 80 ms. Ignore taps.
      const recent = audioLevels.get().slice(-4);
      if (recent.filter((level) => level > 0.08).length >= 2) lastVoice = now;
      if (now - started >= 45_000 || (!lastVoice && now - started >= 15_000)) {
        clearInterval(timer);
        listening.current = false;
        discard();
        setError(lastVoice ? hubCopy.talkTooLong : hubCopy.talkSilence);
      } else if (lastVoice && now - lastVoice >= 1_100) {
        clearInterval(timer);
        void session.controller.stop();
      }
    }, 160);
    return () => clearInterval(timer);
  }, [audioLevels, conversation, discard, ownerKey, phase, session, useLocal]);

  function read(text: string, listenAfter = false, onEnd?: () => void) {
    if (!mounted.current || isBusy || AppState.currentState !== "active" || !text.trim()) return;
    offline?.cancelWake();
    setError("");
    const token = ++generation.current;
    setSpeaking(true);
    void narrate(playbackId, text, settings).then((result) => {
      if (generation.current !== token) return;
      setSpeaking(false);
      if (result === "error")
        setError(settings.provider === "local" ? hubCopy.localFailed : hubCopy.systemFailed);
      if (result === "done" && listenAfter) listen();
      else onEnd?.();
    });
  }

  function runTrial() {
    if (!demo || !offline || isBusy || !prepared || trialActive.current) return;
    const module = offline;
    cancel();
    trialActive.current = true;
    setTrial(true);
    setReport(hubCopy.trialCountdown);
    void allowVoice(true)
      .then(async (allowed) => {
        if (!trialActive.current) return;
        if (!allowed || AppState.currentState !== "active") {
          setReport(hubCopy.trialPermissions);
          return;
        }
        const result = await module.startTrial();
        if (trialActive.current) setReport(result);
      })
      .catch(() => {
        if (trialActive.current) setReport(hubCopy.trialFailed);
      })
      .finally(() => {
        if (!trialActive.current) return;
        trialActive.current = false;
        setTrial(false);
      });
  }

  return {
    authorizeConversation,
    read,
    stopSpeech,
    speaking,
    listen,
    cancel,
    stop: () => {
      if (useLocal) offline?.finish();
      else void voice.stop();
    },
    isAvailable,
    isBusy,
    phase,
    error: error || (!useLocal && !demo ? voice.state.error : null),
    canSwitch: !demo && !!offline && (options.useHostVoice || global.isAvailable),
    useLocal,
    input: useLocal
      ? prepared
        ? hubCopy.ready
        : prepared === false
          ? hubCopy.localMicFailed
          : hubCopy.loading
      : isAvailable
        ? hubCopy.hostVoice
        : hubCopy.noVoice,
    output: settings.provider === "local" ? hubCopy.hostSpeech : hubCopy.systemSpeech,
    trial,
    report,
    canTrial: demo && !!prepared,
    runTrial,
    endTrial: () => offline?.endTrial(),
  };
}
