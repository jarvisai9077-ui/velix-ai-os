// SSE over XHR progress: works on Hermes (fetch body streaming does not).
import { BASE, getToken } from "@/src/api";

export async function streamPost(
  path: string,
  body: any,
  on: { delta: (t: string) => void; done: () => void; error: (m: string) => void },
) {
  const token = await getToken();
  const xhr = new XMLHttpRequest();
  let seen = 0;
  let buffer = "";
  let finished = false;
  const finish = () => {
    if (!finished) {
      finished = true;
      on.done();
    }
  };
  const parse = () => {
    buffer += xhr.responseText.slice(seen);
    seen = xhr.responseText.length;
    const parts = buffer.split("\n\n");
    buffer = parts.pop() ?? "";
    for (const p of parts) {
      if (!p.startsWith("data: ")) continue;
      try {
        const m = JSON.parse(p.slice(6));
        if (m.delta) on.delta(m.delta);
        if (m.error) on.error(m.error);
        if (m.done) finish();
      } catch {}
    }
  };
  xhr.open("POST", `${BASE}/api${path}`);
  xhr.setRequestHeader("Content-Type", "application/json");
  xhr.setRequestHeader("Authorization", `Bearer ${token}`);
  xhr.onprogress = parse;
  xhr.onload = () => {
    if (xhr.status >= 400) on.error(`Request failed (${xhr.status})`);
    parse();
    finish();
  };
  xhr.onerror = () => {
    on.error("Network error. Check your connection.");
    finish();
  };
  xhr.send(JSON.stringify(body));
  return () => xhr.abort();
}
