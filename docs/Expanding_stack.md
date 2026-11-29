# Expanding_stack
Format: `id` | when (spec signals) | tech | note. `id` = `modules/<id>/`. Pick only if a signal matches.

- `app-mobile` | mobile app, iOS/Android, App Store | Expo | no SEO → Expo only, replaces Next.js; needs SEO too → Next.js first, app later via `packages/shared`
- `static-only` | view-only site: no login, no saved data | Next.js static export | drops api + db + auth
- `ai-api` | AI writes, answers, summarizes, chats | Vercel AI SDK | training/RAG → out of scope
- `realtime` | chat, live notifications, auto-updating data | Durable Objects + WebSocket | behind adapter
- `push-notify` | phone notifications when app is closed | Expo Notifications | needs `app-mobile`
- `background-jobs` | scheduled, async, bulk send, nightly report | Queues + Cron Triggers |
- `file-storage` | upload images/files | R2 via S3 SDK |
- `heavy-compute` | long/heavy jobs: video, big scraping | Cloudflare Containers |
- `kv-cache` | fast-read settings, feature flags, cache, short-lived tokens | Cloudflare KV | not for main data
- `event-analytics` | count views/clicks, high-volume logs, sensor readings | Workers Analytics Engine | write-heavy, read via SQL API
- `maps` | show map, pick address, store/delivery location | Leaflet + OpenStreetMap | static embed only → Google Maps iframe, no module
- `email` | send email: confirm, notify | Resend |
- `payment-vn` | online payment in Vietnam | PayOS |

Not modules (base covers): flexible/NoSQL-style data → Postgres JSONB; keyword search → Postgres full-text.
Out of scope → team: model training, RAG, fine-tune, numeric prediction, semantic/vector search, Swift/Kotlin.
