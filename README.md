# Calendar

Calendar is a small, self-hosted dashboard for viewing events from several calendars. It has three-day, week, and month views, a mobile day picker, and event details. Marking an event done hides that occurrence on the dashboard and keeps it marked after future imports with the same source, ID, and start time.

## Run locally

Requires Node.js 22.9 or later. There are no dependencies to install.

```sh
npm start
```

Open [Calendar on localhost](http://127.0.0.1:3000). The loopback server shows generated sample events until you import your first snapshot. Run `npm test` to exercise date grouping, snapshot validation, authentication, and completion.

## Connect your calendars

Calendar accepts a complete JSON snapshot at `PUT /api/snapshot`. Use a read-only provider export or a script that converts your calendars to the format below, then run it on your own schedule. Imports replace the event list. Expand recurring events in your exporter and keep IDs stable between runs. Use one snapshot for all your sources.

Copy `.env.example` to `.env`, set `CALENDAR_DEMO=0`, fill in `CALENDAR_SYNC_TOKEN` with a secret, and restart Calendar. This example generates a synthetic snapshot for today. Export your token in the shell before running it.

```sh
node --input-type=module -e '
  import { demoSnapshot } from "./examples/demo.js";
  process.stdout.write(JSON.stringify(demoSnapshot(new Date())));
' | curl --fail-with-body \
  --request PUT \
  --header "Authorization: Bearer ${CALENDAR_SYNC_TOKEN}" \
  --header "Content-Type: application/json" \
  --data-binary @- \
  http://127.0.0.1:3000/api/snapshot
```

### Snapshot format

```json
{
  "version": 1,
  "generatedAt": "2030-04-03T12:00:00Z",
  "sources": {
    "example": {
      "label": "Sample calendar",
      "color": "blue",
      "status": "ok",
      "rangeStart": "2030-04-01",
      "rangeEnd": "2030-05-01"
    }
  },
  "events": [
    {
      "id": "sample-1",
      "source": "example",
      "title": "Sample event",
      "start": "2030-04-03T13:00:00Z",
      "end": "2030-04-03T14:00:00Z"
    },
    {
      "id": "sample-2",
      "source": "example",
      "title": "Sample all-day event",
      "start": "2030-04-04",
      "end": "2030-04-05"
    }
  ]
}
```

Every event requires an ID, a source key, a title, and a start time. Use ISO timestamps with an explicit time zone for timed events, or date-only YYYY-MM-DD strings for all-day events. End dates for all-day events are exclusive. If omitted, the event occupies its start day. Timed events without an end display as 30 minutes. Optional event fields include `location` and `url`. The browser opens HTTPS event links.

Each source needs a `label`. Use `blue` or `orange` for the optional color and `ok`, `partial`, or `error` for the optional status. If your export covers a limited interval, provide both date-only `rangeStart` and exclusive `rangeEnd` so navigation reflects the dates available. The UI flags stale snapshots and partial or failed sources.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Address to bind |
| `PORT` | `3000` | HTTP port |
| `CALENDAR_DEMO` | `1` on loopback, `0` otherwise | Use generated events until the first import |
| `CALENDAR_TIME_ZONE` | Browser time zone, or `UTC` in demo mode | Override the display time zone with an IANA identifier |
| `CALENDAR_DATA_DIR` | `.calendar-data/` | Directory for imported snapshots and completion state |
| `CALENDAR_PASSWORD` | Empty | Enable browser Basic authentication with username `calendar` |
| `CALENDAR_SYNC_TOKEN` | Empty | Enable bearer-authenticated snapshot uploads |

For access from other machines, terminate HTTPS at a reverse proxy and set both credentials. The server requires both credentials if it binds beyond loopback. Calendar stores event summaries and links on disk. Keep your data directory, private source exports, and `.env` outside version control.

## License

MIT.
