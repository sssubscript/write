import type { WriteConfig } from "../lib/config";
import type { ScreenplayParagraph } from "../lib/fdx";
import type { DeviceIdentity } from "../lib/identity";
import type { LocalProject } from "../lib/project";
import type { ScriptRecord } from "../lib/script_registry";
import { IdentityCard } from "./IdentityCard";
import { SceneList } from "./SceneList";

type ScenePanelTab = "scenes" | "scripts";

function PanelTab({
  tab,
  activeTab,
  onSelect,
  label,
  count,
}: {
  tab: ScenePanelTab;
  activeTab: ScenePanelTab;
  onSelect: (tab: ScenePanelTab) => void;
  label: string;
  count: number;
}) {
  return (
    <button
      className={activeTab === tab ? "is-active" : ""}
      type="button"
      role="tab"
      aria-selected={activeTab === tab}
      onClick={() => onSelect(tab)}
    >
      {label} <b>{count}</b>
    </button>
  );
}

function ScriptList({
  scripts,
  projectId,
  workingVersionLabel,
  onSwitch,
  onNewScript,
}: {
  scripts: ScriptRecord[];
  projectId: string;
  workingVersionLabel: string;
  onSwitch: (projectId: string) => void;
  onNewScript: () => void;
}) {
  return (
    <nav className="scene-list script-list" aria-label="Scripts">
      {scripts.map((script) => (
        <button
          className={script.id === projectId ? "is-active" : ""}
          type="button"
          key={script.id}
          onClick={() => onSwitch(script.id)}
        >
          <span>{script.id === projectId ? workingVersionLabel : "DRAFT"}</span>
          {script.title}
        </button>
      ))}
      <button className="script-list__new" type="button" onClick={onNewScript}>
        <span>＋</span> New script
      </button>
    </nav>
  );
}

export function ScenePanel(props: {
  project: LocalProject | null;
  scenes: ScreenplayParagraph[];
  isHistoryPreview: boolean;
  tab: ScenePanelTab;
  onTabChange: (tab: ScenePanelTab) => void;
  scripts: ScriptRecord[];
  projectId: string;
  workingVersionLabel: string;
  onSwitchScript: (projectId: string) => void;
  onNewScript: () => void;
  identity: DeviceIdentity | null;
  setIdentity: (identity: DeviceIdentity) => void;
  config: WriteConfig;
}) {
  return (
    <aside className="scene-panel">
      <div className="panel-heading panel-heading-tabs" role="tablist" aria-label="Write navigation">
        <PanelTab
          tab="scenes"
          activeTab={props.tab}
          onSelect={props.onTabChange}
          label="Scenes"
          count={props.scenes.length}
        />
        <PanelTab
          tab="scripts"
          activeTab={props.tab}
          onSelect={props.onTabChange}
          label="Scripts"
          count={props.scripts.length}
        />
      </div>
      {props.tab === "scenes" ? (
        <SceneList
          project={props.project}
          scenes={props.scenes}
          isHistoryPreview={props.isHistoryPreview}
        />
      ) : (
        <ScriptList
          scripts={props.scripts}
          projectId={props.projectId}
          workingVersionLabel={props.workingVersionLabel}
          onSwitch={props.onSwitchScript}
          onNewScript={props.onNewScript}
        />
      )}
      <IdentityCard identity={props.identity} setIdentity={props.setIdentity} config={props.config} />
    </aside>
  );
}
