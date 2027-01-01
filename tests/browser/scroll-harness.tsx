import { createRoot } from "react-dom/client";
import "../../src/styles/styles.css";
import type { ChangelogRelease } from "../../src/core/types.js";
import { WhatsNewModal } from "../../src/react/WhatsNewModal.js";

function buildReleases(count: number): ChangelogRelease[] {
  return Array.from({ length: count }, (_, index) => {
    const versionNumber = count - index;
    const version = `0.${versionNumber}.0`;
    return {
      version,
      date: "2026-12-26",
      notice: null,
      intro: [],
      groups: [
        {
          kind: "feature",
          title: "Features",
          items: [
            {
              label: `Feature ${version}`,
              body: `Release notes entry for version ${version}.`,
            },
          ],
        },
        {
          kind: "fix",
          title: "Fixed",
          items: [
            {
              label: `Fix ${version}`,
              body: `Resolved an issue reported in version ${version}.`,
            },
          ],
        },
      ],
    };
  });
}

const releases = buildReleases(30);

createRoot(document.getElementById("root")!).render(
  <WhatsNewModal
    open
    mode="history"
    appName="Fuzen Test App"
    currentVersion={releases[0].version}
    releases={releases}
    reducedMotion
    onClose={() => undefined}
  />,
);
