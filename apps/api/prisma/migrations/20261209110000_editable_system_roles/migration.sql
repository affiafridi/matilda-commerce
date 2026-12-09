-- Built-in roles can now be edited by the app (Super Admin, with roles.manage), except:
--  * the Super Admin role itself, which always holds every permission;
--  * creating or deleting a built-in role, or changing its kind or system key (owner sync only).
CREATE OR REPLACE FUNCTION forbid_runtime_system_role_change() RETURNS trigger LANGUAGE plpgsql AS
$$
DECLARE protected boolean;
BEGIN
  IF current_user <> 'matilda_app' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_TABLE_NAME = 'role' THEN
    IF TG_OP = 'INSERT' AND NEW."kind" = 'SYSTEM' THEN
      RAISE EXCEPTION 'system roles cannot be created here' USING ERRCODE = 'insufficient_privilege';
    ELSIF TG_OP = 'DELETE' AND OLD."kind" = 'SYSTEM' THEN
      RAISE EXCEPTION 'system roles cannot be deleted' USING ERRCODE = 'insufficient_privilege';
    ELSIF TG_OP = 'UPDATE' AND OLD."kind" = 'SYSTEM'
      AND (NEW."kind" <> OLD."kind" OR NEW."system_key" IS DISTINCT FROM OLD."system_key"
           OR OLD."system_key" = 'super_admin') THEN
      RAISE EXCEPTION 'this system role cannot be changed' USING ERRCODE = 'insufficient_privilege';
    END IF;
  ELSE
    SELECT r."system_key" = 'super_admin' INTO protected FROM "role" r
      WHERE r."id" = COALESCE(NEW."role_id", OLD."role_id");
    IF COALESCE(protected, false) THEN
      RAISE EXCEPTION 'the Super Admin role cannot be changed' USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
