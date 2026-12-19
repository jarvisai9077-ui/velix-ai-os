"""VELIX iteration-3 retests: stop during in-flight final AI step ends 'stopped'; conversations stay separate."""
import time
import requests
from tests.conftest import api_url


def _sess():
    r = requests.post(api_url("/workspace/bootstrap"), json={"device_name": "TEST_iter3"}, timeout=30)
    assert r.status_code == 200
    s = requests.Session()
    s.headers["Authorization"] = f"Bearer {r.json()['token']}"
    return s


def _poll(s, rid, until, timeout=150):
    end = time.time() + timeout
    r = None
    while time.time() < end:
        r = s.get(api_url(f"/runs/{rid}"), timeout=30).json()
        if r["status"] in until:
            return r
        time.sleep(0.5)
    return r


# --- runs: stop while the (single, final) LLM step is in flight -> 'stopped' not 'completed'
def test_stop_during_final_step():
    s = _sess()
    t = s.post(api_url("/tasks"), json={"title": "TEST_stop final", "description": "Say hello in one word."}, timeout=30)
    assert t.status_code == 200, t.text
    rid = s.post(api_url("/runs"), json={"task_id": t.json()["id"]}, timeout=60).json()["id"]
    # wait until step 1 LLM call is in flight
    end = time.time() + 30
    while time.time() < end:
        r = s.get(api_url(f"/runs/{rid}"), timeout=30).json()
        if r["status"] == "running" and (r.get("step") or 0) >= 1:
            break
        time.sleep(0.3)
    print("status at stop:", r["status"], r.get("step"))
    c = s.post(api_url(f"/runs/{rid}/control"), json={"action": "stop"}, timeout=30)
    print("control resp:", c.status_code, c.text[:200])
    final = _poll(s, rid, ("stopped", "completed", "failed"))
    print("final:", final["status"], (final.get("output") or "")[:80])
    assert final["status"] == "stopped", final["status"]


# --- conversations: two conversations keep separate histories
def test_two_conversations_separate():
    s = _sess()
    c1 = s.post(api_url("/conversations"), timeout=30).json()["id"]
    r = s.post(api_url(f"/conversations/{c1}/messages"), json={"text": "Reply with just the word APPLE.", "file_ids": []}, timeout=90, stream=True)
    assert r.status_code == 200
    body = r.text
    assert body.count("data:") > 1
    c2 = s.post(api_url("/conversations"), timeout=30).json()["id"]
    assert c2 != c1
    r = s.post(api_url(f"/conversations/{c2}/messages"), json={"text": "Reply with **bold** markdown word OK.", "file_ids": []}, timeout=90)
    assert r.status_code == 200
    convs = s.get(api_url("/conversations"), timeout=30).json()
    assert {c1, c2} <= {c["id"] for c in convs}
    m1 = s.get(api_url(f"/conversations/{c1}/messages"), timeout=30).json()
    m2 = s.get(api_url(f"/conversations/{c2}/messages"), timeout=30).json()
    assert len(m1) == 2 and len(m2) == 2
    assert "APPLE" in m1[0]["content"] or "APPLE" in (m1[0].get("display") or "")
    assert "APPLE" not in (m2[0].get("display") or m2[0]["content"])
