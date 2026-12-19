"""VELIX backend regression tests (workspace auth, CRUD, runs, planner, assistant SSE, files, misc).
Owner-key tests run only if VELIX_OWNER_KEY is exported in the test shell (never read from .env)."""
import os
import time
import json
import pytest
import requests
from tests.conftest import api_url

OWNER_KEY = os.environ.get("VELIX_OWNER_KEY")
T = 90


def _boot():
    r = requests.post(api_url("/workspace/bootstrap"), json={"device_name": "TEST_device"}, timeout=30)
    assert r.status_code == 200
    d = r.json()
    assert isinstance(d["token"], str) and len(d["token"]) > 20 and d["workspace_id"]
    return d["token"]


@pytest.fixture(scope="module")
def s():
    sess = requests.Session()
    sess.headers["Authorization"] = f"Bearer {_boot()}"
    return sess


def poll(s, rid, until=("completed", "failed", "stopped", "waiting_approval"), timeout=150):
    end = time.time() + timeout
    r = None
    while time.time() < end:
        r = s.get(api_url(f"/runs/{rid}"), timeout=30).json()
        if r["status"] in until:
            return r
        time.sleep(3)
    return r


# --- auth
def test_auth_required():
    assert requests.get(api_url("/agents"), timeout=30).status_code == 401
    assert requests.get(api_url("/agents"), headers={"Authorization": "Bearer nope"}, timeout=30).status_code == 401
    assert requests.get(api_url("/dashboard"), timeout=30).status_code == 401


def test_workspace_and_unlock_wrong(s):
    w = s.get(api_url("/workspace"), timeout=30).json()
    assert w["is_owner"] is False and "token_hash" not in w and "_id" not in w
    assert s.post(api_url("/workspace/unlock"), json={"owner_key": "wrongkey123"}, timeout=30).status_code == 403
    ints = {i["key"]: i for i in s.get(api_url("/integrations"), timeout=30).json()}
    for k in ("gmail", "googlecalendar", "notion"):
        assert ints[k]["status"] == "locked", ints[k]


@pytest.mark.skipif(not OWNER_KEY, reason="VELIX_OWNER_KEY not provided in test_credentials.md")
def test_unlock_owner():
    sess = requests.Session()
    sess.headers["Authorization"] = f"Bearer {_boot()}"
    r = sess.post(api_url("/workspace/unlock"), json={"owner_key": OWNER_KEY}, timeout=30)
    assert r.status_code == 200 and r.json()["is_owner"] is True
    ints = {i["key"]: i for i in sess.get(api_url("/integrations"), timeout=30).json()}
    for k in ("gmail", "googlecalendar", "notion"):
        assert ints[k]["status"] == "connected" and ints[k].get("account")


# --- marketplace
def test_marketplace_install(s):
    m = s.get(api_url("/marketplace"), timeout=30).json()
    assert len(m) > 0 and "installed_agent_id" in m[0]
    mid = m[0]["id"]
    r = s.post(api_url(f"/marketplace/{mid}/install"), timeout=30)
    assert r.status_code == 200 and r.json()["marketplace_id"] == mid
    assert s.post(api_url(f"/marketplace/{mid}/install"), timeout=30).status_code == 409
    m2 = {x["id"]: x for x in s.get(api_url("/marketplace"), timeout=30).json()}
    assert m2[mid]["installed_agent_id"] == r.json()["id"]
    assert s.post(api_url("/marketplace/doesnotexist/install"), timeout=30).status_code == 404


# --- agents
def test_agents_crud(s):
    assert s.post(api_url("/agents"), json={"name": ""}, timeout=30).status_code == 422
    assert s.post(api_url("/agents"), json={"name": "x", "tools": ["slack"]}, timeout=30).status_code == 422
    a = s.post(api_url("/agents"), json={"name": "TEST_agent", "role": "tester", "tools": ["gmail"]}, timeout=30).json()
    assert s.get(api_url(f"/agents/{a['id']}"), timeout=30).json()["role"] == "tester"
    u = s.put(api_url(f"/agents/{a['id']}"), json={"name": "TEST_agent2"}, timeout=30)
    assert u.status_code == 200 and s.get(api_url(f"/agents/{a['id']}"), timeout=30).json()["name"] == "TEST_agent2"
    d = s.post(api_url(f"/agents/{a['id']}/duplicate"), timeout=30).json()
    assert d["name"] == "TEST_agent2 (copy)" and d["id"] != a["id"]
    assert s.get(api_url(f"/agents/{a['id']}/runs"), timeout=30).json() == []
    for i in (a["id"], d["id"]):
        assert s.delete(api_url(f"/agents/{i}"), timeout=30).status_code == 200
    assert s.get(api_url(f"/agents/{a['id']}"), timeout=30).status_code == 404


