"""Publish Playwright action traces and result summaries without authenticated data."""

import argparse
import json
import re
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

TRACE_FILES = re.compile(r"(?:test|[0-9]+-trace)\.trace")
IDENTIFIER = re.compile(r"[A-Za-z][A-Za-z0-9_.:@-]{0,83}")
ACTION = re.compile(r"^(?:page|locator|browserContext|frame|expect)\.[A-Za-z][A-Za-z0-9]{0,60}(?=\(|\s|$)")
SOURCE = re.compile(r"[a-zA-Z0-9._-]+\.(?:cjs|js|ts)")
REPORT = re.compile(r"(?:results|(?:model(?:-(?:chromium|firefox|webkit)-(?:desktop|tablet|phone))?|embedding|telegram|openserv|code-sandbox|rate-limit)-results)\.json")
PROJECT = re.compile(r"(?:chromium|firefox|webkit)-(?:desktop|tablet|phone)")
STATUSES = {"passed", "failed", "timedOut", "skipped", "interrupted"}
TIMES = ("wallTime", "monotonicTime", "startTime", "endTime")
IDS = ("callId", "parentId", "contextId", "pageId", "stepId")


def source_frames(event):
    for frame in event.get("stack", []):
        name = str(frame.get("file", "")).replace("\\", "/").rsplit("/", 1)[-1]
        if SOURCE.fullmatch(name):
            yield {"file": name, "line": frame.get("line", 0), "column": frame.get("column", 0)}


def action_event(event):
    event_type = event.get("type")
    if event_type not in {"context-options", "before", "after"}:
        return None
    safe = {"type": event_type}
    for name in TIMES:
        if type(event.get(name)) in (int, float):
            safe[name] = event[name]
    for name in IDS:
        value = event.get(name)
        if isinstance(value, str) and IDENTIFIER.fullmatch(value):
            safe[name] = value

    if event_type == "context-options":
        safe.update(
            version=event["version"],
            origin=event["origin"],
            browserName=event["browserName"],
            sdkLanguage=event["sdkLanguage"],
            options={},
        )
    elif event_type == "before":
        for name in ("class", "method"):
            if isinstance(event.get(name), str) and IDENTIFIER.fullmatch(event[name]):
                safe[name] = event[name]
        title = ACTION.match(str(event.get("title", "")))
        if title:
            safe["title"] = title[0]
        safe["params"] = {}
        safe["stack"] = list(source_frames(event))
    elif event.get("error"):
        safe["error"] = {"name": "Error", "message": "Action failed. See the test source location."}
    return safe


def copy_trace(archive, destination):
    with ZipFile(archive) as raw, ZipFile(destination, "w", ZIP_DEFLATED) as redacted:
        for name in raw.namelist():
            if not TRACE_FILES.fullmatch(name):
                continue
            with raw.open(name) as content, redacted.open(name, "w") as target:
                for line in content:
                    if line.strip():
                        event = action_event(json.loads(line))
                        if event:
                            target.write((json.dumps(event) + "\n").encode("utf-8"))


def report_cases(suites):
    for suite in suites:
        for spec in suite.get("specs", []):
            name = str(spec.get("file", "")).replace(chr(92), "/").rsplit("/", 1)[-1]
            for test in spec.get("tests", []):
                project = str(test.get("projectName", ""))
                if not SOURCE.fullmatch(name) or not PROJECT.fullmatch(project):
                    continue
                yield {
                    "file": name,
                    "line": spec["line"] if type(spec.get("line")) is int else 0,
                    "project": project,
                    "attempts": [
                        { "status": attempt["status"], "durationMs": attempt["duration"] }
                        for attempt in test.get("results", [])
                        if attempt.get("status") in STATUSES and type(attempt.get("duration")) is int
                    ],
                }
        yield from report_cases(suite.get("suites", []))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("results", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    traces = sorted(
        trace for trace in args.results.rglob("trace.zip")
        if not trace.is_relative_to(args.output)
    )
    reports = sorted(path for path in args.results.iterdir() if REPORT.fullmatch(path.name)) if args.results.is_dir() else []
    if not traces and not reports:
        print("No retained browser diagnostics were present.")
        return
    args.output.mkdir(parents=True, exist_ok=True)
    summaries = {}
    for path in reports:
        with path.open(encoding="utf-8") as source:
            report = json.load(source)
        summaries[path.name] = {
            "unattributedErrors": len(report.get("errors", [])),
            "cases": list(report_cases(report.get("suites", []))),
        }
    if summaries:
        (args.output / "browser-results.json").write_text(json.dumps(summaries, indent=2) + "\n", encoding="utf-8")
    for index, trace in enumerate(traces, 1):
        # The directory name includes the project and test slug generated by Playwright.
        slug = trace.parent.name
        if not re.fullmatch(r"[a-zA-Z0-9._-]{1,170}", slug):
            slug = "browser-test"
        copy_trace(trace, args.output / f"{index:02d}-{slug}.zip")
    print(f"Exported browser diagnostics ({len(traces)} trace archives, {len(summaries)} source reports).")


if __name__ == "__main__":
    main()
