"""
K2NET FTTH AI Gateway — Lapisan 3: Whitelisted Live Read-Only Tools & Safe Action Proposals
Reference: RFC-008, ADR-0045 (V122)

SECURITY INVARIANT:
- Zero arbitrary Text-to-SQL! Only 6 deterministic parameterized read-only SQL queries.
- Every query locks organization_id = :tenant_id + active_project_id / allowed_project_ids.
- Every tool checks caller's server-resolved TENANT PBAC permission before executing.
"""
from __future__ import annotations

import logging
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import text

from app.api.dependencies import TenantContext
from app.db.session import get_db_session

logger = logging.getLogger(__name__)


def _build_project_scope_sql(
    ctx: TenantContext,
    active_project_id: Optional[str],
    column_expr: str = "project_id",
) -> Tuple[str, Dict[str, Any]]:
    params: Dict[str, Any] = {}
    clauses: List[str] = []

    if active_project_id:
        clauses.append(f"CAST({column_expr} AS text) = :active_pid")
        params["active_pid"] = str(active_project_id)

    if not ctx.is_platform_admin and not ctx.all_projects_allowed:
        if not ctx.allowed_project_ids:
            clauses.append("1 = 0")
        else:
            clauses.append(f"CAST({column_expr} AS text) = ANY(:allowed_pids)")
            params["allowed_pids"] = list(ctx.allowed_project_ids)

    return (" AND " + " AND ".join(clauses)) if clauses else "", params


async def tool_odp_capacity_status(
    ctx: TenantContext,
    active_project_id: Optional[str] = None,
) -> Dict[str, Any]:
    if not ctx.has_permission("network.view"):
        return {"tool": "odp_capacity_status", "status": "FORBIDDEN_BY_PBAC", "required_permission": "network.view"}

    proj_sql, proj_params = _build_project_scope_sql(ctx, active_project_id, "nn.project_id")
    params = {"org_id": str(ctx.tenant_id), **proj_params}

    async with get_db_session() as session:
        rows = (await session.execute(
            text(f"""
                SELECT nn.code, p.name AS project_name, CAST(nn.project_id AS text) AS project_id,
                       o.used_port, o.total_port, (o.total_port - o.used_port) AS free_ports
                FROM odp o
                JOIN network_nodes nn ON nn.id = o.id
                LEFT JOIN projects p ON p.id = nn.project_id
                WHERE nn.organization_id = :org_id AND nn.deleted_at IS NULL AND o.total_port > 0
                  {proj_sql}
                ORDER BY free_ports ASC, nn.code ASC
                LIMIT 15
            """),
            params,
        )).mappings().fetchall()

    items = [dict(r) for r in rows]
    critical = [i for i in items if int(i["free_ports"]) <= 2]
    lines = [f"Live ODP Capacity Status (total dicek={len(items)}, kritis sisa<=2 port={len(critical)}):"]
    for it in items[:10]:
        lines.append(
            f"- {it['code']} [{it['project_name'] or '-'}]: {it['used_port']}/{it['total_port']} terpakai (sisa {it['free_ports']} port)"
        )
    if not items:
        lines.append("- Belum ada data ODP aktif pada cakupan proyek ini.")

    deep_link = f"/project/{active_project_id}/inventory/odp" if active_project_id else "/projects"
    return {
        "tool": "odp_capacity_status",
        "status": "OK",
        "title": "Live Telemetry: ODP Port Capacity",
        "summary_text": "\n".join(lines),
        "deep_link_url": deep_link,
        "data": {"total": len(items), "critical_count": len(critical), "items": items[:10]},
    }


