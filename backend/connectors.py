"""Connector framework: short-lived provider tokens from Emergent + real provider API calls."""
import base64
import os
import time
from datetime import datetime, timezone
from email.message import EmailMessage

import httpx

CONNECTORS_BASE = (os.environ.get("INTEGRATION_PROXY_URL") or "").strip() or "https://integrations.emergentagent.com"
_tokens: dict[str, tuple[str, float]] = {}
ENV_BY_PROVIDER = {"gmail": "GMAIL_CONNECTION_ID", "googlecalendar": "GCAL_CONNECTION_ID", "notion": "NOTION_CONNECTION_ID"}


class ConnectorError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def connection_id(provider: str) -> str | None:
    return os.environ.get(ENV_BY_PROVIDER.get(provider, ""), "") or None


async def provider_token(conn_id: str, fresh: bool = False) -> str:
    token, expires = _tokens.get(conn_id, ("", 0.0))
    if token and not fresh and time.time() < expires - 60:
        return token
    async with httpx.AsyncClient(timeout=15) as client:
        r = await client.post(CONNECTORS_BASE.rstrip("/") + "/connectors/v2/access-token",
                              headers={"Authorization": f"Bearer {os.environ['EMERGENT_LLM_KEY']}"},
                              json={"connection_id": conn_id})
    try:
        body = r.json()
    except ValueError:
        raise ConnectorError("provider_error", r.text[:200])
    if r.status_code != 200:
        raise ConnectorError(body.get("code", "provider_error"), body.get("message", r.text[:200]))
    _tokens[conn_id] = (body["access_token"], _expiry(body.get("expires_at")))
    return body["access_token"]


def _expiry(expires_at):
    try:
        return datetime.fromisoformat(expires_at.replace("Z", "+00:00")).timestamp()
    except (AttributeError, ValueError):
        return time.time() + 300


async def call(provider: str, method: str, url: str, headers: dict | None = None, **kw) -> dict:
    conn = connection_id(provider)
    if not conn:
        raise ConnectorError("connection_not_found", f"{provider} is not connected")
    r = None
    for fresh in (False, True):
        token = await provider_token(conn, fresh=fresh)
        async with httpx.AsyncClient(timeout=30) as client:
            r = await client.request(method, url, headers={**(headers or {}), "Authorization": f"Bearer {token}"}, **kw)
        if r.status_code != 401:
            break
    if r.status_code >= 400:
        raise ConnectorError("provider_error", f"{provider} API {r.status_code}: {r.text[:300]}")
    return r.json() if r.content else {}


NOTION_H = {"Notion-Version": "2022-06-28"}
GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me"
GCAL = "https://www.googleapis.com/calendar/v3"
NOTION = "https://api.notion.com/v1"


async def verify(provider: str) -> str:
    """Live check; returns the account label. Raises ConnectorError."""
    if provider == "gmail":
        return (await call("gmail", "GET", f"{GMAIL}/profile")).get("emailAddress", "Gmail")
    if provider == "googlecalendar":
        cal = await call("googlecalendar", "GET", f"{GCAL}/calendars/primary")
        return cal.get("id", "Primary calendar")
    if provider == "notion":
        me = await call("notion", "GET", f"{NOTION}/users/me", headers=NOTION_H)
        return me.get("bot", {}).get("workspace_name") or me.get("name") or "Notion"
    raise ConnectorError("unknown_provider", provider)


def _hdr(headers, name):
    return next((h["value"] for h in headers if h["name"].lower() == name.lower()), "")


def _b64d(s):
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4)).decode("utf-8", "ignore")


def _plain(payload):
    if payload.get("mimeType") == "text/plain" and payload.get("body", {}).get("data"):
        return _b64d(payload["body"]["data"])
    for p in payload.get("parts", []) or []:
        t = _plain(p)
        if t:
            return t
    return ""


def _raw(to, subject, body):
    m = EmailMessage()
    m["To"] = to
    m["Subject"] = subject
    m.set_content(body)
    return base64.urlsafe_b64encode(m.as_bytes()).decode()


