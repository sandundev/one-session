#!/usr/bin/env python3
"""Import Claude Code JSONL transcripts into a simple read-only archive."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import desktop_copy


def clean_text(value: Any) -> str:
    if isinstance(value, str):
        return value
    if isinstance(value, list):
        return "\n".join(filter(None, (clean_text(x) for x in value)))
    if isinstance(value, dict):
        if value.get("type") == "text":
            return clean_text(value.get("text", ""))
        if value.get("type") in {"tool_use", "tool_result", "thinking"}:
            return ""
        return ""
    return ""


def display_value(value: Any, limit: int = 20_000) -> str:
    text = clean_text(value)
    if not text and isinstance(value, (dict, list)):
        text = json.dumps(value, ensure_ascii=False, indent=2)
    return text[:limit] + ("\n… [truncated; full source transcript retained]" if len(text) > limit else "")


def normalize(path: Path) -> dict[str, Any] | None:
    session_id = path.stem
    cwd = ""
    title = ""
    started_at = ""
    latest_at = ""
    slug = ""
    agent_id = ""
    is_sidechain = False
    messages: list[dict[str, Any]] = []
    active_assistant: dict[str, Any] | None = None

    def flush_assistant() -> None:
        nonlocal active_assistant
        if active_assistant and (active_assistant["text"].strip() or active_assistant["work"]):
            messages.append(active_assistant)
        active_assistant = None

    with path.open(encoding="utf-8", errors="replace") as source:
      for line in source:
        try:
            record = json.loads(line)
        except json.JSONDecodeError:
            continue
        if not isinstance(record, dict):
            continue
        stamp = record.get("timestamp", "")
        if stamp:
            try:
                parsed = datetime.fromisoformat(str(stamp).replace("Z", "+00:00"))
                if not latest_at or parsed > datetime.fromisoformat(latest_at.replace("Z", "+00:00")):
                    latest_at = str(stamp)
            except ValueError:
                pass
        session_id = str(record.get("sessionId") or session_id)
        cwd = cwd or record.get("cwd", "")
        started_at = started_at or record.get("timestamp", "")
        slug = slug or record.get("slug", "") or ""
        agent_id = agent_id or record.get("agentId", "") or ""
        is_sidechain = is_sidechain or bool(record.get("isSidechain"))
        if record.get("type") in {"custom-title", "summary"}:
            candidate = record.get("customTitle") or record.get("summary") or record.get("title")
            if isinstance(candidate, str) and candidate.strip():
                title = candidate.strip()
        if record.get("type") == "ai-title" and not title:
            title = record.get("aiTitle") or record.get("title") or ""
        role = record.get("type")
        if role not in {"user", "assistant"}:
            continue
        body = record.get("message", {})
        content = body.get("content", "") if isinstance(body, dict) else ""
        blocks = content if isinstance(content, list) else []
        text = clean_text(content)
        tool_results = [b for b in blocks if isinstance(b, dict) and b.get("type") == "tool_result"]
        tool_calls = [b for b in blocks if isinstance(b, dict) and b.get("type") == "tool_use"]
        final_text = (body.get("stop_reason") in {"end_turn", "stop_sequence"}) if isinstance(body, dict) else False
        human_prompt = role == "user" and isinstance(record.get("origin"), dict) and record["origin"].get("kind") == "human"
        if role == "user" and not human_prompt and tool_results:
            if active_assistant is None:
                active_assistant = {"id": record.get("uuid", ""), "role": "assistant", "timestamp": record.get("timestamp", ""), "text": "", "work": []}
            active_assistant["work"].extend({"kind": "tool_result", "name": "Tool result", "failed": bool(b.get("is_error")), "content": display_value(b.get("content", b.get("result", "")))} for b in tool_results)
            continue
        if role == "user" and human_prompt:
            flush_assistant()
            text = re.sub(r"<system-reminder\b[^>]*>.*?</system-reminder>", "", text, flags=re.DOTALL).strip()
            text = re.sub(r"</?pasted_content(?:\s[^>]*)?>", "", text).strip()
            if text.strip():
                if not title:
                    title = re.sub(r"\s+", " ", text.strip())[:100]
                messages.append({"id": record.get("uuid", ""), "role": "user", "timestamp": record.get("timestamp", ""), "text": text, "work": []})
            continue
        if role == "user":
            if active_assistant is None:
                active_assistant = {"id": record.get("uuid", ""), "role": "assistant", "timestamp": record.get("timestamp", ""), "text": "", "work": []}
            if text.strip():
                active_assistant["work"].append({"kind": "internal", "name": "Internal activity", "content": text[:20_000]})
            active_assistant["work"].extend({"kind": "tool_result", "name": b.get("name") or "Tool result", "content": display_value(b.get("content", b.get("result", "")))} for b in blocks if isinstance(b, dict) and b.get("type") != "text")
            continue
        if active_assistant is None:
            active_assistant = {"id": record.get("uuid", ""), "role": "assistant", "timestamp": record.get("timestamp", ""), "text": "", "work": []}
        if text.strip():
            if final_text:
                active_assistant["text"] = (active_assistant["text"] + "\n\n" + text).strip()
            else:
                active_assistant["work"].append({"kind": "assistant_update", "name": "Assistant update", "content": text[:20_000]})
        active_assistant["work"].extend({"kind": "tool_use", "name": b.get("name") or "Tool", "description": (b.get("input") or {}).get("description", "") if isinstance(b.get("input"), dict) else "", "content": display_value(b.get("input", ""))} for b in tool_calls)
        if final_text:
            flush_assistant()

    flush_assistant()

    if not messages:
        return None
    title = title or slug or path.stem
    worktree = ""
    if "/.claude/worktrees/" in cwd:
        cwd, worktree = cwd.split("/.claude/worktrees/", 1)
        worktree = worktree.split("/", 1)[0]
    stat = path.stat()
    return {
        "id": str(session_id),
        "title": title,
        "project": Path(cwd).name if cwd else path.parent.name,
        "projectPath": cwd,
        "startedAt": started_at,
        "updatedAt": latest_at or datetime.fromtimestamp(stat.st_mtime, timezone.utc).isoformat(),
        "sourceFile": path.name,
        "isSidechain": is_sidechain,
        "agentId": agent_id,
        "worktree": worktree,
        "messageCount": len(messages),
        "messages": messages,
    }


def desktop_indexes(root: Path) -> dict[str, list[dict[str, Any]]]:
    """Read account-specific Desktop entries without changing Claude's files."""
    found: dict[str, list[dict[str, Any]]] = {}
    if not root.is_dir():
        return found
    for path in sorted(root.glob("*/*/local_*.json")):
        if (path.parent / ("deleted_" + path.stem.removeprefix("local_"))).exists():
            continue
        try:
            entry = json.loads(path.read_text(encoding="utf-8"))
            cli_id = entry.get("cliSessionId")
            if not isinstance(cli_id, str) or not cli_id:
                continue
            account, org = path.parent.parent.name, path.parent.name
            activity = entry.get("lastActivityAt")
            record = {"account": account, "organization": org, "archived": bool(entry.get("isArchived")),
                      # When this account last used the chat (ms). Every account's entry points at the same transcript;
                      # the newest one tells you which account you were last working in.
                      "lastActivityAt": activity if isinstance(activity, (int, float)) and not isinstance(activity, bool) and activity > 0 else None}
            entries = found.setdefault(cli_id, [])
            if not any(r["account"] == account and r["organization"] == org for r in entries):
                entries.append(record)
        except (OSError, ValueError, AttributeError):
            continue
    return found


