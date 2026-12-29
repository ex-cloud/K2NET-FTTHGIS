package com.company.ftthgis.config.security;

import com.company.ftthgis.domain.user.entity.Permission;
import com.company.ftthgis.domain.user.entity.Role;
import com.company.ftthgis.domain.user.repository.PermissionRepository;
import com.company.ftthgis.domain.user.repository.RoleRepository;
import jakarta.persistence.EntityManagerFactory;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * <h1>Dynamic Permission Seeder</h1>
 * <p>
 * Ensures all required application permissions exist in the database and 
 * are properly assigned to System & Tenant Template Roles without cross-scope leakage.
 * </p>
 *
 * <h3>Security & Architectural Invariants</h3>
 * <ul>
 *   <li><b>Fail-Close Constructor:</b> Every permission definition must explicitly declare {@code SCOPE_TENANT} or {@code SCOPE_SYSTEM}.</li>
 *   <li><b>Scope Air-Gap Guard:</b> Tenant roles can never receive SYSTEM permissions; non-super_admin SYSTEM roles cannot receive TENANT permissions.</li>
 *   <li><b>Precise Pattern Matching:</b> Differentiates exact matches, prefix wildcard ({@code "projects."}), and suffix wildcard ({@code ".view"}).</li>
 *   <li><b>Set Equality Sync:</b> Compares permission code sets rather than count size to prevent undetected replacements.</li>
 *   <li><b>O(1) In-Memory Lookup:</b> Eliminates N+1 queries during startup and batch saves updates.</li>
 *   <li><b>Post-Mutation L2 Eviction:</b> Cache is evicted after all database changes are flushed.</li>
 * </ul>
 */
@Component
@ConditionalOnProperty(name = "app.seeder.sync-permissions", havingValue = "true", matchIfMissing = true)
@RequiredArgsConstructor
@Slf4j
public class PermissionSeeder implements CommandLineRunner {

    private final PermissionRepository permissionRepository;
    private final RoleRepository roleRepository;
    private final EntityManagerFactory entityManagerFactory;

    public static final String SCOPE_SYSTEM = "SYSTEM";
    public static final String SCOPE_TENANT = "TENANT";

    private static final Set<String> SYSTEM_SCOPE_ROLES = Set.of(
        "super_admin",
        "account_manager",
        "system_support",
        "system_auditor"
    );

