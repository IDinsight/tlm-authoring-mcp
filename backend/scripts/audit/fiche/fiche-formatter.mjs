#!/usr/bin/env node
/*
 * Keep the fiche's format in the graph: the writing rules and the page layout, on the formatter of
 * each fiche document (one document per national language).
 *
 * The graph holds the format experts read and change. To redo fiches under new guidelines: change the
 * formatter in the graph, `pull` it here, then run the writer (for a wording rule) or only
 * render-fiches.mjs (for a layout rule). `push` goes the other way, onto the DRAFT only: a person
 * reviews it and publishes.
 *
 *   node scripts/audit/fiche/fiche-formatter.mjs push <ci|cp> --by <who> [--apply]
 *   node scripts/audit/fiche/fiche-formatter.mjs pull <ci|cp> [--draft]
 *
 * In the graph a formatter holds one spec per « ## » section of FICHE_FORMAT.md. « Mise en page » also
 * carries fiche-render.json as its `render`, and « Couleur de la langue nationale » the one setting
 * that differs between documents. Env as import-kg (SERVICE_ACCOUNT_KEY_PATH, …).
 */
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";

const dist = (path) => import(new URL(`../../../dist/${path}`, import.meta.url));
const here = (name) => new URL(name, import.meta.url);

const OPENING = "Principe";
const LAYOUT = "Mise en page";
const COLOUR = "Couleur de la langue nationale";
const RENAMED = { "Le déroulement : cinq phases": "Le déroulement : les étapes du guide" };

function fail(message) {
  console.error(`fiche-formatter: ${message}`);
  process.exit(1);
}