def desktop_chains(root: Path) -> dict[str, set[str]]:
    """Chats Claude moved to a new transcript file: {newest transcript ID: every ID the chat has had}."""
    furthest = lambda item: (len(desktop_copy.lineage(item[1])),) + desktop_copy.recency(item)
    best: dict[str, tuple] = {}
    for item in desktop_copy.live_indexes(root):
        name = item[0].name
        if name not in best or furthest(item) > furthest(best[name]):
            best[name] = item
    # A transcript another chat is on right now (a fork's parent) stays with that chat.
    current = {data["cliSessionId"] for _, data in best.values()}
    chains = {data["cliSessionId"]: desktop_copy.lineage(data) - (current - {data["cliSessionId"]}) for _, data in best.values()}
    return {tip: ids for tip, ids in chains.items() if len(ids) > 1}


def merge_segments(segments: list[dict[str, Any]], newest_id: str, desktop: dict, ids: set[str]) -> dict[str, Any]:
    """One chat out of the transcript files Claude split it into. Messages copied into a later file appear once."""
    segments = sorted(segments, key=lambda s: (s["sourceSessionId"] == newest_id, s["startedAt"] or ""))
    size = lambda message: len(message["text"]) + len(message["work"])
    messages: dict[Any, dict[str, Any]] = {}
    for segment in segments:
        for message in segment["messages"]:
            key = message["id"] or id(message)
            if key not in messages or size(message) > size(messages[key]):
                messages[key] = message
    accounts: dict[tuple, dict[str, Any]] = {}
    for record in (r for i in ids for r in desktop.get(i, [])):
        key = (record["account"], record["organization"])
        if key not in accounts or (record["lastActivityAt"] or 0) > (accounts[key]["lastActivityAt"] or 0):
            accounts[key] = record
    card = dict(segments[-1])
    card["messages"] = sorted(messages.values(), key=lambda m: m["timestamp"] or "")
    card.update(messageCount=len(card["messages"]), desktopAccounts=list(accounts.values()),
                startedAt=min((s["startedAt"] for s in segments if s["startedAt"]), default=""),
                updatedAt=max(s["updatedAt"] for s in segments),
                formerIds=[s["id"] for s in segments[:-1]], sourcePaths=[s["sourcePath"] for s in segments])
    return card


