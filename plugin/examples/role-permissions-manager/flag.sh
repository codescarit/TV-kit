#!/bin/bash
# usage: flag.sh on|off   (env: BACKEND_DIR, QUBE_EMAIL, QUBE_PASSWORD; API on :8080)
# Sets ROLE_PERMISSIONS_ENABLED in the backend .env, makes `nest --watch` restart api-gateway and
# account-service (adds a comment line to each main.ts, then takes it out again), and waits until
# the API answers with the new state. Source files end exactly as they were.
BE="${BACKEND_DIR:?BACKEND_DIR not set}"
V=$([ "$1" = "on" ] && echo true || echo false)
want=$([ "$V" = "true" ] && echo 200 || echo 404)
sed -i '' -E "s/^ROLE_PERMISSIONS_ENABLED=.*/ROLE_PERMISSIONS_ENABLED=$V/" "$BE/.env"
echo "ROLE_PERMISSIONS_ENABLED=$V — restarting api-gateway and account-service..."
REAL=$(cd "$BE" && pwd -P)
pids() { pgrep -f "($BE|$REAL)/apps/$1/dist/main" | sort | tr '\n' ' '; }
for app in api-gateway account-service; do
  f="$BE/apps/$app/src/main.ts"; old=$(pids $app)
  printf '\n// flag-toggle\n' >> "$f"
  for i in $(seq 1 120); do n=$(pids $app); [ -n "$n" ] && [ "$n" != "$old" ] && break; sleep 1; done
  python3 - "$f" <<'PY'
import sys; p=sys.argv[1]; s=open(p).read()
if s.endswith('\n// flag-toggle\n'): open(p,'w').write(s[:-len('\n// flag-toggle\n')])
PY
done
sleep 5
for i in $(seq 1 120); do
  TOK=$(curl -s -m 5 -X POST http://localhost:8080/auth/login-qube -H 'content-type: application/json' -H 'x-device-id: flag-check' \
    -d "{\"email\":\"$QUBE_EMAIL\",\"password\":\"$QUBE_PASSWORD\"}" | sed -n 's/.*"accessToken":"\([^"]*\)".*/\1/p')
  if [ -n "$TOK" ]; then
    code=$(curl -s -m 5 -o /dev/null -w "%{http_code}" http://localhost:8080/permission-catalog -H "authorization: Bearer $TOK" -H 'x-device-id: flag-check')
    [ "$code" = "$want" ] && { echo "Ready: flag is $1"; exit 0; }
  fi
  sleep 2
done
echo "Timed out waiting for the flag to be $1"; exit 1