async def tool_active_outages_summary(
    ctx: TenantContext,
    active_project_id: Optional[str] = None,
) -> Dict[str, Any]:
    if not (ctx.has_permission("outage.view") or ctx.has_permission("network.view")):
        return {"tool": "active_outages_summary", "status": "FORBIDDEN_BY_PBAC", "required_permission": "outage.view"}

    proj_sql, proj_params = _build_project_scope_sql(ctx, active_project_id, "no.project_id")
    params = {"org_id": str(ctx.tenant_id), **proj_params}

    async with get_db_session() as session:
        rows = (await session.execute(
            text(f"""
                SELECT CAST(no.id AS text) AS id, CAST(no.project_id AS text) AS project_id,
                       p.name AS project_name, no.title, no.severity, no.status,
                       no.root_asset_type, no.root_asset_code,
                       no.affected_customers_count, COALESCE(no.reported_customer_count, 0) AS reported_customer_count,
                       no.started_at
                FROM network_outages no
                LEFT JOIN projects p ON p.id = no.project_id
                WHERE no.organization_id = :org_id AND no.status != 'RESOLVED'
                  {proj_sql}
                ORDER BY no.started_at DESC
                LIMIT 15
            """),
            params,
        )).mappings().fetchall()

    items = [dict(r) for r in rows]
    lines = [f"Live Active Outages Radar (total aktif={len(items)}):"]
    for it in items[:10]:
        lines.append(
            f"- [{it['severity']} / {it['status']}] {it['title']} — {it['root_asset_type']} {it['root_asset_code']} "
            f"(Proyek: {it['project_name'] or '-'}, Terdampak: {it['affected_customers_count']}, Pelapor: {it['reported_customer_count']})"
        )
    if not items:
        lines.append("- Tidak ada gangguan massal aktif saat ini (semua klaster normal).")

    first_pid = active_project_id or (items[0]["project_id"] if items else None)
    deep_link = f"/project/{first_pid}/issues/outages" if first_pid else "/projects"
    return {
        "tool": "active_outages_summary",
        "status": "OK",
        "title": "Live Telemetry: Active Outage Radar",
        "summary_text": "\n".join(lines),
        "deep_link_url": deep_link,
        "data": {"active_count": len(items), "items": items[:10]},
    }


async def tool_open_tickets_summary(
    ctx: TenantContext,
    active_project_id: Optional[str] = None,
) -> Dict[str, Any]:
    if not ctx.has_permission("ticket.view"):
        return {"tool": "open_tickets_summary", "status": "FORBIDDEN_BY_PBAC", "required_permission": "ticket.view"}

    proj_sql, proj_params = _build_project_scope_sql(ctx, active_project_id, "t.project_id")
    params = {"org_id": str(ctx.tenant_id), **proj_params}

    async with get_db_session() as session:
        rows = (await session.execute(
            text(f"""
                SELECT CAST(t.id AS text) AS id, CAST(t.project_id AS text) AS project_id,
                       p.name AS project_name, t.title, t.status, t.priority,
                       COALESCE(t.ticket_source, 'MANUAL') AS ticket_source, t.created_at
                FROM tasks t
                LEFT JOIN projects p ON p.id = t.project_id
                WHERE t.organization_id = :org_id AND t.deleted_at IS NULL
                  AND UPPER(COALESCE(t.scope, 'TENANT_INTERNAL')) = 'TENANT_INTERNAL'
                  AND t.status NOT IN ('RESOLVED', 'CLOSED', 'DONE', 'CANCELLED')
                  {proj_sql}
                ORDER BY t.created_at DESC
                LIMIT 15
            """),
            params,
        )).mappings().fetchall()

    items = [dict(r) for r in rows]
    lines = [f"Live Open Trouble Tickets NOC (total terbuka={len(items)}):"]
    for it in items[:10]:
        lines.append(
            f"- #{str(it['id'])[:8].upper()} [{it['priority']} | {it['status']} | {it['ticket_source']}] {it['title']} (Proyek: {it['project_name'] or '-'})"
        )
    if not items:
        lines.append("- Antrean tiket NOC bersih (0 tiket terbuka).")

    first_pid = active_project_id or (items[0]["project_id"] if items else None)
    deep_link = f"/project/{first_pid}/issues/tickets" if first_pid else "/projects"
    return {
        "tool": "open_tickets_summary",
        "status": "OK",
        "title": "Live Telemetry: Open NOC Tickets",
        "summary_text": "\n".join(lines),
        "deep_link_url": deep_link,
        "data": {"open_count": len(items), "items": items[:10]},
    }


