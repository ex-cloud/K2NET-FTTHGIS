import { Activity, Globe, Layers, Network, Radio, Router, Wifi, Share2 } from "lucide-react";
import type { SecondarySidebarConfig } from "./tenant-sidebar-navigation";

export const TENANT_NETWORK_SIDEBAR_CONFIG: SecondarySidebarConfig = {
  headerTitle: "Network & RADIUS",
  translationKey: "nav.tenant_network_radius",
  headerSubtitle: "Multi-tenant RADIUS AAA, WireGuard NAS, IPAM CIDR & VLANs",
  icon: Radio,
  sections: [
    {
      title: "RADIUS & PPPoE AAA",
      translationKey: "nav.net_sec_radius",
      items: [
        {
          id: "radius-nas",
          title: "NAS & WireGuard Tunnels",
          translationKey: "nav.net_radius_nas",
          href: "/radius/nas",
          icon: Router,
          description: "BNG/MikroTik NAS routers, WireGuard IPs & 1-click scripts",
          shortcut: "N then R",
          requiredPermission: ["radius.view", "radius.manage", "network.view"],
        },
        {
          id: "radius-sessions",
          title: "Live PPPoE Sessions & CoA",
          translationKey: "nav.net_radius_sessions",
          href: "/radius/sessions",
          icon: Activity,
          description: "Live RFC 2866 accounting sessions & RFC 5176 CoA kick",
          shortcut: "N then S",
          requiredPermission: ["radius.view", "radius.coa.execute", "network.view"],
        },
      ],
    },
    {
      title: "IPAM & VLAN Registry",
      translationKey: "nav.net_sec_ipam",
      items: [
        {
          id: "network-ipam",
          title: "IP Pools & Static IPAM",
          translationKey: "nav.net_ipam_pools",
          href: "/network/ipam",
          icon: Globe,
          description: "RFC 4632 anti-overlap IPv4 CIDR pools & static IPs",
          shortcut: "N then I",
          requiredPermission: ["network.view", "ipam.manage", "radius.view"],
        },
        {
          id: "network-vlans",
          title: "VLAN Registry (1–4094)",
          translationKey: "nav.net_vlan_registry",
          href: "/network/vlans",
          icon: Network,
          description: "Anti-conflict IEEE 802.1Q VLAN registry per POP",
          shortcut: "N then V",
          requiredPermission: ["network.view", "ipam.manage", "radius.view"],
        },
      ],
    },
    {
      title: "Backbone & Remote CPE",
      translationKey: "nav.net_sec_backbone_cpe",
      items: [
        {
          id: "network-upstream",
          title: "Upstream Transit & BGP",
          translationKey: "nav.net_upstream_bgp",
          href: "/network/upstream",
          icon: Share2,
          description: "IP transit, IIX/OpenIXP BGP4-MIB SNMP probes & capacity SLA",
          shortcut: "N then U",
          requiredPermission: ["network.upstream.view", "network.upstream.manage", "network.view"],
        },
        {
          id: "network-tr069",
          title: "TR-069 / GenieACS CPE",
          translationKey: "nav.net_tr069_acs",
          href: "/network/tr069",
          icon: Wifi,
          description: "BYO GenieACS remote ONT diagnostics, Wi-Fi & reboot",
          shortcut: "N then T",
          requiredPermission: ["cpe.acs.view", "cpe.acs.execute", "network.view"],
        },
        {
          id: "network-wholesale-fiber",
          title: "Dark Fiber & Duct Leasing",
          translationKey: "nav.net_wholesale_fiber",
          href: "/network/wholesale-fiber",
          icon: Layers,
          description: "B2B dark fiber contracts, TIA-598 ACID core lock & outage SLA impact",
          shortcut: "N then W",
          requiredPermission: ["wholesale.view", "wholesale.manage", "network.view"],
        },
      ],
    },
  ],
};
