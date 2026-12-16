"use client";

import { adminFetch } from "@/lib/admin-offline";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Lightbulb, MessageSquare, Radar, Save, Search, Sparkles } from "lucide-react";
import { AdminCollapsibleSection } from "@/components/admin/AdminCollapsibleSection";
import { Button } from "@/components/ui/button";
import { ADMIN_RESEARCH_PATH } from "@/lib/admin-config";
import {
  CUSTOMER_THEMES, RADAR_LANGUAGES, RADAR_PILLARS, RADAR_PILLAR_IDS,
  type RadarAnalysis, type RadarEvidence, type RadarTopic,
} from "@/lib/market-radar";
import { escapeHtml } from "@/lib/research-doc-utils";

const solutionsTitle = "Solutions recherchées et recommandations possibles des assistants IA";
const gapsTitle = "Lacunes et pistes de positionnement au Maroc";
const ideasTitle = "Idées de produits et bundles TefLook";
const googleContext = "Suggestions Google localisées au Maroc. Elles donnent des pistes de recherche, sans mesure de volume ni données d’usage des assistants IA.";
const customerContext = "Thèmes des questions et objections repérés sur 90 jours dans les sources client accessibles. Les libellés regroupent les messages par sujet.";

function signalTexts(evidence: RadarEvidence) {
  return evidence.signals.map(({ theme, whatsapp, persona }) => {
    const sources = [whatsapp ? `WhatsApp (${whatsapp})` : "", persona ? `Customer Persona (${persona})` : ""];
    return `${CUSTOMER_THEMES[theme].label} · ${sources.filter(Boolean).join(" · ")}`;
  });
}

function notesHtml(evidence: RadarEvidence, analysis: RadarAnalysis | null, topic: RadarTopic) {
  const paragraph = (line: string) => `<p dir="auto">${escapeHtml(line)}</p>`;
  const list = (lines: string[], fallback: string) => lines.length
    ? `<ul>${lines.map((line) => `<li dir="auto">${escapeHtml(line)}</li>`).join("")}</ul>`
    : paragraph(fallback);
  return [
    paragraph(`Maroc · ${topic.language} · 5–15 ans · Sans écran · ${new Date(evidence.collectedAt).toLocaleString("fr-MA")}`),
    analysis ? `<h2>${solutionsTitle}</h2>${list(analysis.solutions, "")}
      <h2>${gapsTitle}</h2>${list(analysis.gaps, "")}
      <h2>${ideasTitle}</h2>${analysis.ideas.map((idea) =>
        `<h3 dir="auto">${escapeHtml(idea.name)}</h3>${paragraph(idea.concept)}${paragraph(idea.validation)}`).join("")}` : "",
    "<h2>Google Suggest</h2>", paragraph(googleContext),
    list(evidence.suggestions.map(({ language, query }) => `[${language.toUpperCase()}] ${query}`), "Aucune suggestion pour ce sujet."),
    "<h2>Questions et objections client</h2>", paragraph(customerContext),
    list(signalTexts(evidence), "Aucun signal client pertinent pour ce sujet."),
    evidence.notices.length ? list(evidence.notices, "") : "",
  ].join("");
}

async function post<T>(path: string, data: object): Promise<T> {
  const response = await adminFetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error || "La requête a échoué. Réessayez.");
  return result;
}

