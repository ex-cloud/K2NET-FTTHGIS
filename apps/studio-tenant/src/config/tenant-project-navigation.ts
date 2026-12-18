import {
  LayoutDashboard,
  Map,
  Layers,
  Server,
  UserCheck,
  AlertTriangle,
  FileSpreadsheet,
  Network,
  Flame,
  PenTool,
  ShieldCheck,
  UploadCloud,
  UserPlus,
  Radio,
  Router,
  Users,
  HardDrive,
  Cpu,
  History,
  Settings,
  Building2,
  GitMerge,
  Box,
  Home,
  Pentagon,
  UtilityPole,
  Zap,
} from "lucide-react";
import type { NavItem, SecondarySidebarConfig } from "./tenant-sidebar-navigation";

// ============================================================================
// LAYER 2: PROJECT SCOPE NAVIGATION CONFIG
// ============================================================================

export function getProjectNavItems(projectId: string): NavItem[] {
  return [
    {
      id: "overview",
      title: "Project Overview",
      translationKey: "nav.project_overview",
      href: `/project/${projectId}/overview`,
      icon: LayoutDashboard,
      shortcut: "G then O",
      requiredPermission: ["projects.view", "dashboard.view"],
    },
    {
      id: "infrastructure",
      title: "Infrastructure GIS",
      translationKey: "nav.project_infrastructure",
      href: `/project/${projectId}/infrastructure/topology`,
      icon: Map,
      shortcut: "G then I",
      hasSecondarySidebar: true,
      requiredPermission: ["map.view", "map.edit", "zones.view", "coverage.view", "network.view"],
    },
    {
      id: "inventory",
      title: "Network Inventory",
      translationKey: "nav.project_inventory",
      href: `/project/${projectId}/inventory/odc`,
      icon: Layers,
      shortcut: "G then N",
      hasSecondarySidebar: true,
      requiredPermission: ["inventory.view", "inventory.edit", "inventory.manage", "network.view"],
    },
    {
      id: "core",
      title: "Core Devices",
      translationKey: "nav.project_core",
      href: `/project/${projectId}/core/olt`,
      icon: Server,
      shortcut: "G then C",
      hasSecondarySidebar: true,
      requiredPermission: ["network.view", "network.manage", "network.monitor", "network.nodes"],
    },
    {
      id: "subscribers",
      title: "Subscribers",
      translationKey: "nav.project_subscribers",
      href: `/project/${projectId}/subscribers`,
      icon: UserCheck,
      shortcut: "G then S",
      hasSecondarySidebar: true,
      requiredPermission: ["customer.view", "network.view"],
    },
    {
      id: "issues",
      title: "Issues & Maintenance",
      translationKey: "nav.project_issues",
      href: `/project/${projectId}/issues/tickets`,
      icon: AlertTriangle,
      shortcut: "G then T",
      hasSecondarySidebar: true,
      requiredPermission: ["ticket.view", "ticket.create", "ticket.update", "ticket.assign", "task.update"],
    },
    {
      id: "audit-logs",
      title: "Audit Trail",
      translationKey: "nav.project_audit_logs",
      href: `/project/${projectId}/audit-logs`,
      icon: History,
      shortcut: "G then A",
      requiredPermission: ["audit.view", "project.audit.view", "network.audit"],
    },
    {
      id: "settings",
      title: "Project Settings",
      translationKey: "nav.project_settings",
      href: `/project/${projectId}/settings/general`,
      icon: Settings,
      shortcut: "G then ,",
      hasSecondarySidebar: true,
      requiredPermission: ["projects.edit", "projects.create", "projects.delete", "members.manage", "team.manage"],
    },
  ];
}

