import { View } from "react-native";

import { AppText } from "../../../components/ui/AppText";
import { WorkspaceConnectionTitle } from "../../home/WorkspaceConnectionTitle";
import { WorkbenchEntry } from "../../hub/WorkbenchEntry";
import { hubCopy } from "../../hub/zh-CN";

/** Keep the host's connection status and environment switcher, with a plain text title. */
export function WorkspaceBrandTitle(props: {
  readonly accessibilityLabel: string;
  readonly onOpenEnvironments: () => void;
}) {
  return (
    <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 4 }}>
      <WorkspaceConnectionTitle
        grow
        onPress={props.onOpenEnvironments}
        brand={
          <AppText
            accessibilityRole="header"
            accessibilityLabel={hubCopy.overline}
            className="text-header-foreground"
            numberOfLines={1}
            style={{ flexShrink: 1, fontSize: 18, fontWeight: "700" }}
          >
            {hubCopy.product}
          </AppText>
        }
      />
      <WorkbenchEntry compact />
    </View>
  );
}
