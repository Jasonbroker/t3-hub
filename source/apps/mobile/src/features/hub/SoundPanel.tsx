import IconVolume from "@tabler/icons-react-native/IconVolume";
import IconRefresh from "@tabler/icons-react-native/IconRefresh";
import IconPlayerStop from "@tabler/icons-react-native/IconPlayerStop";
import IconDeviceDesktop from "@tabler/icons-react-native/IconDeviceDesktop";
import IconCheck from "@tabler/icons-react-native/IconCheck";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";
import { canConverse } from "@t3tools/client-runtime/hub";

import { AppText as Text } from "../../components/ui/AppText";
import { Action, palette as p, styles as s } from "./controls";
import type { ConsoleProps } from "./HubConsole";
import { allowVoice, offline, type DeskMic } from "./offline";
import type { useHubVoice } from "./useHubVoice";
import { PanelFrame } from "./WorkbenchLayout";
import { hubCopy as c } from "./zh-CN";

function Toggle(props: {
  readonly title: string;
  readonly hint: string;
  readonly on: boolean;
  readonly change: () => void;
  readonly disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={props.title}
      accessibilityHint={props.hint}
      accessibilityState={{ checked: props.on, disabled: props.disabled }}
      disabled={props.disabled}
      onPress={props.change}
      style={[
        s.row,
        s.separator,
        { gap: 14, paddingVertical: 12, opacity: props.disabled ? 0.58 : 1 },
      ]}
    >
      <View style={[s.grow, { gap: 6 }]}>
        <Text style={s.headline}>{props.title}</Text>
        <Text style={s.label}>{props.hint}</Text>
      </View>
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={{
          width: 54,
          height: 32,
          borderRadius: 20,
          padding: 4,
          backgroundColor: props.on ? p.accent : p.edge,
          alignItems: props.on ? "flex-end" : "flex-start",
        }}
      >
        <View
          style={{
            width: 24,
            height: 24,
            borderRadius: 12,
            backgroundColor: props.on ? p.darkInk : p.mute,
          }}
        />
      </View>
    </Pressable>
  );
}

