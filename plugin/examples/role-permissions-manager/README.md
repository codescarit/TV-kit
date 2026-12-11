# Example: Role Permissions (Manager)

17 cases, recorded 2026-12-11 (all Pass). Copy this folder's pattern for a new feature.

Local data this run relies on (Walsh local DBs): Hospital A = `1 Sandbox 2` (id 62), Hospital B = `Bay Pines VAMC` (id 17);
inspections 396/397 (dev user is Notify Manager), 380, 376 (deleted and restored by the run), Bay Pines inspection 1 and
follow-up 1 (dev user is informed party). `prepare`/`cleanup` reset `account_role_permissions` for both accounts.

```
cp env.example .env      # fill passwords + BACKEND_DIR
tv excel  examples/role-permissions-manager
tv dry    examples/role-permissions-manager
tv record examples/role-permissions-manager
tv voice  examples/role-permissions-manager
```