    @Override
    @Transactional
    public void run(String... args) {
        log.info("🛡️ Starting dynamic permission synchronization...");

        // 1. Define canonical application permissions (Fail-Close: scope is mandatory)
        List<PermissionData> permissionsToSeed = List.of(
            // ================= TENANT SCOPE PERMISSIONS =================
            // dashboard — workspace operational overview
            new PermissionData("dashboard.view", "View Dashboard", "dashboard", SCOPE_TENANT),

            // projects — FTTH infrastructure project management
            new PermissionData("projects.view",    "View Projects",                "projects", SCOPE_TENANT),
            new PermissionData("projects.create",  "Create Projects",              "projects", SCOPE_TENANT),
            new PermissionData("projects.edit",    "Edit Projects",                "projects", SCOPE_TENANT),
            new PermissionData("projects.archive", "Archive / Unarchive Projects", "projects", SCOPE_TENANT),
            new PermissionData("projects.delete",  "Delete Projects",              "projects", SCOPE_TENANT),
            new PermissionData("projects.export",  "Export Projects",              "projects", SCOPE_TENANT),

            // map, coverage & survey — spatial GIS canvas & zones
            new PermissionData("map.view",      "View Network Map",                   "map",      SCOPE_TENANT),
            new PermissionData("map.edit",      "Edit Map Layers",                    "map",      SCOPE_TENANT),
            new PermissionData("coverage.view", "View Coverage Map",                  "coverage", SCOPE_TENANT),
            new PermissionData("sales.feasibility.check", "Check Coverage Feasibility & Issue PSB Survey", "coverage", SCOPE_TENANT),
            new PermissionData("zones.view",    "View Project Coverage Zones",        "coverage", SCOPE_TENANT),
            new PermissionData("zones.create",  "Create Project Zone",                "coverage", SCOPE_TENANT),
            new PermissionData("zones.edit",    "Edit Project Zone",                  "coverage", SCOPE_TENANT),
            new PermissionData("zones.delete",  "Delete Project Zone",                "coverage", SCOPE_TENANT),
            new PermissionData("zones.promote", "Promote / Demote Zone Lifecycle Stage", "coverage", SCOPE_TENANT),
            new PermissionData("survey.create", "Create Survey",                      "survey",   SCOPE_TENANT),

            // network — GIS network asset management
            new PermissionData("network.view",                "View Network Topology",               "network", SCOPE_TENANT),
            new PermissionData("network.monitor",             "Monitor Network Status",              "network", SCOPE_TENANT),
            new PermissionData("network.manage",              "Manage Network Assets",               "network", SCOPE_TENANT),
            new PermissionData("network.manage.all-projects", "Manage Cross-Project Network Assets", "network", SCOPE_TENANT),
            new PermissionData("network.nodes",               "Manage Network Nodes (ODC/ODP)",      "network", SCOPE_TENANT),
            new PermissionData("network.pop.manage",          "Manage POP Sites & OLT PON Ports",    "network", SCOPE_TENANT),
            new PermissionData("network.osp.manage",          "Manage OSP Poles, Closures & Homepasses", "network", SCOPE_TENANT),
            new PermissionData("network.otdr.analyze",        "Run OTDR Fault Trace & Splicing Matrix", "network", SCOPE_TENANT),
            new PermissionData("radius.view",                 "View RADIUS NAS Devices, PPPoE Profiles & Active Sessions", "network", SCOPE_TENANT),
            new PermissionData("radius.manage",               "Manage RADIUS NAS Devices, WireGuard Tunnels & Profiles",   "network", SCOPE_TENANT),
            new PermissionData("radius.coa.execute",          "Execute Live RADIUS CoA & PPPoE Session Disconnect",        "network", SCOPE_TENANT),
            new PermissionData("ipam.manage",                 "Manage IPAM CIDR Pools, Static IP Allocations & VLANs",     "network", SCOPE_TENANT),
            new PermissionData("olt.provision",               "Provision & Deprovision Subscriber ONT on OLT Hardware",    "network", SCOPE_TENANT),
            new PermissionData("olt.reboot",                  "Execute Remote ONT Reboot & Optical Diagnostics on OLT",    "network", SCOPE_TENANT),
            new PermissionData("network.audit",               "Audit Network Changes",               "network", SCOPE_TENANT),

            // inventory — stock & asset tracking
            new PermissionData("inventory.view",   "View Inventory",          "inventory", SCOPE_TENANT),
            new PermissionData("inventory.edit",   "Edit Inventory Items",    "inventory", SCOPE_TENANT),
            new PermissionData("inventory.manage", "Manage Inventory Stocks", "inventory", SCOPE_TENANT),
            new PermissionData("inventory.report", "View Inventory Reports",  "inventory", SCOPE_TENANT),

            // ticket, task, customer & approval — field operations & helpdesk
            new PermissionData("ticket.view",     "View Ticket",              "ticket",   SCOPE_TENANT),
            new PermissionData("ticket.create",   "Create Ticket",            "ticket",   SCOPE_TENANT),
            new PermissionData("ticket.update",   "Update Ticket",            "ticket",   SCOPE_TENANT),
            new PermissionData("ticket.assign",   "Assign Ticket",            "ticket",   SCOPE_TENANT),
            new PermissionData("task.update",     "Update Task Status",       "task",     SCOPE_TENANT),
            new PermissionData("customer.view",   "View Customer Data",       "customer", SCOPE_TENANT),
            new PermissionData("approval.manage", "View Approval Requests",   "approval", SCOPE_TENANT),

            // outage & warehouse — Outage Impact Radar, Corporate SLA & CPE/ONT Warehouse Lifecycle
            new PermissionData("outage.view",      "View Network Outage Radar, Corporate SLA & Planned Maintenance", "network",   SCOPE_TENANT),
            new PermissionData("outage.manage",    "Create, Update & Resolve Network Outages & Planned Maintenance", "network",   SCOPE_TENANT),
            new PermissionData("outage.broadcast", "Dispatch Automated WhatsApp Outage Broadcasts to Subscribers",   "network",   SCOPE_TENANT),
            new PermissionData("warehouse.view",   "View Warehouse Material Inventory, ONT Serials & Stock Ledger",  "inventory", SCOPE_TENANT),
            new PermissionData("warehouse.manage", "Manage Warehouse Stock Adjustments & ONT/CPE Asset Lifecycle",   "inventory", SCOPE_TENANT),

            // fase 7 — POP/ODC IoT Telemetry, Upstream BGP Peering, TR-069 GenieACS & Executive ISP Analytics
            new PermissionData("iot.view",                "View POP Power & Smart ODC IoT Telemetry Sensors & Alarms",  "network",   SCOPE_TENANT),
            new PermissionData("iot.manage",              "Register, Poll & Manage POP/ODC IoT Telemetry Sensors",      "network",   SCOPE_TENANT),
            new PermissionData("network.upstream.view",   "View Upstream Transit, BGP Peering & Capacity Telemetry",    "network",   SCOPE_TENANT),
            new PermissionData("network.upstream.manage", "Manage Upstream Transit / BGP Peers & Trigger SNMP Probes",  "network",   SCOPE_TENANT),
            new PermissionData("edge.agent.view",         "View Hybrid Edge Agents, Tunnel Health & Remote Jobs",       "network",   SCOPE_TENANT),
            new PermissionData("edge.agent.manage",       "Enroll, Rotate Token, Revoke & Dispatch Edge Agent Jobs",    "network",   SCOPE_TENANT),
            new PermissionData("cpe.acs.view",            "View TR-069 / GenieACS Configuration & CPE Command Audit",   "network",   SCOPE_TENANT),
            new PermissionData("cpe.acs.execute",         "Configure BYO GenieACS & Execute Remote ONT TR-069 Actions", "network",   SCOPE_TENANT),
            new PermissionData("analytics.view",          "View Executive ISP Intelligence (MRR, ARPU, Take-Up, SLA)",  "analytics", SCOPE_TENANT),

            // report & audit — operational reporting & tenant audit trail
            new PermissionData("report.view",   "View Reports",    "report", SCOPE_TENANT),
            new PermissionData("report.export", "Export Reports",  "report", SCOPE_TENANT),
            new PermissionData("audit.view",    "View Audit Logs", "audit",  SCOPE_TENANT),

            // team — member management
            new PermissionData("team.view",   "View Team Members",   "team", SCOPE_TENANT),
            new PermissionData("team.invite", "Invite New Members",  "team", SCOPE_TENANT),
            new PermissionData("team.manage", "Manage Member Roles", "team", SCOPE_TENANT),
            new PermissionData("members.view",   "View Workspace Members",   "organization", SCOPE_TENANT),
            new PermissionData("members.manage", "Manage Workspace Members", "organization", SCOPE_TENANT),
            new PermissionData("members.invite", "Invite Workspace Members", "organization", SCOPE_TENANT),
            new PermissionData("project.members.manage", "Manage Project Members & Access", "projects", SCOPE_TENANT),

            // billing (tenant) — tenant self-service subscription management & ISP subscriber BSS
            new PermissionData("billing.view",               "View Billing Info",                   "billing", SCOPE_TENANT),
            new PermissionData("billing.manage",             "Manage Billing & Subscriptions",      "billing", SCOPE_TENANT),
            new PermissionData("billing.packages.view",      "View Tenant Subscribed Packages",     "billing", SCOPE_TENANT),
            new PermissionData("billing.packages.subscribe", "Subscribe Tenant Marketplace Packages","billing", SCOPE_TENANT),
            new PermissionData("subscribers.billing.view",   "View ISP Broadband Service Plans & Subscriber Subscriptions", "billing", SCOPE_TENANT),
            new PermissionData("subscribers.billing.manage", "Manage ISP Service Plans, Subscriptions & Lifecycle Isolir",  "billing", SCOPE_TENANT),
            new PermissionData("selfcare.view",              "View Subscriber Self-Care Portal, Sessions & WhatsApp Bot Logs",        "billing", SCOPE_TENANT),
            new PermissionData("selfcare.manage",            "Manage Subscriber Self-Care Portal, Issue Magic Links & WA Bot Config", "billing", SCOPE_TENANT),
            new PermissionData("wholesale.view",             "View B2B Dark Fiber & Duct Space Leases",                     "commercial", SCOPE_TENANT),
            new PermissionData("wholesale.manage",           "Manage B2B Dark Fiber Leases & Core Locks",                   "commercial", SCOPE_TENANT),

            // storage (tenant vault file manager)
            new PermissionData("storage.files.view",         "View & Download Tenant Vault Files",                          "storage", SCOPE_TENANT),
            new PermissionData("storage.files.upload",       "Upload & Update Metadata of Tenant Vault Files",              "storage", SCOPE_TENANT),
            new PermissionData("storage.files.delete",       "Delete & Purge Tenant Vault Files",                           "storage", SCOPE_TENANT),

            // security (tenant) — roles & user account management
            new PermissionData("roles.view",   "View Roles & Permissions", "security", SCOPE_TENANT),
            new PermissionData("roles.update", "Manage Roles",             "security", SCOPE_TENANT),
            new PermissionData("users.view",   "View Team Users",          "security", SCOPE_TENANT),
            new PermissionData("users.manage", "Manage User Accounts",     "security", SCOPE_TENANT),
            new PermissionData("users.invite", "Invite Users",             "security", SCOPE_TENANT),
            new PermissionData("security.policy.view",   "View Tenant Security Policy",   "security", SCOPE_TENANT),
            new PermissionData("security.policy.manage", "Manage Tenant Security Policy", "security", SCOPE_TENANT),
            new PermissionData("security.sso.view",      "View Tenant SSO Configuration",   "security", SCOPE_TENANT),
            new PermissionData("security.sso.manage",    "Manage Tenant SSO Configuration", "security", SCOPE_TENANT),

            // organization & branding (tenant) — tenant-scoped organization settings
            new PermissionData("organizations.view",            "View Organization Details",               "organization", SCOPE_TENANT),
            new PermissionData("organizations.update",          "Update Organization Settings",            "organization", SCOPE_TENANT),
            new PermissionData("organizations.create",          "Create Organizations",                    "organization", SCOPE_TENANT),
            new PermissionData("organizations.delete",          "Delete Organizations",                    "organization", SCOPE_TENANT),
            new PermissionData("organizations.webhooks.manage", "Manage Tenant Webhooks & Keys",           "organization", SCOPE_TENANT),
            new PermissionData("feature.branding.whitelabel",   "Custom Domain & Whitelabel Branding Access", "branding",   SCOPE_TENANT),

            // integration (tenant) — developer open API and webhooks
            new PermissionData("feature.integration.open_api", "Developer REST API & Webhooks Access", "integration", SCOPE_TENANT),

            // compliance (tenant) — B2B legal & KYC compliance checklist (ADR-0040 / V115)
            new PermissionData("org.compliance.view",   "View Organization B2B Compliance & Legal Checklist", "compliance", SCOPE_TENANT),
            new PermissionData("org.compliance.upload", "Upload & Revise Organization KYC Compliance Files",  "compliance", SCOPE_TENANT),

            // ai (tenant) — 3-Layer Tenant Auto-RAG Copilot & Knowledge Hub (ADR-0045 / V122)
            new PermissionData("ai.copilot.use",      "Use Tenant AI Copilot & Assistant",         "ai", SCOPE_TENANT),
            new PermissionData("ai.knowledge.manage", "Manage Tenant AI Knowledge Hub & Auto-RAG", "ai", SCOPE_TENANT),

            // field (tenant) — PWA Mobile Technician Offline-First Field Ops (ADR-0046 / V123)
            new PermissionData("field.ops.use",       "Use Mobile Field Technician PWA & Offline Sync", "field", SCOPE_TENANT),

            // ================= SYSTEM SCOPE PERMISSIONS =================
            // system — platform-level administration
            new PermissionData("system.organizations.view",              "View Organizations Directory",                       "system", SCOPE_SYSTEM),
            new PermissionData("system.organizations.create",            "Create Tenant Organization",                         "system", SCOPE_SYSTEM),
            new PermissionData("system.organizations.update",            "Update Tenant Organization Profile",                 "system", SCOPE_SYSTEM),
            new PermissionData("system.organizations.delete",            "Delete Tenant Organization",                         "system", SCOPE_SYSTEM),
            new PermissionData("system.organizations.manage",            "Manage Organization Subscriptions",                  "system", SCOPE_SYSTEM),
            new PermissionData("system.organizations.webhooks.manage",   "Manage Organization Webhooks & Keys",                "system", SCOPE_SYSTEM),
            new PermissionData("system.organizations.compliance.view",   "View Tenant B2B Compliance & KYC Documents",         "system", SCOPE_SYSTEM),
            new PermissionData("system.organizations.compliance.manage", "Request & Publish B2B Compliance & KYC Documents",   "system", SCOPE_SYSTEM),
            new PermissionData("system.organizations.compliance.verify", "Verify or Request Revision on Tenant KYC Documents", "system", SCOPE_SYSTEM),
            new PermissionData("orgs.view",                            "View Organizations (Legacy Alias)",  "system", SCOPE_SYSTEM),
            new PermissionData("orgs.manage",                          "Manage Organizations (Legacy Alias)","system", SCOPE_SYSTEM),
            new PermissionData("system.gateway.manage",       "Manage Gateway Config",        "system", SCOPE_SYSTEM),
            new PermissionData("system.security.manage",      "Manage Platform Security",     "system", SCOPE_SYSTEM),
            new PermissionData("system.security.policy.view",   "View Platform Security Policies",   "system", SCOPE_SYSTEM),
            new PermissionData("system.security.policy.manage", "Manage Platform Security Policies", "system", SCOPE_SYSTEM),
            new PermissionData("system.security.sso.manage",    "Manage Platform Global SSO Settings", "system", SCOPE_SYSTEM),
            new PermissionData("system.trash.manage",         "Manage Recycle Bin",           "system", SCOPE_SYSTEM),
            new PermissionData("system.settings.manage",      "Manage Platform Settings",     "system", SCOPE_SYSTEM),
            new PermissionData("system.backup.manage",        "Manage Backups",               "system", SCOPE_SYSTEM),
            new PermissionData("system.observability.view",   "View Platform Observability",  "system", SCOPE_SYSTEM),
            new PermissionData("system.integration.manage",   "Manage External Integrations", "system", SCOPE_SYSTEM),
            new PermissionData("system.audit.view",           "View Audit Logs",              "system", SCOPE_SYSTEM),
            new PermissionData("system.support.impersonate",  "Impersonate Tenant User",      "system", SCOPE_SYSTEM),
            new PermissionData("system.gis.manage",           "Manage GIS Engine",            "system", SCOPE_SYSTEM),
            new PermissionData("system.ai.manage",            "Manage AI & RAG Knowledge",    "system", SCOPE_SYSTEM),
            new PermissionData("system.task.manage",          "Manage Platform Tasks & Projects", "task", SCOPE_SYSTEM),
            new PermissionData("system.packages.view",        "View Platform Packages",       "system", SCOPE_SYSTEM),
            new PermissionData("system.packages.manage",      "Manage Platform Packages",     "system", SCOPE_SYSTEM),
            new PermissionData("system.billing.manage",       "Manage System Billing",        "system", SCOPE_SYSTEM),
            new PermissionData("system.tenants.create",       "Create Platform Tenants",      "system", SCOPE_SYSTEM),
            new PermissionData("system.tenants.approve",      "Approve Platform Tenants",     "system", SCOPE_SYSTEM),
            new PermissionData("system.tenants.suspend",      "Suspend Platform Tenants",     "system", SCOPE_SYSTEM),
            new PermissionData("system.contracts.view",       "View Tenant Contracts",        "system", SCOPE_SYSTEM),
            new PermissionData("system.contracts.upload",     "Upload Tenant Contracts",      "system", SCOPE_SYSTEM),
            new PermissionData("system.quotas.manage",        "Manage Tenant Quotas",         "system", SCOPE_SYSTEM),
            new PermissionData("system.members.view",         "View All Organization Memberships",   "system", SCOPE_SYSTEM),
            new PermissionData("system.members.manage",       "Manage All Organization Memberships", "system", SCOPE_SYSTEM),

            // catalog — plans, packages, policies & templates (SYSTEM scope)
            new PermissionData("catalog.plans.read",      "View Catalog Plans & Versions",   "catalog", SCOPE_SYSTEM),
            new PermissionData("catalog.plans.manage",    "Manage Catalog Plan Drafts",      "catalog", SCOPE_SYSTEM),
            new PermissionData("catalog.plans.publish",   "Publish Catalog Plan Versions",   "catalog", SCOPE_SYSTEM),
            new PermissionData("catalog.packages.read",   "View Marketplace Packages",       "catalog", SCOPE_SYSTEM),
            new PermissionData("catalog.packages.manage", "Manage Marketplace Packages",     "catalog", SCOPE_SYSTEM),
            new PermissionData("catalog.policies.read",   "View Billing Policies",           "catalog", SCOPE_SYSTEM),
            new PermissionData("catalog.policies.manage", "Manage Billing Policies",         "catalog", SCOPE_SYSTEM),
            new PermissionData("catalog.templates.read",  "View Catalog Message Templates",  "catalog", SCOPE_SYSTEM),
            new PermissionData("catalog.templates.manage","Manage Catalog Message Templates","catalog", SCOPE_SYSTEM),

            // billing — subscriptions & invoices (SYSTEM scope)
            new PermissionData("billing.read",                 "View Billing Overview & KPIs", "billing", SCOPE_SYSTEM),
            new PermissionData("billing.subscriptions.read",   "View Tenant Subscriptions",    "billing", SCOPE_SYSTEM),
            new PermissionData("billing.subscriptions.manage", "Manage Tenant Subscriptions",  "billing", SCOPE_SYSTEM),
            new PermissionData("billing.invoices.read",        "View Invoices & Payments",     "billing", SCOPE_SYSTEM),
            new PermissionData("billing.invoices.manage",      "Manage Invoices & Payments",   "billing", SCOPE_SYSTEM),

            // licensing — Ed25519 licenses & security killswitch (SYSTEM scope)
            new PermissionData("licensing.read",       "View Licenses & Revocations",     "licensing", SCOPE_SYSTEM),
            new PermissionData("licensing.issue",      "Issue Licenses From Subscription","licensing", SCOPE_SYSTEM),
            new PermissionData("licensing.extend",     "Extend License & Overrides",      "licensing", SCOPE_SYSTEM),
            new PermissionData("licensing.revoke",     "Revoke Tenant License",           "licensing", SCOPE_SYSTEM),
            new PermissionData("licensing.reinstate",  "Reinstate Revoked License",       "licensing", SCOPE_SYSTEM),
            new PermissionData("licensing.killswitch", "Execute Emergency Kill-Switch",   "licensing", SCOPE_SYSTEM),

            // platform — workspace, engineering issues & specifications (SYSTEM scope)
            new PermissionData("platform.workspace.view",   "View Platform Workspace (Plans & Specs)",   "platform", SCOPE_SYSTEM),
            new PermissionData("platform.workspace.manage", "Manage Platform Workspace (Plans & Specs)", "platform", SCOPE_SYSTEM),
            new PermissionData("platform.issues.view",     "View Engineering Issues Backlog",   "platform", SCOPE_SYSTEM),
            new PermissionData("platform.issues.manage",   "Manage Engineering Issues Backlog", "platform", SCOPE_SYSTEM),
            new PermissionData("system.modules.read",      "View Enterprise Module Registry",   "platform", SCOPE_SYSTEM),
            new PermissionData("system.modules.manage",    "Manage Enterprise Module Registry & Kill-Switch", "platform", SCOPE_SYSTEM),

            // support — B2B tenant escalations & customer support (SYSTEM scope)
            new PermissionData("support.tickets.view",   "View B2B Tenant Support Tickets",   "support", SCOPE_SYSTEM),
            new PermissionData("support.tickets.manage", "Manage B2B Tenant Support Tickets", "support", SCOPE_SYSTEM)
        );

        // 2. Single-query load & O(1) in-memory map lookup (Avoids N+1 SELECTs)
        Map<String, Permission> dbPermissionMap = permissionRepository.findAll().stream()
                .collect(Collectors.toMap(Permission::getCode, Function.identity(), (a, b) -> a, HashMap::new));

        List<Permission> toSave = new ArrayList<>();

        for (PermissionData data : permissionsToSeed) {
            Permission existing = dbPermissionMap.get(data.code);
            if (existing != null) {
                boolean changed = false;
                if (!Objects.equals(data.scope, existing.getScope())) {
                    existing.setScope(data.scope);
                    changed = true;
                }
                if (!Objects.equals(data.module, existing.getModule())) {
                    log.info("🔧 Normalizing module for {}: '{}' -> '{}'", data.code, existing.getModule(), data.module);
                    existing.setModule(data.module);
                    changed = true;
                }
                if (!Objects.equals(data.name, existing.getName())) {
                    existing.setName(data.name);
                    changed = true;
                }
                if (existing.getDescription() == null || existing.getDescription().startsWith("Automatically seeded")) {
                    existing.setDescription(data.description);
                    changed = true;
                }
                if (changed) {
                    toSave.add(existing);
                }
            } else {
                log.info("🆕 Adding missing permission: {}", data.code);
                Permission newP = Permission.builder()
                        .code(data.code)
                        .name(data.name)
                        .module(data.module)
                        .scope(data.scope)
                        .description(data.description)
                        .build();
                toSave.add(newP);
                dbPermissionMap.put(data.code, newP);
            }
        }

        if (!toSave.isEmpty()) {
            List<Permission> saved = permissionRepository.saveAll(toSave);
            saved.forEach(p -> dbPermissionMap.put(p.getCode(), p));
        }

        Set<Permission> allPermissionsInDb = new HashSet<>(dbPermissionMap.values());

        // 3. Sync System Roles (Strictly filtered by SYSTEM scope for non-super_admin)
        syncSystemRole("super_admin", allPermissionsInDb, "ALL"); // Super Admin gets everything
        syncSystemRole("account_manager", allPermissionsInDb,
            "support.tickets.", "catalog.", "licensing.read", "licensing.extend", "billing.read", "billing.subscriptions.",
            "system.packages.", "system.tenants.create", "system.tenants.approve", "system.tenants.suspend",
            "system.contracts.view", "system.contracts.upload", "system.quotas.manage",
            "system.organizations.view", "system.organizations.create", "system.organizations.update", "orgs.view",
            "system.organizations.compliance.",
            "system.billing.manage");
        syncSystemRole("system_support", allPermissionsInDb,
            "support.", "platform.issues.view", "licensing.read",
            "system.support.impersonate", "system.observability.view",
            "system.organizations.view", "system.organizations.compliance.view", "orgs.view"); // system.security.manage revoked for least privilege
        syncSystemRole("system_auditor", allPermissionsInDb,
            "system.audit.view", "system.observability.view", "system.organizations.view", "system.organizations.compliance.view", "orgs.view",
            "billing.read", "licensing.read", "catalog.plans.read", "catalog.policies.read");

        // 4. Sync 4 Core Locked Tenant Template Roles (Strictly locked to TENANT scope! — ADR-0017)
        syncSystemRole("admin", allPermissionsInDb, "TENANT_ALL");
        syncSystemRole("noc", allPermissionsInDb,
            "dashboard.view", "projects.view", "map.view", "map.edit", "zones.view", "coverage.view", "sales.feasibility.check",
            "network.view", "network.monitor", "network.manage", "network.nodes", "network.pop.manage", "network.osp.manage", "network.otdr.analyze", "network.audit",
            "radius.view", "radius.manage", "radius.coa.execute", "ipam.manage", "olt.provision", "olt.reboot",
            "outage.view", "outage.manage", "outage.broadcast",
            "iot.view", "iot.manage", "network.upstream.view", "network.upstream.manage", "edge.agent.view", "edge.agent.manage", "cpe.acs.view", "cpe.acs.execute", "analytics.view",
            "inventory.view", "inventory.edit", "warehouse.view", "warehouse.manage",
            "ticket.view", "ticket.create", "ticket.update", "ticket.assign", "task.update",
            "customer.view", "report.view", "subscribers.billing.view", "subscribers.billing.manage", "selfcare.view", "selfcare.manage", "wholesale.view", "wholesale.manage",
            "storage.files.view", "storage.files.upload", "storage.files.delete", "org.compliance.view",
            "ai.copilot.use", "ai.knowledge.manage", "survey.create", "field.ops.use");
        syncSystemRole("technician", allPermissionsInDb,
            "dashboard.view", "projects.view", "map.view", "zones.view", "coverage.view", "sales.feasibility.check",
            "network.view", "radius.view", "olt.provision", "olt.reboot", "outage.view",
            "iot.view", "network.upstream.view", "edge.agent.view", "cpe.acs.view", "cpe.acs.execute", "analytics.view",
            "inventory.view", "warehouse.view", "warehouse.manage",
            "ticket.view", "ticket.update", "task.update",
            "selfcare.view", "storage.files.view", "storage.files.upload", "ai.copilot.use", "survey.create", "field.ops.use");
        // Viewer is strictly a read-only operational GIS & project observer — NEVER granted org/billing/security/team/audit permissions
        syncSystemRole("viewer", allPermissionsInDb,
            "dashboard.view", "projects.view", "map.view", "zones.view", "coverage.view",
            "network.view", "radius.view", "outage.view", "iot.view", "network.upstream.view", "edge.agent.view", "cpe.acs.view", "analytics.view", "inventory.view", "warehouse.view", "wholesale.view", "selfcare.view", "storage.files.view", "ai.copilot.use");

        // 5. Evict Hibernate L2 Cache AFTER mutations so fresh role mappings are immediately visible
        evictSecondLevelCache();

        log.info("✅ Total permission & role synchronization complete.");
    }

