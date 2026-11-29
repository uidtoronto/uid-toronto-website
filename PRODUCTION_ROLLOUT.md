# Production rollout — security hardening (members RLS, checkout token, webhooks)

Deploy **only after staging validation**. Each step has a rollback note.

## Prerequisites

- Staging passed the full test plan (registration → checkout → webhook activation only).
- Maintenance window communicated if needed (checkout downtime ~minutes during function deploy).
- Stripe **live** webhook signing secret and test card refund process confirmed.

---

## 1. Back up the database

**Do:**

```bash
# Supabase Dashboard → Project → Database → Backups → confirm latest snapshot
# Or on-demand dump (service role / pooler from a trusted machine):
pg_dump "$DATABASE_URL" -Fc -f "uid-prod-backup-$(date +%Y%m%d).dump"
```

**Rollback:** Restore from snapshot or `pg_restore` into a **new** project if catastrophic; never delete backup until smoke test passes.

---

## 2. Set secrets (Supabase → Edge Functions → Secrets, **production**)

| Secret | Purpose |
|--------|---------|
| `REGISTRATION_CHECKOUT_SECRET` | New ≥32-byte random HMAC secret (generate once; same in all functions). |
| `NETLIFY_SITE_NAME` | Exact Netlify site slug (e.g. `uidtoronto`) for `return_url` allowlist. |
| `STRIPE_PRODUCT_MONTHLY` / `STRIPE_PRODUCT_ANNUAL` | Live membership product IDs (already set — verify). |
| `STRIPE_RECURRING_PRICE_MONTHLY` / `STRIPE_RECURRING_PRICE_ANNUAL` | Live price IDs (verify). |
| `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` | Live mode (webhook secret must match step 6). |

**Rollback:** Revert secret values to previous dashboard revision if deploy fails (keep old `REGISTRATION_CHECKOUT_SECRET` only if rolling back code that doesn’t need it).

---

## 3. Run migrations (production DB)

**Do:**

```bash
supabase db push --project-ref <PROD_REF>
```

Applies (among others):

- `20261128100000_security_members_rls_hardening.sql`
- `20261128110000_edge_rate_limits.sql`

**Rollback:** **Do not** drop RLS blindly on prod. If migration fails mid-way, fix forward with a new migration. Full rollback requires restoring DB backup from step 1.

---

## 4. Deploy Edge Functions (production)

**Do immediately after migrations:**

```bash
supabase functions deploy member-register stripe-checkout stripe-webhook verify-member-payment stripe-donation \
  --project-ref <PROD_REF>
```

**Rollback:** Redeploy previous function bundle from git tag/commit before security release (`git checkout <tag>` then deploy same command).

---

## 5. Deploy frontend (Netlify production)

**Do right after edge functions** — guest checkout requires `registration_token` from the new `member-register` response.

**Do:** Merge to production branch / trigger Netlify production deploy.

**Rollback:** Netlify → Deploys → **Publish deploy** on previous production deploy.

---

## 6. Stripe live webhook events

**Do:** Stripe Dashboard (live) → Webhooks → endpoint for `stripe-webhook` URL.

Subscribe at minimum:

- `checkout.session.completed`
- `customer.subscription.updated`
- `customer.subscription.deleted`
- `invoice.paid`
- `invoice.payment_failed`

Copy signing secret → `STRIPE_WEBHOOK_SECRET` in Supabase if new endpoint.

**Rollback:** Point webhook to previous endpoint URL or re-enable old endpoint; revert `STRIPE_WEBHOOK_SECRET` if you created a new endpoint.

---

## 7. Smoke test (live, then refund)

1. Complete one **real** low-cost membership (or shortest plan) on production.
2. Confirm member becomes **active only after** webhook (not from `verify-member-payment`).
3. Confirm admin can still edit member status (super admin).
4. Refund / cancel test subscription in Stripe Dashboard.
5. Confirm member downgrades per webhook (`past_due` vs `inactive` as designed).

**Rollback:** Refund payment; manually set member row to `pending`/`inactive` via admin if needed; no code rollback unless smoke test fails.

---

## Order summary

1. DB backup  
2. Secrets (especially `REGISTRATION_CHECKOUT_SECRET`, `NETLIFY_SITE_NAME`)  
3. Migrations  
4. Edge functions  
5. Frontend  
6. Stripe webhook events  
7. Live smoke + refund  

**Never** deploy frontend before edge functions, or guest checkout will break on missing `registration_token`.