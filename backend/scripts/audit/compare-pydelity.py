"""Compare pydelity's reading of a CI reading guide with our graph, séance by séance.

pydelity reads the guide's pages a second time, with different tools from our converter.
Where the two readings disagree, one of them misread the page. This script lists every
disagreement for a person to sort into "our graph is wrong" or "pydelity is wrong".

Usage:
  python compare.py <knowledge_graph.json> <edition> <first_week> <last_week> <domain.json> <out.csv>
  python compare.py ... --self-test   (compares the graph with itself: must find nothing)
"""

import collections
import csv
import json
import re
import sys
import unicodedata


# ---------- reading our graph ----------

def load_graph_seances(graph_path, edition, first_week, last_week):
    """Return {(week, lesson, day): [séance, ...]} for one edition's weeks, in printed order."""
    graph = json.load(open(graph_path))
    nodes = {node["id"]: node for node in graph["nodes"]}
    children = collections.defaultdict(list)
    routine_of = {}
    for edge in graph["relationships"]:
        if edge["type"] == "hasPart":
            children[edge["start"]].append(edge["end"])
        if edge["type"] == "usesRoutine":
            # A séance may run several routines (one per activity), so keep every link.
            routine_of.setdefault(edge["start"], []).append(
                nodes[edge["end"]]["properties"].get("description", "").split("\n")[0])

    def props(node_id):
        return nodes[node_id]["properties"]

    def ordered(node_ids):
        return sorted(node_ids, key=lambda node_id: props(node_id).get("position", 0))

    course = next(
        node for node in graph["nodes"]
        if node["labels"] == ["Course"] and f"({edition})" in node["properties"].get("description", "")
    )
    seances_by_day = {}
    for week_id in children[course["id"]]:
        week = props(week_id)
        if week.get("groupName") != "Semaine" or not first_week <= week["position"] <= last_week:
            continue
        for lesson_id in ordered(children[week_id]):
            lesson_number = number_in(props(lesson_id).get("description", ""))
            for day_id in ordered(children[lesson_id]):
                day_number = number_in(props(day_id).get("description", ""))
                seances = []
                for activity_id in ordered(children[day_id]):
                    activity = props(activity_id)
                    if nodes[activity_id]["labels"][0] != "Activity":
                        continue
                    metadata = activity.get("metadata", {})
                    seances.append({
                        "discipline": activity.get("description", "").split("\n")[0],
                        "seance_number": metadata.get("seance"),
                        "duration_minutes": minutes_of(activity.get("timeRequired")),
                        "activities": [
                            {"number": a.get("number"), "title": a.get("title"), "minutes": a.get("minutes")}
                            for a in metadata.get("activities", [])
                        ],
                        "text": activity.get("content") or "",
                        "routine": routine_of.get(activity_id),
                        "pages": metadata.get("pages", []),
                    })
                seances_by_day[(week["position"], lesson_number, day_number)] = seances
    return seances_by_day


def number_in(text):
    match = re.search(r"\d+", text or "")
    return int(match.group()) if match else None


def minutes_of(duration):
    """'PT30M' → 30, 'PT1H15M' → 75."""
    if not duration:
        return None
    hours = re.search(r"(\d+)H", duration)
    minutes = re.search(r"(\d+)M", duration)
    return (int(hours.group(1)) * 60 if hours else 0) + (int(minutes.group(1)) if minutes else 0)


# ---------- reading pydelity's projection ----------

def load_pydelity_seances(domain_path):
    """Return {(week, lesson, day): [séance, ...]} from domain.json, shaped by seance_schema.json."""
    domain = json.load(open(domain_path))
    value = domain.get("value", domain)
    seances_by_day = {}
    for week in value["weeks"]:
        for lesson in week["lessons"]:
            for day in lesson["days"]:
                seances = []
                for seance in day["seances"]:
                    lines = [seance.get("routine_referral") or ""]
                    for activity in seance["activities"]:
                        # Our converter keeps the printed heading « Activité N : title  N min »; rebuild it
                        # so the heading's words are not reported as differences.
                        heading = f"Activité {activity['number']} : {activity['title']}"
                        lines.append(heading + (f" {activity['minutes']} min" if activity["minutes"] else ""))
                        lines.extend(step["text"] for step in activity["steps"])
                    seances.append({
                        "discipline": seance["discipline"],
                        "seance_number": seance["seance_number"],
                        "duration_minutes": seance["duration_minutes"],
                        "activities": [
                            {"number": a["number"], "title": a["title"], "minutes": a["minutes"]}
                            for a in seance["activities"]
                        ],
                        "text": "\n".join(lines),
                        "routine_referral": seance.get("routine_referral"),
                    })
                seances_by_day[(week["week_number"], lesson["lesson_number"], day["day_number"])] = seances
    return seances_by_day


