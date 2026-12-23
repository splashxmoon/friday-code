import { useEffect, useRef } from "react";
import { SegmentedControl } from "@/components/affect";
import type { Identity } from "../storage.js";
import type { WorkspaceUsage } from "../workspace-types.js";
import { ApiKeysTab } from "./api-keys.js";
import { MODELS_TABS, type ModelsTab } from "./tabs.js";
import { ThisComputerTab } from "./this-computer.js";
import { UsageTab } from "./usage-tab.js";
import "./models-page.css";

/**
 * The Models page (Arun, 2026-12-22): what your coding tools have left and have used, the models on this computer, and your own API
 * keys. Its three tabs sit at the top right, level with whichever section comes first; there is no page title.
 *
 * `solo`: your own coding tools, on your own plans: Friday's own agent isn't there.
 */
export function ModelsPage({ identity, workspace, tab, at, onTab, onTools, solo = false }: { identity: Identity; workspace: WorkspaceUsage | null; tab: ModelsTab; /** A setting asked for by name (a link, Settings' search): brought into view once its tab is drawn. */ at?: string | undefined; onTab: (tab: ModelsTab) => void; /** To Settings › Coding tools. */ onTools: () => void; solo?: boolean }) {
  const page = useRef<HTMLDivElement>(null);
  // Each tab from its top: the sheet they share kept the last one's scroll.
  useEffect(() => {
    let el: HTMLElement | null = page.current;
    while (el && !(el.scrollTop > 0)) el = el.parentElement;
    el?.scrollTo(0, 0);
  }, [tab]);
  useEffect(() => {
    if (!at) return;
    let tries = 0;
    let timer = 0;
    const look = () => {
      const row = page.current?.querySelector<HTMLElement>(`[data-setting="${at}"]`);
      if (row) return void (row.offsetTop > 120 && row.scrollIntoView({ block: "start" }));
      if (++tries < 40) timer = window.setTimeout(look, 100);
    };
    timer = window.setTimeout(look, 30);
    return () => clearTimeout(timer);
  }, [at, tab]);
  return (
    <div className="page conns-page mdp" ref={page} data-tab={tab}>
      <div className="mdp-wrap">
        <div className="mdp-tabs">
          <SegmentedControl variant="tray" kind="tabs" aria-label="Models" value={tab} options={MODELS_TABS.map((t) => ({ ...t, controls: "mdp-panel" }))} onChange={(t) => onTab(t as ModelsTab)} />
        </div>
        <div id="mdp-panel" role="tabpanel" aria-label={MODELS_TABS.find((t) => t.value === tab)!.label} className="mdp-panel">
          {tab === "usage" ? <UsageTab identity={identity} solo={solo} onTools={onTools} /> : tab === "computer" ? <ThisComputerTab identity={identity} /> : <ApiKeysTab identity={identity} workspace={workspace} />}
        </div>
      </div>
    </div>
  );
}
