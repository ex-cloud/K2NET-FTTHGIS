import * as React from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  ActionTooltip,
  TooltipProvider,
  PrimarySidebarShell,
  useSidebarMode,
  cn,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { ORG_NAV_ITEMS, ORG_SECONDARY_CONFIGS, type NavItem } from "../../config/tenant-sidebar-navigation";
import { usePermissions } from "../../hooks/use-permissions";

export function TenantOrgSidebar() {
  const { t } = useTranslation();
  const { canAccess } = usePermissions();
  const routerState = useRouterState();
  const currentPath = routerState.location.pathname;
  const { sidebarMode } = useSidebarMode();
  const [isHovering, setIsHovering] = React.useState(false);

  const isExpanded =
    sidebarMode === "expanded" || (sidebarMode === "hover" && isHovering);
  const isFloating = sidebarMode === "hover";

  const visibleNavItems = React.useMemo(
    () =>
      ORG_NAV_ITEMS.filter((item) => canAccess(item.requiredPermission)).map((item) => {
        if (item.hasSecondarySidebar && ORG_SECONDARY_CONFIGS[item.id]) {
          for (const section of ORG_SECONDARY_CONFIGS[item.id].sections) {
            for (const sub of section.items) {
              if (canAccess(sub.requiredPermission)) {
                return { ...item, href: sub.href };
              }
            }
          }
        }
        return item;
      }),
    [canAccess]
  );

  const mainNavItems = React.useMemo(
    () => visibleNavItems.filter((item) => item.id !== "settings"),
    [visibleNavItems]
  );
  const bottomNavItems = React.useMemo(
    () => visibleNavItems.filter((item) => item.id === "settings"),
    [visibleNavItems]
  );

  const checkIsActive = (item: NavItem) => {
    const href = item.href;
    if (item.id === "subscribers") {
      return currentPath.startsWith("/subscribers") || currentPath.startsWith("/customer-billing") || currentPath.startsWith("/analytics");
    }
    if (item.id === "network") {
      return currentPath.startsWith("/radius") || currentPath.startsWith("/network");
    }
    if (item.id === "warehouse") {
      return currentPath.startsWith("/warehouse");
    }
    if (href === "/projects" || href === "/") {
      return currentPath === "/projects" || currentPath === "/" || currentPath.startsWith("/projects/");
    }
    return currentPath === href || currentPath.startsWith(href);
  };

  const renderNavButton = (item: NavItem) => {
    const Icon = item.icon;
    const isActive = checkIsActive(item);
    const itemTitle = item.translationKey ? t(item.translationKey) : item.title;
    const tooltipLabel = t("nav.go_to_item", { name: itemTitle });

    const button = (
      <div
        className={cn(
          "flex items-center rounded-lg h-8 cursor-pointer justify-start w-full pl-[9px] pr-2.5 transition-colors duration-200 group relative select-none",
          isActive
            ? "text-sidebar-foreground bg-sidebar-accent font-semibold"
            : "text-sidebar-foreground/90 dark:text-sidebar-foreground/75 hover:text-sidebar-foreground hover:bg-sidebar-accent font-medium"
        )}
      >
        <div className="relative flex items-center justify-center shrink-0">
          <Icon className={cn("h-4 w-4", isActive ? "text-sidebar-foreground" : "text-muted-foreground group-hover:text-foreground")} />
        </div>
        <span
          className={cn(
            "text-sm whitespace-nowrap transition-all duration-300 flex-1 truncate",
            isActive ? "font-semibold text-sidebar-foreground" : "font-medium",
            isExpanded ? "opacity-100 w-auto ml-3" : "opacity-0 w-0 overflow-hidden ml-0"
          )}
        >
          {itemTitle}
        </span>
      </div>
    );

    const wrapped = (
      <Link key={item.id} to={item.href}>
        {button}
      </Link>
    );

    return (
      <ActionTooltip
        key={item.id}
        label={tooltipLabel}
        shortcut={item.shortcut}
        side="right"
        sideOffset={12}
      >
        {wrapped}
      </ActionTooltip>
    );
  };

  return (
    <PrimarySidebarShell
      isExpanded={isExpanded}
      isFloating={isFloating}
      onMouseEnter={() => setIsHovering(true)}
      onMouseLeave={() => setIsHovering(false)}
      topSection={
        <TooltipProvider delayDuration={0}>
          {/* Top Primary Org Navigation Items */}
          <nav className="flex flex-col gap-1 px-2">
            <div className="flex flex-col gap-1">
              {mainNavItems.map(renderNavButton)}
            </div>

            {/* Settings Navigation with divider (groove) */}
            {bottomNavItems.length > 0 && (
              <div className="pt-2 mt-1.5 border-groove-t flex flex-col gap-1">
                {bottomNavItems.map(renderNavButton)}
              </div>
            )}
          </nav>
        </TooltipProvider>
      }
    />
  );
}