# --- teams/tasks/projects/workflows/memory/folders
def test_teams_tasks_projects_crud(s):
    a1 = s.post(api_url("/agents"), json={"name": "TEST_a1"}, timeout=30).json()
    a2 = s.post(api_url("/agents"), json={"name": "TEST_a2"}, timeout=30).json()
    tm = s.post(api_url("/teams"), json={"name": "TEST_team", "leader_agent_id": a1["id"], "members": [
        {"agent_id": a1["id"], "role": "lead"}, {"agent_id": a2["id"], "role": "writer", "depends_on": [a1["id"]]}]}, timeout=30).json()
    g = s.get(api_url(f"/teams/{tm['id']}"), timeout=30).json()
    assert len(g["members"]) == 2 and g["members"][1]["depends_on"] == [a1["id"]] and g["leader_agent_id"] == a1["id"]
    p = s.post(api_url("/projects"), json={"name": "TEST_proj"}, timeout=30).json()
    t1 = s.post(api_url("/tasks"), json={"title": "TEST_t1", "priority": "high", "deadline": "2027-01-01",
                                          "subtasks": [{"title": "sub1"}], "project_id": p["id"]}, timeout=30).json()
    assert t1["subtasks"][0]["title"] == "sub1" and t1["subtasks"][0]["id"]
    t2 = s.post(api_url("/tasks"), json={"title": "TEST_t2", "depends_on": [t1["id"]]}, timeout=30).json()
    assert s.post(api_url("/tasks"), json={"title": "x", "priority": "bogus"}, timeout=30).status_code == 422
    # blocked task -> 409
    r = s.post(api_url("/runs"), json={"task_id": t2["id"]}, timeout=30)
    assert r.status_code == 409, r.text
    ov = s.get(api_url(f"/projects/{p['id']}/overview"), timeout=30).json()
    assert ov["progress"]["total"] == 1 and ov["tasks"][0]["id"] == t1["id"]
    wf = s.post(api_url("/workflows"), json={"name": "TEST_wf", "steps": [{"instruction": "say hi"}], "trigger": {"type": "manual"}}, timeout=30).json()
    assert s.get(api_url(f"/workflows/{wf['id']}"), timeout=30).json()["steps"][0]["instruction"] == "say hi"
    assert s.post(api_url("/workflows"), json={"name": "x", "trigger": {"type": "interval", "every_minutes": 1}}, timeout=30).status_code == 422
    mem = s.post(api_url("/memory"), json={"content": "TEST_memory fact", "tags": ["t"]}, timeout=30).json()
    assert any(m["id"] == mem["id"] for m in s.get(api_url("/memory"), timeout=30).json())
    fo = s.post(api_url("/folders"), json={"name": "TEST_folder"}, timeout=30).json()
    assert s.put(api_url(f"/folders/{fo['id']}"), json={"name": "TEST_folder2"}, timeout=30).json()["name"] == "TEST_folder2"
    for path, i in [("teams", tm["id"]), ("tasks", t2["id"]), ("tasks", t1["id"]), ("projects", p["id"]), ("workflows", wf["id"]),
                    ("memory", mem["id"]), ("folders", fo["id"]), ("agents", a1["id"]), ("agents", a2["id"])]:
        assert s.delete(api_url(f"/{path}/{i}"), timeout=30).status_code == 200
        assert s.get(api_url(f"/{path}/{i}"), timeout=30).status_code == 404


def test_cross_workspace_isolation(s):
    a = s.post(api_url("/agents"), json={"name": "TEST_iso"}, timeout=30).json()
    other = {"Authorization": f"Bearer {_boot()}"}
    assert requests.get(api_url(f"/agents/{a['id']}"), headers=other, timeout=30).status_code == 404
    assert requests.put(api_url(f"/agents/{a['id']}"), json={"name": "hack"}, headers=other, timeout=30).status_code == 404
    s.delete(api_url(f"/agents/{a['id']}"), timeout=30)


# --- runs (AI, sequential)
def test_run_core_completes_and_controls(s):
    r = s.post(api_url("/runs"), json={"agent_id": "core", "input": "Reply with exactly three words greeting the user."}, timeout=30)
    assert r.status_code == 200 and r.json()["status"] == "planning"
    run = poll(s, r.json()["id"])
    assert run["status"] == "completed", (run["status"], run.get("error"))
    assert run["output"] and len(run["events"]) > 0
    assert s.post(api_url(f"/runs/{run['id']}/control"), json={"action": "pause"}, timeout=30).status_code == 409
    assert s.post(api_url(f"/runs/{run['id']}/control"), json={"action": "retry"}, timeout=30).status_code == 409
    assert s.post(api_url(f"/runs/{run['id']}/control"), json={"action": "bogus"}, timeout=30).status_code == 422
    assert s.post(api_url("/runs"), json={"agent_id": "core", "input": "  "}, timeout=30).status_code == 400


