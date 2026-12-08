import { Link } from "@tanstack/react-router";
import { Key, Plug, Webhook } from "lucide-react";
import { useTranslation } from "@k2net/i18n";

interface DeveloperNavTabsProps {
  active: "api-keys" | "webhooks" | "integrations";
}

export function DeveloperNavTabs({ active }: DeveloperNavTabsProps) {
  const { t } = useTranslation();

  const items = [
    {
      id: "api-keys" as const,
      to: "/developer/api-keys" as const,
      icon: Key,
      label: t("nav.developer_api_keys"),
    },
    {
      id: "webhooks" as const,
      to: "/developer/webhooks" as const,
      icon: Webhook,
      label: t("nav.developer_webhooks"),
    },
    {
      id: "integrations" as const,
      to: "/integrations" as const,
      icon: Plug,
      label: t("nav.developer_gateways"),
    },
  ];

  return (
    <div className="inline-flex items-center rounded-md border border-border/80 bg-card p-0.5 shrink-0">
      {items.map((item) => {
        const Icon = item.icon;
        const isActive = active === item.id;
        return (
          <Link
            key={item.id}
            to={item.to}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-sm transition-colors ${
              isActive
                ? "bg-foreground text-background shadow-2xs font-semibold"
                : "text-muted-foreground hover:text-foreground font-medium"
            }`}
          >
            <Icon className="size-3.5" />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </div>
  );
}