async def run_tool(name: str, a: dict):
    if name == "gmail.search":
        res = await call("gmail", "GET", f"{GMAIL}/messages", params={"q": a.get("query", ""), "maxResults": min(int(a.get("max", 10)), 15)})
        out = []
        for m in res.get("messages", []):
            d = await call("gmail", "GET", f"{GMAIL}/messages/{m['id']}", params=[("format", "metadata"), ("metadataHeaders", "From"), ("metadataHeaders", "Subject"), ("metadataHeaders", "Date")])
            h = d.get("payload", {}).get("headers", [])
            out.append({"id": m["id"], "from": _hdr(h, "From"), "subject": _hdr(h, "Subject"), "date": _hdr(h, "Date"), "snippet": d.get("snippet", "")})
        return out
    if name == "gmail.read":
        d = await call("gmail", "GET", f"{GMAIL}/messages/{a['id']}", params={"format": "full"})
        h = d.get("payload", {}).get("headers", [])
        return {"from": _hdr(h, "From"), "subject": _hdr(h, "Subject"), "body": (_plain(d.get("payload", {})) or d.get("snippet", ""))[:4000]}
    if name == "gmail.create_draft":
        d = await call("gmail", "POST", f"{GMAIL}/drafts", json={"message": {"raw": _raw(a["to"], a["subject"], a["body"])}})
        return {"draft_id": d.get("id"), "status": "draft created"}
    if name == "gmail.send":
        d = await call("gmail", "POST", f"{GMAIL}/messages/send", json={"raw": _raw(a["to"], a["subject"], a["body"])})
        return {"message_id": d.get("id"), "status": "sent"}
    if name == "calendar.list_events":
        params = {"timeMin": a.get("time_min") or datetime.now(timezone.utc).isoformat(), "singleEvents": "true",
                  "orderBy": "startTime", "maxResults": min(int(a.get("max", 15)), 30)}
        if a.get("time_max"):
            params["timeMax"] = a["time_max"]
        res = await call("googlecalendar", "GET", f"{GCAL}/calendars/primary/events", params=params)
        return {"time_zone": res.get("timeZone"), "events": [{"id": e.get("id"), "summary": e.get("summary"), "start": e.get("start"), "end": e.get("end")} for e in res.get("items", [])]}
    if name == "calendar.create_event":
        body = {"summary": a["summary"], "description": a.get("description", ""), "start": {"dateTime": a["start"]}, "end": {"dateTime": a["end"]}}
        params = {}
        if a.get("attendees"):
            body["attendees"] = [{"email": e} for e in a["attendees"]]
            params["sendUpdates"] = "all"
        e = await call("googlecalendar", "POST", f"{GCAL}/calendars/primary/events", json=body, params=params)
        return {"event_id": e.get("id"), "link": e.get("htmlLink"), "status": "created"}
    if name == "notion.search":
        res = await call("notion", "POST", f"{NOTION}/search", headers=NOTION_H, json={"query": a.get("query", ""), "page_size": 15})
        out = []
        for r in res.get("results", []):
            title = ""
            for p in (r.get("properties") or {}).values():
                if p.get("type") == "title" and p.get("title"):
                    title = "".join(t.get("plain_text", "") for t in p["title"])
            if r.get("object") == "database":
                title = "".join(t.get("plain_text", "") for t in r.get("title", []))
            out.append({"id": r["id"], "object": r["object"], "title": title or "(untitled)", "url": r.get("url")})
        return out
    if name == "notion.read_page":
        res = await call("notion", "GET", f"{NOTION}/blocks/{a['page_id']}/children", headers=NOTION_H, params={"page_size": 100})
        lines = []
        for b in res.get("results", []):
            rt = (b.get(b.get("type"), {}) or {}).get("rich_text", [])
            txt = "".join(t.get("plain_text", "") for t in rt)
            if txt:
                lines.append(txt)
        return {"text": "\n".join(lines)[:5000]}
    if name == "notion.create_page":
        paras = [{"object": "block", "type": "paragraph", "paragraph": {"rich_text": [{"type": "text", "text": {"content": chunk[:1900]}}]}}
                 for chunk in (a.get("content", "") or "").split("\n\n") if chunk.strip()][:90]
        p = await call("notion", "POST", f"{NOTION}/pages", headers=NOTION_H, json={
            "parent": {"page_id": a["parent_page_id"]},
            "properties": {"title": {"title": [{"text": {"content": a["title"][:200]}}]}}, "children": paras})
        return {"page_id": p.get("id"), "url": p.get("url"), "status": "created"}
    raise ConnectorError("unknown_tool", name)