def test_run_stop_and_retry(s):
    r = s.post(api_url("/runs"), json={"agent_id": "core", "input": "Write a 5 bullet plan for learning chess."}, timeout=30).json()
    assert s.post(api_url(f"/runs/{r['id']}/control"), json={"action": "resume"}, timeout=30).status_code == 409
    assert s.post(api_url(f"/runs/{r['id']}/control"), json={"action": "stop"}, timeout=30).status_code == 200
    run = poll(s, r["id"], timeout=120)
    assert run["status"] in ("stopped", "completed"), run["status"]
    if run["status"] == "stopped":
        rr = s.post(api_url(f"/runs/{r['id']}/control"), json={"action": "retry"}, timeout=30)
        assert rr.status_code == 200 and rr.json()["id"] != r["id"]
        poll(s, rr.json()["id"], timeout=150)  # let it finish to avoid parallel LLM calls


def test_team_run(s):
    a1 = s.post(api_url("/agents"), json={"name": "TEST_ra", "role": "researcher"}, timeout=30).json()
    tm = s.post(api_url("/teams"), json={"name": "TEST_rteam", "members": [{"agent_id": a1["id"], "role": "lead"}]}, timeout=30).json()
    r = s.post(api_url("/runs"), json={"team_id": tm["id"], "input": "Give one tip for staying focused, one sentence."}, timeout=30).json()
    run = poll(s, r["id"], timeout=200)
    assert run["status"] == "completed", (run["status"], run.get("error"))
    assert run["executor"] == "TEST_rteam"
    s.delete(api_url(f"/teams/{tm['id']}"), timeout=30)
    s.delete(api_url(f"/agents/{a1['id']}"), timeout=30)


# --- planner
def test_command_plan(s):
    r = s.post(api_url("/command/plan"), json={"text": "research live competitor prices on the web"}, timeout=T)
    assert r.status_code == 200, r.text
    d = r.json()
    for k in ("understanding", "steps", "missing_integrations", "can_execute"):
        assert k in d, d
    assert "web_research" in d["missing_integrations"] and d["can_execute"] is False
    assert s.post(api_url("/command/plan"), json={"text": "a"}, timeout=30).status_code == 422


# --- assistant SSE
def _send(s, cid, text):
    r = s.post(api_url(f"/conversations/{cid}/messages"), json={"text": text}, stream=True, timeout=T)
    assert r.status_code == 200, r.text
    assert r.headers["content-type"].startswith("text/event-stream")
    deltas, n = [], 0
    for line in r.iter_lines(decode_unicode=True):
        if line and line.startswith("data:"):
            n += 1
            try:
                d = json.loads(line[5:].strip())
            except ValueError:
                continue
            if isinstance(d, dict) and d.get("delta"):
                deltas.append(d["delta"])
    return "".join(deltas), n


def test_conversation_multiturn(s):
    c = s.post(api_url("/conversations"), json={}, timeout=30)
    assert c.status_code == 200, c.text
    cid = c.json()["id"]
    txt1, n1 = _send(s, cid, "My name is Ada.")
    assert txt1 and n1 > 1, (txt1, n1)
    txt2, _ = _send(s, cid, "What is my name?")
    assert "ada" in txt2.lower(), txt2
    msgs = s.get(api_url(f"/conversations/{cid}/messages"), timeout=30).json()
    assert len(msgs) >= 4
    other = {"Authorization": f"Bearer {_boot()}"}
    o = requests.get(api_url(f"/conversations/{cid}/messages"), headers=other, timeout=30)
    assert o.status_code in (403, 404) or o.json() == []  # app returns 200 [] for foreign conv
    assert s.delete(api_url(f"/conversations/{cid}"), timeout=30).status_code == 200


# --- files
PNG = bytes.fromhex("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082")
PDF = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"


