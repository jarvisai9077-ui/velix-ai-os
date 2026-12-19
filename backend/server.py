import asyncio
import hashlib
import hmac
import json
import logging
import os
import secrets
import time
import uuid
from contextlib import suppress
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import List, Literal, Optional

from dotenv import load_dotenv
from fastapi import APIRouter, Depends, FastAPI, File, Form, Header, HTTPException, Query, Response, UploadFile
from fastapi.responses import StreamingResponse
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field
from pymongo import ASCENDING, DESCENDING, IndexModel
from starlette.concurrency import run_in_threadpool
from starlette.middleware.cors import CORSMiddleware

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

import connectors  # noqa: E402
import engine  # noqa: E402
from catalog import CATEGORIES, CONNECTORS, MARKETPLACE, MARKETPLACE_BY_ID, PERMISSIONS, STEP2_CONNECTORS, TOOLS  # noqa: E402
from engine import ACTIVE, activity, now, uid  # noqa: E402
from storage import APP_NAME, get_object, put_object  # noqa: E402

client = AsyncIOMotorClient(os.environ['MONGO_URL'])
db = client[os.environ['DB_NAME']]
engine.db = db
logger = logging.getLogger("velix")

_ws_coll = ["agents", "teams", "tasks", "projects", "workflows", "memory", "folders", "runs", "approvals",
            "notifications", "activity", "conversations", "messages", "files", "integration_logs"]
INDEXES: dict[str, list[IndexModel]] = {
    c: [IndexModel([("workspace_id", ASCENDING), ("created_at", DESCENDING)], name="ws_created")] for c in _ws_coll
}
INDEXES["workspaces"] = [IndexModel([("token_hash", ASCENDING)], name="token_hash", unique=True)]
INDEXES["events"] = [IndexModel([("run_id", ASCENDING), ("created_at", ASCENDING)], name="run_created")]
for c in _ws_coll:
    INDEXES[c].append(IndexModel([("id", ASCENDING)], name="id"))


async def ensure_indexes() -> None:
    for collection, models in INDEXES.items():
        for model in models:
            try:
                await db[collection].create_indexes([model])
            except Exception as exc:  # noqa: BLE001
                logger.error("ensure_indexes(%s.%s): %s", collection, model.document["name"], exc)

app = FastAPI()


@app.get("/health", include_in_schema=False)
@app.head("/health", include_in_schema=False)
async def health():
    return {"status": "ok"}

api = APIRouter(prefix="/api")


# ---------------------------------------------------------------- workspace identity
def _hash(t: str) -> str:
    return hashlib.sha256(t.encode()).hexdigest()


async def ws_dep(authorization: str = Header(None)) -> dict:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Missing workspace token")
    w = await db.workspaces.find_one({"token_hash": _hash(authorization[7:])}, {"_id": 0, "token_hash": 0})
    if not w:
        raise HTTPException(401, "Unknown workspace token")
    return w


class BootstrapIn(BaseModel):
    device_name: str = Field("Android device", max_length=80)


@api.post("/workspace/bootstrap")
async def bootstrap(body: BootstrapIn):
    token = secrets.token_urlsafe(32)
    w = {"id": uid(), "token_hash": _hash(token), "device_name": body.device_name, "is_owner": False,
         "disabled_integrations": [], "settings": {"memory_enabled": True, "default_max_steps": 8, "approve_drafts": False},
         "usage": {"llm_calls": 0, "runs": 0}, "created_at": now()}
    await db.workspaces.insert_one(w.copy())
    await activity(w["id"], "system", "Private workspace created on this device")
    return {"token": token, "workspace_id": w["id"]}


@api.get("/workspace")
async def get_ws(w=Depends(ws_dep)):
    return w


class UnlockIn(BaseModel):
    owner_key: str = Field(..., min_length=4, max_length=100)


@api.post("/workspace/unlock")
async def unlock(body: UnlockIn, w=Depends(ws_dep)):
    if not hmac.compare_digest(body.owner_key.strip(), os.environ["VELIX_OWNER_KEY"]):
        raise HTTPException(403, "Owner key is not correct")
    await db.workspaces.update_one({"id": w["id"]}, {"$set": {"is_owner": True}})
    await activity(w["id"], "security", "Owner integrations unlocked on this device")
    return {"is_owner": True}


@api.post("/workspace/reset")
async def reset_ws(w=Depends(ws_dep)):
    for c in _ws_coll:
        await db[c].delete_many({"workspace_id": w["id"]})
    await activity(w["id"], "system", "Workspace data was reset")
    return {"ok": True}


class SettingsIn(BaseModel):
    memory_enabled: bool = True
    default_max_steps: int = Field(8, ge=1, le=20)
    approve_drafts: bool = False


