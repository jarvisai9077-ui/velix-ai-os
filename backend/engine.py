"""VELIX execution engine: agent loop, team orchestrator, workflow runner, approvals, planner.

AI reasoning (LLM) and tool execution (connectors / internal tools) are separate: the model
only proposes an action as JSON; the engine checks availability, permissions and approvals,
then executes it for real and feeds back the real observation.
"""
import asyncio
import json
import logging
import os
import uuid
from datetime import datetime, timezone

from emergentintegrations.llm.chat import LlmChat, UserMessage

import connectors
from catalog import TOOLS

log = logging.getLogger("velix.engine")
db = None  # set by server
LLM_LOCK = asyncio.Semaphore(1)  # one in-flight model request
MODEL = ("anthropic", "claude-sonnet-5-5")
ACTIVE = ["planning", "running", "waiting_approval", "paused"]
_tasks: set = set()

CORE_AGENT = {
    "id": "core", "name": "VELIX Core", "role": "Universal personal AI agent",
    "instructions": "Complete the user's task end-to-end using the available tools. Be concise and factual.",
    "goals": [], "skills": ["Planning", "Writing", "Research"], "tools": ["gmail", "googlecalendar", "notion"],
    "permissions": ["read_emails", "draft_emails", "send_emails", "access_calendar", "modify_tasks", "external_actions"],
    "memory_enabled": True, "max_steps": 10, "approval_required": [], "knowledge_file_ids": [],
}


class Stopped(Exception):
    pass


def now():
    return datetime.now(timezone.utc).isoformat()


def uid():
    return str(uuid.uuid4())


def parse_json(text: str):
    s, e = text.find("{"), text.rfind("}")
    if s == -1 or e <= s:
        return None
    try:
        return json.loads(text[s:e + 1])
    except ValueError:
        return None


async def llm(ws_id: str, system: str, prompt: str, history: list | None = None) -> str:
    async with LLM_LOCK:
        chat = LlmChat(api_key=os.environ["EMERGENT_LLM_KEY"], session_id=uid(), system_message=system,
                       initial_messages=[{"role": "system", "content": system}, *(history or [])]).with_model(*MODEL)
        out = await chat.send_message(UserMessage(text=prompt))
    await db.workspaces.update_one({"id": ws_id}, {"$inc": {"usage.llm_calls": 1}})
    return out


async def activity(ws_id, kind, message, ref=None):
    await db.activity.insert_one({"id": uid(), "workspace_id": ws_id, "kind": kind, "message": message, "ref": ref, "created_at": now()})


async def notify(ws_id, kind, title, body, ref=None):
    await db.notifications.insert_one({"id": uid(), "workspace_id": ws_id, "kind": kind, "title": title, "body": body,
                                       "ref": ref, "read": False, "created_at": now()})


async def emit(run_id, type_, message, agent=None, data=None):
    await db.events.insert_one({"id": uid(), "run_id": run_id, "type": type_, "message": message[:4000],
                                "agent": agent, "data": data, "created_at": now()})


async def set_status(run, status, **extra):
    await db.runs.update_one({"id": run["id"]}, {"$set": {"status": status, "updated_at": now(), **extra}})
    if run.get("task_id"):
        tmap = {"planning": "planning", "running": "in_progress", "waiting_approval": "waiting_approval",
                "completed": "completed", "failed": "failed", "stopped": "cancelled"}
        if status in tmap:
            upd = {"status": tmap[status], "updated_at": now()}
            if "output" in extra:
                upd["result"] = extra["output"]
            await db.tasks.update_one({"id": run["task_id"]}, {"$set": upd})
    await emit(run["id"], "status", f"Status: {status.replace('_', ' ')}")


async def available_integrations(ws) -> set:
    if not ws.get("is_owner"):
        return set()
    disabled = ws.get("disabled_integrations", [])
    return {p for p in ("gmail", "googlecalendar", "notion") if connectors.connection_id(p) and p not in disabled}


def agent_tools(agent, avail) -> list:
    out = []
    for name, spec in TOOLS.items():
        integ, perm = spec["integration"], spec["permission"]
        if integ and (integ not in agent.get("tools", []) or integ not in avail):
            continue
        if perm and perm not in agent.get("permissions", []):
            continue
        if name == "memory.save" and not agent.get("memory_enabled", True):
            continue
        out.append(name)
    return out