function getInfrastructureConfig(projectId: string): SecondarySidebarConfig {
  return {
    headerTitle: "GIS Infrastructure",
    translationKey: "nav.project_infrastructure",
    headerSubtitle: "Visualisasi spasial & topologi",
    icon: Map,
    sections: [
      {
        items: [
          {
            id: "topology",
            title: "Topologi Jaringan Peta",
            translationKey: "nav.infra_topology",
            href: `/project/${projectId}/infrastructure/topology`,
            icon: Network,
            description: "Peta MapLibre & MVT Vector Tiles",
            shortcut: "S then T",
            requiredPermission: ["map.view", "map.edit", "network.view"],
          },
          {
            id: "heatmap",
            title: "Heatmap Redaman Sinyal",
            translationKey: "nav.infra_heatmap",
            href: `/project/${projectId}/infrastructure/heatmap`,
            icon: Flame,
            description: "Distribusi dBm & optical attenuation",
            shortcut: "S then H",
            requiredPermission: ["map.view", "coverage.view", "network.view"],
          },
          {
            id: "canvas",
            title: "Desain Canvas Jalur",
            translationKey: "nav.infra_canvas",
            href: `/project/${projectId}/infrastructure/canvas`,
            icon: PenTool,
            description: "Editor CAD & perancangan jalur kabel",
            shortcut: "S then C",
            requiredPermission: ["map.edit", "zones.create", "zones.edit", "survey.create", "network.manage"],
          },
          {
            id: "splicing",
            title: "Core Splicing & OTDR",
            translationKey: "nav.infra_splicing",
            href: `/project/${projectId}/infrastructure/splicing`,
            icon: GitMerge,
            description: "Matriks splicing core optik & pelacak putus OTDR .SOR",
            shortcut: "S then S",
            requiredPermission: ["network.view", "network.osp.manage", "network.otdr.analyze", "inventory.view"],
          },
          {
            id: "iot-telemetry",
            title: "POP Power & ODC IoT",
            translationKey: "nav.infra_iot_telemetry",
            href: `/project/${projectId}/infrastructure/iot-telemetry`,
            icon: Zap,
            description: "Telemetri PLN/Rectifier 48V POP & sensor pintu/banjir ODC",
            shortcut: "S then I",
            requiredPermission: ["iot.view", "iot.manage", "network.view"],
          },
        ],
      },
    ],
  };
}

function getInventoryConfig(projectId: string): SecondarySidebarConfig {
  return {
    headerTitle: "Network Inventory",
    translationKey: "nav.project_inventory",
    headerSubtitle: "Katalog aset fisik FTTH",
    icon: Layers,
    sections: [
      {
        items: [
          {
            id: "odc",
            title: "Data ODC (Kabin)",
            translationKey: "nav.inv_odc",
            href: `/project/${projectId}/inventory/odc`,
            icon: Layers,
            description: "Optical Distribution Cabinet & splitters",
            shortcut: "S then 1",
            requiredPermission: ["inventory.view", "inventory.edit", "inventory.manage", "network.view"],
          },
          {
            id: "odp",
            title: "Data ODP (Kotak)",
            translationKey: "nav.inv_odp",
            href: `/project/${projectId}/inventory/odp`,
            icon: Radio,
            description: "Optical Distribution Point & port drop",
            shortcut: "S then 2",
            requiredPermission: ["inventory.view", "inventory.edit", "inventory.manage", "network.view"],
          },
          {
            id: "cable",
            title: "Kabel Fiber Optik",
            translationKey: "nav.inv_cable",
            href: `/project/${projectId}/inventory/cable`,
            icon: Network,
            description: "Feeder, distribusi, drop & span meter",
            shortcut: "S then 3",
            requiredPermission: ["inventory.view", "inventory.edit", "inventory.manage", "network.view"],
          },
          {
            id: "poles",
            title: "Tiang & Izin RoW",
            translationKey: "nav.inv_poles",
            href: `/project/${projectId}/inventory/poles`,
            icon: UtilityPole,
            description: "Inventaris tiang, utilitas bersama & izin tanam tiang",
            shortcut: "S then 5",
            requiredPermission: ["inventory.view", "network.view", "network.osp.manage"],
          },
          {
            id: "closures",
            title: "Joint Closures (JC)",
            translationKey: "nav.inv_closures",
            href: `/project/${projectId}/inventory/closures`,
            icon: Box,
            description: "Kotak sambung feeder/distribusi & tray splice",
            shortcut: "S then 6",
            requiredPermission: ["inventory.view", "network.view", "network.osp.manage"],
          },
          {
            id: "homepasses",
            title: "Homepass & Survei PSB",
            translationKey: "nav.inv_homepasses",
            href: `/project/${projectId}/inventory/homepasses`,
            icon: Home,
            description: "Registrasi homepass, take-up rate & uji kelayakan PSB",
            shortcut: "S then 7",
            requiredPermission: ["inventory.view", "network.view", "sales.feasibility.check", "customers.view"],
          },
          {
            id: "zones",
            title: "Zona Coverage",
            translationKey: "nav.inv_zones",
            href: `/project/${projectId}/inventory/zones`,
            icon: Pentagon,
            description: "Batas spasial ter-commit (Cluster, FDH, FAT, RoW)",
            shortcut: "S then 8",
            requiredPermission: ["inventory.view", "network.view", "zones.view"],
          },
          {
            id: "boq",
            title: "Kalkulator BOQ Otomatis",
            translationKey: "nav.inv_boq",
            href: `/project/${projectId}/inventory/boq`,
            icon: FileSpreadsheet,
            description: "Bill of Quantities & estimasi material",
            shortcut: "S then 4",
            requiredPermission: ["inventory.view", "inventory.export", "report.view", "report.export"],
          },
        ],
      },
    ],
  };
}

