/*
 * Subject profile: CI maths built from the Ministry's teacher's guide (data, not
 * behavior). One graph, ci/maths, holds every language edition of the guide as its own
 * Course over shared standards (docs/design-notes/ci-maths-from-guide.md).
 *
 * Not the PAEEM planning graph, which moved to ci/maths-paeem and keeps CI_MATHS_PROFILE.
 * This one is shaped like CI reading, one level shallower: a Course holds 25 `Semaine`
 * groupings, each holding one `Lesson` per domain, so the same parse applies — a grouping's
 * kind is its own `groupName`, ordinals are `position`, and the prune starts from the
 * courses and their weeks.
 *
 * The graph guide is data, at seeds/senegal/ci/maths/GRAPH_GUIDE.md.
 */
import type { SubjectProfile } from "../../profile.js";

export const CI_MATHS_GUIDE_PROFILE: SubjectProfile = {
  id: "ci-maths-guide/nodes-relationships-v1",

  parse: {
    numberFrom: "position",
    prune: { strategy: "content-reachable-from-roots", rootKinds: ["Course", "Semaine"] },
  },
};
