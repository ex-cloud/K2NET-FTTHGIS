import { Package, Cpu, ArrowLeftRight } from "lucide-react";
import type { SecondarySidebarConfig } from "./tenant-sidebar-navigation";

export const TENANT_WAREHOUSE_SIDEBAR_CONFIG: SecondarySidebarConfig = {
  headerTitle: "Warehouse & CPE",
  translationKey: "nav.tenant_warehouse",
  headerSubtitle: "Material inventory, ONT serials & stock ledger",
  icon: Package,
  sections: [
    {
      title: "Material Inventory",
      translationKey: "nav.wh_sec_stock",
      items: [
        {
          id: "wh-inventory",
          title: "Warehouse Stock",
          translationKey: "nav.wh_material_stock",
          href: "/warehouse/inventory",
          icon: Package,
          description: "FTTH material stock levels & low-stock alerts",
          shortcut: "W then 1",
          requiredPermission: ["warehouse.view", "warehouse.manage", "inventory.view"],
        },
      ],
    },
    {
      title: "ONT / CPE Asset Lifecycle",
      translationKey: "nav.wh_sec_cpe",
      items: [
        {
          id: "wh-ont-serials",
          title: "ONT Serial Numbers",
          translationKey: "nav.wh_ont_serials",
          href: "/warehouse/ont-serials",
          icon: Cpu,
          description: "Track ONT units from warehouse to subscriber & RMA",
          shortcut: "W then 2",
          requiredPermission: ["warehouse.view", "warehouse.manage", "inventory.view"],
        },
        {
          id: "wh-movements",
          title: "Stock Movement Ledger",
          translationKey: "nav.wh_stock_movements",
          href: "/warehouse/movements",
          icon: ArrowLeftRight,
          description: "Immutable stock-in/out & ONT custody audit log",
          shortcut: "W then 3",
          requiredPermission: ["warehouse.view", "warehouse.manage", "inventory.view"],
        },
      ],
    },
  ],
};