@api.put("/settings")
async def put_settings(body: SettingsIn, w=Depends(ws_dep)):
    await db.workspaces.update_one({"id": w["id"]}, {"$set": {"settings": body.model_dump()}})
    await activity(w["id"], "settings", "Settings updated")
    return body.model_dump()


@api.get("/meta")
async def meta():
    return {"categories": CATEGORIES, "permissions": PERMISSIONS, "model": "Claude Sonnet 5.5",
            "tools": {k: {kk: v[kk] for kk in ("integration", "permission", "sensitive", "desc")} for k, v in TOOLS.items()}}


# ---------------------------------------------------------------- generic CRUD
class AgentIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=60)
    description: str = Field("", max_length=300)
    role: str = Field("", max_length=120)
    instructions: str = Field("", max_length=4000)
    goals: List[str] = []
    skills: List[str] = []
    tools: List[Literal["gmail", "googlecalendar", "notion"]] = []
    knowledge_file_ids: List[str] = []
    memory_enabled: bool = True
    permissions: List[str] = []
    max_steps: int = Field(8, ge=1, le=20)
    approval_required: List[str] = []
    category: str = "Custom"
    icon: str = "cpu"
    published_private: bool = False
    marketplace_id: Optional[str] = None


class Member(BaseModel):
    agent_id: str
    role: str = ""
    responsibility: str = ""
    depends_on: List[str] = []


class TeamIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=60)
    description: str = Field("", max_length=300)
    leader_agent_id: Optional[str] = None
    members: List[Member] = []
    rules: str = Field("", max_length=1000)


class Subtask(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    title: str = Field(..., min_length=1, max_length=120)
    done: bool = False


class TaskIn(BaseModel):
    title: str = Field(..., min_length=1, max_length=120)
    description: str = Field("", max_length=4000)
    priority: Literal["low", "medium", "high", "urgent"] = "medium"
    deadline: Optional[str] = None
    status: Literal["pending", "planning", "in_progress", "waiting_approval", "completed", "failed", "cancelled"] = "pending"
    agent_id: Optional[str] = None
    team_id: Optional[str] = None
    project_id: Optional[str] = None
    subtasks: List[Subtask] = []
    depends_on: List[str] = []


class ProjectIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    description: str = Field("", max_length=2000)
    status: Literal["active", "on_hold", "completed"] = "active"
    deadline: Optional[str] = None
    agent_ids: List[str] = []
    team_ids: List[str] = []


class WfStep(BaseModel):
    agent_id: Optional[str] = None
    instruction: str = Field(..., min_length=1, max_length=2000)
    condition: Literal["always", "if_previous_succeeded", "if_previous_contains"] = "always"
    condition_value: str = ""


class Trigger(BaseModel):
    type: Literal["manual", "interval"] = "manual"
    every_minutes: int = Field(60, ge=15, le=10080)


class WorkflowIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    description: str = Field("", max_length=500)
    trigger: Trigger = Trigger()
    steps: List[WfStep] = []
    enabled: bool = True


class MemoryIn(BaseModel):
    content: str = Field(..., min_length=1, max_length=2000)
    agent_id: Optional[str] = None
    tags: List[str] = []


class FolderIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=60)


def _label(m):
    return getattr(m, "name", None) or getattr(m, "title", None) or "item"


def crud(path: str, coll: str, Model, noun: str):
    async def lst(w=Depends(ws_dep)):
        return await db[coll].find({"workspace_id": w["id"]}, {"_id": 0}).sort("created_at", -1).to_list(500)

    async def get(item_id: str, w=Depends(ws_dep)):
        d = await db[coll].find_one({"id": item_id, "workspace_id": w["id"]}, {"_id": 0})
        if not d:
            raise HTTPException(404, f"{noun} not found")
        return d

    async def create(body: Model, w=Depends(ws_dep)):  # type: ignore[valid-type]
        d = {**body.model_dump(), "id": uid(), "workspace_id": w["id"], "created_at": now(), "updated_at": now()}
        if coll == "tasks":
            d["result"] = None
        if coll == "workflows":
            d["next_run_at"] = None
        await db[coll].insert_one(d.copy())
        await activity(w["id"], noun.lower(), f"{noun} created: {_label(body)}", d["id"])
        return d

    async def update(item_id: str, body: Model, w=Depends(ws_dep)):  # type: ignore[valid-type]
        res = await db[coll].update_one({"id": item_id, "workspace_id": w["id"]}, {"$set": {**body.model_dump(), "updated_at": now()}})
        if not res.matched_count:
            raise HTTPException(404, f"{noun} not found")
        await activity(w["id"], noun.lower(), f"{noun} updated: {_label(body)}", item_id)
        return await db[coll].find_one({"id": item_id}, {"_id": 0})

    async def delete(item_id: str, w=Depends(ws_dep)):
        d = await db[coll].find_one_and_delete({"id": item_id, "workspace_id": w["id"]}, {"_id": 0})
        if not d:
            raise HTTPException(404, f"{noun} not found")
        await activity(w["id"], noun.lower(), f"{noun} deleted: {d.get('name') or d.get('title') or d.get('content', '')[:40]}", item_id)
        return {"ok": True}

    api.add_api_route(f"/{path}", lst, methods=["GET"])
    api.add_api_route(f"/{path}", create, methods=["POST"])
    api.add_api_route(f"/{path}/{{item_id}}", get, methods=["GET"])
    api.add_api_route(f"/{path}/{{item_id}}", update, methods=["PUT"])
    api.add_api_route(f"/{path}/{{item_id}}", delete, methods=["DELETE"])


