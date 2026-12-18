"""Main plugin lifecycle controller for K2NET Sync."""

from qgis.PyQt.QtCore import Qt
try:
    from qgis.PyQt.QtGui import QAction
except ImportError:
    from qgis.PyQt.QtWidgets import QAction

from .dock_widget import K2NetSyncDockWidget


class K2NetSyncPlugin:
    def __init__(self, iface):
        self.iface = iface
        self.action = None
        self.dock = None

    def initGui(self):
        self.action = QAction("K2NET Sync", self.iface.mainWindow())
        self.action.triggered.connect(self.toggle_dock)
        self.iface.addToolBarIcon(self.action)
        self.iface.addPluginToWebMenu("&K2NET Sync", self.action)

    def unload(self):
        if self.action:
            self.iface.removePluginWebMenu("&K2NET Sync", self.action)
            self.iface.removeToolBarIcon(self.action)
        if self.dock:
            self.iface.removeDockWidget(self.dock)
            self.dock = None

    def toggle_dock(self):
        if self.dock is None:
            self.dock = K2NetSyncDockWidget(self.iface, self.iface.mainWindow())
            dock_area = getattr(Qt, "DockWidgetArea", Qt).RightDockWidgetArea
            self.iface.addDockWidget(dock_area, self.dock)
            self.dock.show()
            self.dock.raise_()
            return
        self.dock.setVisible(not self.dock.isVisible())