/** FICHE_FORMAT.md cut at its « ## » headings; a section keeps its heading. */
function sectionsOf(markdown) {
  const [opening, ...sections] = markdown.split(/^(?=## )/mu);
  return [
    { title: OPENING, content: opening.trim() },
    ...sections.map((section) => ({ title: section.slice(3, section.indexOf("\n")).trim(), content: section.trim() })),
  ];
}

/** What a document's formatter should hold, in order. */
function wantedSpecs(grade, edition) {
  const colours = JSON.parse(readFileSync(here("fiche-colours.json"), "utf8"));
  const colour = colours[grade][edition];
  const render = JSON.parse(readFileSync(here("fiche-render.json"), "utf8"));
  const sections = sectionsOf(readFileSync(here("FICHE_FORMAT.md"), "utf8"));
  const colourSpec = {
    title: COLOUR,
    content: `Le ${edition.toLowerCase()} s'imprime en ${colour}, la couleur du guide de l'enseignant(e) ${grade}.`,
    render: { blocks: { firstLanguage: { textColour: colour } } },
  };
  return [...sections.map((section) => (section.title === LAYOUT ? { ...section, render } : section)), colourSpec]
    .map((spec, i) => ({ ...spec, position: i + 1 }));
}

const titleOf = (node) => String(node.properties.raw?.description ?? "").split("\n")[0].trim();
const rawOf = (node) => node.properties.raw ?? {};

/** The grade's fiche documents, each with its edition, its formatter and the specs under it. */
async function ficheFormatters(store, namespace, slot) {
  const nodes = new Map((await store.listNodes(namespace, slot)).map((node) => [node.id, node]));
  const edges = (await store.listEdges(namespace, slot)).filter((edge) => edge.type === "hasPart");
  const childrenOf = (id, label) => edges.filter((edge) => edge.from === id)
    .map((edge) => nodes.get(edge.to)).filter((node) => node?.labels.includes(label));
  return [...nodes.values()]
    .filter((node) => node.labels.includes("TeachingLearningMaterial") && /^Fiches de leçon – /u.test(titleOf(node)))
    .map((document) => {
      const [formatter, ...others] = childrenOf(document.id, "Formatter");
      if (!formatter || others.length) fail(`« ${titleOf(document)} » should have one formatter, it has ${others.length + (formatter ? 1 : 0)}.`);
      const [grade, edition] = titleOf(document).replace("Fiches de leçon – ", "").split(" ");
      return { grade, edition, formatter, specs: childrenOf(formatter.id, "FormatterSpec") };
    });
}

/** The edits and additions that bring one formatter to what the files say. */
function changesFor({ grade, edition, formatter, specs }) {
  const held = new Map(specs.map((spec) => [RENAMED[titleOf(spec)] ?? titleOf(spec), spec]));
  const edits = [], additions = [];
  for (const { title, content, position, render } of wantedSpecs(grade, edition)) {
    const node = held.get(title);
    held.delete(title);
    if (!node) {
      additions.push({ label: "FormatterSpec", newNodeId: randomUUID(), parentId: formatter.id, title, position, properties: { content, ...(render ? { render } : {}) } });
      continue;
    }
    const raw = rawOf(node);
    const edit = {
      ...(titleOf(node) !== title ? { title } : {}),
      ...(raw.content !== content ? { content } : {}),
      ...(raw.position !== position ? { position } : {}),
      ...(render && !isDeepStrictEqual(raw.render, render) ? { properties: { render } } : {}),
    };
    if (Object.keys(edit).length) edits.push({ nodeId: node.id, ...edit });
  }
  return { edits, additions, unknown: [...held.keys()] };
}

async function push(namespace, store, pointer, { by, apply }) {
  const { runGraphMutation } = await dist("kg-store/index.js");
  const { editNodes, addNodes } = await dist("kg-recipes/index.js");
  const { runAsActor } = await dist("actor.js");
  const formatters = await ficheFormatters(store, namespace, pointer.draftSlot ?? pointer.publishedSlot);
  const changes = formatters.map((formatter) => ({ ...formatter, ...changesFor(formatter) }));
  for (const { grade, edition, edits, additions, unknown } of changes) {
    console.log(`${grade} ${edition}: ${edits.length} spec(s) to change, ${additions.length} to add (${additions.map(({ title }) => title).join(", ")})`);
    if (unknown.length) console.log(`  only in the graph, left alone: ${unknown.join(", ")}`);
  }
  const actor = { id: by, email: null, role: "curator", unknown: false };
  const steps = [
    ["edits", editNodes, changes.flatMap(({ edits }) => edits)],
    ["additions", addNodes, changes.flatMap(({ additions }) => additions)],
  ];
  for (const [label, mutation, items] of steps) {
    if (!items.length) continue;
    const args = { namespace, items };
    const result = await runAsActor(actor, async () => {
      const preview = await runGraphMutation({ namespace, mutation, args });
      if (preview.phase !== "preview" || !apply) return preview;
      return runGraphMutation({ namespace, mutation, args, confirm: true, token: preview.confirmationToken });
    });
    if (result.phase !== (apply ? "apply" : "preview")) fail(`${label} refused (${result.phase}): ${JSON.stringify(result.errors ?? result.message ?? result)}`);
    console.log(`  ${apply ? "staged on the draft" : "would stage"}: ${items.length} ${label}`);
  }
  if (!apply) console.log("Dry run: nothing written. Add --apply to stage it.");
}

async function pull(namespace, store, slot) {
  const formatters = await ficheFormatters(store, namespace, slot);
  const formats = formatters.map(({ grade, edition, specs }) => {
    const ordered = specs.map(rawOf).sort((a, b) => a.position - b.position);
    const named = (title) => ordered.find((raw) => raw.description === title);
    if (!named(LAYOUT)?.render || !named(COLOUR)?.render) fail(`the formatter of ${grade} ${edition} has no layout in this slot: push it first.`);
    return {
      grade, edition,
      text: `${ordered.filter((raw) => raw.description !== COLOUR).map((raw) => raw.content).join("\n\n")}\n`,
      render: named(LAYOUT).render,
      colour: named(COLOUR).render.blocks.firstLanguage.textColour,
    };
  });
  const [first, ...others] = formats;
  const different = others.filter(({ text, render }) => text !== first.text || !isDeepStrictEqual(render, first.render));
  if (different.length) fail(`${different.map(({ edition }) => edition).join(" and ")} no longer read(s) like ${first.edition}: make the change on every formatter.`);
  const colours = JSON.parse(readFileSync(here("fiche-colours.json"), "utf8"));
  for (const { grade, edition, colour } of formats) colours[grade][edition] = colour;
  writeFileSync(here("FICHE_FORMAT.md"), first.text);
  if (!isDeepStrictEqual(JSON.parse(readFileSync(here("fiche-render.json"), "utf8")), first.render)) {
    writeFileSync(here("fiche-render.json"), `${JSON.stringify(first.render, null, 2)}\n`);
  }
  writeFileSync(here("fiche-colours.json"), `${JSON.stringify(colours, null, 2)}\n`);
  console.log(`Read from ${namespace}: FICHE_FORMAT.md, fiche-render.json, fiche-colours.json.`);
}

const [command, grade, ...options] = process.argv.slice(2);
if (!["push", "pull"].includes(command) || !["ci", "cp"].includes(grade)) fail("expected `push|pull <ci|cp>`.");
const by = options[options.indexOf("--by") + 1];
if (command === "push" && !options.includes("--by")) fail("push needs `--by <who>`.");

const { createFirestoreKgStore, __setKgStoreForTest, kgNamespace } = await dist("kg-store/index.js");
const store = createFirestoreKgStore();
__setKgStoreForTest(store);
const namespace = kgNamespace("senegal", grade, "reading");
const pointer = await store.readPointer(namespace);
if (command === "push") {
  if (pointer.draftSlot) console.log(`note: '${namespace}' already has an open draft; this adds to it.`);
  await push(namespace, store, pointer, { by, apply: options.includes("--apply") });
} else {
  const slot = options.includes("--draft") ? pointer.draftSlot : pointer.publishedSlot;
  if (!slot) fail("no open draft to read.");
  await pull(namespace, store, slot);
}