@api.post("/agents/{item_id}/duplicate")
async def duplicate_agent(item_id: str, w=Depends(ws_dep)):
    a = await db.agents.find_one({"id": item_id, "workspace_id": w["id"]}, {"_id": 0})
    if not a:
        raise HTTPException(404, "Agent not found")
    a.update({"id": uid(), "name": (a["name"] + " (copy)")[:60], "marketplace_id": None, "created_at": now(), "updated_at": now()})
    await db.agents.insert_one(a.copy())
    await activity(w["id"], "agent", f"Agent duplicated: {a['name']}", a["id"])
    return a


@api.get("/agents/{item_id}/runs")
async def agent_runs(item_id: str, w=Depends(ws_dep)):
    return await db.runs.find({"workspace_id": w["id"], "agent_id": item_id}, {"_id": 0}).sort("created_at", -1).to_list(50)


for _p, _c, _m, _n in [("agents", "agents", AgentIn, "Agent"), ("teams", "teams", TeamIn, "Team"), ("tasks", "tasks", TaskIn, "Task"),
                       ("projects", "projects", ProjectIn, "Project"), ("workflows", "workflows", WorkflowIn, "Workflow"),
                       ("memory", "memory", MemoryIn, "Memory"), ("folders", "folders", FolderIn, "Folder")]:
    crud(_p, _c, _m, _n)


@api.get("/projects/{item_id}/overview")
async def project_overview(item_id: str, w=Depends(ws_dep)):
    p = await db.projects.find_one({"id": item_id, "workspace_id": w["id"]}, {"_id": 0})
    if not p:
        raise HTTPException(404, "Project not found")
    tasks = await db.tasks.find({"workspace_id": w["id"], "project_id": item_id}, {"_id": 0}).to_list(500)
    files = await db.files.find({"workspace_id": w["id"], "project_id": item_id, "is_deleted": False}, {"_id": 0}).to_list(200)
    done = sum(1 for t in tasks if t["status"] == "completed")
    act = await db.activity.find({"workspace_id": w["id"], "ref": {"$in": [item_id] + [t["id"] for t in tasks]}}, {"_id": 0}).sort("created_at", -1).to_list(30)
    return {"project": p, "tasks": tasks, "files": files, "activity": act, "progress": {"done": done, "total": len(tasks)}}


# ---------------------------------------------------------------- marketplace
@api.get("/marketplace")
async def marketplace(w=Depends(ws_dep)):
    installed = {a["marketplace_id"]: a["id"] for a in await db.agents.find({"workspace_id": w["id"], "marketplace_id": {"$ne": None}}, {"_id": 0, "marketplace_id": 1, "id": 1}).to_list(500)}
    return [{**m, "installed_agent_id": installed.get(m["id"])} for m in MARKETPLACE]


@api.post("/marketplace/{mid}/install")
async def install(mid: str, w=Depends(ws_dep)):
    m = MARKETPLACE_BY_ID.get(mid)
    if not m:
        raise HTTPException(404, "Agent template not found")
    if await db.agents.find_one({"workspace_id": w["id"], "marketplace_id": mid}):
        raise HTTPException(409, "Already installed")
    a = {**AgentIn(name=m["name"], description=m["description"], role=m["role"], instructions=m["instructions"], goals=m["goals"],
                   skills=m["skills"], tools=m["integrations"], permissions=m["permissions"], category=m["category"], icon=m["icon"],
                   marketplace_id=mid, max_steps=w.get("settings", {}).get("default_max_steps", 8)).model_dump(),
         "id": uid(), "workspace_id": w["id"], "created_at": now(), "updated_at": now()}
    await db.agents.insert_one(a.copy())
    await activity(w["id"], "agent", f"Installed {m['name']} from marketplace", a["id"])
    return a