async def checkpoint(run):
    while True:
        r = await db.runs.find_one({"id": run["id"]}, {"_id": 0, "control": 1, "status": 1})
        c = r.get("control")
        if c == "stop":
            raise Stopped()
        if c == "pause":
            if r["status"] != "paused":
                await set_status(run, "paused")
            await asyncio.sleep(1.5)
            continue
        if r["status"] == "paused":
            await set_status(run, "running")
        return


async def wait_approval(run, approval_id) -> str:
    while True:
        await asyncio.sleep(1.5)
        a = await db.approvals.find_one({"id": approval_id}, {"_id": 0, "status": 1})
        if a["status"] != "pending":
            return a["status"]
        r = await db.runs.find_one({"id": run["id"]}, {"_id": 0, "control": 1})
        if r.get("control") == "stop":
            await db.approvals.update_one({"id": approval_id}, {"$set": {"status": "cancelled", "decided_at": now()}})
            raise Stopped()


async def knowledge_text(ws_id, file_ids) -> str:
    from storage import get_object
    from starlette.concurrency import run_in_threadpool
    parts = []
    for f in await db.files.find({"workspace_id": ws_id, "id": {"$in": file_ids or []}, "is_deleted": False}, {"_id": 0}).to_list(10):
        if f.get("content_type", "").startswith("text/") or f.get("content_type") in ("application/json",):
            try:
                data, _ = await run_in_threadpool(get_object, f["storage_path"])
                parts.append(f"--- {f['original_filename']} ---\n{data.decode('utf-8', 'ignore')[:3000]}")
            except Exception as e:  # noqa: BLE001
                parts.append(f"--- {f['original_filename']} (could not be read: {e}) ---")
        else:
            parts.append(f"--- {f['original_filename']} ({f.get('content_type')}): binary file, content not readable in Step 1 ---")
    return "\n".join(parts)


async def exec_tool(ws, agent, run, name, args):
    spec = TOOLS[name]
    if name == "memory.save":
        await db.memory.insert_one({"id": uid(), "workspace_id": ws["id"], "agent_id": None if agent["id"] == "core" else agent["id"],
                                    "content": str(args.get("content", ""))[:2000], "tags": ["agent"], "source": agent["name"],
                                    "created_at": now(), "updated_at": now()})
        return {"saved": True}
    if name == "tasks.create":
        t = {"id": uid(), "workspace_id": ws["id"], "title": str(args.get("title", "Untitled"))[:120],
             "description": str(args.get("description", "")), "priority": args.get("priority", "medium") if args.get("priority") in ("low", "medium", "high", "urgent") else "medium",
             "status": "pending", "deadline": None, "agent_id": None, "team_id": None, "project_id": None,
             "subtasks": [], "depends_on": [], "result": None, "created_at": now(), "updated_at": now()}
        await db.tasks.insert_one(t.copy())
        await activity(ws["id"], "task", f"{agent['name']} created task \"{t['title']}\"", t["id"])
        return {"task_id": t["id"], "status": "created"}
    try:
        result = await connectors.run_tool(name, args)
        await db.integration_logs.insert_one({"id": uid(), "workspace_id": ws["id"], "integration": spec["integration"], "action": name,
                                              "ok": True, "run_id": run["id"], "message": "ok", "created_at": now()})
        return result
    except Exception as e:
        await db.integration_logs.insert_one({"id": uid(), "workspace_id": ws["id"], "integration": spec["integration"], "action": name,
                                              "ok": False, "run_id": run["id"], "message": str(e)[:300], "created_at": now()})
        raise


def build_system(agent, tools, memories, knowledge):
    tool_lines = "\n".join(f"- {t}: {TOOLS[t]['desc']}" for t in tools) or "- (no tools available: reasoning and writing only)"
    return f"""You are {agent['name']}, a VELIX AI agent. Role: {agent.get('role') or 'assistant'}.
Instructions: {agent.get('instructions') or 'Help the user.'}
Goals: {', '.join(agent.get('goals', [])) or '-'}. Skills: {', '.join(agent.get('skills', [])) or '-'}.
Current UTC time: {now()}.

TOOLS you may call (only these, they are real and execute for real):
{tool_lines}

Long-term memory:
{memories or '-'}

Knowledge sources:
{knowledge or '-'}

PROTOCOL: Reply with ONLY one JSON object, no prose outside it.
To use a tool: {{"thought": "short reasoning", "action": {{"tool": "<name>", "args": {{...}}}}}}
When done: {{"thought": "short reasoning", "final": "<complete result in markdown>"}}
Rules: never claim you did something a tool did not confirm. If the task needs a capability you do not have
(web browsing, payments, other apps), say so honestly in the final answer and deliver what you can."""