    private void syncSystemRole(String roleName, Set<Permission> allPermissions, String... patterns) {
        roleRepository.findByNameAndIsSystemRoleTrue(roleName).ifPresent(role -> {
            boolean isSystemRoleScope = SYSTEM_SCOPE_ROLES.contains(roleName.toLowerCase(Locale.ROOT));
            String expectedScope = isSystemRoleScope ? SCOPE_SYSTEM : SCOPE_TENANT;

            boolean scopeChanged = false;
            if (!expectedScope.equals(role.getScope())) {
                role.setScope(expectedScope);
                scopeChanged = true;
            }

            syncRolePermissions(role, allPermissions, expectedScope, scopeChanged, patterns);
        });
    }

    private void syncRolePermissions(
            Role role,
            Set<Permission> allPermissions,
            String roleScope,
            boolean forceSave,
            String... patterns
    ) {
        Set<Permission> targetPermissions = new HashSet<>();
        boolean isSuperAdmin = "super_admin".equalsIgnoreCase(role.getName());

        for (Permission p : allPermissions) {
            // CRITICAL GUARD: Prevent TENANT roles (e.g. "viewer" with ".view") from getting SYSTEM permissions,
            // and prevent non-super_admin SYSTEM roles from accidentally matching TENANT "billing.view" when asking for "billing."
            if (!isSuperAdmin && !roleScope.equalsIgnoreCase(p.getScope())) {
                continue;
            }

            for (String pattern : patterns) {
                if ("ALL".equalsIgnoreCase(pattern) || pattern.isEmpty()) {
                    targetPermissions.add(p);
                    break;
                } else if ("TENANT_ALL".equalsIgnoreCase(pattern)) {
                    if (SCOPE_TENANT.equalsIgnoreCase(p.getScope())) {
                        targetPermissions.add(p);
                        break;
                    }
                } else if (p.getCode().equals(pattern)
                        || (pattern.endsWith(".") && p.getCode().startsWith(pattern))
                        || (pattern.startsWith(".") && p.getCode().endsWith(pattern))) {
                    targetPermissions.add(p);
                    break;
                }
            }
        }

        // Compare by permission codes rather than just Set.size()
        Set<String> currentCodes = role.getPermissions() == null
                ? Collections.emptySet()
                : role.getPermissions().stream().map(Permission::getCode).collect(Collectors.toSet());
        Set<String> targetCodes = targetPermissions.stream().map(Permission::getCode).collect(Collectors.toSet());

        if (forceSave || !currentCodes.equals(targetCodes)) {
            log.info("  -> Syncing role: '{}' [Scope: {}] ({} -> {} permissions)",
                    role.getName(), roleScope, currentCodes.size(), targetCodes.size());
            role.setPermissions(targetPermissions);
            if (roleRepository != null) {
                roleRepository.save(role);
            }
        }
    }

    private void evictSecondLevelCache() {
        try {
            if (entityManagerFactory != null && entityManagerFactory.getCache() != null) {
                entityManagerFactory.getCache().evictAll();
                log.info("🧹 Hibernate L2 cache evicted post-synchronization.");
            }
        } catch (Exception e) {
            log.warn("⚠️ Could not evict Hibernate L2 cache: {}", e.getMessage());
        }
    }

    private static class PermissionData {
        final String code;
        final String name;
        final String module;
        final String scope;
        final String description;

        /**
         * Fail-close constructor: Every permission definition must explicitly declare scope.
         */
        PermissionData(String code, String name, String module, String scope) {
            this.code = Objects.requireNonNull(code, "code must not be null");
            this.name = Objects.requireNonNull(name, "name must not be null");
            this.module = Objects.requireNonNull(module, "module must not be null");
            this.scope = Objects.requireNonNull(scope, "scope must not be null");
            this.description = SCOPE_TENANT.equals(scope)
                    ? "Grants access to " + name.toLowerCase(Locale.ROOT) + " within the tenant"
                    : "Grants " + scope.toLowerCase(Locale.ROOT) + "-level access to " + name.toLowerCase(Locale.ROOT);
        }
    }
}