# ---------------------------------------------------------------- runs / execution
class RunIn(BaseModel):
    input: str = Field("", max_length=8000)
    agent_id: Optional[str] = None
    team_id: Optional[str] = None
    task_id: Optional[str] = None
    workflow_id: Optional[str] = None
    title: Optional[str] = Field(None, max_length=120)


async def create_run(w, body: RunIn):
    title = body.title
    text = body.input
    if body.task_id:
        t = await db.tasks.find_one({"id": body.task_id, "workspace_id": w["id"]}, {"_id": 0})
        if not t:
            raise HTTPException(404, "Task not found")
        blocking = await db.tasks.count_documents({"workspace_id": w["id"], "id": {"$in": t.get("depends_on", [])}, "status": {"$ne": "completed"}})
        if blocking:
            raise HTTPException(409, f"Task is blocked by {blocking} unfinished dependency task(s)")
        subs = "\n".join(f"- {s['title']}" for s in t.get("subtasks", []))
        text = text or f"{t['title']}\n{t.get('description', '')}\n{('Subtasks:' + chr(10) + subs) if subs else ''}"
        title = title or t["title"]
        body.agent_id = body.agent_id or t.get("agent_id")
        body.team_id = body.team_id or t.get("team_id")
    if body.workflow_id:
        wf = await db.workflows.find_one({"id": body.workflow_id, "workspace_id": w["id"]}, {"_id": 0})
        if not wf:
            raise HTTPException(404, "Workflow not found")
        if not wf.get("steps"):
            raise HTTPException(400, "Workflow has no steps")
        title = title or f"Workflow: {wf['name']}"
        text = text or wf["name"]
    if not text.strip():
        raise HTTPException(400, "Describe what the agent should do")
    who = "VELIX Core"
    if body.team_id:
        t = await db.teams.find_one({"id": body.team_id, "workspace_id": w["id"]}, {"_id": 0})
        if not t:
            raise HTTPException(404, "Team not found")
        if not t.get("members"):
            raise HTTPException(400, "Team has no members")
        who = t["name"]
    elif body.agent_id and body.agent_id != "core":
        a = await db.agents.find_one({"id": body.agent_id, "workspace_id": w["id"]}, {"_id": 0})
        if not a:
            raise HTTPException(404, "Agent not found")
        who = a["name"]
    run = {"id": uid(), "workspace_id": w["id"], "title": (title or text.strip().split("\n")[0])[:120], "input": text,
           "agent_id": body.agent_id if not body.team_id else None, "team_id": body.team_id, "task_id": body.task_id,
           "workflow_id": body.workflow_id, "executor": who, "status": "planning", "control": None, "step": 0,
           "max_steps": 0, "progress": {"done": 0, "total": 1}, "tool_usage": {}, "output": None, "error": None,
           "created_at": now(), "updated_at": now(), "started_at": None, "completed_at": None}
    await db.runs.insert_one(run.copy())
    await db.workspaces.update_one({"id": w["id"]}, {"$inc": {"usage.runs": 1}})
    await activity(w["id"], "run", f"Started: {run['title']} ({who})", run["id"])
    engine.start(run["id"])
    return run


@api.post("/runs")
async def post_run(body: RunIn, w=Depends(ws_dep)):
    return await create_run(w, body)


@api.get("/runs")
async def list_runs(active: bool = False, w=Depends(ws_dep)):
    q = {"workspace_id": w["id"]}
    if active:
        q["status"] = {"$in": ACTIVE}
    return await db.runs.find(q, {"_id": 0, "input": 0, "member_outputs": 0}).sort("created_at", -1).to_list(100)


@api.get("/runs/{run_id}")
async def get_run(run_id: str, w=Depends(ws_dep)):
    r = await db.runs.find_one({"id": run_id, "workspace_id": w["id"]}, {"_id": 0})
    if not r:
        raise HTTPException(404, "Run not found")
    r["events"] = await db.events.find({"run_id": run_id}, {"_id": 0}).sort("created_at", 1).to_list(500)
    return r


class ControlIn(BaseModel):
    action: Literal["pause", "resume", "stop", "retry"]