async def run_agent(ws, run, agent, task_input, context=""):
    avail = await available_integrations(ws)
    tools = agent_tools(agent, avail)
    mems = ""
    if agent.get("memory_enabled", True) and ws.get("settings", {}).get("memory_enabled", True):
        q = {"workspace_id": ws["id"], "$or": [{"agent_id": None}, {"agent_id": agent["id"]}]}
        mems = "\n".join(f"- {m['content']}" for m in await db.memory.find(q, {"_id": 0}).sort("updated_at", -1).to_list(12))
    knowledge = await knowledge_text(ws["id"], agent.get("knowledge_file_ids"))
    system = build_system(agent, tools, mems, knowledge)
    history, prompt = [], f"TASK:\n{task_input}\n{context}".strip()
    max_steps = int(agent.get("max_steps") or 8)
    await emit(run["id"], "info", f"{agent['name']} started with {len(tools)} tool(s): {', '.join(tools) or 'none'}", agent["name"])
    for step in range(1, max_steps + 1):
        await checkpoint(run)
        await db.runs.update_one({"id": run["id"]}, {"$set": {"step": step, "max_steps": max_steps, "current_agent": agent["name"]}})
        reply = await llm(ws["id"], system, prompt, history)
        history += [{"role": "user", "content": prompt}, {"role": "assistant", "content": reply}]
        data = parse_json(reply)
        if not data:
            return reply
        if data.get("thought"):
            await emit(run["id"], "thought", data["thought"], agent["name"])
        if "final" in data:
            return str(data["final"])
        action = data.get("action") or {}
        name, args = action.get("tool"), action.get("args") or {}
        if name not in tools:
            await emit(run["id"], "warning", f"Requested tool '{name}' is not available to this agent", agent["name"])
            prompt = f"OBSERVATION: tool '{name}' is not available. Available tools: {tools}. Continue without it or give the final answer."
            continue
        draft_rule = name == "gmail.create_draft" and ws.get("settings", {}).get("approve_drafts")
        if TOOLS[name]["sensitive"] or name in agent.get("approval_required", []) or draft_rule:
            appr = {"id": uid(), "workspace_id": ws["id"], "run_id": run["id"], "agent_name": agent["name"], "tool": name,
                    "args": args, "summary": f"{agent['name']} wants to run {name}", "status": "pending", "created_at": now(), "decided_at": None}
            await db.approvals.insert_one(appr.copy())
            await set_status(run, "waiting_approval", pending_approval_id=appr["id"])
            await notify(ws["id"], "approval", "Approval needed", appr["summary"], run["id"])
            decision = await wait_approval(run, appr["id"])
            await set_status(run, "running", pending_approval_id=None)
            await emit(run["id"], "approval", f"{name} {decision} by user", agent["name"])
            if decision != "approved":
                prompt = "OBSERVATION: the user REJECTED this action. Do not retry it; continue without it or give the final answer."
                continue
        await emit(run["id"], "tool_call", f"Calling {name}", agent["name"], {"args": args})
        await db.runs.update_one({"id": run["id"]}, {"$inc": {f"tool_usage.{name.replace('.', '_')}": 1}})
        try:
            result = await exec_tool(ws, agent, run, name, args)
            text = json.dumps(result, default=str)
            await emit(run["id"], "tool_result", f"{name} returned {len(text)} chars", agent["name"], {"preview": text[:600]})
            prompt = f"OBSERVATION ({name}): {text[:6000]}"
        except Exception as e:  # noqa: BLE001
            await emit(run["id"], "error", f"{name} failed: {e}", agent["name"])
            prompt = f"OBSERVATION: {name} failed with error: {e}"
    reply = await llm(ws["id"], system, 'Step limit reached. Reply now with {"final": "..."} summarising what was done and what remains.', history)
    data = parse_json(reply)
    return str(data.get("final")) if data and data.get("final") else reply


