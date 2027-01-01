import { PermissionsAndroid, Platform, TurboModuleRegistry, type TurboModule } from "react-native";

export type DeskMic = {
  readonly id: number;
  readonly kind: "micInternal" | "micUsb" | "micWired" | "micBluetooth" | "micExternal";
};
interface OfflineVoice extends TurboModule {
  prepare(): Promise<boolean>;
  inputs(): Promise<DeskMic[]>;
  listen(device: number): Promise<string>;
  listenConversation(device: number): Promise<string>;
  waitForWake(device: number): Promise<boolean>;
  cancelWake(): void;
  finish(): void;
  cancel(): void;
  startTrial(): Promise<string>;
  endTrial(): void;
}

export const offline =
  Platform.OS === "android" ? TurboModuleRegistry.get<OfflineVoice>("HubOfflineVoice") : null;

export async function allowVoice(trial = false) {
  const mic = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
  const notifications = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
  const granted = PermissionsAndroid.RESULTS.GRANTED;
  if (trial && Number(Platform.Version) >= 33 && !(await PermissionsAndroid.check(notifications))) {
    if ((await PermissionsAndroid.request(notifications)) !== granted) return false;
  }
  return (
    (await PermissionsAndroid.check(mic)) || (await PermissionsAndroid.request(mic)) === granted
  );
}