@api.post("/runs/{run_id}/control")
async def control(run_id: str, body: ControlIn, w=Depends(ws_dep)):
    r = await db.runs.find_one({"id": run_id, "workspace_id": w["id"]}, {"_id": 0})
    if not r:
        raise HTTPException(404, "Run not found")
    st = r["status"]
    if body.action == "retry":
        if st not in ("failed", "stopped"):
            raise HTTPException(409, "Only failed or stopped runs can be retried")
        return await create_run(w, RunIn(input=r["input"], agent_id=r.get("agent_id"), team_id=r.get("team_id"),
                                          workflow_id=r.get("workflow_id"), task_id=r.get("task_id"), title=r["title"]))
    if st not in ACTIVE:
        raise HTTPException(409, f"Run is already {st}")
    if body.action == "resume" and st != "paused" and r.get("control") != "pause":
        raise HTTPException(409, "Run is not paused")
    await db.runs.update_one({"id": run_id}, {"$set": {"control": {"pause": "pause", "resume": None, "stop": "stop"}[body.action]}})
    await engine.emit(run_id, "control", f"User requested {body.action}")
    return {"ok": True}


@api.get("/approvals")
async def approvals(w=Depends(ws_dep)):
    return await db.approvals.find({"workspace_id": w["id"]}, {"_id": 0}).sort("created_at", -1).to_list(200)


class DecideIn(BaseModel):
    decision: Literal["approved", "rejected"]


@api.post("/approvals/{aid}/decide")
async def decide(aid: str, body: DecideIn, w=Depends(ws_dep)):
    res = await db.approvals.update_one({"id": aid, "workspace_id": w["id"], "status": "pending"},
                                        {"$set": {"status": body.decision, "decided_at": now()}})
    if not res.matched_count:
        raise HTTPException(409, "Approval is no longer pending")
    a = await db.approvals.find_one({"id": aid}, {"_id": 0})
    await activity(w["id"], "approval", f"{body.decision.capitalize()}: {a['tool']} for {a['agent_name']}", a["run_id"])
    return a


class PlanIn(BaseModel):
    text: str = Field(..., min_length=3, max_length=4000)


@api.post("/command/plan")
async def command_plan(body: PlanIn, w=Depends(ws_dep)):
    try:
        return await engine.plan(w, body.text)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, f"AI planner unavailable: {str(e)[:200]}")


# ---------------------------------------------------------------- notifications / activity
@api.get("/notifications")
async def notifications(w=Depends(ws_dep)):
    return await db.notifications.find({"workspace_id": w["id"]}, {"_id": 0}).sort("created_at", -1).to_list(200)


@api.post("/notifications/read-all")
async def read_all(w=Depends(ws_dep)):
    await db.notifications.update_many({"workspace_id": w["id"]}, {"$set": {"read": True}})
    return {"ok": True}


@api.get("/activity")
async def activity_list(w=Depends(ws_dep)):
    return await db.activity.find({"workspace_id": w["id"]}, {"_id": 0}).sort("created_at", -1).to_list(300)


# ---------------------------------------------------------------- integrations
_verify_cache: dict[str, tuple[float, dict]] = {}


async def integration_status(w) -> list:
    out = []
    for c in CONNECTORS:
        item = {k: c[k] for k in ("key", "name", "category", "icon", "description", "actions", "permissions")}
        item["step"] = 1
        if c["key"] == "ai_models":
            item.update(status="connected" if os.environ.get("EMERGENT_LLM_KEY") else "error", account="Emergent Universal Key")
        elif not connectors.connection_id(c["key"]):
            item.update(status="not_connected", account=None)
        elif not w.get("is_owner"):
            item.update(status="locked", account=None)
        elif c["key"] in w.get("disabled_integrations", []):
            item.update(status="disabled", account=None)
        else:
            ts, cached = _verify_cache.get(c["key"], (0, None))
            if not cached or time.time() - ts > 120:
                try:
                    cached = {"status": "connected", "account": await connectors.verify(c["key"])}
                except Exception as e:  # noqa: BLE001
                    cached = {"status": "error", "account": None, "error": str(e)[:200]}
                _verify_cache[c["key"]] = (time.time(), cached)
            item.update(cached)
        out.append(item)
    for key, name, cat, icon, desc in STEP2_CONNECTORS:
        out.append({"key": key, "name": name, "category": cat, "icon": icon, "description": desc, "status": "step2", "step": 2,
                    "actions": [], "permissions": [], "account": None})
    return out


@api.get("/integrations")
async def integrations(w=Depends(ws_dep)):
    return await integration_status(w)


class ToggleIn(BaseModel):
    enabled: bool


@api.post("/integrations/{key}/toggle")
async def toggle_integration(key: str, body: ToggleIn, w=Depends(ws_dep)):
    if key not in ("gmail", "googlecalendar", "notion"):
        raise HTTPException(400, "This connector cannot be toggled")
    if not w.get("is_owner"):
        raise HTTPException(403, "Unlock owner integrations first")
    op = "$pull" if body.enabled else "$addToSet"
    await db.workspaces.update_one({"id": w["id"]}, {op: {"disabled_integrations": key}})
    await activity(w["id"], "integration", f"{key} {'enabled' if body.enabled else 'disconnected from agents'}")
    return {"ok": True}