function getCoreConfig(projectId: string): SecondarySidebarConfig {
  return {
    headerTitle: "Core Devices",
    translationKey: "nav.project_core",
    headerSubtitle: "Perangkat transmisi utama",
    icon: Server,
    sections: [
      {
        items: [
          {
            id: "pops",
            title: "Situs POP & Shelter",
            translationKey: "nav.core_pops",
            href: `/project/${projectId}/core/pops`,
            icon: Building2,
            description: "Point of Presence, rak, ODF & power",
            shortcut: "S then P",
            requiredPermission: ["network.view", "network.manage", "network.pop.manage"],
          },
          {
            id: "olt",
            title: "Perangkat OLT",
            translationKey: "nav.core_olt",
            href: `/project/${projectId}/core/olt`,
            icon: HardDrive,
            description: "GPON/EPON OLT, uplink & SNMP",
            shortcut: "S then O",
            requiredPermission: ["network.view", "network.manage", "network.monitor", "network.nodes"],
          },
          {
            id: "routers",
            title: "Router & Switch",
            translationKey: "nav.core_routers",
            href: `/project/${projectId}/core/routers`,
            icon: Router,
            description: "Core routers, BGP & aggregation",
            shortcut: "S then R",
            requiredPermission: ["network.view", "network.manage", "network.monitor", "network.nodes"],
          },
          {
            id: "servers",
            title: "Server & NMS",
            translationKey: "nav.core_servers",
            href: `/project/${projectId}/core/servers`,
            icon: Cpu,
            description: "Poller engine & radius telemetry",
            shortcut: "S then S",
            requiredPermission: ["network.view", "network.manage", "network.monitor", "network.nodes"],
          },
        ],
      },
    ],
  };
}

function getIssuesConfig(projectId: string): SecondarySidebarConfig {
  return {
    headerTitle: "Issues & Maintenance",
    translationKey: "nav.project_issues",
    headerSubtitle: "Gangguan & penugasan lapangan",
    icon: AlertTriangle,
    sections: [
      {
        items: [
          {
            id: "tickets",
            title: "Trouble Tickets",
            translationKey: "nav.trouble_tickets",
            href: `/project/${projectId}/issues/tickets`,
            icon: AlertTriangle,
            description: "Tiket putus kabel & redaman tinggi",
            shortcut: "S then T",
            requiredPermission: ["ticket.view", "ticket.create", "ticket.update", "ticket.assign"],
          },
          {
            id: "dispatcher",
            title: "Dispatcher Tugas Lapangan",
            translationKey: "nav.field_dispatcher",
            href: `/project/${projectId}/issues/dispatcher`,
            icon: UserPlus,
            description: "Penugasan teknisi JIT & geo-fencing",
            shortcut: "S then D",
            requiredPermission: ["ticket.assign", "task.update", "ticket.update"],
          },
          {
            id: "outages",
            title: "Outage Radar & SLA",
            translationKey: "nav.issues_outage_radar",
            href: `/project/${projectId}/issues/outages`,
            icon: Radio,
            description: "Simulasi dampak outage graf FTTH, SLA korporat & jadwal maintenance",
            shortcut: "S then O",
            requiredPermission: ["outage.view", "outage.manage", "network.view"],
          },
        ],
      },
    ],
  };
}