def order_members(members):
    ids = {m["agent_id"] for m in members}
    done, out = set(), []
    pending = list(members)
    while pending:
        progressed = False
        for m in list(pending):
            if all(d in done or d not in ids for d in m.get("depends_on", [])):
                out.append(m)
                done.add(m["agent_id"])
                pending.remove(m)
                progressed = True
        if not progressed:  # cycle: keep given order
            out += pending
            break
    return out


async def run_team(ws, run, team):
    members = order_members(team.get("members", []))
    if not members:
        raise RuntimeError("Team has no members")
    outputs = {}
    await db.runs.update_one({"id": run["id"]}, {"$set": {"progress": {"done": 0, "total": len(members)}}})
    for i, m in enumerate(members):
        agent = await db.agents.find_one({"id": m["agent_id"], "workspace_id": ws["id"]}, {"_id": 0})
        if not agent:
            await emit(run["id"], "warning", f"Member agent {m['agent_id']} no longer exists, skipped")
            continue
        deps = "\n\n".join(f"Output from {outputs[d]['name']}:\n{outputs[d]['output'][:3000]}" for d in m.get("depends_on", []) if d in outputs)
        ctx = f"\nYou are part of team '{team['name']}' as {m.get('role') or 'member'}. Your responsibility: {m.get('responsibility') or 'your part of the task'}.\nCollaboration rules: {team.get('rules') or '-'}\n{deps}"
        await emit(run["id"], "team_step", f"Assigning to {agent['name']} ({m.get('role') or 'member'})", agent["name"])
        out = await run_agent(ws, run, agent, run["input"], ctx)
        outputs[agent["id"]] = {"name": agent["name"], "output": out}
        await emit(run["id"], "output", out, agent["name"])
        await db.runs.update_one({"id": run["id"]}, {"$set": {"progress": {"done": i + 1, "total": len(members)},
                                                              f"member_outputs.{agent['id']}": {"name": agent["name"], "output": out}}})
    leader = await db.agents.find_one({"id": team.get("leader_agent_id"), "workspace_id": ws["id"]}, {"_id": 0}) if team.get("leader_agent_id") else None
    combined = "\n\n".join(f"## {v['name']}\n{v['output']}" for v in outputs.values())
    if leader and len(outputs) > 1:
        await checkpoint(run)
        await emit(run["id"], "team_step", f"Team leader {leader['name']} is combining results", leader["name"])
        return await llm(ws["id"], f"You are {leader['name']}, leader of team '{team['name']}'. Combine your team's real outputs into one final deliverable in markdown. Do not invent work that was not done.",
                         f"TASK: {run['input']}\n\nTEAM OUTPUTS:\n{combined[:12000]}")
    return combined


async def run_workflow(ws, run, wf):
    steps = wf.get("steps", [])
    prev_ok, prev_out, results = True, "", []
    await db.runs.update_one({"id": run["id"]}, {"$set": {"progress": {"done": 0, "total": len(steps)}}})
    for i, s in enumerate(steps):
        cond = s.get("condition", "always")
        if (cond == "if_previous_succeeded" and not prev_ok) or (cond == "if_previous_contains" and (s.get("condition_value") or "").lower() not in prev_out.lower()):
            await emit(run["id"], "info", f"Step {i + 1} skipped (condition '{cond}' not met)")
            continue
        agent = await db.agents.find_one({"id": s.get("agent_id"), "workspace_id": ws["id"]}, {"_id": 0}) or CORE_AGENT
        await emit(run["id"], "team_step", f"Step {i + 1}: {agent['name']}", agent["name"])
        try:
            prev_out = await run_agent(ws, run, agent, s.get("instruction") or wf["name"], f"\nPrevious step output:\n{prev_out[:3000]}" if prev_out else "")
            prev_ok = True
            results.append(f"## Step {i + 1} · {agent['name']}\n{prev_out}")
            await emit(run["id"], "output", prev_out, agent["name"])
        except Stopped:
            raise
        except Exception as e:  # noqa: BLE001
            prev_ok, prev_out = False, ""
            await emit(run["id"], "error", f"Step {i + 1} failed: {e}", agent["name"])
            results.append(f"## Step {i + 1} · {agent['name']}\nFAILED: {e}")
        await db.runs.update_one({"id": run["id"]}, {"$set": {"progress": {"done": i + 1, "total": len(steps)}}})
    if not prev_ok and results:
        raise RuntimeError("Last workflow step failed. " + results[-1][:300])
    return "\n\n".join(results) or "No steps executed."