async def tool_project_topology_counts(
    ctx: TenantContext,
    active_project_id: Optional[str] = None,
) -> Dict[str, Any]:
    if not ctx.has_permission("network.view"):
        return {"tool": "project_topology_counts", "status": "FORBIDDEN_BY_PBAC", "required_permission": "network.view"}

    proj_sql, proj_params = _build_project_scope_sql(ctx, active_project_id, "nn.project_id")
    pop_sql, _ = _build_project_scope_sql(ctx, active_project_id, "project_id")
    params = {"org_id": str(ctx.tenant_id), **proj_params}

    async with get_db_session() as session:
        pop_cnt = (await session.execute(
            text(f"SELECT COUNT(*) FROM network_pops WHERE organization_id = :org_id AND deleted_at IS NULL {pop_sql}"),
            params,
        )).scalar() or 0
        node_rows = (await session.execute(
            text(f"""
                SELECT UPPER(COALESCE(nn.node_type, 'OTHER')) AS nt, COUNT(*) AS cnt
                FROM network_nodes nn
                WHERE nn.organization_id = :org_id AND nn.deleted_at IS NULL {proj_sql}
                GROUP BY UPPER(COALESCE(nn.node_type, 'OTHER'))
            """),
            params,
        )).fetchall()

    counts = {r[0]: int(r[1]) for r in node_rows}
    summary = (
        f"Live Inventory Topologi Jaringan:\n"
        f"- POP: {pop_cnt}\n"
        f"- OLT: {counts.get('OLT', 0)}\n"
        f"- ODC: {counts.get('ODC', 0)}\n"
        f"- ODP: {counts.get('ODP', 0)}\n"
        f"- Pelanggan (Node Customer): {counts.get('CUSTOMER', 0)}"
    )
    deep_link = f"/project/{active_project_id}/overview" if active_project_id else "/projects"
    return {
        "tool": "project_topology_counts",
        "status": "OK",
        "title": "Live Telemetry: Network Topology Inventory",
        "summary_text": summary,
        "deep_link_url": deep_link,
        "data": {"pops": int(pop_cnt), **counts},
    }


async def tool_subscriber_status_summary(
    ctx: TenantContext,
    active_project_id: Optional[str] = None,
) -> Dict[str, Any]:
    if not ctx.has_permission("customer.view"):
        return {"tool": "subscriber_status_summary", "status": "FORBIDDEN_BY_PBAC", "required_permission": "customer.view"}

    proj_sql, proj_params = _build_project_scope_sql(ctx, active_project_id, "ss.project_id")
    params = {"org_id": str(ctx.tenant_id), **proj_params}

    async with get_db_session() as session:
        rows = (await session.execute(
            text(f"""
                SELECT UPPER(COALESCE(ss.status, 'UNKNOWN')) AS st, COUNT(*) AS cnt
                FROM subscriber_subscriptions ss
                WHERE ss.organization_id = :org_id AND ss.deleted_at IS NULL {proj_sql}
                GROUP BY UPPER(COALESCE(ss.status, 'UNKNOWN'))
            """),
            params,
        )).fetchall()

    counts = {r[0]: int(r[1]) for r in rows}
    total = sum(counts.values())
    summary = (
        f"Live Subscriber Subscription Summary (total={total}): "
        + (", ".join(f"{k}={v}" for k, v in sorted(counts.items())) or "0 langganan aktif")
    )
    return {
        "tool": "subscriber_status_summary",
        "status": "OK",
        "title": "Live Telemetry: Subscriber Status",
        "summary_text": summary,
        "deep_link_url": "/subscribers",
        "data": {"total": total, "by_status": counts},
    }


