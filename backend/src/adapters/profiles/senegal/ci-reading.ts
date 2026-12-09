/*
 * Subject profile: CI reading (data, not behavior). One graph, ci/reading, holds
 * every language edition of the guide as its own Course over shared standards; the
 * per-edition graphs it was merged from (ci/reading-pulaar, -wolof, -sereer) read
 * the same way.
 *
 * Built from the Ministry's teacher's guide, not from a curriculum file (see
 * docs/design-notes/ci-reading-from-guide.md). Same shape as CE1 reading with one
 * extra level: a week holds its lessons (`LessonGrouping`, `groupName "Leçon"`),
 * because one of this guide's lessons spans two days, and each lesson holds its
 * day `Lesson`s. The parser needs nothing new for that level: a grouping's kind is
 * its own `groupName`, and the lessons sit under the weeks the prune starts from.
 *
 * The graph guide is data, at seeds/senegal/ci/reading/GRAPH_GUIDE.md.
 *
 * CP reading (cp/reading) is built by the same converter from the CP guide into the
 * same shape, so it reads with this profile too; its guide is
 * seeds/senegal/cp/reading/GRAPH_GUIDE.md.
 */
import type { SubjectProfile } from "../../profile.js";

export const CI_READING_PROFILE: SubjectProfile = {
  id: "ci-reading/nodes-relationships-v1",

  parse: {
    numberFrom: "position",
    prune: { strategy: "content-reachable-from-roots", rootKinds: ["Course", "Semaine"] },
  },
};
