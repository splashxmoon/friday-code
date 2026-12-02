import { useEffect, useState } from "react";
import { SettingsGroup, SettingsRow as Row } from "@/components/dass";
import { Switch, Choice } from "./settings-kit.js";
import { Select } from "@/components/affect";
import { hostApi } from "./local.js";
import { groupOwn } from "./own-groups.js";
import type { OwnModelView } from "../runner/own-models.js";
import type { Identity } from "./storage.js";
import { modelStatus, type ModelStatus } from "./voice.js";
import { platformOf, talkLabel } from "./voice-keys.js";
import { setVoicePrefs, useVoicePrefs } from "./voice-prefs.js";
import { isSpeechModel, LANGUAGES, mb } from "./voice-text.js";
import { useT } from "./i18n/index.js";

/**
 * Settings › General › Voice (voice-S, Arun 2026-11-09): where speech is made into words, how talking starts, the language, and
 * whether it is sent when you stop. With the app's own controls, as the rest of Settings has them.
 */

type Speech = { id: string; model: string; label: string };

/** The speech models on the servers saved in Your models: each server asked once for its list, its Whisper and transcribe models kept. */
function useSpeechModels(identity: Identity, on: boolean): { list: Speech[] | null; error: string } {
  const [list, setList] = useState<Speech[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!on) return;
    let live = true;
    void (async () => {
      try {
        const { models } = await hostApi<{ models: OwnModelView[] }>(identity, "/api/runner/models.own.list");
        const found: Speech[] = [];
        for (const g of groupOwn(models)) {
          // The server's key is the one a model saved there carries: asked through that model, as List models does.
          const via = g.models.find((m) => m.hasKey) ?? g.models[0]!;
          const r = await hostApi<{ models: string[] }>(identity, "/api/runner/models.own.discover", { method: "POST", body: JSON.stringify({ id: via.id }) }).catch(() => ({ models: [] as string[] }));
          for (const m of r.models.filter(isSpeechModel)) found.push({ id: via.id, model: m, label: `${g.host.replace(/\/v1$/, "")} · ${m}` });
        }
        if (live) setList(found);
      } catch (e) {
        if (live) (setList([]), setError((e as Error).message));
      }
    })();
    return () => void (live = false);
  }, [identity, on]);
  return { list, error };
}

export function VoiceSection({ identity }: { identity: Identity }) {
  const t = useT();
  const prefs = useVoicePrefs();
  const [model, setModel] = useState<ModelStatus | null>(null);
  useEffect(() => void modelStatus().then(setModel, () => {}), []);
  const speech = useSpeechModels(identity, prefs.engine === "key");
  const keys = talkLabel(platformOf(navigator.platform));
  const picked = prefs.own && prefs.ownModel ? `${prefs.own}|${prefs.ownModel}` : "";
  const size = model ? ` ${mb(model.bytes)}` : "";
  const options: [VoicePick, string, string][] = [
    ["here", t("settings.voice.here", "On this computer"), model?.ready ? t("settings.voice.here.ready", "Private and works offline. Downloaded ({size}).", { size: size.trim() }) : t("settings.voice.here.download", "Private and works offline. A one-time{size} download.", { size })],
    ["key", t("settings.voice.key", "With your own key"), t("settings.voice.key.hint", "Faster, through a speech model on a key you saved in Your models.")],
  ];
  return (
    <section className="flex flex-col gap-5">
      <SettingsGroup>
        {/* The two ways side by side under their label, each with its radio (Arun, 2026-11-16: "design better"). */}
        <Row stack label={t("settings.voice.engineLabel", "Turn your voice into text")} hint={t("settings.voice.engineHint", "Where your speech is made into words")}>
          <div className="voice-picks" role="radiogroup" aria-label={t("settings.voice.engineLabel", "Turn your voice into text")}>
            {options.map(([v, name, sub]) => (
              <button key={v} type="button" role="radio" aria-checked={prefs.engine === v} className="voice-pick" data-on={prefs.engine === v || undefined} onClick={() => setVoicePrefs({ engine: v })}>
                <span className="voice-pick-dot" aria-hidden />
                <span className="voice-pick-text">
                  <span className="voice-pick-name">{name}</span>
                  <span className="voice-pick-sub">{sub}</span>
                </span>
              </button>
            ))}
          </div>
        </Row>
        {prefs.engine === "key" && (
          <Row
            label={t("settings.voice.model", "Speech model")}
            hint={
              speech.list && !speech.list.length
                ? speech.error || t("settings.voice.model.none", "None of the servers in Your models lists a speech model. Add one there: OpenAI's gpt-4o-mini-transcribe, or Groq's whisper-large-v3-turbo.")
                : t("settings.voice.model.hint", "The recording goes to this server, with its key, and nowhere else")
            }
          >
            <Select
              className="voice-select"
              aria-label={t("settings.voice.model", "Speech model")}
              value={picked || null}
              disabled={!speech.list?.length}
              placeholder={speech.list === null ? t("settings.voice.model.loading", "Reading your servers…") : speech.list.length ? t("settings.voice.model.pick", "Pick one") : t("settings.voice.model.noneFound", "None found")}
              options={[
                ...(speech.list ?? []).map((s) => ({ value: `${s.id}|${s.model}`, label: s.label })),
                // Picked before and not listed now (the server is down): still shown as picked.
                ...(picked && speech.list && !speech.list.some((s) => `${s.id}|${s.model}` === picked) ? [{ value: picked, label: prefs.ownModel }] : []),
              ]}
              onChange={(v) => {
                const [own, ...rest] = v.split("|");
                setVoicePrefs({ own: own ?? "", ownModel: rest.join("|") });
              }}
            />
          </Row>
        )}
        <Row label={t("settings.voice.start", "Start talking")} hint={t("settings.voice.start.hint", "The mic in the box always works too")}>
          <Choice
            label={t("settings.voice.start", "Start talking")}
            value={prefs.start}
            onChange={(v) => setVoicePrefs({ start: v })}
            options={[
              ["hold", t("settings.voice.start.hold", "Hold {keys}", { keys })],
              ["tap", t("settings.voice.start.tap", "Tap {keys}", { keys })],
            ]}
          />
        </Row>
        <Row label={t("settings.voice.language", "Language")} hint={t("settings.voice.language.hint", "What you speak")}>
          <Select className="voice-select" aria-label={t("settings.voice.language", "Language")} value={prefs.language} options={LANGUAGES.map(([code, name]) => ({ value: code, label: name }))} onChange={(v) => setVoicePrefs({ language: v })} />
        </Row>
        <Row label={t("settings.voice.sendOnStop", "Send when you stop")} hint={prefs.send ? t("settings.voice.sendOnStop.on", "On: three words or more are sent as you stop; fewer wait in the box") : t("settings.voice.sendOnStop.off", "Off: the words wait in the box for you to read first")}>
          <Switch aria-label={t("settings.voice.sendOnStop", "Send when you stop")} checked={prefs.send} onCheckedChange={(v) => setVoicePrefs({ send: v })} />
        </Row>
      </SettingsGroup>
    </section>
  );
}

type VoicePick = "here" | "key";
