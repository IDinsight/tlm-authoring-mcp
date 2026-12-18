/*
 * What the judge and its report both read off a fiche and its séance, in one place so the two
 * never disagree: the label of every line of the fiche (the judge cites them, the report marks
 * them), and the guide pages the séance is printed on.
 */

const IDENTITY_FIELDS = [
  ["cb", "CB / Palier"],
  ["oa", "OA"],
  ["os", "OS"],
  ["contenu", "Contenu"],
  ["materiel", "Matériel / Supports"],
];

/*
 * The fiche as labelled lines: `ID.os` for the identity, `P2.E3` for the 3rd teacher line of the
 * 2nd row, `P2.L1` for its 1st pupil line. A row is one step of the guide (`etape`), numbered in
 * order. An older fiche laid out on the five fixed phases keeps their labels: phases 2–4 repeat
 * once per activity, so their second run is `P2b`, their third `P2c`.
 */
export function labelledFiche(content) {
  const identity = IDENTITY_FIELDS.map(([field, name]) => ({ label: `ID.${field}`, name, text: content[field] ?? "" }));
  const seen = {};
  const phases = (content.phases ?? []).map((phase, index) => {
    let block = `P${index + 1}`;
    if (phase.etape == null) {
      seen[phase.phase] = (seen[phase.phase] ?? 0) + 1;
      const run = seen[phase.phase] > 1 ? String.fromCharCode(96 + seen[phase.phase]) : "";
      block = `P${phase.phase}${run}`;
    }
    return {
      label: block,
      phase: phase.phase ?? index + 1,
      step: phase.etape ?? "",
      activity: phase.activite ?? "",
      minutes: phase.minutes,
      modality: phase.modalites ?? "",
      teacher: (phase.enseignant ?? []).map((text, i) => ({ label: `${block}.E${i + 1}`, text })),
      pupils: (phase.eleves ?? []).map((text, i) => ({ label: `${block}.L${i + 1}`, text })),
    };
  });
  return { identity, phases };
}

// The séance's own pages, then the pages of any séance it sends the teacher to or borrows a method from.
export function guidePages(input) {
  const ownTome = input.header.tome ?? 1;
  const elsewhere = [...(input.referenced ?? []), ...(input.borrowed ?? [])];
  // A séance borrowed or referred to may sit in the other tome; older inputs carry no tome of their own.
  const places = [
    ...input.header.pages.map((page) => ({ tome: ownTome, page })),
    ...elsewhere.flatMap((r) => (r.pages ?? []).map((page) => ({ tome: r.tome ?? ownTome, page }))),
  ];
  const files = new Map(places.map(({ tome, page }) => [`t${tome}-${String(page).padStart(3, "0")}.jpg`, { tome, page }]));
  return [...files].map(([file, { tome, page }]) => ({ tome, page, file }));
}
