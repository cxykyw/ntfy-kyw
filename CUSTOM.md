# Custom ntfy build (v2.38.4-custom)

Base: upstream ntfy v2.38.4. Image: `ntfy-local:v2.38.4-custom` (debian:bookworm-slim + dynamically linked binary).

## Changes
- `web/src/components/ManageMessages.jsx`: `/manage` page for admins. Lists server-side messages and attachments per local subscription, supports filtering to files, selecting one/all, and batch permanent deletion.
- `web/src/app/Api.js`: `deleteMessage(baseUrl, topic, sequenceId)` calls `DELETE /<topic>/<sequenceId>`.
- `web/src/components/Navigation.jsx`, `App.jsx`, `routes.js`, `web/public/static/langs/{en,zh_Hans}.json`: sidebar entry, route, labels.
- `server/server.go`: in `handleActionMessage`, when an **admin** sends a `message_delete` event, remove all `event='message'` rows for that topic+sequence ID and delete their attachment files immediately; then broadcast `message_delete` as upstream does.
- `message/cache.go`, `cache_sqlite.go`, `cache_postgres.go`: `DeleteMessagesBySequenceID` query + method.

Non-admin message_delete behavior remains upstream (only event broadcast). The web page uses the existing per-topic delete route; no separate admin API.

## Build
- Go 1.27.5 at `/home/admin/tools/go`; `GOPROXY=https://goproxy.cn,direct`.
- `make web-build` (uses `web/node_modules`)
- `CGO_ENABLED=1 go build -o dist/ntfy_linux_server/ntfy -tags sqlite_omit_load_extension,osusergo,netgo -ldflags "-s -w -X main.version=v2.38.4-custom ..."`
- `build-image/` holds binary + CA bundle + Dockerfile (no apt network at build time).
  `docker build -t ntfy-local:v2.38.4-custom build-image`
- `/opt/ntfy/docker-compose.yml` uses the custom image.

## Upgrade
Reapply the source changes on the new upstream tag, rebuild web+binary+image, retag, and recreate the container.