async def execute_run(run_id):
    run = await db.runs.find_one({"id": run_id}, {"_id": 0})
    ws = await db.workspaces.find_one({"id": run["workspace_id"]}, {"_id": 0})
    try:
        await set_status(run, "planning", started_at=now())
        if run.get("team_id"):
            team = await db.teams.find_one({"id": run["team_id"], "workspace_id": ws["id"]}, {"_id": 0})
            if not team:
                raise RuntimeError("Team not found")
            await set_status(run, "running")
            output = await run_team(ws, run, team)
        elif run.get("workflow_id"):
            wf = await db.workflows.find_one({"id": run["workflow_id"], "workspace_id": ws["id"]}, {"_id": 0})
            if not wf:
                raise RuntimeError("Workflow not found")
            await set_status(run, "running")
            output = await run_workflow(ws, run, wf)
        else:
            agent = CORE_AGENT if run.get("agent_id") in (None, "core") else await db.agents.find_one({"id": run["agent_id"], "workspace_id": ws["id"]}, {"_id": 0})
            if not agent:
                raise RuntimeError("Agent not found")
            await set_status(run, "running")
            output = await run_agent(ws, run, agent, run["input"])
            await db.runs.update_one({"id": run_id}, {"$set": {"progress": {"done": 1, "total": 1}}})
        await emit(run_id, "output", output, run.get("title"))
        ctl = await db.runs.find_one({"id": run_id}, {"_id": 0, "control": 1})
        if ctl.get("control") == "stop":
            raise Stopped()
        await set_status(run, "completed", output=output, completed_at=now())
        await notify(ws["id"], "completed", "Run completed", run["title"], run_id)
        await activity(ws["id"], "run", f"Completed: {run['title']}", run_id)
    except Stopped:
        await set_status(run, "stopped", completed_at=now())
        await activity(ws["id"], "run", f"Stopped: {run['title']}", run_id)
    except Exception as e:  # noqa: BLE001
        log.exception("run %s failed", run_id)
        msg = str(e)
        if "budget" in msg.lower() or "402" in msg:
            msg = "AI balance exhausted. Top up your Universal Key balance in Emergent. " + msg[:200]
        await emit(run_id, "error", msg)
        await set_status(run, "failed", error=msg[:1000], completed_at=now())
        await notify(ws["id"], "failed", "Run failed", f"{run['title']}: {msg[:140]}", run_id)
        await activity(ws["id"], "run", f"Failed: {run['title']}", run_id)


def start(run_id):
    t = asyncio.create_task(execute_run(run_id))
    _tasks.add(t)
    t.add_done_callback(_tasks.discard)


async def plan(ws, text):
    avail = await available_integrations(ws)
    agents = await db.agents.find({"workspace_id": ws["id"]}, {"_id": 0, "id": 1, "name": 1, "description": 1, "tools": 1}).to_list(50)
    system = """You are the VELIX planner. Analyse the user's request and output ONLY JSON:
{"understanding": "one sentence", "capabilities": ["..."], "steps": [{"title": "...", "uses": "tool/agent/reasoning"}],
 "required_integrations": [subset of "gmail","googlecalendar","notion","web_research","browser","payments","crm","ecommerce","travel","maps","googlesheets","telegram","whatsapp"],
 "recommended_agent_id": "<id from AGENTS or null>", "needs_approval": ["sensitive actions"], "notes": "honest limitations"}
Only list an integration as required if the task truly cannot be done without it (e.g. live web data needs web_research)."""
    raw = await llm(ws["id"], system, f"AGENTS: {json.dumps(agents)}\nREQUEST: {text}")
    data = parse_json(raw) or {"understanding": text, "steps": [], "required_integrations": [], "notes": raw[:500]}
    req = [i for i in data.get("required_integrations", []) if isinstance(i, str)]
    data["available_integrations"] = sorted(avail)
    data["missing_integrations"] = [i for i in req if i not in avail]
    data["can_execute"] = not data["missing_integrations"]
    if data.get("recommended_agent_id") not in {a["id"] for a in agents}:
        data["recommended_agent_id"] = None
    return data
