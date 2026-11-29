-- Ensure edge_rate_limit_hits matches stripe_webhook_events access pattern (RLS on, no client access).

ALTER TABLE public.edge_rate_limit_hits ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.edge_rate_limit_hits FROM anon, authenticated;