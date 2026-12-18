"""K2NET Sync QGIS Plugin entry point."""


def classFactory(iface):
    from .k2net_sync import K2NetSyncPlugin
    return K2NetSyncPlugin(iface)