export function DemandRadar({ onSaved }: { onSaved: () => void }) {
  const [topic, setTopic] = useState<RadarTopic>({ pillar: null, keyword: "", language: "FR+AR" });
  const [snapshot, setSnapshot] = useState<{ topic: RadarTopic; evidence: RadarEvidence } | null>(null);
  const [analysis, setAnalysis] = useState<RadarAnalysis | null>(null);
  const [pending, setPending] = useState<"collect" | "analyze" | "save" | null>(null);
  const [error, setError] = useState("");
  const [savedId, setSavedId] = useState("");
  const evidence = snapshot?.evidence;
  const hasEvidence = Boolean(evidence?.suggestions.length || evidence?.signals.length);

  function changeTopic(update: Partial<RadarTopic>) {
    setTopic((previous) => ({ ...previous, ...update }));
    setSnapshot(null);
    setAnalysis(null);
    setSavedId("");
    setError("");
  }

  async function collect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending("collect");
    setError("");
    setSnapshot(null);
    setAnalysis(null);
    setSavedId("");
    try {
      const evidence = await post<RadarEvidence>("/api/research/radar", { action: "collect", topic });
      setSnapshot({ topic, evidence });
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setPending(null);
    }
  }

  async function analyze() {
    if (!snapshot || !hasEvidence || pending) return;
    setPending("analyze");
    setError("");
    try {
      const result = await post<Pick<RadarEvidence, "signals" | "notices"> & { analysis: RadarAnalysis }>(
        "/api/research/radar",
        { action: "analyze", topic: snapshot.topic, suggestions: snapshot.evidence.suggestions },
      );
      setSnapshot({
        ...snapshot,
        evidence: {
          ...snapshot.evidence,
          signals: result.signals,
          notices: [...new Set([...snapshot.evidence.notices.filter((notice) => notice.startsWith("Google Suggest")), ...result.notices])],
        },
      });
      setAnalysis(result.analysis);
      setSavedId("");
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setPending(null);
    }
  }

  async function save() {
    if (!snapshot || !hasEvidence || pending || savedId) return;
    setPending("save");
    setError("");
    const { topic, evidence } = snapshot;
    const pillar = topic.pillar ? RADAR_PILLARS[topic.pillar].label : "";
    try {
      const result = await post<{ entry: { id: string } }>("/api/research", {
        product_name: `Radar Maroc · ${topic.keyword.trim() || pillar}`,
        pillar_category: pillar || "Radar Maroc",
        target_market: "MA",
        age_group: "5 - 15 ans",
        status: "En analyse",
        rich_notes_html: notesHtml(evidence, analysis, topic),
      });
      setSavedId(result.entry.id);
      onSaved();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
        <h2 className="flex items-center gap-2 text-xl font-bold"><Radar size={22} className="text-brand-teal" /> Radar de demande</h2>
        <p className="mt-1 text-sm text-muted-foreground">Maroc · Parents d’enfants de 5 à 15 ans · Jeux et activités sans écran</p>
        <form onSubmit={collect} className="mt-5">
          <fieldset disabled={Boolean(pending)} className="space-y-4">
            <legend className="mb-2 text-sm font-semibold">Pilier de développement</legend>
            <div className="flex flex-wrap gap-2">
              {RADAR_PILLAR_IDS.map((pillar) => (
                <Button key={pillar} type="button" size="sm" variant={topic.pillar === pillar ? "teal" : "outline"}
                  aria-pressed={topic.pillar === pillar} className="h-auto min-h-8 whitespace-normal py-1.5 text-left"
                  onClick={() => changeTopic({ pillar: topic.pillar === pillar ? null : pillar })}>
                  {RADAR_PILLARS[pillar].label}
                </Button>
              ))}
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <label className="grid min-w-48 flex-1 gap-1.5 text-sm font-medium">
                Mot-clé ou sujet personnalisé
                <input dir="auto" maxLength={100} value={topic.keyword} onChange={(event) => changeTopic({ keyword: event.target.value })}
                  placeholder="Ex. jeu de logique, ألعاب التفكير" className="h-10 rounded-lg border border-border bg-background px-3 text-sm" />
              </label>
              <label className="grid gap-1.5 text-sm font-medium">
                Langue
                <select value={topic.language}
                  onChange={(event) => changeTopic({ language: event.target.value as RadarTopic["language"] })}
                  className="h-10 rounded-lg border border-border bg-background px-3 text-sm">
                  {RADAR_LANGUAGES.map((language) => <option key={language}>{language}</option>)}
                </select>
              </label>
              <Button type="submit" disabled={!topic.pillar && !topic.keyword.trim()} className="gap-2">
                <Search size={16} /> {pending === "collect" ? "Collecte…" : "Collecter les signaux"}
              </Button>
            </div>
          </fieldset>
        </form>
      </section>
      {error && <p role="alert" className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-sm text-rose-700 dark:text-rose-300">{error}</p>}
      {evidence && (
        <>
          {evidence.notices.length > 0 && <p role="status" className="text-sm text-muted-foreground">{evidence.notices.join(" ")}</p>}
          <div className="admin-page-actions flex flex-wrap items-center gap-2.5">
            <Button type="button" disabled={!hasEvidence || Boolean(pending)} onClick={analyze} className="gap-2">
              <Sparkles size={16} /> {pending === "analyze" ? "Analyse en cours…" : "Analyser le marché"}
            </Button>
            <Button type="button" variant="outline" disabled={!hasEvidence || Boolean(pending) || Boolean(savedId)} onClick={save} className="gap-2">
              <Save size={16} /> {pending === "save" ? "Enregistrement…" : "Enregistrer note"}
            </Button>
            {savedId && <Link prefetch={false} href={`${ADMIN_RESEARCH_PATH}/${savedId}`} className="text-sm font-semibold text-brand-teal underline">Ouvrir la note</Link>}
          </div>
          {analysis && (
            <AdminCollapsibleSection title="Résultats de l’analyse de marché" icon={Lightbulb} tone="ochre"
              contentClassName="grid gap-4 lg:grid-cols-2">
              {([{ title: solutionsTitle, items: analysis.solutions }, { title: gapsTitle, items: analysis.gaps }]).map(({ title, items }) => (
                <div key={title} className="rounded-2xl border border-border bg-card p-5">
                  <h3 className="font-bold">{title}</h3>
                  <ul className="mt-3 list-disc space-y-2 pl-5 text-sm">{items.map((item, index) => <li key={index} dir="auto">{item}</li>)}</ul>
                </div>
              ))}
              <div className="rounded-2xl border border-border bg-card p-5 lg:col-span-2">
                <h3 className="font-bold">{ideasTitle}</h3>
                <ul className="mt-3 grid gap-3 md:grid-cols-2">
                  {analysis.ideas.map((idea, index) => (
                    <li key={index} className="space-y-1.5 rounded-xl bg-muted/50 p-3 text-sm">
                      <h4 dir="auto" className="font-semibold">{idea.name}</h4>
                      <p dir="auto">{idea.concept}</p>
                      <p dir="auto" className="text-muted-foreground">{idea.validation}</p>
                    </li>
                  ))}
                </ul>
              </div>
            </AdminCollapsibleSection>
          )}
          <div className="grid items-start gap-3 md:grid-cols-2">
            <AdminCollapsibleSection title="Google Suggest" icon={Search} count={String(evidence.suggestions.length)}>
              <p className="text-xs text-muted-foreground">{googleContext}</p>
              {evidence.suggestions.length ? (
                <ul className="mt-3 max-h-80 divide-y divide-border overflow-y-auto text-sm">
                  {evidence.suggestions.map(({ language, query }) => (
                    <li key={`${language}:${query}`} className="flex items-baseline gap-2 py-2">
                      <span className="text-xs font-bold uppercase text-muted-foreground">{language}</span><span dir="auto">{query}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="mt-3 text-sm">Aucune suggestion pour ce sujet.</p>}
            </AdminCollapsibleSection>
            <AdminCollapsibleSection title="Questions et objections client" icon={MessageSquare} tone="coral">
              <p className="text-xs text-muted-foreground">{customerContext}</p>
              {evidence.signals.length ? (
                <ul className="mt-3 divide-y divide-border text-sm">
                  {signalTexts(evidence).map((line) => <li key={line} className="py-2">{line}</li>)}
                </ul>
              ) : <p className="mt-3 text-sm">Aucun signal client pertinent pour ce sujet.</p>}
            </AdminCollapsibleSection>
          </div>
        </>
      )}
    </div>
  );
}
