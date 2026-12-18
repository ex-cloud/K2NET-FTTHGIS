"""Lightweight HTTP client using Python stdlib only (no external pip dependencies)."""

import json
import urllib.error
import urllib.parse
import urllib.request


class K2NetApiError(RuntimeError):
    def __init__(self, status_code, message):
        super().__init__(message)
        self.status_code = status_code


class K2NetApiClient:
    def __init__(self, base_url, api_key):
        self.base_url = (base_url or "").strip().rstrip("/")
        self.api_key = (api_key or "").strip()

    def _headers(self, content_type=None):
        headers = {"Accept": "application/json", "User-Agent": "K2NET-QGIS-Sync/1.0"}
        if self.api_key.startswith(("k2net_pat_", "k2_live_", "k2_test_", "k2_tok_")):
            headers["Authorization"] = f"Bearer {self.api_key}"
        elif self.api_key:
            headers["X-API-Key"] = self.api_key
        if content_type:
            headers["Content-Type"] = content_type
        return headers

    def _request(self, method, path, payload=None, accept_text=False, timeout=45):
        if not self.base_url.startswith(("http://", "https://")):
            raise K2NetApiError(0, "Tenant URL must start with https:// or http://")
        url = f"{self.base_url}{path}"
        data = json.dumps(payload).encode("utf-8") if payload is not None else None
        headers = self._headers("application/json" if payload is not None else None)
        if accept_text:
            headers["Accept"] = "application/xml, text/plain, */*"
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read().decode("utf-8")
                return raw if accept_text else (json.loads(raw) if raw.strip() else {})
        except urllib.error.HTTPError as exc:
            body = exc.read().decode("utf-8", errors="replace")
            msg = body
            try:
                parsed = json.loads(body)
                msg = parsed.get("message") or parsed.get("error") or body
            except Exception:
                pass
            raise K2NetApiError(exc.code, f"HTTP {exc.code}: {msg}") from exc
        except urllib.error.URLError as exc:
            raise K2NetApiError(0, f"Connection error: {exc.reason}") from exc

    def list_projects(self):
        data = self._request("GET", "/api/v1/network/qgis/projects")
        return data.get("content", data) if isinstance(data, dict) else data

    def list_workspaces(self, project_id):
        pid = urllib.parse.quote(str(project_id))
        data = self._request("GET", f"/api/v1/network/cad/workspaces?projectId={pid}&size=200")
        return data.get("content", data) if isinstance(data, dict) else data

    def pull_workspace(self, project_id, workspace_id):
        pid = urllib.parse.quote(str(project_id))
        wid = urllib.parse.quote(str(workspace_id))
        return self._request("GET", f"/api/v1/network/qgis/projects/{pid}/workspaces/{wid}/pull")

    def fetch_qml(self, layer_name):
        name = urllib.parse.quote(str(layer_name))
        return self._request("GET", f"/api/v1/network/qgis/styles/{name}.qml", accept_text=True)

    def push_draft(self, workspace_id, draft_items, expected_updated_at=None):
        wid = urllib.parse.quote(str(workspace_id))
        cables = sum(1 for i in draft_items if i.get("kind") == "cable" and not i.get("liveAssetId"))
        nodes = sum(1 for i in draft_items if i.get("kind") not in ("cable", "zone", "move", "split", "annotation"))
        total_m = sum(float(i.get("lengthMeters") or 0) for i in draft_items if i.get("kind") == "cable" and not i.get("liveAssetId"))
        payload = {
            "draftJson": json.dumps(draft_items),
            "plannedNodesCount": nodes,
            "plannedCablesCount": cables,
            "plannedLengthMeters": round(total_m, 1),
            "estimatedBoqIdr": 0,
        }
        if expected_updated_at:
            payload["expectedUpdatedAt"] = expected_updated_at
        return self._request("PUT", f"/api/v1/network/cad/workspaces/{wid}/draft", payload=payload)