export function SoundPanel({
  desk,
  voice,
  beginConversation,
}: {
  readonly desk: ConsoleProps;
  readonly voice: ReturnType<typeof useHubVoice>;
  readonly beginConversation: () => void;
}) {
  const { options, changeOptions } = desk;
  const { width, height } = useWindowDimensions();
  const wide = width >= 900 && width > height;
  const [mics, setMics] = useState<DeskMic[]>([]);
  const [denied, setDenied] = useState(false);
  const request = useRef(0);
  const showMics = voice.useLocal && !!offline;
  const refresh = useCallback(() => {
    if (!showMics || !offline) return;
    const id = ++request.current;
    void offline
      .inputs()
      .then((inputs) => {
        if (id === request.current) setMics(inputs);
      })
      .catch(() => {
        if (id === request.current) setMics([]);
      });
  }, [showMics]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Android input ids are transient, re-read them when the active voice source changes
  useEffect(() => {
    refresh();
    return () => {
      request.current++;
    };
  }, [refresh]);
  const missing =
    showMics && !!options.microphone && !mics.some((m) => m.id === options.microphone);
  const busy = voice.isBusy;
  const enable = (option: "handsFree" | "wake") => {
    if (options[option]) {
      changeOptions({ [option]: false });
      return;
    }
    void allowVoice()
      .then((granted) => {
        setDenied(!granted);
        if (granted)
          changeOptions(option === "wake" ? { wake: true } : { announce: true, handsFree: true });
      })
      .catch(() => setDenied(true));
  };
  return (
    <PanelFrame
      label={c.controls}
      wide={wide}
      exit={() => {
        voice.cancel();
        desk.show(null);
      }}
    >
      <View style={{ flexDirection: wide ? "row" : "column", gap: wide ? 40 : 16 }}>
        <View style={[wide && s.grow, { gap: 8 }]}>
          <View style={[s.row, { gap: 12 }]}>
            <IconDeviceDesktop size={24} color={desk.awake ? p.accent : p.warn} />
            <Text style={[s.label, s.grow, { color: desk.awake ? p.accent : p.warn }]}>
              {desk.awake ? c.screenAwake : c.screenNormal}
            </Text>
          </View>
          <Toggle
            title={c.conversation}
            hint={c.conversationHint}
            on={desk.conversation}
            disabled={
              !desk.conversation &&
              (busy || !voice.isAvailable || missing || !desk.items.some(canConverse))
            }
            change={() => {
              if (desk.conversation) {
                voice.cancel();
                desk.endConversation();
              } else beginConversation();
            }}
          />
          <Toggle
            title={c.announcements}
            hint={c.soundHint}
            on={options.announce}
            change={() => changeOptions({ announce: !options.announce, handsFree: false })}
          />
          {showMics ? (
            <>
              {!desk.conversation ? (
                <Toggle
                  title={c.handsFree}
                  hint={c.handsFreeHint}
                  on={options.handsFree}
                  disabled={!options.handsFree && (!voice.isAvailable || busy || missing)}
                  change={() => enable("handsFree")}
                />
              ) : null}
              <Toggle
                title={c.wake}
                hint={c.wakeHelp}
                on={options.wake}
                disabled={!options.wake && (!voice.isAvailable || busy || missing)}
                change={() => enable("wake")}
              />
            </>
          ) : null}
          {denied ? <Text style={[s.label, { color: p.warn }]}>{c.micNotGranted}</Text> : null}
        </View>
        <View style={[wide && s.grow, { gap: 22 }]}>
          <View style={{ gap: 8 }}>
            <Text style={s.headline}>{voice.output}</Text>
            <Text style={s.label}>{c.media}</Text>
            <View style={s.wrap}>
              <Action
                small
                active
                icon={voice.speaking ? IconPlayerStop : IconVolume}
                disabled={busy}
                label={voice.speaking ? c.stopReading : c.trySpeech}
                onPress={() => (voice.speaking ? voice.stopSpeech() : voice.read(c.greeting))}
              />
              {!desk.demo ? (
                <Action
                  small
                  label={c.voiceSettings}
                  onPress={desk.onVoiceSettings}
                  disabled={busy}
                />
              ) : null}
            </View>
          </View>
          <View style={{ gap: 12 }}>
            <View style={s.row}>
              <Text style={[s.headline, s.grow]}>{c.micInput}</Text>
              {showMics ? (
                <Action
                  small
                  icon={IconRefresh}
                  label={c.refresh}
                  disabled={busy}
                  onPress={refresh}
                />
              ) : null}
            </View>
            <Text style={s.label}>{voice.input}</Text>
            {showMics ? (
              <>
                <Text style={s.sub}>{c.microphoneHelp}</Text>
                <View style={s.wrap}>
                  {[{ id: 0, kind: "micDefault" as const }, ...mics].map((mic) => {
                    const chosen = options.microphone === mic.id;
                    const matches = mics.filter((other) => other.kind === mic.kind);
                    const label =
                      c[mic.kind] +
                      (matches.length > 1
                        ? " " + String(matches.findIndex((other) => other.id === mic.id) + 1)
                        : "");
                    return (
                      <Action
                        small
                        key={mic.id}
                        label={label}
                        icon={chosen ? IconCheck : undefined}
                        active={chosen}
                        disabled={busy}
                        onPress={() => changeOptions({ microphone: mic.id })}
                      />
                    );
                  })}
                </View>
                {missing ? (
                  <Text style={[s.label, { color: p.warn }]}>{c.micUnavailable}</Text>
                ) : null}
              </>
            ) : null}
            {voice.canSwitch ? (
              <Action
                small
                label={c.switchInput}
                disabled={busy}
                onPress={() => {
                  voice.cancel();
                  changeOptions({
                    useHostVoice: !options.useHostVoice,
                    handsFree: false,
                    wake: false,
                  });
                }}
              />
            ) : null}
          </View>
          {voice.error ? <Text style={[s.label, { color: p.error }]}>{voice.error}</Text> : null}
        </View>
      </View>
      <View
        style={{
          flexDirection: wide ? "row" : "column",
          alignItems: wide ? "center" : "stretch",
          gap: wide ? 22 : 12,
        }}
      >
        <Action
          small={wide}
          label={desk.demo ? c.returnLive : c.demoButton}
          onPress={() => desk.onMode(desk.demo ? "live" : "demo")}
          disabled={busy}
        />
        {desk.demo && voice.canTrial ? (
          <>
            <Text style={[s.label, wide && s.grow]}>{voice.report || c.trialHelp}</Text>
            <Action
              small
              disabled={busy && !voice.trial}
              label={voice.trial ? c.endTrial : c.trial}
              onPress={voice.trial ? voice.endTrial : voice.runTrial}
            />
          </>
        ) : null}
      </View>
    </PanelFrame>
  );
}