# ---------- comparing ----------

def normalized(text):
    """Same letters, ignoring layout: Unicode form, spacing, apostrophe and dash variants."""
    text = unicodedata.normalize("NFC", text or "")
    text = text.replace("’", "'").replace("–", "-").replace("—", "-")
    return re.sub(r"\s+", " ", text).strip()


def words(text):
    # Letters are compared exactly (case and accents kept): a wrong letter is the mistake we look for.
    return re.findall(r"[^\W_]+", normalized(text))


def word_difference(ours, theirs):
    """Words one side has more often than the other, as two Counters."""
    ours_count, theirs_count = collections.Counter(words(ours)), collections.Counter(words(theirs))
    return ours_count - theirs_count, theirs_count - ours_count


def compare(graph, pydelity):
    """Yield one row per disagreement."""
    for day_key in sorted(set(graph) | set(pydelity), key=lambda key: tuple(k or 0 for k in key)):
        week, lesson, day = day_key
        where = f"Semaine {week} · Leçon {lesson} · Jour {day}"
        ours, theirs = graph.get(day_key), pydelity.get(day_key)
        if ours is None or theirs is None:
            yield row(where, "", "day found by one reading only",
                      "present" if ours else "absent", "present" if theirs else "absent", [])
            continue
        if len(ours) != len(theirs):
            yield row(where, "", "number of séances in the day",
                      " / ".join(s["discipline"] for s in ours), " / ".join(s["discipline"] for s in theirs),
                      sorted({p for s in ours for p in s["pages"]}))
        for position, (mine, other) in enumerate(zip(ours, theirs), start=1):
            label = f"séance {position} ({mine['discipline']})"
            pages = mine["pages"]
            for field in ("discipline", "seance_number", "duration_minutes"):
                a, b = mine[field], other[field]
                if (normalized(str(a)) if a is not None else None) != (normalized(str(b)) if b is not None else None):
                    yield row(where, label, field, a, b, pages)
            ours_activities = [(a["number"], normalized(a["title"]), a["minutes"]) for a in mine["activities"]]
            theirs_activities = [(a["number"], normalized(a["title"]), a["minutes"]) for a in other["activities"]]
            if ours_activities != theirs_activities:
                yield row(where, label, "activities (number, title, minutes)",
                          format_activities(ours_activities), format_activities(theirs_activities), pages)
            only_ours, only_theirs = word_difference(mine["text"], other["text"])
            if only_ours or only_theirs:
                yield row(where, label, "words in the text",
                          "only in graph: " + format_words(only_ours),
                          "only in pydelity: " + format_words(only_theirs), pages)
            if other.get("routine_referral") and not mine["routine"]:
                yield row(where, label, "routine", "no routine linked", other["routine_referral"], pages)


def format_activities(activities):
    return " | ".join(f"{n}. {title} ({minutes} min)" for n, title, minutes in activities) or "none"


def format_words(counter):
    return ", ".join(f"{word}×{count}" if count > 1 else word for word, count in sorted(counter.items())) or "—"


def row(where, seance, what, graph_says, pydelity_says, pages):
    return {
        "where": where, "seance": seance, "what differs": what,
        "graph says": graph_says, "pydelity says": pydelity_says,
        "guide pages": ", ".join(map(str, pages)),
        "whose mistake (graph / pydelity / neither)": "", "note": "",
    }


def graph_as_pydelity(graph):
    """The graph in pydelity's shape, for the self-test."""
    return {
        key: [dict(seance, routine_referral=None) for seance in seances]
        for key, seances in graph.items()
    }


def main():
    graph_path, edition, first_week, last_week, domain_path, out_path = sys.argv[1:7]
    graph = load_graph_seances(graph_path, edition, int(first_week), int(last_week))
    if "--self-test" in sys.argv:
        pydelity = graph_as_pydelity(graph)
    else:
        pydelity = load_pydelity_seances(domain_path)
    rows = list(compare(graph, pydelity))
    with open(out_path, "w", newline="", encoding="utf-8") as out:
        writer = csv.DictWriter(out, fieldnames=list(row("", "", "", "", "", []).keys()))
        writer.writeheader()
        writer.writerows(rows)
    seance_count = sum(len(seances) for seances in graph.values())
    print(f"{len(graph)} days, {seance_count} séances in the graph; {len(rows)} disagreements → {out_path}")


if __name__ == "__main__":
    main()
