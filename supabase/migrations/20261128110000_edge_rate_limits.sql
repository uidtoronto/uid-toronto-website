-- DB-backed rate limiting for Edge Functions (service_role only).

CREATE TABLE IF NOT EXISTS public.edge_rate_limit_hits (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  bucket_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS edge_rate_limit_hits_bucket_created_idx
  ON public.edge_rate_limit_hits (bucket_key, created_at DESC);

ALTER TABLE public.edge_rate_limit_hits ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.edge_rate_limit_hits FROM anon, authenticated;