async def tool_billing_arrears_summary(
    ctx: TenantContext,
    active_project_id: Optional[str] = None,
) -> Dict[str, Any]:
    if not (ctx.has_permission("billing.view") or ctx.has_permission("subscribers.billing.view")):
        return {
            "tool": "billing_arrears_summary",
            "status": "FORBIDDEN_BY_PBAC",
            "required_permission": "billing.view",
        }

    proj_sql, proj_params = _build_project_scope_sql(ctx, active_project_id, "si.project_id")
    params = {"org_id": str(ctx.tenant_id), **proj_params}

    async with get_db_session() as session:
        rows = (await session.execute(
            text(f"""
                SELECT UPPER(COALESCE(si.status, 'UNKNOWN')) AS st,
                       COUNT(*) AS cnt,
                       COALESCE(SUM(si.total_amount - COALESCE(si.paid_amount, 0)), 0) AS outstanding
                FROM subscriber_invoices si
                WHERE si.organization_id = :org_id AND si.deleted_at IS NULL {proj_sql}
                GROUP BY UPPER(COALESCE(si.status, 'UNKNOWN'))
            """),
            params,
        )).mappings().fetchall()

    lines = ["Live Subscriber Billing & Arrears Summary:"]
    for r in rows:
        lines.append(f"- Status {r['st']}: {r['cnt']} invoice (sisa tagihan: Rp {float(r['outstanding']):,.0f})")
    if not rows:
        lines.append("- Belum ada data invoice pelanggan pada cakupan ini.")

    return {
        "tool": "billing_arrears_summary",
        "status": "OK",
        "title": "Live Telemetry: Billing & Arrears",
        "summary_text": "\n".join(lines),
        "deep_link_url": "/customer-billing/invoices",
        "data": {"rows": [dict(r) for r in rows]},
    }


