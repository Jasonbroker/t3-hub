import type { ComponentProps } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { WorkbenchEntry } from "../hub/WorkbenchEntry";
import { WorkspaceEmptyDetail as Detail } from "./WorkspaceEmptyDetail.tsx";

export function WorkspaceEmptyDetail(props: ComponentProps<typeof Detail>) {
  const insets = useSafeAreaInsets();
  if (props.tab !== undefined || props.onAddConnection) return <Detail {...props} />;
  return (
    <View className="flex-1 bg-screen">
      <Detail {...props} />
      <View style={{ alignItems: "center", paddingBottom: 30 + insets.bottom }}>
        <WorkbenchEntry />
      </View>
    </View>
  );
}
