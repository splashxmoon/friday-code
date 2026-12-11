/** Settings › Coding tools › Default models: the model each tool starts on (../default-models.ts; the 2026-12-09 audit's fix 14). */
import { useState } from "react";
import { Select } from "@/components/affect";
import { ENGINE_MODEL_INFO, ENGINE_NAMES, type EngineTool } from "../../types.js";
import { EngineMark } from "../BrandMarks.js";
import { defaultModelOf, pickableTools, setDefaultModel } from "../default-models.js";
import { useMachine } from "../local.js";
import type { Identity } from "../storage.js";
import { SetRow, SetSection } from "./kit.js";

const OWN = "own";

export function DefaultModelsSection({ identity }: { identity: Identity }) {
  const { state: machine } = useMachine(identity);
  const tools = pickableTools((t) => machine.tools.some((x) => x.tool === t && !!x.path && !x.unavailable));
  // Read once and kept here as it changes: the store is this computer's, read again by each new session.
  const [set, setSet] = useState<Record<string, string>>(() => Object.fromEntries(tools.map((t) => [t, defaultModelOf(t) ?? OWN])));
  if (!tools.length) return null;
  return (
    <SetSection id="default-models" title="Default models">
      {tools.map((t, i) => (
        <SetRow key={t} label={ENGINE_NAMES[t]} icon={<EngineMark tool={t} size={18} />} {...(i === 0 ? { setting: "default-model" } : {})}>
          <Select
            className="voice-select"
            size="sm"
            aria-label={`${ENGINE_NAMES[t]}'s default model`}
            value={set[t] ?? defaultModelOf(t) ?? OWN}
            options={[
              { value: OWN, label: "Its own default" },
              ...ENGINE_MODEL_INFO[t].filter((m) => !m.gate).map((m) => ({ value: m.id, label: m.label, ...(m.id === "auto" ? { description: m.blurb } : {}) })),
            ]}
            onChange={(v) => {
              setDefaultModel(t, v === OWN ? "" : v);
              setSet((s) => ({ ...s, [t]: v }));
            }}
          />
        </SetRow>
      ))}
    </SetSection>
  );
}
