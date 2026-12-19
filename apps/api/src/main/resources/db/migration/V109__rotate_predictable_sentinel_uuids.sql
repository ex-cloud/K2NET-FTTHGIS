-- =============================================================================
-- V109: Rotate Predictable Sentinel UUIDs (...0001 org & ...0002 project)
--       to Random Unguessable UUIDv4 (SEC-HYGIENE-2026-12-08 / BUG-2026-12-08)
--
-- Precondition satisfied in commit 91da17ec:
--   - Zero hardcoded sentinel org UUID literals remain in Java/Go/Python/Admin UI.
--   - Keycloak DB stores tenant_slug (0 rows reference ...0001 / ...0002).
--   - MinIO photo_object_key checks tenant slug (tenants/ops/cad-annotations/...).
--   - Idempotent: clean no-op on fresh environments where ...0001/...0002 do not exist.
-- =============================================================================

DO $$
DECLARE
    v_old_org_id  CONSTANT UUID := '00000000-0000-0000-0000-000000000001'::uuid;
    v_old_proj_id CONSTANT UUID := '00000000-0000-0000-0000-000000000002'::uuid;
    v_new_org_id  UUID;
    v_new_proj_id UUID;
    v_has_org     BOOLEAN;
    v_has_proj    BOOLEAN;
    fk_rec        RECORD;
    col_rec       RECORD;
    v_updated     BIGINT;
    v_total_rows  BIGINT := 0;
BEGIN
    SELECT EXISTS (SELECT 1 FROM organizations WHERE id = v_old_org_id) INTO v_has_org;
    SELECT EXISTS (SELECT 1 FROM projects WHERE id = v_old_proj_id) INTO v_has_proj;

    IF NOT v_has_org AND NOT v_has_proj THEN
        RAISE NOTICE 'V109: No predictable sentinel UUIDs (...0001 / ...0002) present — skipping.';
        RETURN;
    END IF;

    v_new_org_id  := gen_random_uuid();
    v_new_proj_id := gen_random_uuid();

    -- 1. Temporarily mark all FKs referencing organizations(id) or projects(id) as DEFERRABLE
    --    so parent PK + all child FK columns can be updated atomically and re-validated at commit.
    FOR fk_rec IN
        SELECT conrelid::regclass::text AS child_tbl, conname
        FROM pg_constraint
        WHERE contype = 'f'
          AND confrelid IN ('public.organizations'::regclass, 'public.projects'::regclass)
    LOOP
        EXECUTE format(
            'ALTER TABLE %s ALTER CONSTRAINT %I DEFERRABLE INITIALLY DEFERRED',
            fk_rec.child_tbl, fk_rec.conname
        );
    END LOOP;

    SET CONSTRAINTS ALL DEFERRED;

    -- 2. Rotate organizations PK (...0001 -> UUIDv4) + all org UUID columns (excluding user_id & immutable audit_events)
    IF v_has_org THEN
        UPDATE organizations SET id = v_new_org_id WHERE id = v_old_org_id;
        GET DIAGNOSTICS v_updated = ROW_COUNT;
        v_total_rows := v_total_rows + v_updated;

        IF to_regclass('public.organizations_aud') IS NOT NULL THEN
            UPDATE organizations_aud SET id = v_new_org_id WHERE id = v_old_org_id;
        END IF;

        FOR col_rec IN
            SELECT table_name, column_name
            FROM information_schema.columns
            WHERE table_schema = 'public'
              AND data_type = 'uuid'
              AND column_name IN ('organization_id', 'target_organization_id', 'last_active_organization_id')
              AND table_name NOT LIKE 'audit_events%'
              AND table_name NOT LIKE 'audit_logs%'
        LOOP
            EXECUTE format(
                'UPDATE %I SET %I = $1 WHERE %I = $2',
                col_rec.table_name, col_rec.column_name, col_rec.column_name
            ) USING v_new_org_id, v_old_org_id;
            GET DIAGNOSTICS v_updated = ROW_COUNT;
            v_total_rows := v_total_rows + v_updated;
        END LOOP;
    END IF;

    -- 3. Rotate projects PK (...0002 -> UUIDv4) + all project_id UUID columns + tasks.reference_id
    IF v_has_proj THEN
        UPDATE projects SET id = v_new_proj_id WHERE id = v_old_proj_id;
        GET DIAGNOSTICS v_updated = ROW_COUNT;
        v_total_rows := v_total_rows + v_updated;

        IF to_regclass('public.projects_aud') IS NOT NULL THEN
            UPDATE projects_aud SET id = v_new_proj_id WHERE id = v_old_proj_id;
        END IF;

        FOR col_rec IN
            SELECT table_name, column_name
            FROM information_schema.columns
            WHERE table_schema = 'public'
              AND data_type = 'uuid'
              AND column_name = 'project_id'
              AND table_name NOT LIKE 'audit_events%'
              AND table_name NOT LIKE 'audit_logs%'
        LOOP
            EXECUTE format(
                'UPDATE %I SET %I = $1 WHERE %I = $2',
                col_rec.table_name, col_rec.column_name, col_rec.column_name
            ) USING v_new_proj_id, v_old_proj_id;
            GET DIAGNOSTICS v_updated = ROW_COUNT;
            v_total_rows := v_total_rows + v_updated;
        END LOOP;

        UPDATE tasks
        SET reference_id = v_new_proj_id::text
        WHERE reference_id = v_old_proj_id::text;

        IF to_regclass('public.tasks_aud') IS NOT NULL THEN
            UPDATE tasks_aud
            SET reference_id = v_new_proj_id::text
            WHERE reference_id = v_old_proj_id::text;
        END IF;
    END IF;

    -- 4. Force immediate validation of every single FK constraint before transaction completes
    SET CONSTRAINTS ALL IMMEDIATE;

    -- 5. Restore constraints to NOT DEFERRABLE (standard strict mode)
    FOR fk_rec IN
        SELECT conrelid::regclass::text AS child_tbl, conname
        FROM pg_constraint
        WHERE contype = 'f'
          AND confrelid IN ('public.organizations'::regclass, 'public.projects'::regclass)
    LOOP
        EXECUTE format(
            'ALTER TABLE %s ALTER CONSTRAINT %I NOT DEFERRABLE',
            fk_rec.child_tbl, fk_rec.conname
        );
    END LOOP;

    RAISE NOTICE 'V109 COMPLETE: org_rotated=% (new=%), proj_rotated=% (new=%), total_rows_updated=%',
        v_has_org, v_new_org_id, v_has_proj, v_new_proj_id, v_total_rows;
END $$;