@api.get("/integrations/{key}/logs")
async def integration_logs(key: str, w=Depends(ws_dep)):
    return await db.integration_logs.find({"workspace_id": w["id"], "integration": key}, {"_id": 0}).sort("created_at", -1).to_list(100)


# ---------------------------------------------------------------- files
MIME_TYPES = {"jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "gif": "image/gif", "webp": "image/webp",
              "pdf": "application/pdf", "json": "application/json", "csv": "text/csv", "txt": "text/plain", "md": "text/markdown",
              "mp4": "video/mp4", "mov": "video/quicktime", "mp3": "audio/mpeg", "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
              "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}
MAX_BYTES = 20 * 1024 * 1024


@api.post("/files/upload")
async def upload(file: UploadFile = File(...), folder_id: str = Form(""), project_id: str = Form(""), w=Depends(ws_dep)):
    data = await file.read()
    if len(data) > MAX_BYTES:
        raise HTTPException(413, "File is larger than 20 MB")
    if not data:
        raise HTTPException(400, "File is empty")
    ext = file.filename.rsplit(".", 1)[-1].lower() if "." in (file.filename or "") else ""
    ext = ext if ext in MIME_TYPES else "bin"
    ctype = MIME_TYPES.get(ext) or file.content_type or "application/octet-stream"
    path = f"{APP_NAME}/uploads/{w['id']}/{uuid.uuid4()}.{ext}"
    try:
        result = await run_in_threadpool(put_object, path, data, ctype)
    except Exception as e:  # noqa: BLE001
        code = getattr(getattr(e, "response", None), "status_code", 502)
        raise HTTPException(502, "Storage is out of credits" if code == 402 else f"Upload failed ({code})")
    rec = {"id": uid(), "workspace_id": w["id"], "storage_path": result["path"], "original_filename": file.filename or f"file.{ext}",
           "content_type": ctype, "size": result.get("size", len(data)), "folder_id": folder_id or None,
           "project_id": project_id or None, "is_deleted": False, "created_at": now()}
    await db.files.insert_one(rec.copy())
    await activity(w["id"], "file", f"Uploaded {rec['original_filename']}", rec["id"])
    return rec


@api.get("/files")
async def list_files(w=Depends(ws_dep)):
    return await db.files.find({"workspace_id": w["id"], "is_deleted": False}, {"_id": 0}).sort("created_at", -1).to_list(500)


class FileMetaIn(BaseModel):
    folder_id: Optional[str] = None
    project_id: Optional[str] = None


@api.put("/files/{fid}")
async def move_file(fid: str, body: FileMetaIn, w=Depends(ws_dep)):
    res = await db.files.update_one({"id": fid, "workspace_id": w["id"], "is_deleted": False}, {"$set": body.model_dump()})
    if not res.matched_count:
        raise HTTPException(404, "File not found")
    return {"ok": True}


@api.delete("/files/{fid}")
async def delete_file(fid: str, w=Depends(ws_dep)):
    f = await db.files.find_one_and_update({"id": fid, "workspace_id": w["id"], "is_deleted": False}, {"$set": {"is_deleted": True}})
    if not f:
        raise HTTPException(404, "File not found")
    await activity(w["id"], "file", f"Deleted {f['original_filename']}", fid)
    return {"ok": True}


def _sig(fid: str, exp: int) -> str:
    return hmac.new(os.environ["VELIX_SIGNING_SECRET"].encode(), f"{fid}:{exp}".encode(), hashlib.sha256).hexdigest()


@api.get("/files/{fid}/link")
async def file_link(fid: str, w=Depends(ws_dep)):
    if not await db.files.find_one({"id": fid, "workspace_id": w["id"], "is_deleted": False}):
        raise HTTPException(404, "File not found")
    exp = int(time.time()) + 300
    return {"path": f"/api/files/{fid}/download?exp={exp}&sig={_sig(fid, exp)}", "expires_in": 300}


@api.get("/files/{fid}/download")
async def download(fid: str, exp: int = Query(...), sig: str = Query(...)):
    if exp < time.time() or not hmac.compare_digest(sig, _sig(fid, exp)):
        raise HTTPException(403, "Link expired")
    f = await db.files.find_one({"id": fid, "is_deleted": False}, {"_id": 0})
    if not f:
        raise HTTPException(404, "File not found")
    data, ct = await run_in_threadpool(get_object, f["storage_path"])
    return Response(content=data, media_type=f.get("content_type", ct),
                    headers={"Content-Disposition": f'inline; filename="{f["original_filename"]}"'})


# ---------------------------------------------------------------- assistant conversations
@api.get("/conversations")
async def convs(w=Depends(ws_dep)):
    return await db.conversations.find({"workspace_id": w["id"]}, {"_id": 0}).sort("updated_at", -1).to_list(100)


@api.post("/conversations")
async def new_conv(w=Depends(ws_dep)):
    c = {"id": uid(), "workspace_id": w["id"], "title": "New conversation", "created_at": now(), "updated_at": now()}
    await db.conversations.insert_one(c.copy())
    return c


@api.get("/conversations/{cid}/messages")
async def conv_messages(cid: str, w=Depends(ws_dep)):
    if not await db.conversations.find_one({"id": cid, "workspace_id": w["id"]}):
        raise HTTPException(404, "Conversation not found")
    return await db.messages.find({"workspace_id": w["id"], "conversation_id": cid}, {"_id": 0}).sort("created_at", 1).to_list(500)


@api.delete("/conversations/{cid}")
async def del_conv(cid: str, w=Depends(ws_dep)):
    await db.conversations.delete_one({"id": cid, "workspace_id": w["id"]})
    await db.messages.delete_many({"conversation_id": cid, "workspace_id": w["id"]})
    return {"ok": True}


class MsgIn(BaseModel):
    text: str = Field(..., min_length=1, max_length=8000)
    file_ids: List[str] = []


@api.post("/conversations/{cid}/messages")
async def send_msg(cid: str, body: MsgIn, w=Depends(ws_dep)):
    from emergentintegrations.llm.chat import LlmChat, StreamDone, TextDelta, UserMessage
    conv = await db.conversations.find_one({"id": cid, "workspace_id": w["id"]}, {"_id": 0})
    if not conv:
        raise HTTPException(404, "Conversation not found")
    hist = [{"role": m["role"], "content": m["content"]} for m in await db.messages.find({"conversation_id": cid}, {"_id": 0}).sort("created_at", 1).to_list(40)]
    files = await db.files.find({"workspace_id": w["id"], "id": {"$in": body.file_ids}, "is_deleted": False}, {"_id": 0}).to_list(5)
    attach = await engine.knowledge_text(w["id"], body.file_ids) if files else ""
    user_text = body.text + (f"\n\n[Attached files]\n{attach}" if attach else "")
    await db.messages.insert_one({"id": uid(), "workspace_id": w["id"], "conversation_id": cid, "role": "user", "content": user_text,
                                  "display": body.text, "attachments": [f["original_filename"] for f in files], "created_at": now()})
    if conv["title"] == "New conversation":
        await db.conversations.update_one({"id": cid}, {"$set": {"title": body.text[:50]}})
    avail = await engine.available_integrations(w)
    agents = [a["name"] for a in await db.agents.find({"workspace_id": w["id"]}, {"_id": 0, "name": 1}).to_list(50)]
    system = f"""You are the VELIX Assistant, the conversational brain of a personal AI agent operating system.
You can EXPLAIN and PLAN in this chat. You do NOT execute tools here. Execution happens when the user taps "Run as task"
under your reply, which hands the request to the VELIX execution engine (real tool calls, approvals for sensitive actions).
Connected & usable integrations right now: {', '.join(sorted(avail)) or 'none'}.
Installed agents: {', '.join(agents) or 'none'}.
Not available in Step 1: live web browsing/research, payments, CRM, WhatsApp, Telegram, e-commerce, travel booking.
Be honest: never claim you read emails, calendars or pages in this chat. For tasks, give a short numbered plan and say what
can be executed, what requires an unavailable integration, and what will require approval. Use concise markdown."""
    chat = LlmChat(api_key=os.environ["EMERGENT_LLM_KEY"], session_id=cid, system_message=system,
                   initial_messages=[{"role": "system", "content": system}, *hist]).with_model(*engine.MODEL)

    async def events():
        reply = []
        try:
            async with engine.LLM_LOCK:
                async for ev in chat.stream_message(UserMessage(text=user_text)):
                    if isinstance(ev, TextDelta):
                        reply.append(ev.content)
                        yield f"data: {json.dumps({'delta': ev.content})}\n\n"
                    elif isinstance(ev, StreamDone):
                        break
            await db.workspaces.update_one({"id": w["id"]}, {"$inc": {"usage.llm_calls": 1}})
        except Exception as e:  # noqa: BLE001
            yield f"data: {json.dumps({'error': str(e)[:300]})}\n\n"
        if reply:
            await db.messages.insert_one({"id": uid(), "workspace_id": w["id"], "conversation_id": cid, "role": "assistant",
                                          "content": "".join(reply), "created_at": now()})
            await db.conversations.update_one({"id": cid}, {"$set": {"updated_at": now()}})
        yield f"data: {json.dumps({'done': True})}\n\n"

    return StreamingResponse(events(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


# ---------------------------------------------------------------- dashboard
@api.get("/dashboard")
async def dashboard(w=Depends(ws_dep)):
    wid = w["id"]
    day = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
    agents = await db.agents.find({"workspace_id": wid}, {"_id": 0}).sort("updated_at", -1).to_list(100)
    cards = []
    for a in agents[:6]:
        last = await db.runs.find_one({"workspace_id": wid, "agent_id": a["id"]}, {"_id": 0, "status": 1, "completed_at": 1, "created_at": 1}, sort=[("created_at", -1)])
        today = await db.runs.count_documents({"workspace_id": wid, "agent_id": a["id"], "created_at": {"$gte": day}})
        cards.append({"id": a["id"], "name": a["name"], "description": a["description"], "icon": a.get("icon", "cpu"),
                      "last_status": last["status"] if last else "idle", "last_at": (last or {}).get("completed_at") or (last or {}).get("created_at"), "runs_today": today})
    tc = lambda s: db.tasks.count_documents({"workspace_id": wid, "status": {"$in": s}})  # noqa: E731
    integ = await integration_status(w)
    return {
        "workspace": {"is_owner": w.get("is_owner", False), "usage": w.get("usage", {})},
        "stats": {"active_runs": await db.runs.count_documents({"workspace_id": wid, "status": {"$in": ACTIVE}}),
                  "agents": len(agents), "teams": await db.teams.count_documents({"workspace_id": wid}),
                  "workflows": await db.workflows.count_documents({"workspace_id": wid, "enabled": True}),
                  "connected": sum(1 for i in integ if i["status"] == "connected"),
                  "tasks_running": await tc(["planning", "in_progress", "waiting_approval"]),
                  "tasks_completed": await tc(["completed"]), "tasks_failed": await tc(["failed"]),
                  "tasks_pending": await tc(["pending"]),
                  "pending_approvals": await db.approvals.count_documents({"workspace_id": wid, "status": "pending"}),
                  "unread": await db.notifications.count_documents({"workspace_id": wid, "read": False})},
        "agents": cards,
        "active_runs": await db.runs.find({"workspace_id": wid, "status": {"$in": ACTIVE}}, {"_id": 0, "input": 0, "member_outputs": 0}).sort("created_at", -1).to_list(5),
        "teams": await db.teams.find({"workspace_id": wid}, {"_id": 0, "id": 1, "name": 1, "members": 1}).to_list(5),
        "integrations": [i for i in integ if i["step"] == 1],
        "activity": await db.activity.find({"workspace_id": wid}, {"_id": 0}).sort("created_at", -1).to_list(8),
    }


# ---------------------------------------------------------------- scheduler (interval workflows)
async def scheduler_loop():
    while True:
        try:
            due = await db.workflows.find({"enabled": True, "trigger.type": "interval"}, {"_id": 0}).to_list(200)
            for wf in due:
                nxt = wf.get("next_run_at")
                if nxt and nxt > now():
                    continue
                if nxt is None:  # first schedule
                    await db.workflows.update_one({"id": wf["id"]}, {"$set": {"next_run_at": (datetime.now(timezone.utc) + timedelta(minutes=wf["trigger"]["every_minutes"])).isoformat()}})
                    continue
                w = await db.workspaces.find_one({"id": wf["workspace_id"]}, {"_id": 0})
                await db.workflows.update_one({"id": wf["id"]}, {"$set": {"next_run_at": (datetime.now(timezone.utc) + timedelta(minutes=wf["trigger"]["every_minutes"])).isoformat()}})
                if w and wf.get("steps"):
                    await create_run(w, RunIn(workflow_id=wf["id"], title=f"Scheduled: {wf['name']}"))
        except Exception:  # noqa: BLE001
            logger.exception("scheduler")
        await asyncio.sleep(60)


app.include_router(api)
app.add_middleware(CORSMiddleware, allow_credentials=True, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')


@app.on_event("startup")
async def startup():
    app.state.index_task = asyncio.create_task(ensure_indexes())
    await db.runs.update_many({"status": {"$in": ACTIVE}}, {"$set": {"status": "failed", "error": "Interrupted: the server restarted during execution", "completed_at": now()}})
    await db.approvals.update_many({"status": "pending"}, {"$set": {"status": "cancelled"}})
    app.state.sched = asyncio.create_task(scheduler_loop())


@app.on_event("shutdown")
async def shutdown_db_client():
    for t in (app.state.index_task, app.state.sched):
        t.cancel()
        with suppress(asyncio.CancelledError):
            await t
    client.close()