def test_files_flow(s):
    fo = s.post(api_url("/folders"), json={"name": "TEST_ff"}, timeout=30).json()
    ids = []
    for name, data, ct in [("TEST_a.png", PNG, "image/png"), ("TEST_b.pdf", PDF, "application/pdf")]:
        r = s.post(api_url("/files/upload"), files={"file": (name, data, ct)}, data={"folder_id": fo["id"], "project_id": ""}, timeout=T)
        assert r.status_code == 200, r.text
        f = r.json()
        assert f["storage_path"].startswith("velix") or not f["storage_path"].startswith("your-app-name"), f["storage_path"]
        assert not f["storage_path"].startswith("/") and f["content_type"] == ct and f["size"] == len(data) and f["is_deleted"] is False
        assert f["folder_id"] == fo["id"] and "key" not in json.dumps(f).lower()
        link = s.get(api_url(f"/files/{f['id']}/link"), timeout=30).json()
        dl = requests.get(f"{api_url('')[:-4]}{link['path']}", timeout=T)
        assert dl.status_code == 200 and dl.content == data and dl.headers["content-type"].startswith(ct)
        ids.append(f["id"])
    # unknown ext -> .bin
    r = s.post(api_url("/files/upload"), files={"file": ("TEST_c.xyz", b"hello", "application/x-foo")}, timeout=T).json()
    assert r["storage_path"].endswith(".bin")
    ids.append(r["id"])
    # other workspace
    other = {"Authorization": f"Bearer {_boot()}"}
    assert requests.get(api_url(f"/files/{ids[0]}/link"), headers=other, timeout=30).status_code == 404
    assert requests.get(api_url(f"/files/{ids[0]}/download?exp=9999999999&sig=bad"), timeout=30).status_code == 403
    # delete -> 404 and drops from list
    for i in ids:
        assert s.delete(api_url(f"/files/{i}"), timeout=30).status_code == 200
    assert s.get(api_url(f"/files/{ids[0]}/link"), timeout=30).status_code == 404
    assert all(x["id"] not in ids for x in s.get(api_url("/files"), timeout=30).json())
    s.delete(api_url(f"/folders/{fo['id']}"), timeout=30)


def test_file_too_large(s):
    r = s.post(api_url("/files/upload"), files={"file": ("TEST_big.bin", b"0" * (21 * 1024 * 1024), "application/octet-stream")}, timeout=180)
    assert r.status_code == 413, r.status_code


# --- misc
def test_misc_endpoints(s):
    d = s.get(api_url("/dashboard"), timeout=30)
    assert d.status_code == 200 and d.json()["workspace"]["is_owner"] is False
    assert isinstance(s.get(api_url("/notifications"), timeout=30).json(), (list, dict))
    assert s.post(api_url("/notifications/read-all"), timeout=30).status_code == 200
    act = s.get(api_url("/activity"), timeout=30).json()
    assert isinstance(act, (list, dict))
    st = s.put(api_url("/settings"), json={"memory_enabled": False, "default_max_steps": 5, "approve_drafts": True}, timeout=30)
    assert st.status_code == 200
    assert s.get(api_url("/workspace"), timeout=30).json()["settings"]["default_max_steps"] == 5
    assert s.put(api_url("/settings"), json={"default_max_steps": 99}, timeout=30).status_code == 422
    assert s.get(api_url("/approvals"), timeout=30).json() == []
    assert s.post(api_url("/approvals/nope/decide"), json={"decision": "rejected"}, timeout=30).status_code == 409
    assert "tools" in s.get(api_url("/meta"), timeout=30).json()


@pytest.mark.skipif(not OWNER_KEY, reason="VELIX_OWNER_KEY not provided in test_credentials.md")
def test_calendar_approval_rejected():
    sess = requests.Session()
    sess.headers["Authorization"] = f"Bearer {_boot()}"
    sess.post(api_url("/workspace/unlock"), json={"owner_key": OWNER_KEY}, timeout=30)
    r = sess.post(api_url("/runs"), json={"agent_id": "core", "input": "Create a Google Calendar event called VELIX test tomorrow 10:00-10:30"}, timeout=30).json()
    run = poll(sess, r["id"], timeout=200)
    assert run["status"] == "waiting_approval", run["status"]
    ap = [a for a in sess.get(api_url("/approvals"), timeout=30).json() if a["run_id"] == r["id"] and a["status"] == "pending"]
    assert ap
    d = sess.post(api_url(f"/approvals/{ap[0]['id']}/decide"), json={"decision": "rejected"}, timeout=30)
    assert d.status_code == 200 and d.json()["status"] == "rejected"
    poll(sess, r["id"], timeout=150, until=("completed", "failed", "stopped"))


def test_run_pause_resume(s):
    r = s.post(api_url("/runs"), json={"agent_id": "core", "input": "List three colors, one word each."}, timeout=30).json()
    assert s.post(api_url(f"/runs/{r['id']}/control"), json={"action": "pause"}, timeout=30).status_code == 200
    run = poll(s, r["id"], until=("paused", "completed", "failed"), timeout=90)
    assert run["status"] in ("paused", "completed"), run["status"]
    if run["status"] == "paused":
        assert s.post(api_url(f"/runs/{r['id']}/control"), json={"action": "resume"}, timeout=30).status_code == 200
        run = poll(s, r["id"], until=("completed", "failed", "stopped"), timeout=150)
        assert run["status"] == "completed", (run["status"], run.get("error"))