async def route_and_execute_live_tools(
    ctx: TenantContext,
    query: str,
    *,
    active_project_id: Optional[str] = None,
    slash_command: Optional[str] = None,
    mentioned_resources: Optional[List[Dict[str, Any]]] = None,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], List[str]]:
    """
    Deterministically selects and runs relevant read-only Live Tools based on slash command or query intent.
    Returns (tool_results, safe_action_cards, follow_up_suggestions).
    """
    q = (query or "").lower()
    cmd = (slash_command or "").strip().lower().lstrip("/")

    selected: List[str] = []
    if cmd == "outage":
        selected.append("active_outages")
    elif cmd in ("odp-full", "odp"):
        selected.append("odp_capacity")
    elif cmd in ("tickets", "ticket"):
        selected.append("open_tickets")
    elif cmd == "billing":
        selected.append("billing_arrears")
    elif cmd == "briefing":
        selected.extend(["active_outages", "open_tickets", "odp_capacity", "topology_counts"])
    else:
        if any(k in q for k in ("outage", "gangguan massal", "putus", "insiden aktif", "down")):
            selected.append("active_outages")
        if any(k in q for k in ("odp", "port kosong", "sisa port", "splitter penuh", "kapasitas odp")):
            selected.append("odp_capacity")
        if any(k in q for k in ("tiket", "ticket", "antrean noc", "laporan gangguan")):
            selected.append("open_tickets")
        if any(k in q for k in ("berapa olt", "berapa odp", "berapa pop", "jumlah aset", "ringkas topologi", "total proyek", "inventory jaringan")):
            selected.append("topology_counts")
        if any(k in q for k in ("pelanggan aktif", "jumlah pelanggan", "subscriber", "isolir")):
            selected.append("subscriber_status")
        if any(k in q for k in ("tagihan", "tunggakan", "invoice", "billing", "omzet", "pembayaran", "arrears")):
            selected.append("billing_arrears")

    # Deduplicate preserving order
    unique_tools = list(dict.fromkeys(selected))

    tool_map = {
        "odp_capacity": tool_odp_capacity_status,
        "active_outages": tool_active_outages_summary,
        "open_tickets": tool_open_tickets_summary,
        "topology_counts": tool_project_topology_counts,
        "subscriber_status": tool_subscriber_status_summary,
        "billing_arrears": tool_billing_arrears_summary,
    }

    results: List[Dict[str, Any]] = []
    for tname in unique_tools:
        fn = tool_map.get(tname)
        if fn:
            try:
                results.append(await fn(ctx, active_project_id))
            except Exception as exc:
                logger.warning("Live tool %s failed: %s", tname, exc)

    # Build Human-in-the-Loop Safe Action Cards (Zero autonomous writes!)
    actions: List[Dict[str, Any]] = []
    follow_ups: List[str] = []

    if active_project_id and ctx.has_permission("ticket.create") and any(t in unique_tools for t in ("active_outages", "open_tickets", "odp_capacity")):
        odp_mention = next((m.get("label") for m in (mentioned_resources or []) if m.get("type") == "odp"), None)
        actions.append({
            "id": "create_ticket",
            "type": "CREATE_TICKET",
            "title": "Buat Trouble Ticket NOC",
            "description": f"Siapkan tiket baru pada proyek aktif{f' untuk {odp_mention}' if odp_mention else ''} dari hasil analisis ini (memerlukan konfirmasi Anda).",
            "confirm_label": "Setujui & Buat Tiket",
            "required_permission": "ticket.create",
            "payload": {
                "projectId": active_project_id,
                "title": f"[AI Copilot] Tindak Lanjut {odp_mention or 'Jaringan FTTH'}",
                "priority": "HIGH" if "active_outages" in unique_tools else "NORMAL",
            },
        })

    for res in results:
        if res.get("status") == "OK" and res.get("deep_link_url"):
            actions.append({
                "id": f"nav_{res['tool']}",
                "type": "NAVIGATE",
                "title": f"Buka {res['title'].replace('Live Telemetry: ', '')}",
                "description": f"Lompat langsung ke halaman {res['deep_link_url']}",
                "confirm_label": "Buka Halaman",
                "payload": {"url": res["deep_link_url"]},
            })
            break

    actions.append({
        "id": "export_brief",
        "type": "EXPORT_MARKDOWN",
        "title": "Ekspor Ringkasan Diagnostik (.md)",
        "description": "Unduh hasil analisis ini sebagai berkas Markdown siap kirim untuk handover shift NOC.",
        "confirm_label": "Unduh .md",
        "payload": {"filename": "k2-ai-diagnostic-brief.md"},
    })

    # Contextual Follow-Up Chips
    if "odp_capacity" in unique_tools:
        follow_ups = [
            "Rekomendasikan langkah ekspansi splitter untuk ODP kritis di atas",
            "/outage Cek apakah ada gangguan aktif di area ODP tersebut",
            "/tickets Lihat tiket terbuka yang terkait proyek ini",
        ]
    elif "active_outages" in unique_tools:
        follow_ups = [
            "Susun draf pengumuman WhatsApp pemulihan gangguan untuk pelanggan",
            "/tickets Bandingkan dengan antrean tiket NOC saat ini",
            "Apa SOP penanganan fiber cut & estimasi SLA pemulihan?",
        ]
    elif "open_tickets" in unique_tools:
        follow_ups = [
            "/briefing Buat ringkasan handover shift NOC lengkap",
            "/outage Cek apakah ada tiket yang beririsan dengan outage aktif",
            "Urutkan prioritas eskalasi teknisi lapangan",
        ]
    else:
        follow_ups = [
            "/outage Cek gangguan massal aktif saat ini",
            "/odp-full Cek ODP yang port kosongnya hampir habis",
            "/tickets Ringkas antrean tiket NOC terbuka",
        ]

    return results, actions[:3], follow_ups[:3]