function getSettingsConfig(projectId: string): SecondarySidebarConfig {
  return {
    headerTitle: "Project Settings",
    translationKey: "nav.project_settings",
    headerSubtitle: "Konfigurasi & import proyek",
    icon: Settings,
    sections: [
      {
        items: [
          {
            id: "general",
            title: "Pengaturan Proyek",
            translationKey: "nav.project_general",
            href: `/project/${projectId}/settings/general`,
            icon: Settings,
            description: "Nama, deskripsi, polygon batas area",
            shortcut: "S then G",
            requiredPermission: ["projects.edit", "projects.create", "projects.delete"],
          },
          {
            id: "members",
            title: "Anggota & Tim Proyek",
            translationKey: "nav.project_members",
            href: `/project/${projectId}/settings/members`,
            icon: Users,
            description: "Penetapan hak akses ABAC spasial",
            shortcut: "S then M",
            requiredPermission: ["projects.edit", "members.manage", "team.manage"],
          },
          {
            id: "roles",
            title: "Peran Akses Proyek",
            translationKey: "nav.project_roles",
            href: `/project/${projectId}/settings/roles`,
            icon: ShieldCheck,
            description: "Izin operator, teknisi & surveyor",
            shortcut: "S then R",
            requiredPermission: ["roles.view", "roles.update", "roles.manage", "projects.edit"],
          },
          {
            id: "import",
            title: "Import Data GIS & KML",
            translationKey: "nav.project_import",
            href: `/project/${projectId}/settings/import`,
            icon: UploadCloud,
            description: "Upload GeoJSON, KML & Shapefile",
            shortcut: "S then I",
            requiredPermission: ["projects.edit", "map.edit", "inventory.edit", "inventory.manage"],
          },
          {
            id: "qgis-sync",
            title: "GIS & QGIS Sync",
            translationKey: "nav.project_qgis_sync",
            href: `/project/${projectId}/settings/qgis-sync`,
            icon: Map,
            description: "OGC API - Features & PyQGIS Plugin",
            requiredPermission: ["network.view", "network.manage", "projects.edit"],
          },
        ],
      },
    ],
  };
}

function getSubscribersConfig(projectId: string): SecondarySidebarConfig {
  return {
    headerTitle: "Subscribers",
    translationKey: "nav.project_subscribers",
    headerSubtitle: "POP subscribers, ONT provisioning & PPPoE sessions",
    icon: UserCheck,
    sections: [
      {
        items: [
          {
            id: "active-subscribers",
            title: "Active Subscribers",
            translationKey: "nav.sub_active_list",
            href: `/project/${projectId}/subscribers`,
            icon: UserCheck,
            description: "Active broadband subscribers in this POP coverage area",
            shortcut: "S then 1",
            requiredPermission: ["customer.view", "network.view"],
          },
          {
            id: "ont-provisioning",
            title: "ONT Provisioning & Optical",
            translationKey: "nav.sub_ont_provisioning",
            href: `/project/${projectId}/subscribers/provisioning`,
            icon: Cpu,
            description: "Huawei/ZTE/Fiberhome CLI & SSH provisioning, optical RX/TX & reboot",
            shortcut: "S then 2",
            requiredPermission: ["network.view", "olt.provision", "olt.reboot"],
          },
          {
            id: "pppoe-sessions",
            title: "POP PPPoE Sessions",
            translationKey: "nav.sub_pppoe_sessions",
            href: `/project/${projectId}/subscribers/sessions`,
            icon: Radio,
            description: "Active PPPoE sessions in this POP & RFC 5176 CoA disconnect",
            shortcut: "S then 3",
            requiredPermission: ["radius.view", "radius.coa.execute", "network.view"],
          },
        ],
      },
    ],
  };
}

export function getProjectSecondaryConfigs(projectId: string): Record<string, SecondarySidebarConfig> {
  return {
    infrastructure: getInfrastructureConfig(projectId),
    inventory: getInventoryConfig(projectId),
    core: getCoreConfig(projectId),
    subscribers: getSubscribersConfig(projectId),
    issues: getIssuesConfig(projectId),
    settings: getSettingsConfig(projectId),
  };
}
