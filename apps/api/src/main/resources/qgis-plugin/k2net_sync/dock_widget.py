"""Dock widget UI for K2NET Sync QGIS plugin (PyQt5/PyQt6 compatible via qgis.PyQt)."""

import webbrowser

from qgis.PyQt.QtCore import QSettings
from qgis.PyQt.QtWidgets import (
    QComboBox,
    QDockWidget,
    QFormLayout,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QMessageBox,
    QPushButton,
    QVBoxLayout,
    QWidget,
)

from .api_client import K2NetApiClient, K2NetApiError
from .layer_mapper import (
    LAYER_GEOM_TYPES,
    extract_draft_items,
    extract_preserved_non_geom_items,
    load_bundle_into_qgis,
)

SETTINGS_URL = "k2net_sync/tenant_url"
SETTINGS_KEY = "k2net_sync/api_key"


class K2NetSyncDockWidget(QDockWidget):
    def __init__(self, iface, parent=None):
        super().__init__("K2NET Sync", parent)
        self.iface = iface
        self.draft_layers = {}
        self.preserved_items = []
        self.last_updated_at = None
        self.settings = QSettings()

        container = QWidget(self)
        root = QVBoxLayout(container)

        form = QFormLayout()
        self.url_input = QLineEdit(self.settings.value(SETTINGS_URL, "https://ops.kdua.net"))
        self.url_input.setPlaceholderText("https://your-tenant.kdua.net")
        self.key_input = QLineEdit(self.settings.value(SETTINGS_KEY, ""))
        self.key_input.setEchoMode(getattr(QLineEdit, "EchoMode", QLineEdit).Password)
        self.key_input.setPlaceholderText("k2net_pat_... or X-API-Key")
        form.addRow("Tenant URL:", self.url_input)
        form.addRow("API Key / PAT:", self.key_input)
        root.addLayout(form)

        self.connect_btn = QPushButton("Connect && Load Projects")
        self.connect_btn.clicked.connect(self.on_connect)
        root.addWidget(self.connect_btn)

        sel_form = QFormLayout()
        self.project_combo = QComboBox()
        self.project_combo.currentIndexChanged.connect(self.on_project_changed)
        self.workspace_combo = QComboBox()
        sel_form.addRow("Project:", self.project_combo)
        sel_form.addRow("Workspace:", self.workspace_combo)
        root.addLayout(sel_form)

        btn_row = QHBoxLayout()
        self.pull_btn = QPushButton("Pull from K2NET")
        self.pull_btn.clicked.connect(self.on_pull)
        self.push_btn = QPushButton("Push to Draft")
        self.push_btn.clicked.connect(self.on_push)
        btn_row.addWidget(self.pull_btn)
        btn_row.addWidget(self.push_btn)
        root.addLayout(btn_row)

        self.open_web_btn = QPushButton("Open in Web Studio Pro (Review && Commit)")
        self.open_web_btn.clicked.connect(self.on_open_web)
        root.addWidget(self.open_web_btn)

        self.status_label = QLabel("Ready. Enter Tenant URL and API Key/PAT.")
        self.status_label.setWordWrap(True)
        root.addWidget(self.status_label)
        root.addStretch()

        self.setWidget(container)

    def _client(self):
        url = self.url_input.text().strip().rstrip("/")
        key = self.key_input.text().strip()
        self.settings.setValue(SETTINGS_URL, url)
        self.settings.setValue(SETTINGS_KEY, key)
        return K2NetApiClient(url, key)

    def _set_status(self, msg):
        self.status_label.setText(msg)

    def on_connect(self):
        try:
            client = self._client()
            projects = client.list_projects()
            self.project_combo.blockSignals(True)
            self.project_combo.clear()
            for p in projects:
                self.project_combo.addItem(f"{p.get('name', 'Project')}", p.get("id"))
            self.project_combo.blockSignals(False)
            self._set_status(f"Connected. Loaded {len(projects)} project(s).")
            if projects:
                self.on_project_changed(0)
        except K2NetApiError as exc:
            QMessageBox.warning(self, "K2NET Sync", str(exc))
            self._set_status(str(exc))

    def on_project_changed(self, _index):
        pid = self.project_combo.currentData()
        if not pid:
            return
        try:
            client = self._client()
            workspaces = client.list_workspaces(pid)
            self.workspace_combo.clear()
            for ws in workspaces:
                label = f"{ws.get('code', '')} — {ws.get('name', '')} [{ws.get('status', '')}]"
                self.workspace_combo.addItem(label, ws)
            self._set_status(f"Loaded {len(workspaces)} CAD workspace(s).")
        except K2NetApiError as exc:
            self._set_status(str(exc))

    def on_pull(self):
        pid = self.project_combo.currentData()
        ws = self.workspace_combo.currentData()
        if not pid or not ws:
            QMessageBox.information(self, "K2NET Sync", "Please select a project and workspace first.")
            return
        try:
            client = self._client()
            self._set_status("Pulling live & draft layers from K2NET...")
            bundle = client.pull_workspace(pid, ws["id"])
            qml_map = {}
            for layer_key in LAYER_GEOM_TYPES:
                try:
                    qml_map[layer_key] = client.fetch_qml(layer_key)
                except K2NetApiError:
                    qml_map[layer_key] = ""
            self.draft_layers = load_bundle_into_qgis(bundle, qml_map)
            self.preserved_items = extract_preserved_non_geom_items(bundle.get("rawDraftItems"))
            self.last_updated_at = bundle.get("updatedAt")
            extra = f" (+{len(self.preserved_items)} staged move/split preserved)" if self.preserved_items else ""
            self._set_status(f"Pulled {bundle.get('workspaceCode')} (updatedAt: {self.last_updated_at}){extra}. Edit [DRAFT] layers then click Push to Draft.")
        except K2NetApiError as exc:
            QMessageBox.warning(self, "K2NET Pull Failed", str(exc))
            self._set_status(str(exc))

    def on_push(self):
        ws = self.workspace_combo.currentData()
        if not ws or not self.draft_layers:
            QMessageBox.information(self, "K2NET Sync", "Pull a workspace first before pushing.")
            return
        if ws.get("status") in ("COMMITTED", "AS_BUILT", "ARCHIVED"):
            QMessageBox.warning(self, "K2NET Sync", f"Workspace is locked ({ws.get('status')}). Clone or unlock it in Web Studio Pro first.")
            return
        items = extract_draft_items(self.draft_layers, preserved_items=self.preserved_items)
        try:
            client = self._client()
            self._set_status(f"Pushing {len(items)} draft item(s) to K2NET...")
            updated = client.push_draft(ws["id"], items, expected_updated_at=self.last_updated_at)
            self.last_updated_at = updated.get("updatedAt")
            QMessageBox.information(self, "K2NET Sync", f"Pushed {len(items)} item(s) to K2NET Draft.\nOpen Web Studio Pro to validate and Commit to PostGIS.")
            self._set_status(f"Pushed {len(items)} item(s). Server updatedAt: {self.last_updated_at}.")
        except K2NetApiError as exc:
            if exc.status_code == 409:
                QMessageBox.warning(self, "Draft Conflict (409)", f"{exc}\n\nClick 'Pull from K2NET' to refresh before pushing.")
            else:
                QMessageBox.warning(self, "K2NET Push Failed", str(exc))
            self._set_status(str(exc))

    def on_open_web(self):
        pid = self.project_combo.currentData()
        ws = self.workspace_combo.currentData()
        url = self.url_input.text().strip().rstrip("/")
        if url and pid and ws:
            webbrowser.open(f"{url}/project/{pid}/infrastructure/canvas/{ws['id']}")