def default_desktop_index() -> Path:
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / "Claude" / "claude-code-sessions"
    if os.name == "nt" and os.environ.get("APPDATA"):
        return Path(os.environ["APPDATA"]) / "Claude" / "claude-code-sessions"
    return Path.home() / ".config" / "Claude" / "claude-code-sessions"


def main(argv=None) -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=Path.home() / ".claude" / "projects")
    parser.add_argument("--output", type=Path, default=Path(__file__).parent / "data")
    parser.add_argument("--desktop-index", type=Path, default=default_desktop_index(), help="Claude Desktop chat index directory")
    args = parser.parse_args(argv)
    desktop = desktop_indexes(args.desktop_index)
    if not args.source.exists():
        raise SystemExit(f"Transcript directory not found: {args.source}")

    sessions_dir = args.output / "sessions"
    sessions_dir.mkdir(parents=True, exist_ok=True)
    old_index_path = args.output / "index.json"
    try:
        old_ids = {str(item["id"]) for item in json.loads(old_index_path.read_text(encoding="utf-8"))}
    except (OSError, json.JSONDecodeError, TypeError, KeyError):
        old_ids = set()
    index = []
    search_docs = []
    pending_children = []
    root_by_source_id = {}
    archive_hash = hashlib.sha256()
    chains = desktop_chains(args.desktop_index)
    chain_of: dict[str, list[str]] = {}  # two forks can share older transcripts
    for tip, ids in chains.items():
        for transcript_id in ids:
            chain_of.setdefault(transcript_id, []).append(tip)
    split: dict[str, list] = {}  # newest ID -> [(file, session)] waiting to be merged
    def add(source: Path, session: dict[str, Any], files: list[Path]) -> None:
        relative_path = source.relative_to(args.source).as_posix()
        safe_id = re.sub(r"[^A-Za-z0-9._-]", "_", session["id"])
        serialized = json.dumps(session, ensure_ascii=False, separators=(",", ":"))
        archive_hash.update(relative_path.encode("utf-8"))
        archive_hash.update(serialized.encode("utf-8"))
        (sessions_dir / f"{safe_id}.json").write_text(serialized, encoding="utf-8")
        search_docs.append({"id": session["id"], "parentId": None, "text": " ".join(part for m in session["messages"] for part in [m["text"], *(w.get("description", "") if w["kind"] == "tool_use" else w.get("content", "") if w["kind"] == "assistant_update" else "" for w in m["work"]) ] if part)})
        metadata = {k: session[k] for k in ("id", "sourceSessionId", "title", "project", "projectPath", "startedAt", "updatedAt", "messageCount", "worktree", "agentId", "desktopAccounts")}
        if source.parent.name == "subagents":
            pending_children.append((str(source.parent.parent.parent), source.parent.parent.name, metadata))
            return
        metadata["children"] = []
        if session.get("formerIds"):
            metadata["formerIds"] = session["formerIds"]  # so links to an earlier part still open this chat
        index.append(metadata)
        for file in files:
            root_by_source_id[(str(file.parent), file.stem)] = metadata

    for source in sorted(args.source.rglob("*.jsonl")):
        session = normalize(source)
        if session is None:
            continue
        source_id = session["id"]
        path_key = hashlib.sha256(source.relative_to(args.source).as_posix().encode("utf-8")).hexdigest()[:10]
        session["sourcePath"] = str(source.resolve())
        session["sourceSessionId"] = source_id
        session["desktopAccounts"] = desktop.get(source_id, [])
        session["id"] = f"{source_id}-{path_key}"
        if source.parent.name != "subagents" and source_id in chain_of:
            for tip in chain_of[source_id]:
                split.setdefault(tip, []).append((source, session))
        else:
            add(source, session, [source])
    for tip, parts in split.items():
        card = merge_segments([session for _, session in parts], tip, desktop, chains[tip])
        source = next(file for file, session in parts if session["sourcePath"] == card["sourcePath"])
        add(source, card, [file for file, _ in parts])
    # Sidechain transcript paths are nested under the owning session UUID.
    for project_dir, parent_id, child in pending_children:
        parent = root_by_source_id.get((project_dir, parent_id))
        if parent:
            child["parentId"] = parent["id"]
            parent["children"].append(child)
            next(doc for doc in search_docs if doc["id"] == child["id"])["parentId"] = parent["id"]
    # Group related conversations using the local configuration when present.
    try:
        groups = json.loads((Path(__file__).parent / "session_groups.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        groups = {}
    if isinstance(groups, dict):
        for parent_title, child_titles in groups.items():
            if not isinstance(child_titles, list):
                continue
            parent = next((item for item in index if item["title"] == parent_title), None)
            if not parent:
                continue
            for child in [item for item in index if item is not parent and item["title"] in child_titles]:
                index.remove(child)
                child["parentId"] = parent["id"]
                parent["children"].append(child)
                next(doc for doc in search_docs if doc["id"] == child["id"])["parentId"] = parent["id"]
    (args.output / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=2), encoding="utf-8")
    (args.output / "search.json").write_text(json.dumps(search_docs, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    archive_hash.update(json.dumps(index, ensure_ascii=False, sort_keys=True).encode("utf-8"))
    (args.output / "version.json").write_text(json.dumps({"version": archive_hash.hexdigest()}), encoding="utf-8")
    new_ids = {doc["id"] for doc in search_docs}
    for obsolete_id in old_ids - new_ids:
        obsolete_file = sessions_dir / f"{re.sub(r'[^A-Za-z0-9._-]', '_', obsolete_id)}.json"
        obsolete_file.unlink(missing_ok=True)
    print(f"Imported {len(index)} sessions from {args.source} into {args.output}")
    print(f"Found Desktop index entries for {len(desktop)} unique conversations in {args.desktop_index}")


if __name__ == "__main__":
    main()
